const test = require('node:test');
const assert = require('node:assert/strict');
const { C, NOW, msg, fresh, run, makeDemoTasks } = require('./helpers.js');

const created = (ctx) => ctx.tasks.filter(t => t.source === C.SOURCE_LABEL);

test('correction: "not a task" removes it, remembers it, and the same message stays ignored after a re-import', () => {
  const ctx = fresh();
  run([msg('Check that the website looks fine', { id: 'a' })], ctx);
  assert.equal(created(ctx).length, 1);
  const task = created(ctx)[0];
  C.rejectTask(ctx.state, ctx.tasks, task.id, { scope: 'similar', now: NOW });
  assert.equal(ctx.tasks.length, 0);
  assert.equal(ctx.state.log.find(e => e.msgId === 'a').outcome, 'chat');
  const ctx2 = { ...fresh(), state: Object.assign(C.emptyState(), { learned: ctx.state.learned }) };   // fresh memory, kept lessons
  const r = run([msg('Check that the website looks fine', { id: 'other-id' })], ctx2);
  assert.equal(r.ctx.tasks.length, 0, 'ignored on its own because of the earlier correction');
  assert.equal(r.counts.learned, 1); assert.match(r.ctx.state.log[0].reason, /earlier correction/);
});

test('correction: "similar messages" also covers a reworded message; "only this one" does not', () => {
  const similarCtx = fresh(); run([msg('Please check the website for typos', { id: 'a' })], similarCtx);
  C.rejectTask(similarCtx.state, similarCtx.tasks, similarCtx.tasks[0].id, { scope: 'similar', now: NOW });
  assert.equal(C.learnedDecision('Could you check the website for typos and broken links?', similarCtx.state.learned).action, 'chat');
  assert.equal(C.learnedDecision('Please check the invoice for typos', similarCtx.state.learned), null, 'a different request is untouched');
  const exactCtx = fresh(); run([msg('Please check the website for typos', { id: 'a' })], exactCtx);
  C.rejectTask(exactCtx.state, exactCtx.tasks, exactCtx.tasks[0].id, { scope: 'exact', now: NOW });
  assert.equal(C.learnedDecision('Please check the website for typos', exactCtx.state.learned).action, 'chat');
  assert.equal(C.learnedDecision('Could you check the website for typos and broken links?', exactCtx.state.learned), null);
});

test('correction: an "ignore" phrase rule silences every message that contains it', () => {
  const ctx = fresh(); C.teach(ctx.state, { label: 'chat', text: 'Please send me a joke', scope: 'exact', phrase: 'joke', now: NOW });
  const r = run([msg('Can you tell me a joke about Mondays?', { id: 'a' }), msg('Please send the report', { id: 'b' })], ctx);
  assert.equal(r.ctx.tasks.length, 1); assert.equal(r.ctx.tasks[0].title, 'Send the report');
  assert.match(r.ctx.state.log.find(e => e.msgId === 'a').reason, /your rule "joke"/);
});

test('correction: "this is a task" turns chat and unclear messages into tasks, for similar messages and phrases', () => {
  const ctx = fresh();
  C.teach(ctx.state, { label: 'task', text: 'Heads up, the Acme report is late', scope: 'similar', phrase: 'heads up', now: NOW });
  const r = run([msg('Heads up, the Acme report is late', { id: 'a' }), msg('Heads up: Sam is on holiday next week', { id: 'b' }), msg('Lovely weather today', { id: 'c' })], ctx);
  assert.equal(r.ctx.tasks.length, 2); assert.ok(r.ctx.tasks.every(t => t.detection.confidence === 'confirmed'));
  assert.equal(r.counts.chat, 1);
  const un = fresh(); C.teach(un.state, { label: 'task', text: "Let's talk about the Q4 plan tomorrow", scope: 'similar', now: NOW });
  const r2 = run([msg("Let's talk about the Q4 plan tomorrow", { id: 'x' })], un);
  assert.equal(r2.counts.tasks, 1, 'an unclear message you confirmed becomes a task next time instead of waiting in review');
});

