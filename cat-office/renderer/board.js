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
  const workers = () => agents.filter(a => a.kind !== 'monitor' && a.kind !== 'manager');
  const AP = ApprovalCore, MC = MichaelCore;
  const agentOf = t => workers().find(a => a.id === t.assignee);
  const WA = 'WhatsApp \u2013 Nienke';
  const hasWhiskers = () => typeof Whiskers !== 'undefined';
  const coworkers = () => (hasWhiskers() && Whiskers.coworkers ? Whiskers.coworkers() : ['John']);
  const forLabel = t => t.forWho === 'other' ? `For ${t.forName || 'a co-worker'}` : t.forWho === 'both' ? (coworkers().length === 1 ? `You and ${coworkers()[0]}` : 'You and a co-worker') : t.forWho === 'shared' ? 'Shared with Nienke' : '';
  const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayStr = () => isoLocal(new Date());

  const avCache = {};
  function avatarSrc(color, kind) {
    const key = color + '|' + (kind || '');
    if (avCache[key]) return avCache[key];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d');
    x.scale(0.62, 0.62);
    drawCat(x, 52, 62, color, 'working', 0, false, kind);
    return (avCache[key] = c.toDataURL());
  }
  const avatar = a => a ? h('img', { class: 'av', src: avatarSrc(a.color, a.kind), alt: a.name }) : h('span', { class: 'av av-none', text: '?' });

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
    const tomorrow = isoLocal(new Date(Date.now() + 864e5));
    let text = t.due === today ? 'Due today' : t.due === tomorrow ? 'Due tomorrow'
      : 'Due ' + new Date(t.due + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return { text, over: t.due < today && t.status !== 'completed' };
  }
  const fmtTime = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  // ---------- board ----------
  function visible() {
    const q = search.trim().toLowerCase();
    return tasks.filter(t =>
      (filterCat === 'archived' ? !!t.archived : !t.archived) &&
      (filterCat === 'all' || filterCat === 'archived' || (filterCat === 'followup' ? !!t.needsFollowUp : filterCat === 'needsinput' ? !!t.needsInput : filterCat === 'other' ? t.forWho === 'other' : filterCat === 'src' ? t.source === WA : filterCat === 'none' ? !agentOf(t) : t.assignee === filterCat)) &&
      (filterCategory === 'all' || t.category === filterCategory) &&
      (!q || (t.title + ' ' + t.description + ' ' + t.notes).toLowerCase().includes(q)));
  }

  function renderFilters() {
    const chips = $el('catChips'); chips.replaceChildren();
    const mk = (key, kids, cls) => h('button', { class: 'chip ' + (cls || '') + (filterCat === key ? ' on' : ''), onclick: () => { filterCat = key; renderFilters(); renderBoard(); } }, kids);
    chips.append(mk('all', 'All cats', 'all'));
    workers().forEach(a => chips.append(mk(a.id, [avatar(a), a.name])));
    chips.append(mk('none', [avatar(null), 'Unassigned']));
    chips.append(mk('src', [avatar(agents.find(a => a.kind === 'monitor')), WA]));
    chips.append(mk('other', [avatar(null), 'For ' + (coworkers().join(' / ') || 'co-workers')]));
    const nFU = tasks.filter(t => t.needsFollowUp && !t.archived).length, nAr = tasks.filter(t => t.archived).length;
    chips.append(mk('followup', `Needs follow-up (${nFU})`, 'fu'));
    const nNI = tasks.filter(t => t.needsInput && !t.archived).length;
    chips.append(mk('needsinput', `Needs your input (${nNI})`, 'fu'));
    chips.append(mk('archived', `Archived (${nAr})`, 'ar'));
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
        t.reminder ? h('span', { class: 'tag rem', text: 'Reminder' }) : null,
        apTag(t),
        t.needsInput ? h('span', { class: 'tag apx', text: 'Needs your input' }) : null,
        t.autowork && t.autowork.by === 'auto' && ['running', 'done'].includes(t.autowork.state) ? h('span', { class: 'tag ap', text: 'Auto-work' }) : null,
        t.priority === 'High' ? h('span', { class: 'prio', text: 'High' }) : null),
      h('div', { class: 'card-title', text: t.title || 'Untitled task' }),
      t.needsFollowUp ? h('div', { class: 'fubadge', text: `Needs follow-up \u00b7 ${WhiskersCore.ageDays(t, Date.now())} days` }) : null,
      t.archived ? h('div', { class: 'fubadge arch', text: 'Archived' }) : null,
      t.source ? h('div', { class: 'src', text: t.source + (t.sourceMessages && t.sourceMessages[0] ? ' \u00b7 ' + fmtTime(t.sourceMessages[0].at) : '') }) : null,
      forLabel(t) ? h('div', { class: 'forwho ' + t.forWho, text: forLabel(t) }) : null,
      h('div', { class: 'card-bot' },
        h('span', { class: 'who' }, avatar(a), a ? a.name : 'Unassigned'),
        due ? h('span', { class: 'due' + (due.over ? ' over' : ''), text: due.text }) : null));
  }

  function renderReviews() {
    const box = $el('reviews'); box.replaceChildren();
    const open = hasWhiskers() ? Whiskers.openReviews() : [];
    box.hidden = !open.length;
    if (!open.length) return;
    const collapsed = box.dataset.collapsed === '1';
    box.append(h('div', { class: 'rev-head' },
      h('span', { class: 'rev-title', text: `Needs review (${open.length})` }),
      h('span', { class: 'rev-sub', text: 'Whiskers was not sure. Nothing here is a task until you say so.' }),
      h('button', { class: 'btn ghost small', onclick: () => { box.dataset.collapsed = collapsed ? '0' : '1'; renderReviews(); }, text: collapsed ? 'Show' : 'Hide' })));
    if (collapsed) return;
    box.append(h('div', { class: 'rev-grid' }, open.map(r => {
      const sg = r.suggestion;
      if (r.kind === 'deadline') {
        const fmt = d => (d ? new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'none');
        return h('div', { class: 'rev-card status', 'data-review': r.id },
          h('div', { class: 'card-top' }, h('span', { class: 'tag wa', text: WA }), h('span', { class: 'due', text: fmtTime(r.messages[0].at) })),
          r.messages.map(m => h('blockquote', { class: 'quote', text: m.text })),
          h('div', { class: 'why', text: r.reason }),
          h('div', { class: 'sugg' }, h('b', { text: 'Deadline: ' }), `${fmt(r.currentDue)} \u2192 ${fmt(r.proposedDue)}`),
          h('div', { class: 'row', style: { marginTop: '8px', marginBottom: '0' } },
            h('button', { class: 'btn small go', onclick: () => Whiskers.applyDeadlineReview(r.id), text: r.currentDue ? 'Change deadline' : 'Set deadline' }),
            r.taskId ? h('button', { class: 'btn small ghost', onclick: () => go(r.taskId), text: 'Open task' }) : null,
            h('button', { class: 'btn small ghost', onclick: () => Whiskers.dismissReview(r.id), text: 'Keep as is' })));
      }
      if (r.kind === 'status') {
        const to = r.proposedStatus;
        const yes = to === 'completed' ? 'Mark completed' : to === 'pending' ? 'Reopen' : 'Set in progress';
        return h('div', { class: 'rev-card status', 'data-review': r.id },
          h('div', { class: 'card-top' }, h('span', { class: 'tag wa', text: WA }), h('span', { class: 'due', text: fmtTime(r.messages[0].at) })),
          r.messages.map(m => h('blockquote', { class: 'quote', text: m.text })),
          h('div', { class: 'why', text: r.reason }),
          h('div', { class: 'row', style: { marginTop: '8px', marginBottom: '0' } },
            h('button', { class: 'btn small go', onclick: () => Whiskers.applyStatusReview(r.id), text: yes }),
            r.taskId ? h('button', { class: 'btn small ghost', onclick: () => go(r.taskId), text: 'Open task' }) : null,
            h('button', { class: 'btn small ghost', onclick: () => Whiskers.dismissReview(r.id), text: 'Leave as is' })));
      }
      return h('div', { class: 'rev-card', 'data-review': r.id },
        h('div', { class: 'card-top' }, h('span', { class: 'tag wa', text: WA }), h('span', { class: 'due', text: fmtTime(r.messages[0].at) })),
        r.messages.map(m => h('blockquote', { class: 'quote', text: m.text })),
        h('div', { class: 'why', text: 'Why flagged: ' + r.reason }),
        sg ? h('div', { class: 'sugg' }, h('b', { text: 'If it is a task: ' }), sg.title, sg.due ? ` (due ${sg.due})` : '', sg.priority === 'High' ? ' (High priority)' : '') : null,
        h('div', { class: 'row', style: { marginTop: '8px', marginBottom: '0' } },
          h('button', { class: 'btn small go', onclick: () => Whiskers.createFromReview(r.id), text: 'Create task' }),
          r.similarTo && r.similarTo.taskId ? h('button', { class: 'btn small', onclick: () => Whiskers.mergeReview(r.id), text: 'Add to existing' }) : null,
          h('button', { class: 'btn small ghost', onclick: () => Whiskers.dismissReview(r.id), text: 'Not a task' })));
    })));
  }

  const armedBulk = {};
  function bulkButton(key, label, armedLabel, fn, cls) {
    const b = h('button', { class: cls || 'btn small ghost', text: label });
    b.addEventListener('click', () => {
      if (!armedBulk[key]) { armedBulk[key] = setTimeout(() => { armedBulk[key] = null; b.textContent = label; }, 3500); b.textContent = armedLabel; return; }
      clearTimeout(armedBulk[key]); armedBulk[key] = null; fn();
    });
    return b;
  }
  function renderBulk() {
    const box = $el('bulk'); box.replaceChildren();
    const list = filterCat === 'followup' ? visible().filter(t => t.needsFollowUp) : [];
    box.hidden = !list.length;
    if (!list.length) return;
    const ids = list.map(t => t.id), days = hasWhiskers() && Whiskers.followUpDays ? Whiskers.followUpDays() : 14;
    box.append(h('div', { class: 'rev-head' },
      h('span', { class: 'rev-title', text: `${list.length} ${list.length === 1 ? 'task needs' : 'tasks need'} follow-up` }),
      h('span', { class: 'rev-sub', text: 'Nothing has been completed or archived. Open a task to mark it completed, or archive the ones that no longer matter.' }),
      h('button', { class: 'btn small', onclick: () => { WhiskersCore.bulkKeepWaiting(tasks, ids, days, Date.now()); save(); renderFilters(); renderBoard(); toast(`${list.length} kept waiting. Whiskers checks again in ${days} days.`); }, text: `Keep all waiting ${days} days` }),
      bulkButton('arch', `Archive all ${list.length}\u2026`, `Click again: archive ${list.length} tasks`, () => { const n = WhiskersCore.bulkArchive(tasks, ids, Date.now()); save(); renderFilters(); renderBoard(); toast(`${n} archived (not completed). Find them under Archived.`); })));
  }

  function renderBoard() {
    renderReviews(); renderBulk();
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

  // ---------- Auto-work hooks ----------
  const isRunning = id => Object.values(runs).includes(id);
  const running = () => ({ ...runs });
  const saveNow = () => { clearTimeout(saveTimer); return window.cats.tasksSave(tasks); };
  const startTask = id => { const t = get(id); return t ? runTask(t) : Promise.resolve(); };

  // ---------- actions ----------
  function moveTask(t, to) {
    if (t.status === to) return;
    if (runs[t.assignee] === t.id) { toast('Stop the cat first, it is still working on this.'); return; }
    if (to === 'completed' && AP.needsSend(t) && !(t.approval && t.approval.state === 'send_approved')) { toast('This task needs your approval before it can be completed.'); openTask(t.id); return; }
    log(t, to === 'completed' ? 'Marked completed' : `Moved from ${label(t.status)} to ${label(to)}`);
    t.status = to; t.touchedAt = Date.now(); t.needsFollowUp = false;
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
      'End with these lines, each on its own line: "RECIPIENT:" (who it would go to, or leave empty), "DESTINATION:" (where it would go, for example Email or LinkedIn), and last "PROPOSED ACTION:" (what should happen externally once approved).',
    ].filter(x => x !== null).join('\n');
  }

  async function runTask(t) {
    const a = agentOf(t);
    if (!a) return toast('Assign a cat first.');
    if (runs[a.id]) return toast(`${a.name} is busy with another task.`);
    t.needsInput = null;   // starting it yourself answers whatever Auto-work was asking
    if (a.kind === 'transcriber') return runTranscription(t, a);
    runs[a.id] = t.id; state[a.id] = 'working';
    AP.reset(t, Date.now(), 'the work was started again');
    t.status = 'in_progress'; t.output = ''; t.proposedAction = '';
    log(t, `${a.name} started working`);
    commit(openId === t.id);
    const res = await window.cats.run(a, buildPrompt(t));
    if (!res.ok) {
      delete runs[a.id]; state[a.id] = 'idle'; t.status = 'pending';
      log(t, 'Could not start: ' + res.error); toast(res.error); commit(openId === t.id);
    }
  }

  // Step 1: you reviewed the complete draft. Step 2 (a separate click, external tasks only): you approve sending it.
  // Both only record your decision. External execution is disabled in this milestone.
  function approveDraft(t) {
    const r = AP.approveDraft(t, Date.now());
    if (!r.ok) return toast(r.error);
    commit(true);
    toast(r.completed ? 'Approved. Nothing was sent.' : 'Draft approved. Sending still needs your separate approval.');
  }
  function approveSend(t) {
    const r = AP.approveSend(t, Date.now());
    if (!r.ok) return toast(r.error);
    commit(true);
    toast('Sending approved and recorded. Not sent: external sending is disabled.');
  }
  function afterEdit(t, text) {
    const cancelled = AP.checkChanged(t, Date.now());
    commit(true);
    toast(cancelled ? 'Your approval was cancelled. Review the complete revised version.' : text);
  }

  function sendBack(t, feedback) {
    AP.reset(t, Date.now(), 'you sent it back for changes');
    t.status = 'pending'; t.feedback = feedback;
    t.notes = (t.notes ? t.notes + '\n' : '') + 'Feedback: ' + feedback;
    log(t, 'Sent back for changes: ' + feedback);
    commit(true);
    toast('Sent back. Press Start work to run it again.');
  }

  function newTask() {
    const t = { id: uid(), title: '', category: 'Admin', description: '', notes: '', assignee: '', status: 'pending', priority: 'Normal', due: '', external: true, output: '', proposedAction: '', recipient: '', destination: '', feedback: '', history: [] };
    log(t, 'Task created');
    tasks.unshift(t); save();
    openTask(t.id);
    const inp = document.querySelector('#drawer .title-in'); if (inp) inp.focus();
  }

  // ---------- approval panel pieces ----------
  let editDraftId = null;
  function apTag(t) {
    const c = AP.status(t).code;
    return c === 'draft_approved' ? h('span', { class: 'tag ap', text: 'Draft approved' })
      : c === 'send_approved' ? h('span', { class: 'tag ap', text: 'Send approved \u00b7 not sent' })
      : c === 'invalidated' ? h('span', { class: 'tag apx', text: 'Approval cancelled' }) : null;
  }
  function packageFields(t, running) {
    if (!AP.needsSend(t)) return h('p', { class: 'note', text: 'No external action. Approving only completes the task here.' });
    const inp = (lbl, key, ph, logLabel) => field(lbl, h('input', { value: t[key] || '', placeholder: ph, disabled: running, 'data-pkg': key,
      onchange: e => { t[key] = e.target.value.trim(); log(t, `${logLabel}: ${t[key] || 'cleared'}`); afterEdit(t, `${logLabel} saved.`); } }));
    return h('div', { class: 'pkg' },
      h('div', { class: 'grid2' }, inp('Recipient', 'recipient', 'Who would receive it', 'Recipient'), inp('Destination', 'destination', 'Where it would go, e.g. Email', 'Destination')),
      inp('Proposed external action', 'proposedAction', 'What should happen once approved', 'Proposed action'));
  }
  function approvalStatusBox(t) {
    const s = AP.status(t), a = t.approval;
    if (s.code === 'none') return null;
    const prev = a && a.previous;
    return h('div', { class: 'apstat ' + s.code },
      h('b', { text: s.text }),
      s.code === 'invalidated' && prev ? h('details', {}, h('summary', { text: 'What you approved before' }),
        h('div', { class: 'note', text: `Recipient: ${prev.recipient || 'none'} \u00b7 Destination: ${prev.destination || 'none'} \u00b7 Action: ${prev.action || 'none'}` }), h('pre', { class: 'prevdraft', text: prev.draft })) : null);
  }
  function suggestionBox(t) {
    const s = t.suggestion; if (!s || s.state !== 'proposed' || t.status !== 'pending') return null;
    const who = agents.find(x => x.id === s.agentId);
    return h('div', { class: 'sugbox' }, h('b', { text: who ? `Michael suggests ${who.name}` : 'Michael has no suggestion' }), h('p', { text: s.reason }),
      who ? h('div', { class: 'row', style: { marginBottom: '0' } }, h('button', { class: 'btn small go', onclick: () => { MC.confirm(t, who.id, agents, Date.now()); commit(true); toast(`Assigned to ${who.name}.`); }, text: `Confirm ${who.name}` })) : null);
  }

  // ---------- Transcriber (local Whisper, runs on this computer) ----------
  let setup = null, setupLoading = false;
  const LANG_NAMES = { auto: 'Detect automatically', en: 'English', nl: 'Dutch' };
  const langName = c => LANG_NAMES[c] || String(c || '').toUpperCase();
  async function loadSetup() {
    setupLoading = true;
    try { setup = await window.cats.transcribeCheck(); } catch { setup = { ok: false, message: 'Could not check the setup.' }; }
    setupLoading = false;
    const t = openId && get(openId); if (t && !runs[t.assignee]) renderDrawer();
  }
  function stageText(p) {
    if (!p) return 'Starting...';
    if (p.stage === 'loading') return 'Loading the Whisper model (the first time can take a minute)...';
    if (p.stage === 'transcribing') return typeof p.pct === 'number' ? `Transcribing... ${p.pct}%` : 'Transcribing...';
    return 'Starting...';
  }
  function paintProgress(t) {
    const box = document.getElementById('tprog'); if (!box || openId !== t.id) return;
    const p = t.progress || {}; const known = p.stage === 'transcribing' && typeof p.pct === 'number';
    box.className = 'prog' + (known ? '' : ' busy');
    box.firstChild.style.width = known ? p.pct + '%' : '';
    const tx = document.getElementById('tprogtxt'); if (tx) tx.textContent = stageText(p);
  }
  async function chooseRecording(t) {
    const r = await window.cats.transcribeChoose(t.id);
    if (!r || r.canceled) return;
    if (r.error) { t.transcribeError = r.error; toast(r.error); renderDrawer(); return; }
    t.media = { name: r.name, kind: r.kind, sizeMB: r.sizeMB }; t.transcribeError = '';
    if (!t.title || t.title === 'Transcribe recording') t.title = 'Transcribe ' + r.name;
    log(t, `Recording chosen: ${r.name} (${r.kind}, ${r.sizeMB} MB)`); commit(true);
  }
  function recordingBlock(t, a, running) {
    const det = t.media && t.media.detected;
    const sel = select(Object.entries(LANG_NAMES), t.transcribeLanguage || 'auto', v => { t.transcribeLanguage = v; log(t, 'Language: ' + langName(v)); commit(false); });
    if (running) sel.disabled = true;
    const unsure = det && (det.probability < 0.6 || !['en', 'nl'].includes(det.language));
    return h('div', { class: 'rec' },
      h('div', { class: 'sec', style: { margin: '0 0 6px' }, text: 'Recording' }),
      h('div', { class: 'fname', text: t.media ? t.media.name : 'No file chosen yet' }),
      t.media && t.media.kind ? h('div', { class: 'note', text: `${t.media.kind === 'video' ? 'Video' : 'Audio'} \u00b7 ${t.media.sizeMB} MB` }) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn small', disabled: running, onclick: () => chooseRecording(t), text: t.media ? 'Choose a different file' : 'Choose audio or video file' })),
      field('Language', sel),
      det ? h('div', { class: unsure ? 'badline' : 'okline', text: `Detected language: ${langName(det.language)} (${Math.round(det.probability * 100)}% sure)` }) : null,
      unsure ? h('div', { class: 'note', text: 'Not sure about the language. If the text looks wrong, choose English or Dutch above and transcribe again.' }) : null,
      running ? h('div', {}, h('div', { id: 'tprog', class: 'prog busy' }, h('div', { class: 'bar' })), h('div', { id: 'tprogtxt', class: 'note', text: stageText(t.progress) })) : null,
      !running && t.transcribeError ? h('div', { class: 'err', text: t.transcribeError }) : null,
      setup && setup.ok ? h('div', { class: 'note', text: 'Local Whisper is ready' + (setup.engine === 'script' ? ' (demo engine)' : ` (model: ${setup.model})`) + '. The recording stays on this computer. It is never uploaded or copied.' }) : null,
      setup && !setup.ok ? h('div', { class: 'err' }, setup.message || 'Local Whisper is not ready.', h('div', { class: 'row', style: { margin: '6px 0 0' } }, h('button', { class: 'btn small ghost', onclick: () => { setup = null; loadSetup(); }, text: 'Check again' }))) : null);
  }
  async function runTranscription(t, a) {
    if (!t.media) return toast('Choose a recording first.');
    const language = t.transcribeLanguage || 'auto';
    runs[a.id] = t.id; state[a.id] = 'working';
    t.status = 'in_progress'; t.output = ''; t.proposedAction = ''; t.transcribeError = ''; t.progress = { stage: 'starting' };
    if (t.media) delete t.media.detected;
    log(t, `${a.name} started transcribing ${t.media.name} (${langName(language)})`);
    commit(openId === t.id);
    const res = await window.cats.transcribeStart(a.id, t.id, language);
    if (!res.ok) {
      delete runs[a.id]; state[a.id] = 'idle'; t.status = 'pending'; t.progress = null; t.transcribeError = res.error;
      log(t, 'Could not start: ' + res.error); toast(res.error); commit(openId === t.id);
    }
  }
  function transcriptDone(t, a, code) {
    t.progress = null;
    if (code === 0) {
      t.status = 'awaiting_approval'; t.proposedAction = ''; t.output = t.output.trim();
      const words = t.output ? t.output.split(/\s+/).length : 0;
      log(t, `${a.name} finished the transcript (${words} words)`);
      toast(`${a.name} finished "${t.title || 'Untitled task'}". Ready for review.`);
    } else {
      t.status = 'pending';
      if (t.output.trim()) t.output = t.output.trim() + `\n\n[${code === null ? 'Stopped early' : 'Stopped because of an error'}. This transcript is incomplete.]`;
      log(t, code === null ? 'Stopped before finishing. Any text so far is kept and marked incomplete.' : 'Transcription failed: ' + (t.transcribeError || 'unknown reason'));
    }
    commit(openId === t.id);
  }
  function onTranscribe(e) {
    const t = get(e.taskId); if (!t) return;
    if (e.kind === 'stage') t.progress = { ...(t.progress || {}), stage: e.stage };
    else if (e.kind === 'progress') t.progress = { ...(t.progress || {}), pct: e.pct };
    else if (e.kind === 'info') {
      if (t.media) t.media.detected = { language: e.language, probability: e.probability };
      t.progress = { ...(t.progress || {}), duration: e.duration };
      log(t, `Detected language: ${langName(e.language)} (${Math.round(e.probability * 100)}% sure)`); save();
      if (openId === t.id) renderDrawer();
    } else if (e.kind === 'error') { t.transcribeError = e.message; toast(e.message); }
    paintProgress(t);
  }
  async function copyTranscript(t) {
    try { await navigator.clipboard.writeText(t.output); toast('Transcript copied.'); }
    catch { toast('Could not copy. Select the text and press Ctrl+C.'); }
  }
  async function saveTranscript(t) {
    const base = (t.media ? t.media.name.replace(/\.[^.]+$/, '') : 'transcript') + ' transcript';
    const r = await window.cats.transcribeSave(t.output, base);
    if (!r || r.canceled) return;
    if (r.error) return toast(r.error);
    log(t, `Transcript saved as ${r.name}`); commit(false); toast(`Saved ${r.name}`);
  }
  function newTranscription(agentId) {
    const t = { id: uid(), title: 'Transcribe recording', category: 'Documents', description: '', notes: '', assignee: agentId, status: 'pending', priority: 'Normal', due: '', external: false, output: '', proposedAction: '', feedback: '', transcribeLanguage: 'auto', history: [] };
    log(t, 'Task created'); tasks.unshift(t); save();
    show('board'); openTask(t.id);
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

    if (t.needsInput) kids.push(h('div', { class: 'fubox', id: 'needsInputBox', style: { background: '#ffd9d9' } }, h('b', { text: 'Needs your input' }), h('p', { text: t.needsInput.reason }),
      h('div', { class: 'row', style: { marginBottom: 0 } }, h('button', { class: 'btn small', onclick: () => Autowork.tryAgain(t.id), text: 'Try again with Auto-work' }), h('button', { class: 'btn small ghost', onclick: () => Autowork.takeMyself(t.id), text: 'I will handle it' }))));
    if (t.archived) {
      kids.push(h('div', { class: 'fubox arch' }, h('b', { text: 'Archived' }), h('p', { text: 'You archived this task. It was not marked completed.' }),
        h('button', { class: 'btn small', onclick: () => { WhiskersCore.restoreTask(t, Date.now()); commit(true); toast('Restored.'); }, text: 'Restore' })));
    } else if (t.needsFollowUp) {
      const days = hasWhiskers() && Whiskers.followUpDays ? Whiskers.followUpDays() : 14;
      kids.push(h('div', { class: 'fubox' }, h('b', { text: `Needs follow-up: no news for ${WhiskersCore.ageDays(t, Date.now())} days` }),
        h('p', { text: 'Nothing was changed. You decide what happens to it.' }),
        h('div', { class: 'row', style: { marginBottom: '0' } },
          h('button', { class: 'btn small', onclick: () => { WhiskersCore.keepWaiting(t, days, Date.now()); commit(true); toast(`Kept waiting. Checked again in ${days} days.`); }, text: `Still waiting (${days} days)` }),
          h('button', { class: 'btn small go', onclick: () => { WhiskersCore.completeTask(t, Date.now()); commit(true); toast('Marked completed.'); }, text: 'Mark completed' }),
          h('button', { class: 'btn small ghost', onclick: () => { WhiskersCore.archiveTask(t, Date.now()); commit(true); toast('Archived, not completed.'); }, text: 'Archive' }))));
    }
    const isT = !!a && a.kind === 'transcriber';
    if (isT) { kids.push(recordingBlock(t, a, running)); if (setup === null && !setupLoading) loadSetup(); }
    const editing = editDraftId === t.id && !running && !!t.output;
    const draftTa = editing ? h('textarea', { id: 'draftEdit', rows: '10', style: { width: '100%' } }, t.output) : null;
    const outBlock = [
      h('div', { class: 'sec', text: isT ? 'Transcript' : t.status === 'awaiting_approval' ? 'Complete draft' : 'Output' }),
      editing ? draftTa : h('pre', { id: 'out', class: t.output ? '' : 'none', text: t.output || (isT ? 'No transcript yet. Choose a recording and press Start transcribing.' : a ? 'No output yet. Press Start work.' : 'No output yet. Assign a cat first.') }),
    ];
    if (editing) outBlock.push(h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn small go', onclick: () => { const v = draftTa.value; editDraftId = null; if (v === t.output) return renderDrawer(); t.output = v; log(t, 'You edited the draft'); afterEdit(t, 'Draft saved.'); }, text: 'Save changes' }),
      h('button', { class: 'btn small ghost', onclick: () => { editDraftId = null; renderDrawer(); }, text: 'Cancel' })));
    else if (t.output && !running) outBlock.push(h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn small ghost', onclick: () => { editDraftId = t.id; renderDrawer(); }, text: 'Edit draft' })));
    if (isT && t.output) outBlock.push(h('div', { class: 'row', style: { marginTop: '8px' } },
      h('button', { class: 'btn small', onclick: () => copyTranscript(t), text: 'Copy transcript' }),
      h('button', { class: 'btn small', onclick: () => saveTranscript(t), text: 'Save as .txt' })));
    if (t.status === 'awaiting_approval') {
      const fb = h('textarea', { rows: '2', placeholder: 'What should change? (required to send back)' });
      const ap = t.approval && t.approval.state;
      const target = AP.target(t);
      kids.push(h('div', { class: 'review' },
        h('h3', { text: 'Your review' }),
        h('div', { class: 'facts' },
          h('span', {}, h('b', { text: 'Source: ' }), t.source || 'Created on the board'),
          h('span', {}, h('b', { text: 'Assigned to: ' }), a ? a.name : 'Unassigned'),
          h('span', {}, h('b', { text: 'Deadline: ' }), t.due || 'None'),
          h('span', {}, h('b', { text: 'Status: ' }), st.label)),
        approvalStatusBox(t),
        h('div', { class: 'action', text: t.proposedAction ? 'If approved: ' + t.proposedAction : 'No external action proposed' }),
        ...outBlock,
        packageFields(t, running),
        h('div', { class: 'row', style: { marginTop: '10px' } },
          ap !== 'draft_approved' ? h('button', { class: 'btn go', onclick: () => approveDraft(t), text: AP.needsSend(t) ? 'Step 1: Approve draft' : 'Approve draft' }) : null,
          ap === 'draft_approved' ? h('button', { class: 'btn go', onclick: () => approveSend(t), text: `Step 2: Approve sending${target ? ' to ' + target : ''}` }) : null,
          h('button', { class: 'btn ghost', onclick: () => { if (!fb.value.trim()) { fb.focus(); return toast('Write what should change first.'); } sendBack(t, fb.value.trim()); }, text: 'Send back' })),
        AP.needsSend(t) ? h('p', { class: 'note', text: 'Approving only records your decision here. External sending is disabled in this milestone, so nothing is ever sent.' }) : null,
        fb));
    } else if (t.approval && t.status === 'completed') {
      kids.push(h('div', { class: 'review' }, h('h3', { text: 'Approval record' }), approvalStatusBox(t)));
    } else if (t.approval && t.approval.state === 'invalidated') {
      kids.push(h('div', { class: 'review' }, approvalStatusBox(t)));
    }
    const sug = suggestionBox(t); if (sug) kids.push(sug);

    kids.push(h('div', { class: 'grid2' },
      field('Assigned to', select([['', 'Unassigned'], ...workers().map(x => [x.id, x.name])], t.assignee, v => {
        t.assignee = v; const n = workers().find(x => x.id === v); log(t, n ? `Assigned to ${n.name}` : 'Unassigned'); commit(true);
      })),
      field('Category', select(CATEGORIES.map(c => [c, c]), t.category, v => { t.category = v; log(t, 'Category: ' + v); commit(false); })),
      field('Priority', select(PRIORITIES.map(p => [p, p]), t.priority, v => { t.priority = v; log(t, 'Priority: ' + v); commit(false); })),
      field('Due date', h('input', { type: 'date', value: t.due, onchange: e => { t.due = e.target.value; log(t, t.due ? 'Due date: ' + t.due : 'Due date removed'); commit(false); } }))));
    if (t.source) {
      const cur = t.forWho === 'other' ? 'other:' + (t.forName || '') : (t.forWho || 'me');
      kids.push(field('This task is for', select([['me', 'Me'], ...coworkers().map(n => ['other:' + n, n]), ['both', 'You and a co-worker'], ['shared', 'Shared with Nienke']], cur, v => {
        if (v.startsWith('other:')) { t.forWho = 'other'; t.forName = v.slice(6); } else { t.forWho = v; t.forName = ''; }
        log(t, 'This task is now marked: ' + (forLabel(t) || 'for me')); commit(true);
      })));
    }
    if (t.source) {
      const conf = t.detection && t.detection.confidence;
      kids.push(h('div', { class: 'source' },
        h('div', { class: 'source-head' }, h('span', { class: 'tag wa', text: t.source }), h('span', { text: 'Detected by Whiskers' }), h('span', { class: 'ctx', text: 'Original message times shown below' })),
        conf === 'medium' ? h('p', { class: 'warn', text: 'Inferred from indirect wording. Please double-check it.' }) : null,
        conf === 'confirmed' ? h('p', { class: 'ok', text: 'You confirmed this from Needs review.' }) : null,
        (t.sourceMessages || []).map(m => h('blockquote', { class: 'quote' }, m.text, h('small', { text: `${fmtTime(m.at)}${m.note ? ' \u00b7 ' + m.note : ''}` }))),
        t.context ? h('p', { class: 'ctx', text: 'Message just before: \u201c' + t.context + '\u201d' }) : null,
        (t.updates || []).length ? h('div', { class: 'upd' }, h('b', { text: 'Conversation updates' }), t.updates.map(u => h('div', { class: 'ctx', text: `${fmtTime(u.at)} \u00b7 ${u.role === 'me' ? 'You' : 'Nienke'}: \u201c${u.text}\u201d \u2192 ${label(u.set)}` }))) : null,
        t.deadlineText ? h('p', { class: 'ctx', text: 'Deadline wording: \u201c' + t.deadlineText + '\u201d' + (t.due ? '' : ' (not an exact date, so none was set)') }) : null,
        t.detection && t.detection.reasons.length ? h('p', { class: 'ctx', text: 'Why it was picked up: ' + t.detection.reasons.join('. ') }) : null));
    }
    if (a) kids.push(h('p', { class: 'hint', style: { margin: '0 0 10px', fontSize: '13px', opacity: '.7' }, text: `${a.name}: ${a.role}` }));

    if (t.source) kids.push(h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!t.reminder, onchange: e => { t.reminder = e.target.checked; log(t, t.reminder ? 'Marked as a reminder' : 'No longer marked as a reminder'); commit(false); } }), 'This is a reminder (a light flag, not a priority)'));
    kids.push(h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: t.external, onchange: e => { t.external = e.target.checked; log(t, t.external ? 'Marked as needing approval' : 'Marked as internal only'); commit(false); } }),
      'Involves an external action (send, pay, share). Needs your approval.'));

    kids.push(field('Description', h('textarea', { rows: '3', placeholder: 'What needs to happen?', onchange: e => { t.description = e.target.value; log(t, 'Description edited'); save(); refreshHistory(); } }, t.description)));
    kids.push(field('Notes', h('textarea', { rows: '3', placeholder: 'Your private notes, links, rules', onchange: e => { t.notes = e.target.value; log(t, 'Notes edited'); save(); refreshHistory(); } }, t.notes)));

    kids.push(h('div', { class: 'row' },
      running
        ? h('button', { class: 'btn ghost', onclick: () => window.cats.stop(t.assignee), text: 'Stop' })
        : h('button', { class: 'btn', disabled: !a || (isT && !t.media), onclick: () => runTask(t), text: isT ? (t.output ? 'Transcribe again' : 'Start transcribing') : (t.output ? 'Run again' : 'Start work') }),
      h('div', { style: { flex: '1' } }, select(STATUSES.map(s => [s.key, 'Move to: ' + s.label]), t.status, v => { moveTask(t, v); renderDrawer(); }))));

    if (t.status !== 'awaiting_approval') { kids.push(...outBlock); if (AP.needsSend(t) && t.output) kids.push(packageFields(t, running)); }

    kids.push(h('div', { class: 'sec', text: 'Activity' }));
    kids.push(h('ul', { class: 'hist' }, histItems(t)));

    const del = h('button', { class: 'btn danger small', text: 'Delete task' });
    let armed = false, timer;
    del.addEventListener('click', () => {
      if (!armed) { armed = true; del.textContent = 'Click again to delete'; timer = setTimeout(() => { armed = false; del.textContent = 'Delete task'; }, 3000); return; }
      clearTimeout(timer); tasks = tasks.filter(x => x.id !== t.id); openId = null; save(); renderBoard(); renderDrawer(); toast('Task deleted.');
    });
    kids.push(h('div', { class: 'row', style: { marginTop: '16px' } }, del,
      t.source && !t.archived ? h('button', { class: 'btn ghost small', onclick: () => { WhiskersCore.archiveTask(t, Date.now()); commit(true); toast('Archived, not completed.'); }, text: 'Archive' }) : null));

    d.replaceChildren(...kids);
    d.scrollTop = scroll;
  }

  // ---------- cat events ----------
  // Called by Whiskers after it changes tasks in the background.
  function refresh() {
    save(); renderBoard();
    const d = $el('drawer');
    if (!d.contains(document.activeElement)) renderDrawer();
    if (typeof Autowork !== 'undefined') Autowork.poke();   // new tasks (for example from an import) are picked up right away
  }
  function addTasks(list) { tasks.unshift(...list.filter(t => !tasks.some(x => x.id === t.id))); }
  function go(id) { show('board'); if (id && get(id)) openTask(id); else { const r = $el('reviews'); if (r && !r.hidden) r.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }

  function onOutput(agentId, text) {
    const t = get(runs[agentId]); if (!t) return;
    t.output += text;
    const out = document.getElementById('out');
    if (out && openId === t.id) { out.className = ''; out.textContent = t.output; out.scrollTop = out.scrollHeight; }
  }

  function onDone(agentId, code) {
    const t = get(runs[agentId]);
    onDoneInner(agentId, code);
    if (t && typeof Autowork !== 'undefined') Autowork.onDone(t, code);   // only acts on tasks Auto-work started
  }
  function onDoneInner(agentId, code) {
    const t = get(runs[agentId]); if (!t) return;
    delete runs[agentId];
    const a = agents.find(x => x.id === agentId);
    if (a && a.kind === 'transcriber') return transcriptDone(t, a, code);
    if (code === 0) {
      const m = t.output.match(/^PROPOSED ACTION:\s*(.*)$/mi);
      t.proposedAction = m ? m[1].trim() : '';
      const rc = t.output.match(/^RECIPIENT:[ \t]*(.*)$/mi), ds = t.output.match(/^DESTINATION:[ \t]*(.*)$/mi);
      if (rc && rc[1].trim()) t.recipient = rc[1].trim();
      if (ds && ds[1].trim()) t.destination = ds[1].trim();
      t.output = t.output.replace(/^(PROPOSED ACTION|RECIPIENT|DESTINATION):.*$/gmi, '').trim();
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
    $el('viewOffice').hidden = board; $el('viewBoard').hidden = !board; $el('viewWhiskers').hidden = true;
    const mv = $el('viewMichael'); if (mv) mv.hidden = true; const mt = $el('tabMichael'); if (mt) mt.classList.remove('active');
    $el('tabWhiskers').classList.remove('active');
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
      tasks = await window.cats.tasksReset(); if (hasWhiskers()) await Whiskers.resetState(); closeDrawer(); renderBoard(); toast('Demo data restored.');
    };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && openId) closeDrawer(); });
    window.addEventListener('beforeunload', () => { clearTimeout(saveTimer); window.cats.tasksSave(tasks); });
    renderFilters();
  }

  return { isRunning, running, saveNow, startTask, newTranscription, onTranscribe, commitTask: () => { save(); renderBoard(); if (openId) renderDrawer(); }, showFilter: key => { filterCat = key; show('board'); renderFilters(); renderBoard(); }, init, onOutput, onDone, closeDrawer, getTasks: () => tasks, setTasks: l => { tasks = l; }, refresh, go, show, toast, avatar, workers, render: () => { renderFilters(); renderBoard(); }, save };
})();
