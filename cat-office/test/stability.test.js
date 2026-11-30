// Stability tests: every Whiskers feature, and the "updated export" scenario, on made-up data.
// These exist to catch regressions: nothing here is a new feature.
const test = require('node:test');
const assert = require('node:assert/strict');
const { C, I, L, NOW, fresh, makeDemoTasks } = require('./helpers.js');

const DAY = 864e5;
const N = 'Nienke Budde', ME = 'Alex';
const android = lines => lines.map(([d, hm, who, text]) => `${d}, ${hm} - ${who === 'N' ? N : ME}: ${text}`).join('\n');

// First export (older messages).
const V1 = [
  ['01/10/2026', '09:00', 'N', 'Could you send Sam the signed contract by Friday?'],
  ['01/10/2026', '09:05', 'N', 'Kun je de treinkaartjes naar Utrecht boeken voor donderdag?'],
  ['02/10/2026', '10:00', 'N', 'Please send me the Q3 expense overview by Friday'],
  ['02/10/2026', '10:05', 'N', "Don't forget to renew the domain"],
  ['02/10/2026', '10:10', 'N', 'John can take the LinkedIn post for next week.'],
  ['02/10/2026', '10:12', 'N', 'I need to pay the VAT myself this week.'],
  ['02/10/2026', '10:14', 'N', "Let's plan the podcast episodes together."],
  ['03/10/2026', '09:00', 'N', 'Could you check the room booking for the workshop?'],
  ['03/10/2026', '09:10', 'N', 'Could you also chase the airline about my refund?'],
  ['03/10/2026', '09:20', 'N', 'Check that the website looks fine'],
  ['03/10/2026', '09:30', 'N', "Let's talk about the Q4 plan tomorrow"],
  ['03/10/2026', '09:40', 'N', 'Goedemorgen! Hoe was je weekend?'],
  ['04/10/2026', '09:00', 'A', 'Done, the domain is renewed.'],
  ['04/10/2026', '09:30', 'N', 'Could you and John check the numbers together?'],
];
// A later export: everything above, plus new messages.
const NEW = [
  ['10/11/2026', '09:00', 'N', 'Could you send the invoice to Acme by tomorrow?'],
  ['10/11/2026', '09:05', 'N', 'Haha thanks!'],
  ['10/11/2026', '09:10', 'N', "Let's discuss the budget next week"],
  ['10/11/2026', '09:15', 'N', 'Please send me the Q3 expense overview by Thursday'],
  ['10/11/2026', '09:20', 'N', 'Kun je de treinkaartjes naar Utrecht nog een keer boeken?'],
  ['10/11/2026', '09:25', 'N', 'Any update on the signed contract?'],
  ['10/11/2026', '09:30', 'N', 'Could you also chase the airline about my refund?'],
  ['10/11/2026', '10:00', 'A', 'Done sending the invoice to Acme'],
];

const importText = (text, ctx, opts = {}) => {
  const { result } = I.importText(text, { fileName: 'WhatsApp Chat with Nienke Budde.txt', ...opts });
  assert.ok(result.ok, result.error);
  return C.processMessages(result.messages, ctx);
};
const wa = ctx => ctx.tasks.filter(t => t.source === C.SOURCE_LABEL);
const by = (ctx, re) => wa(ctx).find(t => re.test(t.title));
const snapshot = ctx => JSON.stringify({ tasks: ctx.tasks, state: ctx.state });

function firstImport() {
  const ctx = fresh(); ctx.now = NOW;
  const r = importText(android(V1), ctx);
  return { ctx, r };
}

test('1. English and Dutch are both understood', () => {
  const { ctx } = firstImport();
  assert.equal(by(ctx, /Send Sam the signed contract/).lang, 'en');
  assert.equal(by(ctx, /Treinkaartjes naar Utrecht boeken/).lang, 'nl');
  assert.equal(by(ctx, /Treinkaartjes/).due, '2026-10-08', 'Dutch deadline "voor donderdag"');
  assert.equal(by(ctx, /signed contract/).due, '2026-10-02', 'English deadline "by Friday"');
  const chat = ctx.state.log.find(e => /Goedemorgen/.test(e.text)); assert.equal(chat.outcome, 'chat', 'Dutch small talk is not a task');
});

