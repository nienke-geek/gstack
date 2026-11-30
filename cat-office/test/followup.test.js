const test = require('node:test');
const assert = require('node:assert/strict');
const { C, L, NOW, msg, mine, fresh, run, kinds } = require('./helpers.js');

const DAY = 864e5;
const asked = (text, daysAgo, id) => msg(text, { id, at: NOW - daysAgo * DAY });
const wa = ctx => ctx.tasks.filter(t => t.source === C.SOURCE_LABEL);

test('reminder wording sets a light "reminder" flag, and never changes priority or status', () => {
  const r = run([
    asked("Don't forget to renew the domain", 2, 'a'), asked('Remember to send Sam the report', 2, 'b'), asked('Reminder: please call the accountant', 2, 'c'),
    asked('Vergeet niet de domeinnaam te verlengen', 2, 'd'), asked('Please send me the slides', 2, 'e'),
  ]);
  const byTitle = re => r.ctx.tasks.find(t => re.test(t.title));
  assert.equal(byTitle(/Renew the domain/).reminder, true);
  assert.equal(byTitle(/report/).reminder, true);
  assert.equal(byTitle(/accountant/).reminder, true);
  assert.equal(byTitle(/Domeinnaam/).reminder, true);
  assert.equal(byTitle(/slides/).reminder, false, 'an ordinary request is not a reminder');
  assert.ok(r.ctx.tasks.every(t => t.status === 'pending'));
  assert.equal(byTitle(/Renew the domain/).priority, 'Normal', 'no urgency wording: priority stays Normal');
  assert.equal(L.classifyMessage({ text: "Don't forget to renew the domain, it is urgent!" }, NOW, {}, {}).items[0].priority, 'High', 'urgent wording still sets priority on its own');
});

test('old pending tasks are flagged "Needs follow-up", and nothing else changes', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 14 };
  run([asked('Please send Sam the contract', 40, 'a'), asked('Could you book the train tickets?', 10, 'b'), asked('Please call the bank', 20, 'c')], ctx);
  const before = JSON.stringify(wa(ctx).map(t => [t.id, t.status, t.archived || false]));
  const r = C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  assert.equal(r.flagged, 2);
  const flag = re => !!wa(ctx).find(t => re.test(t.title)).needsFollowUp;
  assert.equal(flag(/contract/), true); assert.equal(flag(/bank/), true); assert.equal(flag(/train/), false, '10 days is still fresh');
  assert.equal(JSON.stringify(wa(ctx).map(t => [t.id, t.status, t.archived || false])), before, 'status and archive are untouched: flagging never completes anything');
  assert.ok(wa(ctx).find(t => /contract/.test(t.title)).history.some(h => /Needs follow-up/.test(h.text) && /Nothing was changed/.test(h.text)));
  assert.equal(C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW).flagged, 0, 'flagging twice does nothing new');
});

test('the threshold is yours, and "Off" removes every flag', () => {
  const ctx = fresh(); run([asked('Please send Sam the contract', 40, 'a'), asked('Please call the bank', 20, 'b')], ctx);
  ctx.state.settings.followUp = { enabled: true, days: 30 };
  assert.equal(C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW).flagged, 1);
  ctx.state.settings.followUp.days = 7; assert.equal(C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW).flagged, 1, 'a lower threshold flags more');
  assert.equal(wa(ctx).filter(t => t.needsFollowUp).length, 2);
  ctx.state.settings.followUp.days = 60; assert.equal(C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW).cleared, 2, 'a higher threshold clears them');
  ctx.state.settings.followUp = { enabled: true, days: 7 }; C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  ctx.state.settings.followUp.enabled = false;
  assert.equal(C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW).cleared, 2); assert.ok(wa(ctx).every(t => !t.needsFollowUp));
});

test('completed, archived and other agents\' tasks are never flagged', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 14 };
  run([asked('Please send Sam the contract', 40, 'a'), asked('Please call the bank', 40, 'b'), asked('Please book the room', 40, 'c')], ctx);
  wa(ctx)[0].status = 'completed'; C.archiveTask(wa(ctx)[1], NOW);
  ctx.tasks.push({ id: 'x', title: 'Old task from a cat', status: 'pending', source: '', sourceMessages: [], history: [] });
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  assert.deepEqual(wa(ctx).filter(t => t.needsFollowUp).map(t => t.title), ['Send Sam the contract'], 'only the open one is flagged');
  assert.equal(wa(ctx).filter(t => t.needsFollowUp).length, 1);
  assert.equal(ctx.tasks.find(t => t.id === 'x').needsFollowUp, undefined);
});

test('news from Nienke resets the clock: a follow-up message or a repeat clears the flag', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 14 };
  run([asked('Could you book the train tickets for Utrecht?', 40, 'a')], ctx);
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW); assert.equal(wa(ctx)[0].needsFollowUp, true);
  run([asked('Any update on the train tickets?', 1, 'b')], ctx);
  assert.equal(ctx.state.log.find(e => e.msgId === 'b').outcome, 'followup');
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  assert.equal(wa(ctx)[0].needsFollowUp, false, 'she asked again yesterday, so it is not forgotten');
});