test('correction improves accuracy: the same set of messages is classified better after one correction', () => {
  const batch = ['Check that the website looks fine', 'Check the menu on the website', 'Send the invoice to Acme'];
  const ctx = fresh(); const before = run(batch.map((t, i) => msg(t, { id: 'p' + i })), ctx).counts.tasks;
  for (const t of ctx.tasks.filter(t => !/invoice/.test(t.title))) C.rejectTask(ctx.state, ctx.tasks, t.id, { scope: 'similar', now: NOW });
  const ctx2 = { ...fresh(), state: Object.assign(C.emptyState(), { learned: ctx.state.learned }) };
  const after = run(batch.map((t, i) => msg(t, { id: 'q' + i })), ctx2).counts.tasks;
  assert.equal(before, 3); assert.equal(after, 1, 'only the real request is left'); assert.match(ctx2.tasks[0].title, /invoice/i);
});

test('correction: undo restores the task and removes the lesson; forgetting a lesson stops it applying', () => {
  const ctx = fresh(); run([msg('Please check the website for typos', { id: 'a' })], ctx);
  const task = ctx.tasks[0];
  C.rejectTask(ctx.state, ctx.tasks, task.id, { scope: 'similar', phrase: 'typos', now: NOW });
  assert.equal(ctx.state.learned.examples.length, 1); assert.equal(ctx.state.learned.rules.length, 1);
  const back = C.restoreRemoved(ctx.state, ctx.tasks, ctx.state.removed[0].id);
  assert.equal(back.id, task.id); assert.equal(ctx.tasks.length, 1); assert.equal(ctx.state.learned.examples.length, 0); assert.equal(ctx.state.learned.rules.length, 0, 'the phrase rule it taught is forgotten too');
  assert.equal(ctx.state.log.find(e => e.msgId === 'a').outcome, 'task');
  C.teach(ctx.state, { label: 'chat', text: 'x y z', scope: 'similar', phrase: 'typos', now: NOW + 1 });
  const rule = ctx.state.learned.rules[0]; assert.equal(C.learnedDecision('typos everywhere', ctx.state.learned).action, 'chat'); C.forget(ctx.state, rule.id);
  assert.equal(C.learnedDecision('typos everywhere', ctx.state.learned), null);
});

test('a newer correction replaces an older opposite one', () => {
  const s = C.emptyState();
  C.teach(s, { label: 'chat', text: 'Please check the website', scope: 'similar', now: 1 });
  C.teach(s, { label: 'task', text: 'Please check the website', scope: 'similar', now: 2 });
  assert.equal(s.learned.examples.length, 1); assert.equal(C.learnedDecision('Please check the website', s.learned).action, 'task');
});

test('correction: "not a duplicate" gives the repeat its own task and is remembered', () => {
  const ctx = fresh(); const a = msg('Please send the Q3 expense overview', { id: 'a', agoMin: 10 }); const b = msg('Could you send the Q3 expense overview again?', { id: 'b', agoMin: 5 });
  run([a, b], ctx);
  assert.equal(ctx.tasks.length, 1); const entry = ctx.state.log.find(e => e.outcome === 'duplicate');
  const t = C.splitDuplicate(ctx.state, ctx.tasks, entry, { now: NOW });
  assert.equal(ctx.tasks.length, 2); assert.equal(entry.outcome, 'task'); assert.equal(t.sourceMessages[0].id, 'b');
  assert.equal(ctx.tasks.find(x => x.id !== t.id).sourceMessages.some(m => m.id === 'b'), false);
  run([msg('Could you send the Q3 expense overview again?', { id: 'c', agoMin: 1 })], ctx);
  const original = ctx.tasks.find(x => x.id !== t.id);
  assert.equal(original.sourceMessages.some(m => m.id === 'c'), false, 'the pair you separated is not merged again');
  assert.equal(ctx.tasks.find(x => x.id === t.id).sourceMessages.some(m => m.id === 'c'), true, 'it joins the separate task instead');
});