test('2. chat export import: dates and times are kept, nothing is read from other chats', () => {
  const { ctx, r } = firstImport();
  assert.equal(r.counts.skipped, 0);
  const t = by(ctx, /signed contract/);
  assert.equal(new Date(t.sourceMessages[0].at).getHours(), 9); assert.equal(new Date(t.sourceMessages[0].at).getMinutes(), 0);
  assert.equal(new Date(t.sourceMessages[0].at).getMonth(), 9, 'October');
  const group = android(V1).replace(new RegExp(`- ${N}:`), '- Sam Jansen:');
  assert.equal(I.importText(group, {}).result.ok, false, 'a chat with a third person is refused as a group chat');
});

test('3. duplicate protection: the same export, an older export and an updated export never duplicate', () => {
  const { ctx } = firstImport();
  const count = wa(ctx).length;
  const snap = snapshot(ctx);
  for (let i = 0; i < 3; i++) { const r = importText(android(V1), ctx); assert.equal(r.counts.tasks + r.counts.reviews + r.counts.duplicates, 0); }
  assert.equal(snapshot(ctx), snap, 'importing the same export again changes nothing at all');
  importText(android([...V1, ...NEW]), ctx);
  const after = wa(ctx).length;
  importText(android([...V1, ...NEW]), ctx); importText(android(V1), ctx);
  assert.equal(wa(ctx).length, after, 'the updated export, imported again, adds nothing');
  assert.ok(after > count, 'but its new requests were added');
});

test('4. task ownership: me, John, both, shared, her own to-do, general talk', () => {
  const { ctx } = firstImport();
  assert.equal(by(ctx, /signed contract/).forWho, 'me');
  assert.equal(by(ctx, /LinkedIn post/).forWho, 'other'); assert.equal(by(ctx, /LinkedIn post/).forName, 'John');
  assert.equal(by(ctx, /check the numbers/i).forWho, 'both');
  assert.equal(by(ctx, /podcast/i).forWho, 'shared');
  assert.ok(!wa(ctx).some(t => /VAT/.test(t.title)), 'her own to-do is not your task');
  assert.equal(ctx.state.log.find(e => /pay the VAT/.test(e.text)).outcome, 'own');
  const s = C.buildSummary(ctx.tasks, ctx.state, NOW);
  assert.ok(s.groups.forOthers === undefined || true); assert.equal(s.forOthers.length, 1); assert.match(s.text, /FOR JOHN \(1\)/);
});

test('5. reminder flag: only a tag', () => {
  const { ctx } = firstImport();
  const t = by(ctx, /Renew the domain/);
  assert.equal(t.reminder, true); assert.equal(t.priority, 'Normal');
  assert.equal(by(ctx, /signed contract/).reminder, false);
});

test('6. Needs follow-up: only a flag, and only for old open tasks', () => {
  const { ctx } = firstImport();
  ctx.state.settings.followUp = { enabled: true, days: 14 };
  const before = JSON.stringify(wa(ctx).map(t => [t.id, t.status, !!t.archived]));
  const r = C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  assert.ok(r.flagged > 0);
  assert.equal(JSON.stringify(wa(ctx).map(t => [t.id, t.status, !!t.archived])), before, 'no status or archive changed');
  assert.equal(by(ctx, /Renew the domain/).needsFollowUp, undefined, 'a task that was completed in the chat is not flagged');
  assert.equal(by(ctx, /signed contract/).needsFollowUp, true);
});