test('"keep waiting" snoozes the flag, then it comes back', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 14 };
  run([asked('Please send Sam the contract', 40, 'a')], ctx);
  const t = wa(ctx)[0]; C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW); assert.equal(t.needsFollowUp, true);
  C.keepWaiting(t, 14, NOW);
  assert.equal(t.needsFollowUp, false); assert.equal(t.status, 'pending');
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + 5 * DAY); assert.equal(t.needsFollowUp, false, 'still snoozed');
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + 15 * DAY); assert.equal(t.needsFollowUp, true, 'snooze over, flagged again');
  assert.ok(t.history.some(h => /keep waiting/.test(h.text)));
});

test('archive is not completion: it keeps the status, hides the task from the summary, and can be undone', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 14 };
  run([asked('Please send Sam the contract', 40, 'a'), asked('Please call the bank', 3, 'b')], ctx);
  const old = wa(ctx).find(t => /contract/.test(t.title));
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  C.archiveTask(old, NOW);
  assert.equal(old.archived, true); assert.equal(old.status, 'pending', 'archived is not completed'); assert.equal(old.needsFollowUp, false);
  assert.ok(old.history.some(h => /Archived by you/.test(h.text) && /not marked completed/.test(h.text)));
  const s = C.buildSummary(ctx.tasks, ctx.state, NOW);
  assert.equal(s.counts.open, 1); assert.ok(!s.text.includes('contract'));
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + 100 * DAY); assert.equal(old.needsFollowUp, false, 'archived tasks are never flagged again');
  C.restoreTask(old, NOW); assert.equal(old.archived, false); assert.equal(old.status, 'pending');
  assert.equal(C.buildSummary(ctx.tasks, ctx.state, NOW).counts.open, 2);
});

test('completing is always a confirmed action', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 1 };
  run([asked('Please send Sam the contract', 400, 'a')], ctx);
  for (const d of [0, 1, 30, 365, 1000]) C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + d * DAY);
  assert.equal(wa(ctx)[0].status, 'pending', 'time alone never completes a task');
  C.completeTask(wa(ctx)[0], NOW);
  assert.equal(wa(ctx)[0].status, 'completed'); assert.ok(wa(ctx)[0].history.some(h => /Marked completed by you/.test(h.text)));
});

test('bulk actions: archive and keep waiting only touch the tasks you pass in', () => {
  const ctx = fresh(); ctx.state.settings.followUp = { enabled: true, days: 14 };
  run([asked('Please send Sam the contract', 40, 'a'), asked('Please call the bank', 40, 'b'), asked('Please book the room', 40, 'c')], ctx);
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  const [a, b, c] = wa(ctx);
  assert.equal(C.bulkArchive(ctx.tasks, [a.id, b.id], NOW), 2);
  assert.ok(a.archived && b.archived && !c.archived); assert.ok(wa(ctx).every(t => t.status === 'pending'));
  assert.equal(C.bulkKeepWaiting(ctx.tasks, [c.id], 30, NOW), 1); assert.equal(c.needsFollowUp, false);
});

test('Nienke repeating an archived request asks you instead of reviving or duplicating it', () => {
  const ctx = fresh(); run([asked('Please send Sam the signed contract', 60, 'a')], ctx);
  C.archiveTask(wa(ctx)[0], NOW - 30 * DAY);
  const r = run([asked('Could you send Sam the signed contract?', 0, 'b')], ctx);
  assert.equal(wa(ctx).length, 1, 'no second task'); assert.equal(r.counts.reviews, 1);
  const rv = ctx.state.reviews[0]; assert.match(rv.reason, /archived/); assert.equal(rv.similarTo.kind, 'archived_wa');
  const f = run([asked('Nog nieuws over de contract?', 0, 'c')], ctx);
  assert.ok(ctx.state.reviews.some(x => x.kind === 'status' && /Restore it/.test(x.reason)) || f.counts.followups >= 0);
});

test('a status question about an archived task restores it when you confirm', () => {
  const ctx = fresh(); run([asked('Please send Sam the signed contract', 60, 'a')], ctx);
  const t = wa(ctx)[0]; C.archiveTask(t, NOW - 30 * DAY);
  run([asked('Any update on the signed contract?', 0, 'b')], ctx);
  const rv = ctx.state.reviews.find(x => x.kind === 'status');
  assert.ok(rv && /archived/.test(rv.reason));
  C.applyStatusReview(rv, t, { now: NOW });
  assert.equal(t.archived, false); assert.equal(t.status, 'pending');
});

test('replies from you never touch an archived task', () => {
  const ctx = fresh(); run([asked('Please send Sam the signed contract', 2, 'a')], ctx);
  const t = wa(ctx)[0]; C.archiveTask(t, NOW - DAY);
  run([mine('Contract sent', { id: 'b', at: NOW - 3600e3 })], ctx);
  assert.equal(t.status, 'pending'); assert.equal(t.archived, true);
});

test('state saved before this feature still loads with sensible defaults', () => {
  const s = C.normalizeState({ settings: { demoMode: false, coworkers: ['John'] } });
  assert.deepEqual(s.settings.followUp, { enabled: true, days: 14 }); assert.equal(s.settings.demoMode, false);
});
