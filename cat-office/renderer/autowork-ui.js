// Auto-work engine and card. While Cat Office is open, Michael checks the Task Board every few seconds. For each new, clear,
// eligible task he assigns the right cat and starts the work. Results stop at "Awaiting approval". Nothing is approved or sent.
// It works only on Board tasks: it does not read WhatsApp or any chat. Uses globals from app.js (agents, state) and Board.
const Autowork = (() => {
  const AC = AutoworkCore;
  const $ = id => document.getElementById(id);
  let A = { settings: AC.defaults(), alerts: [] };
  let ticking = false, timer = null, loaded = false;
  const starting = new Set();      // tasks being started right now (in this session)
  const armed = {};

  const agentOf = id => agents.find(a => a.id === id);
  const taskOf = id => Board.getTasks().find(t => t.id === id);
  const log = (t, text) => (t.history = t.history || []).push({ t: Date.now(), text });
  const persist = () => window.cats.autoworkSave({ settings: A.settings, alerts: A.alerts });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const on = () => A.settings.enabled && !A.settings.paused;

  // ---------- alerts (shown in the Alerts bell) ----------
  function alert(kind, title, taskId) {
    A.alerts.unshift({ id: `aw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), read: false, kind, title, taskId });
    A.alerts.length = Math.min(A.alerts.length, 40);
    persist(); catState(); Board.toast(title); refreshBell();
  }
  const alerts = () => A.alerts;
  const unread = () => A.alerts.filter(a => !a.read).length;
  function markRead(id) { const a = A.alerts.find(x => x.id === id); if (a) a.read = true; persist(); catState(); }
  function markAllRead() { A.alerts.forEach(a => { a.read = true; }); persist(); catState(); }
  function refreshBell() { if (typeof Whiskers !== 'undefined' && Whiskers.refreshBell) Whiskers.refreshBell(); }
  function catState() {
    if (typeof state === 'undefined') return;
    const working = Board.getTasks().some(t => t.autowork && t.autowork.state === 'running' && Board.isRunning(t.id));
    state.michael = working ? 'working' : unread() > 0 ? 'alert' : 'idle';
  }

  // ---------- reconcile after a restart ----------
  // A claim that says "running" but nothing is running means the app was closed mid-work. It is NOT started again by itself.
  function reconcile() {
    let changed = false;
    for (const t of Board.getTasks()) {
      if (t.autowork && t.autowork.state === 'running' && !Board.isRunning(t.id)) {
        t.autowork.state = 'interrupted';
        if (t.status === 'in_progress') t.status = 'pending';
        AC.flag(t, 'interrupted', AC.REASONS.interrupted, Date.now()); changed = true;
        A.alerts.unshift({ id: `aw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), read: false, kind: 'input', title: `Needs your input: "${t.title || 'Untitled task'}". ${AC.REASONS.interrupted}`, taskId: t.id });
      }
    }
    if (changed) { Board.commitTask(); persist(); }
  }

  // ---------- the check ----------
  async function tick() {
    if (!loaded || !on() || ticking) return;
    ticking = true;
    try {
      const tasks = Board.getTasks();
      const run = Board.running();
      const { actions } = AC.plan({ tasks, agents, settings: A.settings, busy: new Set(Object.keys(run)), running: Object.keys(run).length });
      for (const act of actions) {
        if (!on()) break;
        const t = taskOf(act.taskId); if (!t || starting.has(t.id) || t.status !== 'pending' || t.needsInput) continue;
        if (act.type === 'needs_input') { AC.flag(t, act.code, act.reason, Date.now()); Board.commitTask(); alert('input', `Needs your input: "${t.title || 'Untitled task'}". ${act.reason}`, t.id); continue; }
        await start(t, act);
      }
    } finally { ticking = false; catState(); renderCard(); }
  }

  async function start(t, act) {
    const a = agentOf(act.agentId); if (!a) return;
    starting.add(t.id);
    try {
      const now = Date.now();
      if (act.assign) {
        t.assignee = a.id; t.touchedAt = now;
        t.suggestion = { agentId: a.id, state: 'confirmed', chosen: a.id, reason: act.why, decidedAt: now, by: 'auto' };
        log(t, `Auto-work: Michael assigned ${a.name}. ${act.why}`);
      } else log(t, `Auto-work: ${act.why}`);
      AC.claim(t, a.id, now, act.assign);
      log(t, `Auto-work started ${a.name} (attempt ${t.autowork.attempts}).`);
      await Board.saveNow();                       // the claim is on disk BEFORE the work starts: no double start, even after a restart
      await Board.startTask(t.id);
      if (t.status !== 'in_progress') {            // it could not start (for example the claude tool is missing)
        t.autowork.state = 'failed';
        const why = (t.history.slice().reverse().find(h => /^Could not start/.test(h.text)) || {}).text;
        AC.flag(t, 'failed', `${AC.REASONS.failed}${why ? ' ' + why : ''}`, Date.now()); Board.commitTask();
        alert('input', `Needs your input: "${t.title || 'Untitled task'}". ${AC.REASONS.failed}`, t.id);
      }
    } finally { starting.delete(t.id); }
  }

  // Called by the board when a cat finishes. Only tasks Auto-work started are touched here.
  function onDone(t, code) {
    if (!t.autowork || t.autowork.by !== 'auto' || t.autowork.state !== 'running') return;
    const title = t.title || 'Untitled task', who = (agentOf(t.autowork.agentId) || {}).name || 'A cat';
    t.autowork.finishedAt = Date.now();
    if (code === 0 && (t.output || '').trim()) {
      t.autowork.state = 'done';
      alert('ready', `Ready for your approval: "${title}" (${who}). Nothing was sent.`, t.id);
    } else if (code === 0) {
      t.autowork.state = 'failed'; t.status = 'pending';
      AC.flag(t, 'empty', AC.REASONS.empty, Date.now()); alert('input', `Needs your input: "${title}". ${AC.REASONS.empty}`, t.id);
    } else if (code === null) {
      t.autowork.state = 'skipped'; log(t, 'You stopped this task. Auto-work will not start it again.');
    } else {
      t.autowork.state = 'failed';
      const tail = String(t.output || '').trim().split('\n').pop().slice(0, 140);
      AC.flag(t, 'failed', `${AC.REASONS.failed} Check that Claude Code is installed, then try again.${tail ? ' Last message: ' + tail : ''}`, Date.now());
      alert('input', `Needs your input: "${title}". ${AC.REASONS.failed}`, t.id);
    }
    Board.commitTask(); catState(); renderCard();
  }

  // ---------- your controls ----------
  function change(fn, toast) { fn(A.settings); persist(); renderCard(); if (toast) Board.toast(toast); poke(); }
  const turnOn = () => change(s => { s.enabled = true; s.paused = false; s.since = Date.now(); }, 'Auto-work is on. Michael handles new tasks from now on.');
  const turnOff = () => change(s => { s.enabled = false; s.paused = false; }, 'Auto-work is off.');
  const pause = () => change(s => { s.paused = true; }, 'Auto-work is paused. Nothing is started until you resume.');
  const resume = () => change(s => { s.paused = false; }, 'Auto-work is running again.');
  const setCategory = (c, v) => change(s => { s.categories[c] = !!v; });
  const includeBacklog = () => change(s => { s.since = 0; }, 'Auto-work will also handle the tasks already on the board.');
  function tryAgain(id) { const t = taskOf(id); if (!t) return; AC.tryAgain(t, Date.now()); Board.commitTask(); renderCard(); Board.toast('Auto-work will try this task again.'); poke(); }
  function takeMyself(id) { const t = taskOf(id); if (!t) return; AC.takeMyself(t, Date.now()); Board.commitTask(); renderCard(); Board.toast('OK. Auto-work leaves this task to you.'); }
  const poke = () => { setTimeout(tick, 50); };

  // ---------- the card in Michael's tab ----------
  function twoStep(key, label, armedLabel, fn, cls) {
    const b = h('button', { class: cls || 'btn ghost small', text: armed[key] ? armedLabel : label });
    b.addEventListener('click', () => { if (!armed[key]) { armed[key] = setTimeout(() => { armed[key] = null; b.textContent = label; }, 3500); b.textContent = armedLabel; return; } clearTimeout(armed[key]); armed[key] = null; fn(); });
    return b;
  }
  function statusLine() {
    const s = A.settings;
    if (!s.enabled) return 'Off. Nothing is started automatically.';
    if (s.paused) return 'Paused. Nothing is started until you resume.';
    const run = Board.getTasks().filter(t => t.autowork && t.autowork.state === 'running' && Board.isRunning(t.id));
    return run.length ? `On. Working on: ${run.map(t => `"${t.title}" (${(agentOf(t.autowork.agentId) || {}).name})`).join(', ')}.` : 'On. Michael checks the board every few seconds while Cat Office is open.';
  }
  function card() {
    const s = A.settings, nBack = AC.backlog(Board.getTasks(), s);
    const label = !s.enabled ? 'Off' : s.paused ? 'Paused' : 'On';
    return h('div', { class: 'mcard', id: 'autoCard' },
      h('h3', { text: 'Auto-work' }),
      h('p', { class: 'meta', style: { margin: '0 0 8px' }, text: 'While Cat Office is open, Michael assigns clear, new tasks to the right cat and starts the work. Cats prepare drafts, research and documents. Every result stops at Awaiting approval for you to review. External actions are disabled: nothing is ever sent.' }),
      h('div', { class: 'mctl', style: { marginBottom: '8px' } },
        h('span', { id: 'autoState', class: 'pill', style: { background: s.enabled && !s.paused ? '#b7e4c7' : s.paused ? '#ffd166' : '#e9e4f0' }, text: label }),
        h('span', { id: 'autoStatus', text: statusLine() })),
      h('div', { class: 'mctl' },
        !s.enabled ? h('button', { id: 'autoOn', class: 'btn go small', onclick: turnOn, text: 'Turn on Auto-work' }) : null,
        s.enabled && !s.paused ? h('button', { id: 'autoPause', class: 'btn small', onclick: pause, text: 'Pause' }) : null,
        s.enabled && s.paused ? h('button', { id: 'autoResume', class: 'btn go small', onclick: resume, text: 'Resume' }) : null,
        s.enabled ? h('button', { id: 'autoOff', class: 'btn small ghost', onclick: turnOff, text: 'Turn off' }) : null),
      h('h4', { style: { margin: '12px 0 4px' }, text: 'Categories Auto-work may handle' }),
      h('div', { class: 'mctl', id: 'autoCats' }, AC.CATEGORIES.map(c => h('label', { class: 'check', style: { margin: 0 } },
        h('input', { type: 'checkbox', 'data-cat': c, checked: !!s.categories[c], onchange: e => setCategory(c, e.target.checked) }), c))),
      h('p', { class: 'meta', style: { margin: '8px 0 0' }, text: s.since ? 'Only tasks created after you turned Auto-work on are handled.' : 'Every pending task on the board is handled.' }),
      s.since && nBack ? h('div', { class: 'mctl', style: { marginTop: '6px' } }, h('span', { class: 'meta', text: `${plural(nBack, 'pending task')} already on the board will not be touched.` }),
        twoStep('backlog', 'Also handle them', `Click again: Auto-work will start ${plural(nBack, 'task')}`, includeBacklog)) : null);
  }
  function needsInputList() {
    const list = Board.getTasks().filter(AC.needsInput);
    if (!list.length) return null;
    return h('div', { class: 'mcard', id: 'autoInput' }, h('h3', { text: `Needs your input (${list.length})` }),
      list.map(t => h('div', { class: 'mrow', 'data-task': t.id, style: { margin: '0 0 8px' } },
        h('span', { class: 'mt', text: t.title || 'Untitled task', onclick: () => Board.go(t.id) }),
        h('div', { class: 'mwhy', text: t.needsInput.reason }),
        h('div', { class: 'mctl' }, h('button', { class: 'btn small ghost ainput-open', onclick: () => Board.go(t.id), text: 'Open task' }),
          h('button', { class: 'btn small ainput-retry', onclick: () => tryAgain(t.id), text: 'Try again' }),
          h('button', { class: 'btn small ghost ainput-mine', onclick: () => takeMyself(t.id), text: 'I will handle it' })))));
  }
  function renderCard() {
    const slot = $('autoSlot'); if (slot) slot.replaceChildren(...[card(), needsInputList()].filter(Boolean));
    const m = $('mAuto'); if (m) m.textContent = 'Auto-work: ' + (A.settings.enabled ? (A.settings.paused ? 'paused' : 'on') : 'off') + '.';
    if (typeof Michael !== 'undefined' && Michael.refreshCounts) Michael.refreshCounts();
  }

  async function init() {
    const raw = await window.cats.autoworkLoad();
    A = { settings: AC.normalize(raw && raw.settings), alerts: (raw && raw.alerts) || [] };
    loaded = true;
    reconcile(); catState(); renderCard();
    timer = setInterval(tick, 4000);
  }
  return { init, tick, poke, card: () => card(), needsInputList, renderCard, alerts, unread, markRead, markAllRead, onDone, settings: () => A.settings, turnOn, turnOff, pause, resume, tryAgain, takeMyself };
})();