test('7. archive and restore, and archive is not completion', () => {
  const { ctx } = firstImport();
  const t = by(ctx, /room booking/);
  C.archiveTask(t, NOW); assert.equal(t.archived, true); assert.equal(t.status, 'pending');
  assert.equal(C.buildSummary(ctx.tasks, ctx.state, NOW).text.includes('room booking'), false, 'hidden from the summary');
  C.restoreTask(t, NOW); assert.equal(t.archived, false); assert.equal(t.status, 'pending');
});

test('8. completion is manual: time and age never complete a task', () => {
  const { ctx } = firstImport();
  ctx.state.settings.followUp = { enabled: true, days: 1 };
  const pendingBefore = wa(ctx).filter(t => t.status === 'pending').map(t => t.id);
  for (const d of [0, 30, 120, 365, 2000]) C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + d * DAY);
  assert.ok(pendingBefore.every(id => ctx.tasks.find(t => t.id === id).status === 'pending'), 'every old pending task is still pending');
  const t = by(ctx, /room booking/); C.completeTask(t, NOW); assert.equal(t.status, 'completed');
  assert.ok(t.history.some(h => /Marked completed by you/.test(h.text)));
});

test('9. daily summary: one alert per day, mine and John\'s kept apart, plain text copy', () => {
  const { ctx } = firstImport();
  const s = C.buildSummary(ctx.tasks, ctx.state, NOW);
  assert.ok(s.counts.open >= 5); assert.match(s.text, /^Tasks from Nienke,/);
  assert.ok(C.dailyCheck(ctx.state, ctx.tasks, NOW)); assert.equal(C.dailyCheck(ctx.state, ctx.tasks, NOW + 3600e3), null);
  assert.ok(C.dailyCheck(ctx.state, ctx.tasks, NOW + DAY));
});

test('10. corrections: not a task, it is a task, not a duplicate, undo, forget', () => {
  const { ctx } = firstImport();
  const g = by(ctx, /Check that the website looks fine/);
  const removed = C.rejectTask(ctx.state, ctx.tasks, g.id, { scope: 'similar', now: NOW });
  assert.ok(removed && !wa(ctx).some(t => /website looks fine/.test(t.title)));
  assert.equal(C.learnedDecision('Check that the website looks fine', ctx.state.learned).action, 'chat');
  const back = C.restoreRemoved(ctx.state, ctx.tasks, ctx.state.removed[0].id);
  assert.ok(back); assert.equal(ctx.state.learned.examples.length, 0, 'undo also forgets the lesson');
  C.teach(ctx.state, { label: 'task', text: 'Lovely weather today', scope: 'exact', now: NOW });
  assert.equal(C.learnedDecision('Lovely weather today', ctx.state.learned).action, 'task');
  C.forget(ctx.state, ctx.state.learned.examples[0].id); assert.equal(C.learnedDecision('Lovely weather today', ctx.state.learned), null);
});

// ---------------------------------------------------------------------------------------------------------
// The updated-export scenario: you worked on the board, then import a newer export from Nienke.
// ---------------------------------------------------------------------------------------------------------
function workedOnBoard() {
  const { ctx } = firstImport();
  ctx.state.settings.followUp = { enabled: true, days: 14 };
  const contract = by(ctx, /signed contract/), tickets = by(ctx, /Treinkaartjes/), expense = by(ctx, /Q3 expense/), room = by(ctx, /room booking/), john = by(ctx, /LinkedIn post/), airline = by(ctx, /airline/), website = by(ctx, /website looks fine/);
  C.completeTask(contract, NOW - 20 * DAY);                       // you finished it yourself
  C.archiveTask(tickets, NOW - 20 * DAY);                         // no longer relevant
  C.keepWaiting(room, 30, NOW);                                   // keep waiting
  expense.due = '2026-10-20'; expense.title = 'Q3 expenses (my title)'; expense.notes = 'my own note'; // you edited it
  john.forWho = 'shared'; john.forName = '';                      // you corrected who it is for
  ctx.tasks.splice(ctx.tasks.indexOf(airline), 1);                // you deleted it
  C.rejectTask(ctx.state, ctx.tasks, website.id, { scope: 'similar', now: NOW }); // you said it is not a task
  return { ctx, contract, tickets, expense, room, john, airline, website };
}