test('correction: undoing a status Whiskers set from the chat', () => {
  const ctx = fresh(); run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 600e3 })], ctx);
  run([{ ...msg('Done!', { id: 'b', at: NOW - 300e3 }), role: 'me' }], ctx);
  assert.equal(ctx.tasks[0].status, 'completed');
  const entry = ctx.state.log.find(e => e.outcome === 'status');
  C.undoStatus(ctx.state, ctx.tasks, entry, { now: NOW });
  assert.equal(ctx.tasks[0].status, 'pending'); assert.ok(ctx.tasks[0].history.some(h => /undid/.test(h.text)));
});

test('daily summary: groups by urgency, counts, plain text, and one alert per day', () => {
  const ctx = fresh(makeDemoTasks(NOW));
  const mk = (title, due, o = {}) => ({ id: title, title, category: 'Admin', description: '', notes: '', assignee: '', status: 'pending', priority: 'Normal', due, external: false, source: C.SOURCE_LABEL, sourceMessages: [{ id: title, text: title, at: NOW - 1e6 }], history: [{ t: NOW - 3600e3, text: 'Detected' }], ...o });
  ctx.tasks.push(mk('Overdue one', '2026-11-27', { priority: 'High' }), mk('Today one', '2026-11-30'), mk('Tomorrow one', '2026-12-01'), mk('Friday one', '2026-12-04'), mk('Far one', '2027-02-01'), mk('No date', ''), mk('Busy one', '2026-12-02', { status: 'in_progress' }),
    mk('Finished one', '', { status: 'completed', history: [{ t: NOW - 7200e3, text: 'Detected' }, { t: NOW - 3600e3, text: 'Marked completed' }] }));
  const s = C.buildSummary(ctx.tasks, ctx.state, NOW);
  assert.deepEqual([s.counts.open, s.counts.overdue, s.counts.dueToday, s.counts.dueTomorrow, s.counts.inProgress, s.counts.noDeadline, s.counts.completedRecently], [7, 1, 1, 1, 1, 1, 1]);
  assert.equal(s.groups.overdue[0].title, 'Overdue one'); assert.equal(s.groups.later[0].title, 'Far one');
  assert.match(s.text, /OVERDUE \(1\)\n- Overdue one \(due Fri 27 Nov\), High priority/); assert.match(s.text, /Completed in the last 24 hours \(1\)/);
  assert.ok(!s.text.includes('Payment reminder'), 'tasks from other agents are not part of the summary');
  const first = C.dailyCheck(ctx.state, ctx.tasks, NOW);
  assert.ok(first); assert.equal(ctx.state.notifications[0].kind, 'summary');
  assert.equal(C.dailyCheck(ctx.state, ctx.tasks, NOW + 3600e3), null, 'only once per day');
  const next = C.dailyCheck(ctx.state, ctx.tasks, NOW + 24 * 3600e3); assert.ok(next, 'a new day gives a new summary');
  assert.equal(Object.keys(ctx.state.summaries).length, 2);
  for (let d = 2; d < 30; d++) C.dailyCheck(ctx.state, ctx.tasks, NOW + d * 24 * 3600e3);
  assert.ok(Object.keys(ctx.state.summaries).length <= 14, 'history is capped');
});

test('state saved by an older version still loads', () => {
  const s = C.normalizeState({ processed: { a: { at: 1 } }, reviews: [], log: [], notifications: [] });
  assert.ok(s.learned.rules && s.recent && s.removed && s.settings.demoMode === true); assert.equal(Object.keys(s.processed).length, 1);
  assert.ok(C.normalizeState(null).learned);
});
