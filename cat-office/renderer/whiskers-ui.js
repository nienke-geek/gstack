// Whiskers UI. Demo mode only: messages come from demo-whatsapp.js, nothing is connected.
// Whiskers is read-only by design: there is no code in this app that sends or replies to a message.
const Whiskers = (() => {
  const Core = WhiskersCore;
  const ID = 'whiskers';
  const OWNER = Core.DEFAULT_OWNER;
  const INTERVALS = [[0, 'Off'], [1, 'Every minute (demo)'], [5, 'Every 5 minutes'], [15, 'Every 15 minutes'], [30, 'Every 30 minutes'], [60, 'Every hour']];
  let S, feed, checking = false, nextAt = 0, replayArmed = false, replayTimer;

  const $ = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const persist = () => window.cats.whiskersSave(S);
  const unread = () => S.notifications.filter(n => !n.read).length;
  const openReviews = () => (S ? S.reviews.filter(r => r.status === 'open') : []);
  const setCat = st => { if (typeof state !== 'undefined') state[ID] = st; };
  const agent = () => agents.find(a => a.id === ID);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const ago = ms => {
    const m = Math.round((Date.now() - ms) / 60e3);
    return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : Core.fmtShort(ms);
  };

  async function init() {
    const loaded = await window.cats.whiskersLoad();
    S = Object.assign(Core.emptyState(), loaded || {});
    S.settings = Object.assign({ interval: 0 }, S.settings);
    feed = makeDemoFeed(Date.now());
    if (S.settings.interval) nextAt = Date.now() + S.settings.interval * 60e3;
    $('tabWhiskers').onclick = () => showTab();
    $('bell').onclick = e => { e.stopPropagation(); const p = $('bellPanel'); p.hidden = !p.hidden; renderBell(); };
    document.addEventListener('click', e => { const p = $('bellPanel'); if (!p.hidden && !p.contains(e.target)) p.hidden = true; });
    setInterval(tick, 1000);
    applyAlert();
    renderAll();
  }

  // ---------- checking ----------
  async function check(trigger) {
    if (checking) return;
    checking = true; setCat('working'); renderTab();
    await sleep(trigger === 'manual' ? 800 : 500);
    const hasBatch = S.cursor < feed.length;
    const batch = hasBatch ? feed[S.cursor] : [];
    if (hasBatch) S.cursor++;
    const res = Core.processMessages(batch, { state: S, tasks: Board.getTasks(), now: Date.now(), owner: OWNER });
    S.lastCheck = Date.now();
    S.lastSummary = { ...res.counts, trigger, at: S.lastCheck, feedDone: !hasBatch };
    if (S.settings.interval) nextAt = Date.now() + S.settings.interval * 60e3;
    Board.refresh();
    await persist();
    checking = false;
    applyAlert(); renderAll();
    announce(res.counts, trigger, !hasBatch);
  }

  function announce(c, trigger, feedDone) {
    const parts = [];
    if (c.tasks) parts.push(plural(c.tasks, 'new task'));
    if (c.reviews) parts.push(`${c.reviews} to review`);
    if (c.duplicates) parts.push(`${plural(c.duplicates, 'duplicate')} merged`);
    if (parts.length) Board.toast('Whiskers found ' + parts.join(', ') + '.');
    else if (trigger === 'manual') Board.toast(feedDone ? 'No new messages. The demo feed is finished (use Replay demo).' : `No new tasks. Whiskers read ${plural(c.read, 'message')}: all ordinary chat.`);
  }

  function tick() {
    const el = $('nextCheck');
    if (S.settings.interval && !checking && Date.now() >= nextAt) { check('auto'); return; }
    if (el) el.textContent = checking ? 'Checking now...' : !S.settings.interval ? 'Auto-check is off' : `Next check in ${Math.max(0, Math.ceil((nextAt - Date.now()) / 1000))}s`;
  }

  function applyAlert() { if (!checking) setCat(unread() > 0 ? 'alert' : 'idle'); }

  // ---------- notifications ----------
  function renderBell() {
    const n = unread();
    const badge = $('bellCount'); badge.textContent = String(n); badge.hidden = n === 0;
    const p = $('bellPanel'); p.replaceChildren();
    p.append(h('div', { class: 'bell-head' }, h('b', { text: 'Whiskers alerts' }),
      h('button', { class: 'btn small ghost', disabled: n === 0, onclick: e => { e.stopPropagation(); S.notifications.forEach(x => { x.read = true; }); persist(); applyAlert(); renderAll(); }, text: 'Mark all read' })));
    if (!S.notifications.length) p.append(h('div', { class: 'empty-col', text: 'No alerts yet. Press Check now on the Whiskers tab.' }));
    S.notifications.slice(0, 12).forEach(x => p.append(h('button', { class: 'bell-item' + (x.read ? '' : ' unread'),
      onclick: () => { x.read = true; persist(); $('bellPanel').hidden = true; applyAlert(); renderAll(); Board.go(x.taskId || ''); } },
      h('span', { class: 'tag ' + (x.kind === 'task' ? 'tk' : 'rv'), text: x.kind === 'task' ? 'New task' : 'Needs review' }),
      h('span', { class: 'bell-title', text: x.title }), h('small', { text: ago(x.at) }))));
  }

  // ---------- review actions (Board calls these) ----------
  const findReview = id => S.reviews.find(r => r.id === id);
  function createFromReview(id) {
    const r = findReview(id); if (!r) return;
    const t = Core.taskFromReview(r, { tasks: Board.getTasks(), now: Date.now() });
    persist(); Board.refresh(); Board.go(t.id); renderAll();
    Board.toast('Task created. Edit it if needed.');
  }
  function mergeReview(id) {
    const r = findReview(id); if (!r || !r.similarTo) return;
    const t = Board.getTasks().find(x => x.id === r.similarTo.taskId);
    if (!t) return Board.toast('The task it matched no longer exists. Use Create task instead.');
    Core.mergeReview(r, t, { now: Date.now() });
    persist(); Board.refresh(); renderAll();
    Board.toast(`Added to "${t.title}". No new task created.`);
  }
  function dismissReview(id) {
    const r = findReview(id); if (!r) return;
    Core.dismissReview(r, { now: Date.now() });
    persist(); Board.refresh(); renderAll();
    Board.toast('Dismissed. Whiskers will not raise this message again.');
  }
  function makeTaskFromLog(entryId) {
    const e = S.log.find(x => x.id === entryId); if (!e) return;
    const review = { id: `r-${e.id}-m`, status: 'open', reason: 'You turned this ordinary message into a task', messages: [{ id: e.id, text: e.text, at: e.at }], suggestion: Core.suggestFromText(e.text, e.at, OWNER), similarTo: null };
    const t = Core.taskFromReview(review, { tasks: Board.getTasks(), now: Date.now() });
    e.outcome = 'task'; e.taskId = t.id; e.title = t.title; e.reason = 'Made a task by you';
    persist(); Board.refresh(); Board.go(t.id); renderAll();
  }

  // ---------- state resets ----------
  async function resetState() {
    S = Object.assign(Core.emptyState(), { settings: S.settings });
    feed = makeDemoFeed(Date.now());
    await persist(); applyAlert(); renderAll();
  }
  async function replay() {
    Board.setTasks(Board.getTasks().filter(t => t.source !== Core.SOURCE_LABEL));
    await resetState(); Board.refresh();
    Board.toast('Demo replayed. Press Check now to start again.');
  }

  // ---------- Whiskers tab ----------
  function showTab() {
    ['viewOffice', 'viewBoard'].forEach(id => { $(id).hidden = true; });
    $('viewWhiskers').hidden = false; $('addBtn').style.display = 'none';
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tabWhiskers'));
    Board.closeDrawer();
    renderTab();
  }

  const OUT = {
    task: ['Task created', 'ok'], duplicate: ['Duplicate, merged', 'dup'], chat: ['Ordinary chat', 'chat'], review: ['Needs review', 'rev'],
  };
  function entryPill(e) {
    if (e.outcome === 'review') {
      const r = findReview(e.reviewId);
      const st = r ? r.status : 'open';
      return st === 'converted' ? ['Made a task', 'ok'] : st === 'merged' ? ['Added to existing task', 'dup'] : st === 'dismissed' ? ['Not a task', 'chat'] : ['Needs review', 'rev'];
    }
    return OUT[e.outcome];
  }

  function renderTab() {
    const root = $('viewWhiskers'); if (!root || !S) return;
    const a = agent(), sum = S.lastSummary;
    const stat = (n, l) => h('div', { class: 'stat' }, h('b', { text: String(n) }), h('span', { text: l }));
    root.replaceChildren(
      h('div', { class: 'w-hero' },
        h('img', { class: 'av big', src: a ? Board.avatar(a).src : '', alt: 'Whiskers' }),
        h('div', {}, h('h2', { text: 'Whiskers, WhatsApp Task Monitor' }),
          h('div', { class: 'pills' }, h('span', { class: 'pill', style: { background: '#ffd166' }, text: 'Demo mode' }), h('span', { class: 'pill', style: { background: '#fff' }, text: 'Not connected to WhatsApp' }), h('span', { class: 'pill', style: { background: '#b7e4c7' }, text: 'Read only, never replies' }))),
        h('button', { class: 'btn ghost', disabled: true, title: 'Demo mode only for now. No real account is connected.', text: 'Connect WhatsApp (not yet)' })),
      h('div', { class: 'w-grid' },
        h('div', { class: 'w-card' },
          h('h3', { text: 'What Whiskers is allowed to see' }),
          h('ul', { class: 'plain' },
            h('li', { text: 'Only messages from Nienke Budde in her own one-to-one chat' }),
            h('li', { text: 'Other chats, groups and people are never read; their text is not stored' }),
            h('li', { text: 'Whiskers cannot reply or send anything. You handle every task yourself' }),
            h('li', { text: 'Unclear messages wait in Needs review until you decide' }))),
        h('div', { class: 'w-card' },
          h('h3', { text: 'Check for new messages' }),
          h('div', { class: 'row' },
            h('button', { id: 'checkNow', class: 'btn go', disabled: checking, onclick: () => check('manual'), text: checking ? 'Checking...' : 'Check now' }),
            h('select', { id: 'interval', onchange: e => { S.settings.interval = +e.target.value; nextAt = S.settings.interval ? Date.now() + S.settings.interval * 60e3 : 0; persist(); renderTab(); } },
              INTERVALS.map(([v, l]) => h('option', { value: String(v), selected: v === S.settings.interval, text: l })))),
          h('p', { class: 'meta' }, h('span', { id: 'nextCheck' }), ' (only while Cat Office is open)'),
          h('p', { class: 'meta', text: S.lastCheck ? `Last check: ${ago(S.lastCheck)}${sum && sum.trigger === 'auto' ? ' (scheduled)' : ''}` : 'No check yet. Demo messages arrive in 3 batches.' }),
          sum ? h('div', { class: 'stats' }, stat(sum.read, 'read'), stat(sum.tasks, 'new tasks'), stat(sum.reviews, 'to review'), stat(sum.duplicates, 'duplicates'), stat(sum.chat, 'chat'), stat(sum.skipped, 'skipped')) : null,
          sum && sum.alreadySeen ? h('p', { class: 'meta', text: `${plural(sum.alreadySeen, 'message')} already seen earlier, ignored.` }) : null,
          sum && sum.skipped ? h('p', { class: 'meta', text: `${plural(sum.skipped, 'message')} not from Nienke's own chat were skipped without being read or stored.` }) : null)),
      h('div', { class: 'w-card' },
        h('h3', { text: 'What Whiskers saw (newest first)' }),
        S.log.length ? h('ul', { class: 'wlog' }, S.log.slice(0, 40).map(e => {
          const [label, cls] = entryPill(e);
          return h('li', { class: 'wl' },
            h('div', { class: 'wl-top' }, h('span', { class: 'wpill ' + cls, text: label }), h('small', { text: Core.fmtShort(e.at) })),
            h('blockquote', { class: 'quote', text: e.text }),
            h('div', { class: 'wl-why', text: (e.title ? `${e.title}. ` : '') + e.reason }),
            e.taskId ? h('button', { class: 'btn small ghost', onclick: () => Board.go(e.taskId), text: 'Open task' }) : null,
            e.outcome === 'review' && (findReview(e.reviewId) || {}).status === 'open' ? h('button', { class: 'btn small ghost', onclick: () => Board.go(''), text: 'Go to Needs review' }) : null,
            e.outcome === 'chat' ? h('button', { class: 'btn small ghost', onclick: () => makeTaskFromLog(e.id), text: 'Make it a task' }) : null);
        })) : h('div', { class: 'empty-col', text: 'Nothing yet. Press Check now.' })),
      h('div', { class: 'row', style: { marginTop: '12px' } },
        h('button', { class: 'btn ghost small', onclick: e => {
          const b = e.currentTarget;
          if (!replayArmed) { replayArmed = true; b.textContent = 'Click again to replay'; replayTimer = setTimeout(() => { replayArmed = false; b.textContent = 'Replay demo'; }, 3000); return; }
          clearTimeout(replayTimer); replayArmed = false; replay();
        }, text: 'Replay demo' }),
        h('span', { class: 'meta', text: 'Removes tasks created by Whiskers and starts the demo feed again.' })));
    tick();
  }

  function renderAll() {
    renderBell(); renderTab();
    const rc = openReviews().length;
    const t = $('tabBoard'); if (t) t.textContent = rc ? `Task board (${rc})` : 'Task board';
    const w = $('wSummary'); if (w) w.textContent = `${plural(rc, 'item')} waiting in Needs review. ${plural(unread(), 'unread alert')}.`;
    if (typeof Board !== 'undefined' && Board.render) Board.render();
  }

  const summary = () => `${plural(openReviews().length, 'item')} waiting in Needs review. ${plural(unread(), 'unread alert')}.`;

  return { init, check, summary, openReviews, createFromReview, mergeReview, dismissReview, resetState, showTab, unread: () => (S ? unread() : 0) };
})();