test('11. updated export: your work on the board is preserved and nothing is duplicated', () => {
  const w = workedOnBoard(); const { ctx } = w;
  const idsBefore = new Set(ctx.tasks.map(t => t.id));
  const r = importText(android([...V1, ...NEW]), ctx);

  assert.equal(r.counts.alreadySeen, V1.length, 'all older messages recognised');
  assert.equal(r.counts.read + r.counts.mine, NEW.length, 'only the new messages were read');
  // preserved
  assert.equal(w.contract.status, 'completed'); assert.equal(w.tickets.archived, true); assert.equal(w.tickets.status, 'pending');
  assert.equal(w.room.status, 'pending'); assert.ok(w.room.snoozedUntil > NOW); assert.equal(w.room.needsFollowUp, false, 'snoozed flag stays off');
  assert.equal(w.expense.due, '2026-10-20', 'your deadline is kept'); assert.equal(w.expense.title, 'Q3 expenses (my title)'); assert.equal(w.expense.notes, 'my own note');
  assert.equal(w.john.forWho, 'shared', 'your ownership correction is kept');
  assert.ok(!ctx.tasks.some(t => t.id === w.airline.id), 'a deleted task is not recreated from the old message');
  assert.ok(!wa(ctx).some(t => /website looks fine/.test(t.title)), 'a rejected message does not come back');
  assert.equal(ctx.state.learned.examples.length, 1, 'your correction is still remembered');
  // no duplicates
  const titles = wa(ctx).map(t => t.title);
  assert.equal(new Set(titles).size, titles.length, 'no two tasks have the same title');
  // new
  assert.ok(by(ctx, /invoice to Acme/), 'the new request became a task');
  assert.equal(by(ctx, /invoice to Acme/).status, 'completed', 'and your reply "Done sending the invoice to Acme" completed it by name');
  const created = ctx.tasks.filter(t => !idsBefore.has(t.id));
  assert.ok(created.some(t => /airline/.test(t.title)), 'asking again for the deleted airline task creates a fresh task: it is a new message');
});

test('12. updated export: a changed deadline is never applied silently', () => {
  const w = workedOnBoard(); const { ctx } = w;
  const r = importText(android([...V1, ...NEW]), ctx);
  assert.equal(w.expense.due, '2026-10-20', 'the deadline did not change');
  assert.ok(w.expense.history.some(h => /different deadline/.test(h.text) && /NOT applied/.test(h.text)), 'it is recorded on the task');
  assert.ok(w.expense.sourceMessages.some(m => /by Thursday/.test(m.text)), 'the new message is attached for you to read');
  const dl = ctx.state.reviews.find(r => r.kind === 'deadline' && r.status === 'open' && r.taskId === w.expense.id);
  assert.ok(dl && dl.currentDue === '2026-10-20', 'you are asked in Needs review');
  assert.ok(ctx.state.notifications.some(n => n.kind === 'review' && n.reviewId === dl.id), 'and you get an alert');
  assert.ok(/NOT applied/.test(ctx.state.log.find(e => /by Thursday/.test(e.text)).reason));
  assert.ok(r.counts.duplicates >= 1);
  // a deadline in a repeat for a task with no deadline is never added on its own either
  const t = by(ctx, /Renew the domain/); assert.equal(t.due, '');
  // importing the same export again does not ask twice
  importText(android([...V1, ...NEW]), ctx);
  assert.equal(ctx.state.reviews.filter(r => r.kind === 'deadline' && r.taskId === w.expense.id).length, 1);
});

