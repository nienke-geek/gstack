// Task board. Uses globals from app.js (agents, state) and cats.js (drawCat).
const Board = (() => {
  const STATUSES = [
    { key: 'pending', label: 'Pending', color: '#cdb4db' },
    { key: 'in_progress', label: 'In progress', color: '#8ecae6' },
    { key: 'awaiting_approval', label: 'Awaiting approval', color: '#ffd166' },
    { key: 'completed', label: 'Completed', color: '#b7e4c7' },
  ];
  const CATEGORIES = ['Admin', 'Invoices & receipts', 'Follow-ups', 'Documents', 'Research', 'Content'];
  const CAT_COLORS = { 'Admin': '#e9edc9', 'Invoices & receipts': '#ffd6a5', 'Follow-ups': '#ffafcc', 'Documents': '#bde0fe', 'Research': '#caffbf', 'Content': '#d0bfff' };
  const PRIORITIES = ['Low', 'Normal', 'High'];

  let tasks = [];
  let filterCat = 'all', filterCategory = 'all', search = '';
  let openId = null;
  const runs = {}; // agentId -> taskId currently being worked on
  let saveTimer, toastTimer;

  const $el = id => document.getElementById(id);
  const label = key => (STATUSES.find(s => s.key === key) || {}).label || key;
  const uid = () => 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const get = id => tasks.find(t => t.id === id);
  const agentOf = t => agents.find(a => a.id === t.assignee);
  const todayStr = () => new Date().toISOString().slice(0, 10);

  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style') Object.assign(el.style, v);
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(kid));
    }
    return el;
  }

  const avCache = {};
  function avatarSrc(color) {
    if (avCache[color]) return avCache[color];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    x.scale(0.62, 0.62);
    drawCat(x, 52, 62, color, 'working', 0, false);
    return (avCache[color] = c.toDataURL());
  }
  const avatar = a => a ? h('img', { class: 'av', src: avatarSrc(a.color), alt: a.name }) : h('span', { class: 'av av-none', text: '?' });

  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(() => window.cats.tasksSave(tasks), 150); }
  function log(t, text) { t.history.push({ t: Date.now(), text }); }
  function toast(msg) {
    const el = $el('toast'); el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3500);
  }
  function commit(redrawDrawer) { save(); renderBoard(); if (redrawDrawer) renderDrawer(); else refreshHistory(); }
  const histItems = t => [...t.history].reverse().map(e => h('li', {}, h('time', { text: fmtTime(e.t) }), e.text));
  function refreshHistory() {
    const ul = document.querySelector('#drawer .hist');
    if (ul && openId && get(openId)) ul.replaceChildren(...histItems(get(openId)));
  }

  function dueInfo(t) {
    if (!t.due) return null;
    const today = todayStr();
    const tomorrow = new Date(Date.now() + 864e5).toISOString().slice(0, 10);
    let text = t.due === today ? 'Due today' : t.due === tomorrow ? 'Due tomorrow'
      : 'Due ' + new Date(t.due + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return { text, over: t.due < today && t.status !== 'completed' };
  }
  const fmtTime = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  // ---------- board ----------
  function visible() {
    const q = search.trim().toLowerCase();
    return tasks.filter(t =>
      (filterCat === 'all' || (filterCat === 'none' ? !agentOf(t) : t.assignee === filterCat)) &&
      (filterCategory === 'all' || t.category === filterCategory) &&
      (!q || (t.title + ' ' + t.description + ' ' + t.notes).toLowerCase().includes(q)));
  }

  function renderFilters() {
    const chips = $el('catChips'); chips.replaceChildren();
    const mk = (key, kids, cls) => h('button', { class: 'chip ' + (cls || '') + (filterCat === key ? ' on' : ''), onclick: () => { filterCat = key; renderFilters(); renderBoard(); } }, kids);
    chips.append(mk('all', 'All cats', 'all'));
    agents.forEach(a => chips.append(mk(a.id, [avatar(a), a.name])));
    chips.append(mk('none', [avatar(null), 'Unassigned']));
    const sel = $el('catFilter'); sel.replaceChildren(
      h('option', { value: 'all', text: 'All categories', selected: filterCategory === 'all' }),
      ...CATEGORIES.map(c => h('option', { value: c, text: c, selected: c === filterCategory })));
  }

  function card(t) {
    const a = agentOf(t), due = dueInfo(t);
    return h('div', { class: 'card' + (t.id === openId ? ' open' : ''), draggable: 'true', 'data-id': t.id,
      ondragstart: e => e.dataTransfer.setData('text/plain', t.id),
      onclick: () => openTask(t.id) },
      h('div', { class: 'card-top' },
        h('span', { class: 'tag', style: { background: CAT_COLORS[t.category] || '#eee' }, text: t.category }),
        t.priority === 'High' ? h('span', { class: 'prio', text: 'High' }) : null),
      h('div', { class: 'card-title', text: t.title || 'Untitled task' }),
      h('div', { class: 'card-bot' },
        h('span', { class: 'who' }, avatar(a), a ? a.name : 'Unassigned'),
        due ? h('span', { class: 'due' + (due.over ? ' over' : ''), text: due.text }) : null));
  }

  function renderBoard() {
    const root = $el('cols'); root.replaceChildren();
    const list = visible();
    for (const s of STATUSES) {
      const items = list.filter(t => t.status === s.key).sort((a, b) => {
        if (s.key === 'completed') return (b.history.at(-1)?.t || 0) - (a.history.at(-1)?.t || 0);
        return (a.due || '9999').localeCompare(b.due || '9999');
      });
      const col = h('div', { class: 'col', 'data-status': s.key,
        ondragover: e => { e.preventDefault(); col.classList.add('over'); },
        ondragleave: () => col.classList.remove('over'),
        ondrop: e => { e.preventDefault(); col.classList.remove('over'); const t = get(e.dataTransfer.getData('text/plain')); if (t) moveTask(t, s.key); } },
        h('div', { class: 'col-head', style: { background: s.color } }, h('span', { text: s.label }), h('span', { class: 'col-count', text: String(items.length) })),
        h('div', { class: 'col-body' }, items.length ? items.map(card) : h('div', { class: 'empty-col', text: s.key === 'awaiting_approval' ? 'Nothing to review' : 'Nothing here' })));
      root.append(col);
    }
  }

  // ---------- actions ----------
  function moveTask(t, to) {
    if (t.status === to) return;
    if (runs[t.assignee] === t.id) { toast('Stop the cat first, it is still working on this.'); return; }
    if (to === 'completed' && t.external) { toast('This task needs your approval before it can be completed.'); openTask(t.id); return; }
    log(t, to === 'completed' ? 'Marked completed' : `Moved from ${label(t.status)} to ${label(to)}`);
    t.status = to;
    commit(openId === t.id);
  }

  function buildPrompt(t) {
    return [
      `Task: ${t.title}`, `Category: ${t.category}`,
      t.description ? `Details: ${t.description}` : null,
      t.notes ? `Notes: ${t.notes}` : null,
      t.feedback ? `The reviewer sent this back with feedback, please address it: ${t.feedback}` : null,
      '',
      'Write the finished work. Do NOT take any external action (do not send, pay, share or publish anything).',
      'End with one last line that starts with "PROPOSED ACTION:" and says what should happen externally once approved.',
    ].filter(x => x !== null).join('\n');
  }

  async function runTask(t) {
    const a = agentOf(t);
    if (!a) return toast('Assign a cat first.');
    if (runs[a.id]) return toast(`${a.name} is busy with another task.`);
    runs[a.id] = t.id; state[a.id] = 'working';
    t.status = 'in_progress'; t.output = ''; t.proposedAction = '';
    log(t, `${a.name} started working`);
    commit(openId === t.id);
    const res = await window.cats.run(a, buildPrompt(t));
    if (!res.ok) {
      delete runs[a.id]; state[a.id] = 'idle'; t.status = 'pending';
      log(t, 'Could not start: ' + res.error); toast(res.error); commit(openId === t.id);
    }
  }

  function approve(t) {
    t.status = 'completed'; t.feedback = '';
    log(t, t.external ? 'Approved by you. Demo mode: nothing was actually sent or changed.' : 'Approved by you.');
    commit(true);
    toast('Approved. Demo mode: nothing was sent.');
  }

  function sendBack(t, feedback) {
    t.status = 'pending'; t.feedback = feedback;
    t.notes = (t.notes ? t.notes + '\n' : '') + 'Feedback: ' + feedback;
    log(t, 'Sent back for changes: ' + feedback);
    commit(true);
    toast('Sent back. Press Start work to run it again.');
  }

  function newTask() {
    const t = { id: uid(), title: '', category: 'Admin', description: '', notes: '', assignee: '', status: 'pending', priority: 'Normal', due: '', external: true, output: '', proposedAction: '', feedback: '', history: [] };
    log(t, 'Task created');
    tasks.unshift(t); save();
    openTask(t.id);
    const inp = document.querySelector('#drawer .title-in'); if (inp) inp.focus();
  }

  // ---------- drawer ----------
  function openTask(id) { openId = id; renderBoard(); renderDrawer(); }
  function closeDrawer() { openId = null; renderBoard(); renderDrawer(); }

  function field(lbl, control) { return h('div', {}, h('label', { class: 'f', text: lbl }), control); }
  function select(opts, value, onchange) {
    return h('select', { onchange: e => onchange(e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: v === value, text: l })));
  }

  function renderDrawer() {
    const d = $el('drawer');
    if (!openId || !get(openId)) { openId = null; d.hidden = true; d.replaceChildren(); return; }
    const t = get(openId), a = agentOf(t), running = runs[t.assignee] === t.id;
    const st = STATUSES.find(s => s.key === t.status);
    const scroll = d.scrollTop;
    d.hidden = false;

    const kids = [];
    kids.push(h('div', { class: 'd-top' },
      h('span', { class: 'pill', style: { background: st.color }, text: st.label }),
      h('button', { class: 'x', title: 'Close', 'aria-label': 'Close', onclick: closeDrawer, text: 'x' })));
    kids.push(h('input', { class: 'title-in', value: t.title, placeholder: 'Task title', onchange: e => { t.title = e.target.value.trim(); log(t, 'Title changed'); commit(false); } }));

    const outBlock = [
      h('div', { class: 'sec', text: 'Output' }),
      h('pre', { id: 'out', class: t.output ? '' : 'none', text: t.output || (a ? 'No output yet. Press Start work.' : 'No output yet. Assign a cat first.') }),
    ];
    if (t.status === 'awaiting_approval') {
      const fb = h('textarea', { rows: '2', placeholder: 'What should change? (required to send back)' });
      kids.push(h('div', { class: 'review' },
        h('h3', { text: 'Your review' }),
        h('div', { class: 'action', text: t.proposedAction ? 'If approved: ' + t.proposedAction : 'No external action proposed' }),
        ...outBlock,
        h('div', { class: 'row', style: { marginTop: '10px' } },
          h('button', { class: 'btn go', onclick: () => approve(t), text: 'Approve' }),
          h('button', { class: 'btn ghost', onclick: () => { if (!fb.value.trim()) { fb.focus(); return toast('Write what should change first.'); } sendBack(t, fb.value.trim()); }, text: 'Send back' })),
        fb));
    }

    kids.push(h('div', { class: 'grid2' },
      field('Assigned to', select([['', 'Unassigned'], ...agents.map(x => [x.id, x.name])], t.assignee, v => {
        t.assignee = v; const n = agents.find(x => x.id === v); log(t, n ? `Assigned to ${n.name}` : 'Unassigned'); commit(true);
      })),
      field('Category', select(CATEGORIES.map(c => [c, c]), t.category, v => { t.category = v; log(t, 'Category: ' + v); commit(false); })),
      field('Priority', select(PRIORITIES.map(p => [p, p]), t.priority, v => { t.priority = v; log(t, 'Priority: ' + v); commit(false); })),
      field('Due date', h('input', { type: 'date', value: t.due, onchange: e => { t.due = e.target.value; log(t, t.due ? 'Due date: ' + t.due : 'Due date removed'); commit(false); } }))));
    if (a) kids.push(h('p', { class: 'hint', style: { margin: '0 0 10px', fontSize: '13px', opacity: '.7' }, text: `${a.name}: ${a.role}` }));

    kids.push(h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: t.external, onchange: e => { t.external = e.target.checked; log(t, t.external ? 'Marked as needing approval' : 'Marked as internal only'); commit(false); } }),
      'Involves an external action (send, pay, share). Needs your approval.'));

    kids.push(field('Description', h('textarea', { rows: '3', placeholder: 'What needs to happen?', onchange: e => { t.description = e.target.value; log(t, 'Description edited'); save(); refreshHistory(); } }, t.description)));
    kids.push(field('Notes', h('textarea', { rows: '3', placeholder: 'Your private notes, links, rules', onchange: e => { t.notes = e.target.value; log(t, 'Notes edited'); save(); refreshHistory(); } }, t.notes)));

    kids.push(h('div', { class: 'row' },
      running
        ? h('button', { class: 'btn ghost', onclick: () => window.cats.stop(t.assignee), text: 'Stop' })
        : h('button', { class: 'btn', disabled: !a, onclick: () => runTask(t), text: t.output ? 'Run again' : 'Start work' }),
      h('div', { style: { flex: '1' } }, select(STATUSES.map(s => [s.key, 'Move to: ' + s.label]), t.status, v => { moveTask(t, v); renderDrawer(); }))));

    if (t.status !== 'awaiting_approval') kids.push(...outBlock);
    if (t.proposedAction && t.status !== 'awaiting_approval') kids.push(h('p', { style: { fontSize: '13px' }, text: 'Proposed action: ' + t.proposedAction }));

    kids.push(h('div', { class: 'sec', text: 'Activity' }));
    kids.push(h('ul', { class: 'hist' }, histItems(t)));

    const del = h('button', { class: 'btn danger small', text: 'Delete task' });
    let armed = false, timer;
    del.addEventListener('click', () => {
      if (!armed) { armed = true; del.textContent = 'Click again to delete'; timer = setTimeout(() => { armed = false; del.textContent = 'Delete task'; }, 3000); return; }
      clearTimeout(timer); tasks = tasks.filter(x => x.id !== t.id); openId = null; save(); renderBoard(); renderDrawer(); toast('Task deleted.');
    });
    kids.push(h('div', { class: 'row', style: { marginTop: '16px' } }, del));

    d.replaceChildren(...kids);
    d.scrollTop = scroll;
  }

  // ---------- cat events ----------
  function onOutput(agentId, text) {
    const t = get(runs[agentId]); if (!t) return;
    t.output += text;
    const out = document.getElementById('out');
    if (out && openId === t.id) { out.className = ''; out.textContent = t.output; out.scrollTop = out.scrollHeight; }
  }

  function onDone(agentId, code) {
    const t = get(runs[agentId]); if (!t) return;
    delete runs[agentId];
    const a = agents.find(x => x.id === agentId);
    if (code === 0) {
      const m = t.output.match(/^PROPOSED ACTION:\s*(.*)$/mi);
      t.proposedAction = m ? m[1].trim() : '';
      t.output = t.output.replace(/^PROPOSED ACTION:.*$/mi, '').trim();
      t.status = 'awaiting_approval';
      log(t, 'Work ready for your review');
      toast(`${a ? a.name : 'A cat'} finished "${t.title || 'Untitled task'}". Ready for review.`);
    } else {
      t.status = 'pending';
      log(t, 'Stopped before finishing');
    }
    commit(openId === t.id);
  }

  // ---------- views ----------
  function show(view) {
    const board = view === 'board';
    $el('viewOffice').hidden = board; $el('viewBoard').hidden = !board;
    $el('addBtn').style.display = board ? 'none' : '';
    $el('tabOffice').classList.toggle('active', !board);
    $el('tabBoard').classList.toggle('active', board);
    if (!board) closeDrawer();
    else { renderFilters(); renderBoard(); }
  }

  async function init() {
    tasks = await window.cats.tasksList();
    $el('tabOffice').onclick = () => show('office');
    $el('tabBoard').onclick = () => show('board');
    $el('newTaskBtn').onclick = newTask;
    $el('search').oninput = e => { search = e.target.value; renderBoard(); };
    $el('catFilter').onchange = e => { filterCategory = e.target.value; renderBoard(); };
    const reset = $el('resetBtn'); let armed = false, timer;
    reset.onclick = async () => {
      if (!armed) { armed = true; reset.textContent = 'Click again to reset'; timer = setTimeout(() => { armed = false; reset.textContent = 'Reset demo data'; }, 3000); return; }
      clearTimeout(timer); armed = false; reset.textContent = 'Reset demo data';
      tasks = await window.cats.tasksReset(); closeDrawer(); renderBoard(); toast('Demo data restored.');
    };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && openId) closeDrawer(); });
    window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); window.cats.tasksSave(tasks); });
    renderFilters();
  }

  return { init, onOutput, onDone };
})();
