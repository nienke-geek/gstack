// Whiskers UI: chat export import (with preview), daily summary, corrections, alerts.
// Whiskers only reads a chat export file you choose. It has no way to send or reply to anything.
const Whiskers = (() => {
  const Core = WhiskersCore, Imp = ChatImport, Lang = WhiskersLang, Watch = WatchCore;
  const ID = 'whiskers';
  const OWNER = Core.DEFAULT_OWNER;
  const DEMO_FILES = {
    v1: { label: 'Demo export 1 (Android)', name: 'WhatsApp Chat with Nienke Budde.txt', hint: 'The first export: English and Dutch messages, both people.' },
    v2: { label: 'Demo export 2 (updated, iPhone)', name: 'WhatsApp Chat with Nienke Budde (newer export).txt', hint: 'The same chat exported later, with 4 new messages and a different format.' },
    group: { label: 'Demo: a group chat', name: 'WhatsApp Chat with Work group.txt', hint: 'Should be refused.' },
    stranger: { label: 'Demo: someone else\'s chat', name: 'WhatsApp Chat with Mum.txt', hint: 'Should ask who is Nienke.' },
  };
  let S, pending = null, checking = false, tryText = '', tryOut = null, lastFile = '';
  const armed = {};

  const $ = id => document.getElementById(id);
  const persist = () => window.cats.whiskersSave(S);
  const unread = () => S.notifications.filter(n => !n.read).length;
  const unreadAll = () => unread() + (typeof Autowork !== 'undefined' ? Autowork.unread() : 0);   // Michael's alerts share the bell
  const openReviews = () => (S ? S.reviews.filter(r => r.status === 'open') : []);
  const setCat = st => { if (typeof state !== 'undefined') state[ID] = st; };
  const agent = () => agents.find(a => a.id === ID);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const when = ms => new Date(ms).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const ago = ms => { const m = Math.round((Date.now() - ms) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : Core.fmtShort(ms); };
  const isWA = t => t.source === Core.SOURCE_LABEL;
  const ctx = () => ({ state: S, tasks: Board.getTasks(), now: Date.now(), owner: OWNER });
  const findReview = id => S.reviews.find(r => r.id === id);
  // Two-step button: first click arms it, second click does it.
  function twoStep(key, label, armedLabel, fn, cls) {
    const b = h('button', { class: cls || 'btn ghost small', text: armed[key] ? armedLabel : label });
    b.addEventListener('click', () => {
      if (!armed[key]) { armed[key] = setTimeout(() => { armed[key] = null; b.textContent = label; }, 3500); b.textContent = armedLabel; return; }
      clearTimeout(armed[key]); armed[key] = null; fn();
    });
    return b;
  }

  async function init() {
    S = Core.normalizeState(await window.cats.whiskersLoad());
    lastFile = await window.cats.importLast();
    window.cats.onWatchFound(item => onFound(item));
    window.cats.onWatchState(st => { watchSt = st; if ($('viewWhiskers') && !$('viewWhiskers').hidden && !pending) renderTab(); });
    watchSt = await window.cats.watchStatus(); ingest(watchSt.pending);
    $('tabWhiskers').onclick = () => showTab();
    $('bell').onclick = e => { e.stopPropagation(); const p = $('bellPanel'); p.hidden = !p.hidden; renderBell(); };
    document.addEventListener('click', e => { const p = $('bellPanel'); if (!p.hidden && !p.contains(e.target)) p.hidden = true; });
    setInterval(dailyTick, 60000);
    refreshFollowUps();
    dailyTick(true);
    applyAlert();
    renderAll();
  }

  // ---------- old tasks: flag, never complete ----------
  function refreshFollowUps() {
    const r = Core.refreshFollowUps(Board.getTasks(), S.settings, Date.now());
    if (r.flagged || r.cleared) Board.refresh();
    return r;
  }
  function setFollowUp(value) {
    const v = +value;
    S.settings.followUp = v ? { enabled: true, days: v } : { enabled: false, days: S.settings.followUp.days };
    const r = refreshFollowUps(); persist(); renderAll();
    Board.toast(v ? `${plural(Board.getTasks().filter(t => t.needsFollowUp && !t.archived).length, 'task')} flagged as Needs follow-up. Nothing was completed.` : 'Follow-up flags are off.');
    return r;
  }

  // ---------- daily summary alert (once per day) ----------
  function dailyTick(quiet) {
    if (!S || !Board.getTasks().some(isWA)) return;
    if (refreshFollowUps().flagged) persist();
    const sum = Core.dailyCheck(S, Board.getTasks(), Date.now());
    if (!sum) return;
    persist(); applyAlert(); renderAll();
    if (!quiet) Board.toast(`Daily summary ready: ${sum.counts.open} open, ${sum.counts.overdue} overdue.`);
  }

  // ---------- import: choose, preview, confirm ----------
  function demoText(key) { return makeDemoExports(Date.now())[key]; }

  async function chooseFile() {
    const r = await window.cats.importChoose();
    if (r.canceled) return;
    if (r.error) { pending = { error: r.error, meta: { name: '' } }; return renderTab(); }
    lastFile = r.name; startPreview(r.text, { name: r.name, source: 'file', note: r.note });
  }
  function demoFile(key) { startPreview(demoText(key), { name: DEMO_FILES[key].name, source: 'demo', demoKey: key }); }
  async function reimportLast() {
    const li = S.lastImport;
    if (li && li.source === 'demo' && li.demoKey) return demoFile(li.demoKey);
    const r = await window.cats.importReimport();
    if (r.error) { pending = { error: r.error, meta: { name: '' } }; return renderTab(); }
    startPreview(r.text, { name: r.name, source: 'file', note: r.note });
  }

  function startPreview(text, meta) {
    pending = { text, meta, dateOrder: S.settings.dateOrder || null, nienkeName: null, windowDays: undefined };
    recompute(true);
  }
  const windowed = (msgs, last, days) => (days ? msgs.filter(m => m.at >= last - days * 864e5) : msgs);
  function dryRun(messages) {
    const st = JSON.parse(JSON.stringify(S)), tasks = JSON.parse(JSON.stringify(Board.getTasks()));
    const r = Core.processMessages(messages, { state: st, tasks, now: Date.now(), owner: OWNER });
    return { counts: r.counts, entries: r.entries };
  }
  function recompute(scroll) {
    const { parsed, result } = Imp.importText(pending.text, { fileName: pending.meta.name, dateOrder: pending.dateOrder, nienkeName: pending.nienkeName });
    pending.parsed = parsed; pending.result = result;
    if (result.ok) {
      // a long export is limited to recent messages by default: a year of old requests would flood the board
      const spanDays = (result.last - result.first) / 864e5;
      if (pending.windowDays === undefined) {
        const enough = d => result.messages.filter(m => m.at >= result.last - d * 864e5).length >= 100;
        pending.windowDays = S.settings.windowDays !== undefined ? S.settings.windowDays : (spanDays > 45 ? ([30, 90, 180].find(enough) || 0) : 0); // shortest window that still has 100+ messages
      }
      pending.messages = windowed(result.messages, result.last, pending.windowDays);
      pending.dry = dryRun(pending.messages);
    } else pending.dry = null;
    renderTab();
    if (scroll) { const el = $('preview'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }
  function cancelPreview() { pending = null; renderTab(); }

  async function confirmImport() {
    if (!pending || !pending.result || !pending.result.ok) return;
    const r = pending.result, folderHash = pending.meta.hash, folderName = pending.meta.name;
    checking = true; setCat('working'); renderTab();
    await sleep(700);
    const res = Core.processMessages(pending.messages, ctx());
    S.lastImport = { name: pending.meta.name, at: Date.now(), source: pending.meta.source, demoKey: pending.meta.demoKey || '', counts: res.counts, total: pending.messages.length, first: r.first, last: r.last };
    if (pending.windowTouched) S.settings.windowDays = pending.windowDays; // only a choice you made is remembered
    if (r.ambiguousDates) S.settings.dateOrder = r.dateOrder;
    pending = null; checking = false;
    if (folderHash) { wlog('imported', `Imported an export from your folder: ${plural(res.counts.tasks, 'new task')}, ${res.counts.reviews} to review.`, folderName); inbox = inbox.filter(i => i.hash !== folderHash); window.cats.watchResolve(folderHash, 'imported'); }
    Board.refresh(); const fu = refreshFollowUps(); dailyTick(true); res.counts.flagged = fu.flagged;
    await persist(); applyAlert(); renderAll();
    announce(res.counts);
  }

  function announce(c) {
    const parts = [];
    if (c.tasks) parts.push(plural(c.tasks, 'new task'));
    if (c.statusUpdates) parts.push(`${plural(c.statusUpdates, 'status update')} from the chat`);
    if (c.followups) parts.push(plural(c.followups, 'follow-up'));
    if (c.reviews) parts.push(`${c.reviews} to review`);
    if (c.duplicates) parts.push(`${plural(c.duplicates, 'duplicate')} merged`);
    if (c.flagged) parts.push(`${c.flagged} flagged Needs follow-up`);
    Board.toast(parts.length ? 'Imported: ' + parts.join(', ') + '.' : c.alreadySeen ? `Nothing new. All ${plural(c.alreadySeen, 'message')} were imported before.` : 'Imported. No tasks found, only ordinary chat.');
  }

  // ---------- optional: watch an export folder (read-only) ----------
  // The folder path lives only in the main process. Whiskers only reads files there. A found export goes to the list below for
  // you to check: nothing is imported until you press Import in the usual preview. Names of files are shown but not kept.
  let watchSt = { path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0 };
  let inbox = [];
  const recentNames = {};
  const WCFG = () => S.settings.watch;
  function wlog(outcome, text, name) { const a = WCFG().activity; const at = Date.now(); a.unshift({ at, outcome, text, name: outcome === 'imported' ? (name || '') : '' }); if (name) recentNames[at] = name; a.length = Math.min(a.length, 20); persist(); }
  function ingest(items) { (items || []).forEach(onFound); }
  function onFound(item) {
    if (!S || S.settings.demoMode || inbox.some(i => i.hash === item.hash)) return;
    if (item.error) return addInbox({ hash: item.hash, name: item.name, at: item.at, state: 'error', error: item.error });
    const parsed = Imp.parseExport(item.text, { dateOrder: S.settings.dateOrder || undefined });
    const v = parsed.messages.length ? Watch.verify(parsed.participants.map(p => p.name), WCFG().myNames) : Watch.verify([], []);
    if (v.decision === 'reject') {
      wlog('rejected', v.reason, item.name); window.cats.watchResolve(item.hash, 'rejected');
      Board.toast(`Ignored ${item.name}: ${v.reason}`); return renderAll();
    }
    addInbox({ hash: item.hash, name: item.name, at: item.at, text: item.text, note: item.note, verdict: v, state: v.decision === 'accept' ? 'ready' : 'ask', count: parsed.messages.length, first: parsed.messages[0].at, last: parsed.messages[parsed.messages.length - 1].at });
  }
  function addInbox(entry) {
    inbox.unshift(entry);
    const title = entry.state === 'ask' ? `Please confirm an export from your folder: ${entry.name}` : entry.state === 'error' ? `Could not read ${entry.name} from your folder` : `New export found in your folder: ${entry.name}`;
    Core.notify(S, { kind: 'export', title }, Date.now()); persist(); applyAlert(); renderAll(); Board.toast(title);
  }
  function previewInbox(hash) {
    const i = inbox.find(x => x.hash === hash); if (!i) return;
    if (pending) return Board.toast('Finish or close the preview that is open first.');
    startPreview(i.text, { name: i.name, source: 'folder', note: i.note, hash });
  }
  function confirmInbox(hash, remember) {
    const i = inbox.find(x => x.hash === hash); if (!i) return;
    if (remember && i.verdict.other) WCFG().myNames = Watch.addName(WCFG().myNames, i.verdict.other);
    i.state = 'ready'; i.verdict = { ...i.verdict, decision: 'accept', confirmed: true, reason: 'You confirmed that this is your one-to-one chat with Nienke.' };
    wlog('confirmed', 'You confirmed an export whose participants could not be verified.', i.name); persist(); renderAll();
  }
  function dismissInbox(hash, text) {
    const i = inbox.find(x => x.hash === hash); if (!i) return;
    inbox = inbox.filter(x => x.hash !== hash); wlog('dismissed', text || 'You ignored an export from the folder.', i.name);
    window.cats.watchResolve(hash, 'dismissed'); renderAll();
  }
  async function chooseFolder() {
    const r = await window.cats.watchChoose();
    if (!r || r.canceled) return; if (r.error) return Board.toast(r.error);
    watchSt = r; renderTab(); Board.toast('Watching that folder. Whiskers only reads it.');
  }
  async function watchAction(action) {
    const r = await window.cats.watchSet(action);
    if (r.error) return Board.toast(r.error);
    watchSt = r; if (action === 'off' || action === 'forget') inbox = [];
    ingest(r.pending); renderAll();
    Board.toast({ pause: 'Paused. Nothing is checked until you resume.', resume: 'Watching again.', off: 'Folder watching is off.', on: 'Watching again.', forget: 'Folder forgotten.', scan: 'Checked the folder.' }[action] || '');
  }
  const addMyName = name => { WCFG().myNames = Watch.addName(WCFG().myNames, name); persist(); renderTab(); };
  const removeMyName = name => { WCFG().myNames = Watch.removeName(WCFG().myNames, name); persist(); renderTab(); };
  function inboxItem(i) {
    const span = i.first ? `${plural(i.count, 'message')}, ${Core.fmtShort(i.first)} to ${Core.fmtShort(i.last)}` : '';
    if (i.state === 'error') return h('div', { class: 'wfile bad', 'data-hash': i.hash }, h('b', { text: i.name }), h('p', { class: 'meta', text: i.error }),
      h('div', { class: 'row', style: { marginBottom: 0 } }, h('button', { class: 'btn small ghost wdismiss', onclick: () => dismissInbox(i.hash, 'You dismissed a file that could not be read.'), text: 'Dismiss' })));
    if (i.state === 'ask') {
      const box = h('input', { type: 'checkbox', checked: !!i.verdict.other });
      return h('div', { class: 'wfile ask', 'data-hash': i.hash }, h('b', { text: i.name }), h('p', { class: 'meta', text: span }),
        h('p', { class: 'warn', text: i.verdict.reason }), h('p', { class: 'meta', text: 'People in this chat: ' + i.verdict.names.join(', ') + '. Nothing is processed until you confirm.' }),
        i.verdict.other ? h('label', { class: 'check' }, box, `Remember \u201c${i.verdict.other}\u201d as my name in exports`) : null,
        h('div', { class: 'row', style: { marginBottom: 0 } }, h('button', { class: 'btn small go wconfirm', onclick: () => confirmInbox(i.hash, box.checked), text: 'Yes, this is my chat with Nienke' }),
          h('button', { class: 'btn small ghost wdismiss', onclick: () => dismissInbox(i.hash), text: 'No, ignore it' })));
    }
    return h('div', { class: 'wfile ready', 'data-hash': i.hash }, h('b', { text: i.name }), h('p', { class: 'meta', text: span }), h('p', { class: 'ok', text: i.verdict.reason }),
      h('div', { class: 'row', style: { marginBottom: 0 } }, h('button', { class: 'btn small go wpreview', onclick: () => previewInbox(i.hash), text: 'Preview and import' }),
        h('button', { class: 'btn small ghost wdismiss', onclick: () => dismissInbox(i.hash), text: 'Ignore' })));
  }
  function renderWatchCard() {
    const demo = S.settings.demoMode, st = watchSt, my = WCFG().myNames;
    const label = !st.path ? 'No folder chosen' : !st.enabled ? 'Off' : st.error ? 'Problem' : st.paused ? 'Paused' : 'Watching';
    const tone = label === 'Watching' ? '#b7e4c7' : label === 'Paused' ? '#ffd166' : label === 'Problem' ? '#ffd9d9' : '#e9e4f0';
    const act = WCFG().activity.slice(0, 6);
    return h('div', { class: 'w-card', id: 'watchCard' },
      h('h3', { text: 'Watch an export folder (optional)' }),
      h('p', { class: 'meta', text: 'Save your WhatsApp exports in one folder. While Cat Office is open, Whiskers checks it every few seconds and tells you about new .zip and .txt exports. It only reads the files. It never changes, moves or deletes them, and nothing is imported until you press Import in the preview.' }),
      demo ? h('p', { class: 'warn', text: 'Folder watching is for real exports. Switch to your real export first.' }) : null,
      h('label', { class: 'f', text: 'Your name in WhatsApp exports' }),
      h('p', { class: 'meta', text: 'Only your one-to-one chat with Nienke is accepted. Type your name the way it appears in your export files, so Whiskers can check it. Anything else is ignored or needs your confirmation.' }),
      h('div', { class: 'chips' }, my.map(n => h('span', { class: 'chip on cw' }, n, h('button', { class: 'x small', 'aria-label': 'Remove ' + n, onclick: () => removeMyName(n), text: 'x' })))),
      h('div', { class: 'row', style: { marginTop: '6px' } }, h('input', { id: 'wmInput', placeholder: 'Your name', onkeydown: e => { if (e.key === 'Enter') addMyName(e.target.value); } }), h('button', { id: 'wmAdd', class: 'btn small', onclick: () => addMyName($('wmInput').value), text: 'Add' })),
      my.length ? null : h('p', { class: 'warn', text: 'No name set yet, so every export will ask you to confirm first.' }),
      h('div', { class: 'row', style: { alignItems: 'center', marginTop: '10px' } }, h('span', { id: 'watchState', class: 'pill', style: { background: tone }, text: label }),
        st.path ? h('span', { id: 'watchPath', class: 'meta', style: { wordBreak: 'break-all' }, text: st.path }) : null),
      st.error && st.enabled ? h('p', { class: 'warn', text: st.error }) : null,
      h('div', { class: 'row' },
        !st.path ? h('button', { id: 'watchChoose', class: 'btn go', disabled: demo, onclick: chooseFolder, text: 'Choose folder\u2026' }) : null,
        st.path && st.enabled && !st.paused ? h('button', { id: 'watchPause', class: 'btn small', onclick: () => watchAction('pause'), text: 'Pause' }) : null,
        st.path && st.enabled && st.paused ? h('button', { id: 'watchResume', class: 'btn small go', onclick: () => watchAction('resume'), text: 'Resume' }) : null,
        st.path && st.enabled ? h('button', { id: 'watchScan', class: 'btn small ghost', onclick: () => watchAction('scan'), text: 'Check folder now' }) : null,
        st.path && st.enabled ? h('button', { id: 'watchOff', class: 'btn small ghost', onclick: () => watchAction('off'), text: 'Turn off' }) : null,
        st.path && !st.enabled ? h('button', { id: 'watchOn', class: 'btn small go', disabled: demo, onclick: () => watchAction('on'), text: 'Turn on' }) : null,
        st.path ? h('button', { id: 'watchChange', class: 'btn small ghost', disabled: demo, onclick: chooseFolder, text: 'Change folder\u2026' }) : null,
        st.path ? twoStep('wforget', 'Forget folder', 'Click again to forget it', () => watchAction('forget')) : null),
      st.path && st.enabled && st.older ? h('p', { class: 'meta', text: `${plural(st.older, 'older file')} in the folder ${st.older === 1 ? 'was' : 'were'} already there before watching began, so ${st.older === 1 ? 'it was' : 'they were'} not opened. Press \u201cCheck folder now\u201d to look at ${st.older === 1 ? 'it' : 'them'}.` }) : null,
      inbox.length ? h('div', { id: 'watchInbox' }, h('h3', { style: { marginTop: '10px' }, text: `Found in your folder (${inbox.length})` }), inbox.map(inboxItem)) : null,
      act.length ? h('div', {}, h('h3', { style: { marginTop: '10px' }, text: 'Recent folder activity' }), h('ul', { id: 'watchLog', class: 'plain' }, act.map(a => h('li', { text: `${ago(a.at)}: ${(a.name || recentNames[a.at]) ? (a.name || recentNames[a.at]) + ' \u2013 ' : ''}${a.text}` })))) : null);
  }

  // ---------- demo mode / starting over ----------
  async function startOver(toDemo) {
    Board.setTasks(Board.getTasks().filter(t => !isWA(t)));
    const keepNames = S.settings.watch ? S.settings.watch.myNames : [];
    S = Core.normalizeState({ settings: { demoMode: toDemo, watch: { myNames: keepNames, activity: [] } } });
    pending = null; inbox = [];
    await window.cats.watchSet('reset');
    Board.refresh(); await persist(); applyAlert(); renderAll();
    Board.toast(toDemo ? 'Demo reset. Import a demo export to start again.' : 'Switched to your real export. Whiskers starts empty.');
    if (!toDemo) { watchSt = await window.cats.watchStatus(); ingest(watchSt.pending); }
  }
  async function resetState() { return startOver(true); }

  // ---------- notifications ----------
  const KIND = { ready: ['Ready for approval', 'tk'], input: ['Needs your input', 'rv'], export: ['Export folder', 'rv'], task: ['New task', 'tk'], review: ['Needs review', 'rv'], summary: ['Daily summary', 'sm'], followup: ['Follow-up', 'fu'], status: ['Status', 'st'] };
  function renderBell() {
    const n = unreadAll();
    const badge = $('bellCount'); badge.textContent = String(n); badge.hidden = n === 0;
    const p = $('bellPanel'); p.replaceChildren();
    p.append(h('div', { class: 'bell-head' }, h('b', { text: 'Whiskers alerts' }),
      h('button', { class: 'btn small ghost', disabled: n === 0, onclick: e => { e.stopPropagation(); S.notifications.forEach(x => { x.read = true; }); if (typeof Autowork !== 'undefined') Autowork.markAllRead(); persist(); applyAlert(); renderAll(); }, text: 'Mark all read' })));
    const items = [...S.notifications.map(x => ({ src: 'w', x })), ...(typeof Autowork !== 'undefined' ? Autowork.alerts().map(x => ({ src: 'a', x })) : [])].sort((a, b) => b.x.at - a.x.at).slice(0, 12);
    if (!items.length) p.append(h('div', { class: 'empty-col', text: 'No alerts yet. Import a chat export on the Whiskers tab.' }));
    items.forEach(({ src, x }) => {
      const [label, cls] = KIND[x.kind] || ['Alert', 'tk'];
      if (src === 'a') { p.append(h('button', { class: 'bell-item' + (x.read ? '' : ' unread'), onclick: () => { Autowork.markRead(x.id); $('bellPanel').hidden = true; renderBell(); Board.go(x.taskId || ''); } },
        h('span', { class: 'tag ' + cls, text: label }), h('span', { class: 'bell-title', text: x.title }), h('small', { text: ago(x.at) }))); return; }
      p.append(h('button', { class: 'bell-item' + (x.read ? '' : ' unread'),
        onclick: () => { x.read = true; persist(); $('bellPanel').hidden = true; applyAlert(); renderAll(); if (x.kind === 'summary' || x.kind === 'export') showTab(); else Board.go(x.taskId || ''); } },
        h('span', { class: 'tag ' + cls, text: label }), h('span', { class: 'bell-title', text: x.title }), h('small', { text: ago(x.at) })));
    });
  }
  function applyAlert() { if (!checking) setCat(unread() > 0 ? 'alert' : 'idle'); }

  // ---------- your decisions on Needs review ----------
  function createFromReview(id) {
    const r = findReview(id); if (!r) return;
    const t = Core.taskFromReview(r, { tasks: Board.getTasks(), now: Date.now() });
    if (r.kind === 'task') Core.teach(S, { label: 'task', text: r.messages[0].text, scope: 'similar', now: Date.now() });
    persist(); Board.refresh(); Board.go(t.id); renderAll();
    Board.toast('Task created. Whiskers will treat similar messages as tasks.');
  }
  function mergeReview(id) {
    const r = findReview(id); if (!r || !r.similarTo) return;
    const t = Board.getTasks().find(x => x.id === r.similarTo.taskId);
    if (!t) return Board.toast('The task it matched no longer exists. Use Create task instead.');
    Core.mergeReview(r, t, { now: Date.now(), state: S });
    persist(); Board.refresh(); renderAll(); Board.toast(`Added to "${t.title}". No new task created.`);
  }
  function dismissReview(id) {
    const r = findReview(id); if (!r) return;
    Core.dismissReview(r, { now: Date.now(), tasks: Board.getTasks() });
    if (r.kind === 'task') Core.teach(S, { label: 'chat', text: r.messages[0].text, scope: 'similar', now: Date.now() });
    persist(); Board.refresh(); renderAll();
    Board.toast(r.kind === 'status' ? 'Left as it is.' : r.kind === 'deadline' ? 'Kept the deadline as it was.' : 'Dismissed. Whiskers will ignore similar messages.');
  }
  function applyDeadlineReview(id) {
    const r = findReview(id); if (!r) return;
    const t = Board.getTasks().find(x => x.id === r.taskId);
    if (!t) return Board.toast('That task no longer exists.');
    Core.applyDeadlineReview(r, t, { now: Date.now() });
    persist(); Board.refresh(); renderAll(); Board.toast(`Deadline set to ${r.proposedDue}.`);
  }
  function applyStatusReview(id) {
    const r = findReview(id); if (!r) return;
    const t = Board.getTasks().find(x => x.id === r.taskId);
    if (!t) return Board.toast('That task no longer exists.');
    Core.applyStatusReview(r, t, { now: Date.now() });
    persist(); Board.refresh(); renderAll(); Board.toast(`"${t.title}" is now ${t.status === 'completed' ? 'completed' : t.status === 'pending' ? 'pending' : 'in progress'}.`);
  }

  // ---------- corrections ----------
  function teachDialog({ title, intro, text, phraseLabel, save }) {
    const dlg = h('dialog', { class: 'teach' });
    const phrase = h('input', { placeholder: 'e.g. a word or short phrase (optional)' });
    const exact = h('input', { type: 'radio', name: 'scope', value: 'exact' });
    const similar = h('input', { type: 'radio', name: 'scope', value: 'similar', checked: true });
    dlg.append(h('form', { method: 'dialog' },
      h('h2', { text: title }), h('p', { text: intro }), h('blockquote', { class: 'quote', text: text }),
      h('label', { class: 'check' }, similar, 'This message and similar messages'),
      h('label', { class: 'check' }, exact, 'Only this exact message'),
      h('label', { class: 'f', text: phraseLabel }), phrase,
      h('div', { class: 'row' }, h('button', { class: 'btn go', value: 'ok', text: 'Teach Whiskers' }), h('button', { class: 'btn ghost', value: 'cancel', text: 'Cancel' }))));
    dlg.addEventListener('close', () => { if (dlg.returnValue === 'ok') save({ scope: exact.checked ? 'exact' : 'similar', phrase: phrase.value.trim() }); dlg.remove(); });
    document.body.append(dlg); dlg.showModal();
  }
  function notATask(entry) {
    teachDialog({ title: 'This is not a task', intro: 'Whiskers will take it off the board and ignore it from now on.', text: entry.text, phraseLabel: 'Always ignore messages that contain:',
      save: ({ scope, phrase }) => { Core.rejectTask(S, Board.getTasks(), entry.taskId, { scope, phrase, now: Date.now() }); persist(); Board.refresh(); renderAll(); Board.toast('Removed. You can undo this in the list below.'); } });
  }
  function isATask(entry) {
    teachDialog({ title: 'This is a task', intro: 'Whiskers will make a task from it and look for similar messages in the future.', text: entry.text, phraseLabel: 'Always make a task when a message contains:',
      save: ({ scope, phrase }) => {
        const review = { id: `r-${entry.id}-m`, status: 'open', reason: 'You turned this message into a task', messages: [{ id: entry.msgId || entry.id, text: entry.text, at: entry.at }], suggestion: Core.suggestFromText(entry.text, entry.at, OWNER), similarTo: null };
        const t = Core.taskFromReview(review, { tasks: Board.getTasks(), now: Date.now() });
        Core.teach(S, { label: 'task', text: entry.text, scope, phrase, now: Date.now() });
        entry.outcome = 'task'; entry.taskId = t.id; entry.title = t.title; entry.reason = 'Made a task by you';
        persist(); Board.refresh(); renderAll(); Board.toast('Task created. Whiskers will look for similar messages. Use Open task to edit it.');
      } });
  }
  function notADuplicate(entry) {
    const t = Core.splitDuplicate(S, Board.getTasks(), entry, { now: Date.now() });
    if (!t) return Board.toast('The original task is gone.');
    persist(); Board.refresh(); renderAll(); Board.toast('Now a separate task. Whiskers will not merge these two again.');
  }
  function undoStatus(entry) {
    const t = Core.undoStatus(S, Board.getTasks(), entry, { now: Date.now() });
    if (!t) return Board.toast('Nothing to undo.');
    persist(); Board.refresh(); renderAll(); Board.toast(`Back to ${t.status === 'pending' ? 'pending' : 'in progress'}.`);
  }
  function restore(entry) {
    const t = Core.restoreRemoved(S, Board.getTasks(), entry.removedId);
    if (!t) return Board.toast('Nothing to restore.');
    persist(); Board.refresh(); renderAll(); Board.toast('Task restored and the lesson forgotten.');
  }
  function forgetLesson(id) { Core.forget(S, id); persist(); renderTab(); }
  function forgetAll() { S.learned = { rules: [], examples: [], distinct: [] }; persist(); renderTab(); Board.toast('Whiskers forgot everything you taught it.'); }

  // dry run of a single message, to show how detection works. Changes nothing.
  function tryMessage(text) {
    tryText = text;
    const dec = Core.learnedDecision(text, S.learned);
    const r = Core.classifyMessage({ text }, Date.now(), OWNER, {});
    tryOut = { decision: dec, ...r, lang: Lang.detectLang(text) };
    renderTab();
  }

  // ---------- Whiskers tab ----------
  function showTab() {
    ['viewOffice', 'viewBoard', 'viewMichael'].forEach(id => { if ($(id)) $(id).hidden = true; });
    $('viewWhiskers').hidden = false; $('addBtn').style.display = 'none';
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tabWhiskers'));
    Board.closeDrawer(); renderTab();
  }

  const OUT = { own: ["Nienke's own to-do", 'chat'], discussion: ['General discussion', 'chat'], task: ['Task created', 'ok'], duplicate: ['Duplicate, merged', 'dup'], chat: ['Ordinary chat', 'chat'], review: ['Needs review', 'rev'], followup: ['Follow-up', 'dup'], status: ['Status updated', 'ok'] };
  function entryPill(e) {
    if (e.outcome === 'review') {
      const r = findReview(e.reviewId); const st = r ? r.status : 'open';
      return st === 'converted' ? ['Resolved by you', 'ok'] : st === 'merged' ? ['Added to existing task', 'dup'] : st === 'dismissed' ? ['Dismissed', 'chat'] : ['Needs review', 'rev'];
    }
    if (e.outcome === 'task' && e.taskId) {
      const tk = Board.getTasks().find(x => x.id === e.taskId);
      if (tk && tk.forWho === 'other') return [`Task for ${tk.forName || 'a co-worker'}`, 'dup'];
      if (tk && tk.forWho === 'both') return ['Task for you and a co-worker', 'ok'];
      if (tk && tk.forWho === 'shared') return ['Shared task, please check', 'ok'];
    }
    return OUT[e.outcome] || ['', 'chat'];
  }
  function entryItem(e, withActions) {
    const [label, cls] = entryPill(e);
    const lang = Lang.detectLang(e.text);
    const rv = e.outcome === 'review' ? findReview(e.reviewId) : null;
    return h('li', { class: 'wl' },
      h('div', { class: 'wl-top' }, h('span', { class: 'wpill ' + cls, text: label }), h('span', { class: 'wmeta' }, h('span', { class: 'lang', text: lang.toUpperCase() }), ' ', when(e.at))),
      h('blockquote', { class: 'quote', text: e.text }),
      h('div', { class: 'wl-why', text: (e.title ? `${e.title}. ` : '') + e.reason }),
      withActions ? h('div', { class: 'row', style: { marginBottom: '0' } },
        e.taskId && e.outcome !== 'chat' ? h('button', { class: 'btn small ghost', onclick: () => Board.go(e.taskId), text: 'Open task' }) : null,
        e.outcome === 'task' ? h('button', { class: 'btn small ghost', onclick: () => notATask(e), text: 'Not a task…' }) : null,
        e.outcome === 'duplicate' && e.taskId ? h('button', { class: 'btn small ghost', onclick: () => notADuplicate(e), text: 'Not a duplicate' }) : null,
        e.outcome === 'status' ? h('button', { class: 'btn small ghost', onclick: () => undoStatus(e), text: 'Undo status' }) : null,
        e.outcome === 'chat' && e.removedId ? h('button', { class: 'btn small ghost', onclick: () => restore(e), text: 'Undo, it was a task' }) : null,
        (e.outcome === 'chat' || e.outcome === 'own' || e.outcome === 'discussion') && !e.removedId ? h('button', { class: 'btn small ghost', onclick: () => isATask(e), text: e.outcome === 'chat' ? 'It is a task…' : 'It is a task for me…' }) : null,
        rv && rv.status === 'open' ? h('button', { class: 'btn small ghost', onclick: () => Board.go(''), text: 'Go to Needs review' }) : null) : null);
  }

  const tile = (n, l) => h('div', { class: 'stat' }, h('b', { text: String(n) }), h('span', { text: l }));

  function renderPreview() {
    if (!pending) return null;
    const m = pending.meta, r = pending.result, p = pending.parsed;
    if (pending.error) return h('div', { id: 'preview', class: 'w-card preview bad' }, h('h3', { text: 'Could not read the file' }), h('p', { text: pending.error }), h('button', { class: 'btn ghost small', onclick: cancelPreview, text: 'Close' }));
    const head = h('div', { class: 'wl-top' }, h('h3', { style: { margin: '0' }, text: 'Preview, nothing is imported yet' }), h('small', { text: m.name }));
    const order = (p.dateOrder === 'ambiguous' || pending.dateOrder || (r && r.code === 'dates')) ? h('div', { class: 'row', style: { alignItems: 'center' } },
      h('b', { text: 'Dates are written as:' }),
      ...['dmy', 'mdy'].map(v => h('label', { class: 'check', style: { margin: '0' } }, h('input', { type: 'radio', name: 'dord', value: v, checked: p.usedOrder === v, onchange: () => { pending.dateOrder = v; recompute(); } }), v === 'dmy' ? 'Day first (31/12)' : 'Month first (12/31)'))) : null;
    if (!r.ok) {
      const pick = r.participants && r.participants.length && r.code === 'choose'
        ? h('div', { class: 'row', style: { alignItems: 'center' } }, h('b', { text: 'Nienke is:' }),
          h('select', { id: 'pickNienke', onchange: e => { pending.nienkeName = e.target.value; recompute(); } }, h('option', { value: '', text: 'Choose…' }), r.participants.map(n => h('option', { value: n, text: n })))) : null;
      return h('div', { id: 'preview', class: 'w-card preview ' + (r.code === 'choose' ? '' : 'bad') }, head, h('p', { class: r.code === 'group' ? 'refuse' : '', text: r.error }), order, pick,
        r.code === 'group' ? h('p', { class: 'meta', text: 'Nothing was read, stored or imported from this file.' }) : null,
        h('button', { class: 'btn ghost small', onclick: cancelPreview, text: 'Close' }));
    }
    const d = pending.dry, c = d.counts;
    const total = pending.messages.length, fresh = total - c.alreadySeen, ignored = r.messages.length - total;
    return h('div', { id: 'preview', class: 'w-card preview' }, head,
      h('p', { class: 'meta' }, `${r.format === 'ios' ? 'iPhone' : 'Android'} export, ${plural(r.messages.length, 'message')} in the file, from ${when(r.first)} to ${when(r.last)}${m.note ? '. ' + m.note : ''}`),
      h('div', { class: 'row', style: { alignItems: 'center' } }, h('b', { text: 'Nienke is:' }),
        h('select', { id: 'pickNienke', onchange: e => { pending.nienkeName = e.target.value; recompute(); } }, r.participants.map(n => h('option', { value: n, selected: n === r.nienke, text: n }))),
        h('span', { class: 'meta', text: `You are ${r.me || 'the other person'}. ${r.counts.nienke} from Nienke, ${r.counts.me} from you${r.counts.attachments ? `, ${plural(r.counts.attachments, 'attachment')} (never read)` : ''}.` })),
      h('div', { class: 'row', style: { alignItems: 'center' } }, h('b', { text: 'Import:' }),
        h('select', { id: 'windowSel', onchange: e => { pending.windowDays = +e.target.value; pending.windowTouched = true; recompute(); } }, [[30, 'the last 30 days of the export'], [90, 'the last 90 days'], [180, 'the last 180 days'], [0, 'everything']].map(([v, l]) => h('option', { value: String(v), selected: v === pending.windowDays, text: l }))),
        ignored ? h('span', { class: 'meta', text: `${plural(ignored, 'older message')} ignored: not read, not stored.` }) : null),
      order, ...r.warnings.map(w => h('p', { class: 'warn', text: w })),
      h('div', { class: 'stats' }, tile(c.alreadySeen, 'already imported'), tile(fresh, 'new messages'), tile(c.tasks, 'new tasks'), tile(c.statusUpdates, 'status updates'), tile(c.own + c.discussion, 'skipped: her own / general talk'), tile(c.reviews, 'to review')),
      fresh === 0 ? h('p', { class: 'meta', text: 'Everything in this file was imported before. Nothing would change.' }) : h('p', { class: 'meta', text: 'This is what would happen. Whiskers only reads. Your messages are used to see what is done or in progress, never to make tasks.' }),
      d.entries.length ? h('ul', { class: 'wlog small', style: { maxHeight: '260px' } }, d.entries.slice(0, 25).map(e => entryItem(e, false))) : null,
      h('div', { class: 'row', style: { marginTop: '10px' } },
        h('button', { id: 'doImport', class: 'btn go', disabled: fresh === 0 || checking, onclick: confirmImport, text: fresh ? `Import ${plural(fresh, 'new message')}` : 'Nothing to import' }),
        h('button', { class: 'btn ghost', onclick: cancelPreview, text: 'Cancel' })));
  }

  function renderSummary() {
    const sum = Core.buildSummary(Board.getTasks(), S, Date.now());
    const c = sum.counts, g = sum.groups;
    const sec = (title, arr, cls) => (arr.length ? h('div', { class: 'sum-sec ' + (cls || '') }, h('b', { text: `${title} (${arr.length})` }), arr.map(t => h('button', { class: 'sum-item', onclick: () => Board.go(t.id) }, t.title, h('small', { text: (t.due ? 'due ' + new Date(t.due + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'no date') + (t.priority === 'High' ? ' · High' : '') + (t.status === 'in_progress' ? ' · in progress' : '') })))) : null);
    const hist = Object.keys(S.summaries).sort().reverse().slice(0, 5);
    return h('div', { class: 'w-card', id: 'summary' },
      h('h3', { text: 'Daily summary of tasks from Nienke' }),
      h('div', { class: 'stats' }, tile(c.open, 'open for you'), tile(c.inProgress, 'in progress'), tile(c.overdue, 'overdue'), tile(c.dueToday, 'due today'), tile(c.needsFollowUp, 'need follow-up'), tile(c.forOthers, 'for co-workers'), tile(c.review, 'to review')),
      c.open === 0 ? h('p', { class: 'meta', text: 'No open tasks from Nienke. Import a chat export to get started.' }) : null,
      sec('Overdue', g.overdue, 'over'), sec('Due today', g.dueToday), sec('Due tomorrow', g.dueTomorrow), sec('Later this week', g.thisWeek), sec('Later', g.later), sec('No deadline', g.noDeadline), sec('For ' + (coworkers().join(' / ') || 'co-workers'), sum.forOthers),
      sum.completedRecently.length ? h('p', { class: 'meta', text: `Completed in the last 24 hours: ${sum.completedRecently.map(t => t.title).join(', ')}` }) : null,
      h('div', { class: 'row', style: { marginTop: '8px' } },
        h('button', { class: 'btn small', onclick: async () => { try { await navigator.clipboard.writeText(sum.text); Board.toast('Summary copied. Nothing was sent anywhere.'); } catch { Board.toast('Could not copy. Select the text instead.'); } }, text: 'Copy as text' }),
        h('button', { class: 'btn small ghost', onclick: () => Board.go(''), text: 'Open Task board' })),
      hist.length ? h('p', { class: 'meta', text: 'Earlier: ' + hist.map(k => `${new Date(k + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}: ${S.summaries[k].open} open, ${S.summaries[k].overdue} overdue`).join(' | ') }) : null);
  }

  function renderLearned() {
    const L = S.learned;
    const lessons = [
      ...L.rules.map(r => ({ id: r.id, text: `${r.type === 'task' ? 'Make a task' : 'Ignore'} when a message contains "${r.phrase}"` })),
      ...L.examples.map(e => ({ id: e.id, text: `${e.label === 'task' ? 'Task' : 'Not a task'}${e.exact ? ' (exact)' : ' (similar)'}: “${e.text.length > 60 ? e.text.slice(0, 58) + '…' : e.text}”` })),
      ...L.distinct.map(d => ({ id: d.id, text: 'Keep separate: two requests you said are not duplicates' })),
    ];
    return h('div', { class: 'w-card', id: 'learned' }, h('h3', { text: 'What Whiskers learned from you' }),
      lessons.length ? h('ul', { class: 'plain lessons' }, lessons.map(l => h('li', {}, h('span', { text: l.text }), h('button', { class: 'btn small ghost', onclick: () => forgetLesson(l.id), text: 'Forget' }))))
        : h('p', { class: 'meta', text: 'Nothing yet. Use "Not a task" or "It is a task" in the list on the left, and Whiskers remembers.' }),
      lessons.length ? twoStep('forgetall', 'Forget everything', 'Click again to forget all', forgetAll) : null,
      h('h3', { style: { marginTop: '14px' }, text: 'Try a message' }),
      h('p', { class: 'meta', text: 'See how Whiskers reads a message, in English or Dutch. Nothing is saved.' }),
      h('div', { class: 'row' }, h('input', { id: 'tryInput', value: tryText, placeholder: 'Type a message from Nienke', onkeydown: e => { if (e.key === 'Enter') tryMessage(e.target.value); } }), h('button', { id: 'tryBtn', class: 'btn small', onclick: () => tryMessage($('tryInput').value), text: 'Test' })),
      tryOut ? renderTry() : null);
  }
  function renderTry() {
    const o = tryOut;
    if (o.decision) return h('div', { id: 'tryOut', class: 'tryout' }, h('b', { text: o.decision.action === 'task' ? 'Would become a task' : 'Would be ignored' }), h('div', { class: 'wl-why', text: 'Because of ' + o.decision.why }));
    if (!o.items.length) return h('div', { id: 'tryOut', class: 'tryout' }, h('b', { text: 'Ordinary chat, no task' }), h('div', { class: 'wl-why', text: `${o.chatReason} (${o.lang.toUpperCase()})` }));
    return h('div', { id: 'tryOut', class: 'tryout' }, o.items.map(i => h('div', { class: 'try-item' },
      h('b', { text: i.kind === 'task' ? `Task: ${i.title}` : i.kind === 'followup' ? `Follow-up${i.obj ? ' on ' + i.obj : ''}` : `Needs review: ${i.suggestion ? i.suggestion.title : i.sentence}` }),
      h('div', { class: 'wl-why', text: [i.kind === 'task' ? `${i.confidence} confidence` : '', i.due ? `due ${i.due}` : (i.deadlineText ? `timing "${i.deadlineText}", no exact date` : 'no deadline'), (i.priority || (i.suggestion && i.suggestion.priority)) ? `${i.priority || i.suggestion.priority} priority` : '', i.category || '', i.lang === 'nl' ? 'Dutch' : 'English'].filter(Boolean).join(' · ') }),
      h('div', { class: 'wl-why', text: i.reasons.join('. ') }))));
  }

  function renderImportCard() {
    const demo = S.settings.demoMode, li = S.lastImport;
    return h('div', { class: 'w-card', id: 'importCard' },
      h('h3', { text: 'Import a chat export' }),
      h('ol', { class: 'plain steps' }, h('li', { text: 'In WhatsApp, open your chat with Nienke, choose Export chat, then Without media.' }), h('li', { text: 'Save the file, then choose it here. You see a preview before anything changes.' }), h('li', { text: 'Export again later and import the new file. Messages already imported are skipped.' })),
      demo ? h('div', { class: 'modebox' }, h('b', { text: 'Demo mode: sample exports, made up.' }),
        h('div', { class: 'row', style: { marginTop: '8px' } }, Object.entries(DEMO_FILES).map(([k, f]) => h('button', { class: 'btn small' + (k === 'v1' ? ' go' : ' ghost'), title: f.hint, onclick: () => demoFile(k), text: f.label }))),
        h('div', { class: 'row', style: { marginBottom: '0' } }, h('button', { class: 'btn small ghost', disabled: true, title: 'Switch to your real export first', text: 'Choose export file…' }),
          twoStep('real', 'Switch to my real export…', 'Click again: clears the demo tasks', () => startOver(false))))
        : h('div', { class: 'modebox real' }, h('b', { text: 'Your real export. Everything stays on this computer.' }),
          h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { id: 'chooseFile', class: 'btn go', onclick: chooseFile, text: 'Choose export file…' }), h('button', { class: 'btn small ghost', disabled: !lastFile, title: lastFile, onclick: reimportLast, text: lastFile ? `Import ${lastFile} again` : 'Import last file again' }))),
      demo && li ? h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { id: 'again', class: 'btn small ghost', onclick: reimportLast, text: 'Import the same file again (should add nothing)' })) : null,
      li ? h('p', { class: 'meta', text: `Last import: ${li.name}, ${ago(li.at)}. ${plural(li.total - li.counts.alreadySeen, 'new message')}, ${li.counts.alreadySeen} already imported.` }) : h('p', { class: 'meta', text: 'No import yet.' }));
  }

  function renderTab() {
    const root = $('viewWhiskers'); if (!root || !S) return;
    const a = agent();
    const keep = $('tryInput') ? $('tryInput').value : tryText; tryText = keep;
    root.replaceChildren(...[
      h('div', { class: 'w-hero' },
        h('img', { class: 'av big', src: a ? Board.avatar(a).src : '', alt: 'Whiskers' }),
        h('div', {}, h('h2', { text: 'Whiskers, WhatsApp Task Monitor' }),
          h('div', { class: 'pills' }, h('span', { class: 'pill', style: { background: S.settings.demoMode ? '#ffd166' : '#b7e4c7' }, text: S.settings.demoMode ? 'Demo mode' : 'Real export' }), h('span', { class: 'pill', style: { background: '#fff' }, text: 'Not connected to WhatsApp' }), h('span', { class: 'pill', style: { background: '#b7e4c7' }, text: 'Read only, never replies' }))),
        checking ? h('span', { class: 'pill', style: { background: '#8ecae6', marginLeft: 'auto' }, text: 'Reading…' }) : null),
      h('div', { class: 'w-grid' }, renderImportCard(),
        h('div', { class: 'w-card' }, h('h3', { text: 'What Whiskers is allowed to see' }),
          h('ul', { class: 'plain' },
            h('li', { text: 'Only the exported one-to-one chat with Nienke, a file you choose' }),
            h('li', { text: 'Optional: one folder you choose, watched read-only. Other chats are ignored, and you confirm anything that cannot be verified' }),
            h('li', { text: 'Group chats are refused. Nothing from them is read or kept' }),
            h('li', { text: 'Nienke’s messages can become tasks. Your own messages are only used to see what is done or in progress' }),
            h('li', { text: 'No connection to WhatsApp. It cannot reply or send anything' }),
            h('li', { text: 'Unclear messages wait in Needs review until you decide' }),
            h('li', { text: 'Stored only on this computer. Delete it any time with Start over below' })),
          h('h3', { style: { marginTop: '12px' }, text: 'Older tasks' }),
          h('p', { class: 'meta', text: 'Flag open tasks as "Needs follow-up" when there has been no news about them for:' }),
          h('div', { class: 'row', style: { alignItems: 'center' } },
            h('select', { id: 'fuSel', onchange: e => setFollowUp(e.target.value) },
              [[0, 'Never (off)'], [3, '3 days'], [7, '7 days'], [14, '14 days'], [30, '30 days'], [60, '60 days'], [90, '90 days']].map(([v, l]) => h('option', { value: String(v), selected: S.settings.followUp.enabled ? v === S.settings.followUp.days : v === 0, text: l }))),
            h('button', { id: 'fuReview', class: 'btn small ghost', onclick: () => Board.showFilter('followup'), text: `Review ${Board.getTasks().filter(t => t.needsFollowUp && !t.archived).length} flagged` })),
          h('p', { class: 'meta', text: 'Only a flag. Nothing is completed or archived automatically. You decide: keep waiting, mark completed, or archive.' }),
          h('h3', { style: { marginTop: '12px' }, text: 'Co-workers' }),
          h('p', { class: 'meta', text: 'Whiskers uses these names to tell your tasks from theirs. Applies to the next import.' }),
          h('div', { class: 'chips' }, S.settings.coworkers.map(n => h('span', { class: 'chip on cw' }, n, h('button', { class: 'x small', 'aria-label': 'Remove ' + n, onclick: () => removeCoworker(n), text: 'x' })))),
          h('div', { class: 'row', style: { marginTop: '6px' } }, h('input', { id: 'cwInput', placeholder: 'Add a co-worker name', onkeydown: e => { if (e.key === 'Enter') addCoworker(e.target.value); } }), h('button', { id: 'cwAdd', class: 'btn small', onclick: () => addCoworker($('cwInput').value), text: 'Add' })))),
      renderWatchCard(),
      renderPreview(),
      renderSummary(),
      h('div', { class: 'w-grid' },
        h('div', { class: 'w-card' },
          h('h3', { text: 'What Whiskers saw (newest first)' }),
          S.log.length ? h('ul', { class: 'wlog' }, S.log.slice(0, 40).map(e => entryItem(e, true))) : h('div', { class: 'empty-col', text: 'Nothing yet. Import a chat export.' })),
        renderLearned()),
      h('div', { class: 'row', style: { marginTop: '12px' } },
        twoStep('startover', S.settings.demoMode ? 'Replay demo' : 'Start over', 'Click again: removes Whiskers tasks', () => startOver(true)),
        h('span', { class: 'meta', text: 'Removes the tasks Whiskers made, everything it remembers, and goes back to demo mode.' }))].filter(Boolean)); // no preview open: nothing, not the word "null"
    if (document.activeElement === document.body && keep && $('tryInput') && tryOut) { /* keep typed text only */ }
  }

  function renderAll() {
    renderBell(); renderTab();
    const rc = openReviews().length;
    const t = $('tabBoard'); if (t) t.textContent = rc ? `Task board (${rc})` : 'Task board';
    const w = $('wSummary'); if (w) w.textContent = summary();
    if (typeof Board !== 'undefined' && Board.render) Board.render();
  }
  const followUpDays = () => (S ? S.settings.followUp.days : 14);
  const coworkers = () => (S ? S.settings.coworkers.slice() : ['John']);
  function addCoworker(name) { name = (name || '').trim(); if (!name || S.settings.coworkers.some(n => n.toLowerCase() === name.toLowerCase())) return; S.settings.coworkers.push(name); persist(); renderAll(); Board.toast(`${name} added. It applies to the next import.`); }
  function removeCoworker(name) { S.settings.coworkers = S.settings.coworkers.filter(n => n !== name); persist(); renderAll(); }
  const summary = () => `${plural(openReviews().length, 'item')} waiting in Needs review. ${plural(unread(), 'unread alert')}.`;

  return { refreshBell: () => { if (S) renderBell(); }, applyDeadlineReview, followUpDays, coworkers, addCoworker, removeCoworker, init, openReviews, createFromReview, mergeReview, dismissReview, applyStatusReview, resetState, showTab, summary, unread: () => (S ? unread() : 0), check: () => showTab() };
})();