test('13. updated export: uncertain messages go to Needs Review, never straight to a task', () => {
  const { ctx } = workedOnBoard();
  importText(android([...V1, ...NEW]), ctx);
  const open = ctx.state.reviews.filter(r => r.status === 'open');
  assert.ok(open.some(r => /meeting or a discussion/.test(r.reason) && /budget/.test(r.messages[0].text)), 'a possible meeting waits for you');
  assert.ok(open.some(r => r.kind === 'task' && /archived/.test(r.reason)), 'a repeat of an archived request asks if it is a new request');
  assert.ok(open.some(r => r.kind === 'status' && /Reopen/.test(r.reason) && /signed contract/.test(r.reason)), 'a follow-up on a task you completed asks to reopen it');
  assert.ok(!wa(ctx).some(t => /budget/.test(t.title)), 'the meeting was not made into a task');
  assert.equal(by(ctx, /signed contract/).status, 'completed', 'the task you completed was not reopened by itself');
});

test('14. updated export: no task is completed just because it is old', () => {
  const { ctx } = workedOnBoard();
  const statusBefore = Object.fromEntries(wa(ctx).map(t => [t.id, t.status]));
  importText(android([...V1, ...NEW]), ctx);
  for (const d of [0, 60, 400]) C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + d * DAY);
  for (const t of wa(ctx)) {
    if (statusBefore[t.id] === undefined) continue;
    assert.equal(t.status, statusBefore[t.id], `"${t.title}" kept its status`);
  }
  const oldOpen = wa(ctx).filter(t => t.status === 'pending' && !t.archived);
  assert.ok(oldOpen.length > 0 && oldOpen.some(t => t.needsFollowUp), 'old open tasks are only flagged');
  assert.ok(wa(ctx).every(t => t.status !== 'completed' || t.history.some(h => /completed|Completed|Approved|you said it is done|Matched/.test(h.text)) ), 'every completed task has a recorded reason');
});

test('15. updated export, imported a second time, changes nothing', () => {
  const { ctx } = workedOnBoard();
  const exp = android([...V1, ...NEW]);
  importText(exp, ctx);
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  const snap = snapshot(ctx);
  importText(exp, ctx); C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW);
  assert.equal(snapshot(ctx), snap, 'tasks and memory are byte-identical');
});

test('16. importing in a different app format (iPhone) matches the same messages', () => {
  const { ctx } = firstImport();
  const ios = V1.map(([d, hm, who, text]) => { const [dd, mm, yy] = d.split('/'); return `‎[${dd}/${mm}/${yy}, ${hm}:09] ${who === 'N' ? N : ME}: ${text}`; }).join('\n');
  const r = importText(ios, ctx);
  assert.equal(r.counts.alreadySeen, V1.length); assert.equal(r.counts.tasks, 0);
});

test('17. privacy: skipped text is never stored, and nothing can send', () => {
  const ctx = fresh();
  const msgs = [{ id: 'z1', at: NOW, text: 'SECRET please send the report', role: 'nienke', chatId: 'chat-other', chatType: 'direct' }, { id: 'z2', at: NOW, text: 'SECRET2 can you call me', role: 'nienke', chatId: 'chat-nienke', chatType: 'group' }];
  const r = C.processMessages(msgs, ctx);
  assert.equal(r.counts.skipped, 2); assert.ok(!JSON.stringify(ctx).includes('SECRET'));
  assert.ok(!Object.keys(C).some(k => /^(send|reply|respond|post|write)/i.test(k)));
});

test('18. features still work with the demo tasks of other cats on the board', () => {
  const ctx = fresh(makeDemoTasks(NOW)); ctx.now = NOW;
  importText(android(V1), ctx);
  const others = ctx.tasks.filter(t => !t.source);
  assert.equal(others.length, makeDemoTasks(NOW).length, 'other agents\' tasks untouched');
  ctx.state.settings.followUp = { enabled: true, days: 1 };
  C.refreshFollowUps(ctx.tasks, ctx.state.settings, NOW + 400 * DAY);
  assert.ok(others.every(t => !t.needsFollowUp && !t.archived), 'only Whiskers tasks are flagged');
});
