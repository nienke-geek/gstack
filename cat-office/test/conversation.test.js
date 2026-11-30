const test = require('node:test');
const assert = require('node:assert/strict');
const { C, I, NOW, OWNER, msg, mine, fresh, run, makeDemoTasks, makeDemoExports } = require('./helpers.js');

const importAndRun = (text, ctx, opts = {}) => {
  const { result } = I.importText(text, { fileName: 'WhatsApp Chat with Nienke Budde.txt', ...opts });
  assert.ok(result.ok, result.error);
  return { ...C.processMessages(result.messages, ctx), result };
};

test('scope: only the 1:1 chat with Nienke is processed; skipped text is never stored', () => {
  const secret = 'SECRET-DINNER-PLANS';
  const r = run([
    msg(secret + ' please send the report', { chatId: 'chat-mum' }),
    msg('Please send the group report by Friday', { chatId: 'chat-workgroup', chatType: 'group' }),
    msg('Please send the report', { role: 'stranger' }),
    msg('Please send the report', { chatType: 'broadcast' }),
  ]);
  assert.equal(r.counts.skipped, 4); assert.equal(r.counts.read, 0); assert.equal(r.ctx.tasks.length, 0);
  const dump = JSON.stringify(r.ctx);
  assert.ok(!dump.includes('SECRET') && !dump.includes('group report'), 'skipped text must not be stored anywhere');
  assert.equal(Object.keys(r.ctx.state.processed).length, 0);
});

test('your own messages in the chat are used for context and status only, never as new tasks', () => {
  const r = run([mine('Please send the report to Sam by Friday'), mine('Can you book the train tickets?'), mine('Kun je de agenda klaarzetten?')]);
  assert.equal(r.ctx.tasks.length, 0); assert.equal(r.ctx.state.reviews.length, 0);
  assert.equal(r.counts.mine, 3); assert.equal(r.counts.tasks, 0);
});

test('dates come from the message, not from today', () => {
  const sent = new Date('2026-03-02T09:00:00').getTime(); // a Monday, months ago
  const r = run([msg('Kun je de kaartjes boeken voor vrijdag?', { at: sent })]);
  assert.equal(r.ctx.tasks[0].due, '2026-03-06');
  assert.equal(r.ctx.tasks[0].sourceMessages[0].at, sent, 'original date and time are kept on the task');
});

test('follow-up conversation: status comes from what you reply, matched to the right task', () => {
  const t0 = NOW - 3600e3 * 5, at = (m) => t0 + m * 60e3;
  const ctx = fresh();
  run([msg('Can you book the train tickets for Utrecht?', { id: 'a', at: at(0) }), msg('Can you also send Sam the signed contract?', { id: 'b', at: at(5) })], ctx);
  const [contract, tickets] = ctx.tasks;
  assert.equal(contract.status, 'pending');
  run([mine('Contract sent!', { id: 'c', at: at(10) })], ctx);
  assert.equal(contract.status, 'completed', 'matched by words: "contract"');
  assert.equal(tickets.status, 'pending');
  run([mine("I'll do the tickets tomorrow", { id: 'd', at: at(12) })], ctx);
  assert.equal(tickets.status, 'in_progress', 'matched by words: "tickets"');
  assert.ok(tickets.history.some(h => /Whiskers set this to In progress/.test(h.text) && /tickets tomorrow/.test(h.text)));
  assert.equal(tickets.updates.at(-1).set, 'in_progress');
});

test('a bare "done" applies to the task just discussed; with two candidates it asks instead of guessing', () => {
  const ctx1 = fresh();
  run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 600e3 }), mine('Done!', { id: 'b', at: NOW - 300e3 })], ctx1);
  assert.equal(ctx1.tasks[0].status, 'completed');

  const ctx2 = fresh();
  run([msg('Twee dingen:\n- Bevestig de zaal\n- Stuur de deelnemerslijst', { id: 'a', at: NOW - 600e3 }), mine('Klaar!', { id: 'b', at: NOW - 300e3 })], ctx2);
  assert.ok(ctx2.tasks.every(t => t.status === 'pending'), 'two candidates: nothing is changed automatically');
  const rv = ctx2.state.reviews.find(r => r.kind === 'status');
  assert.ok(rv && rv.proposedStatus === 'completed', 'a status question waits in Needs review');
  C.applyStatusReview(rv, ctx2.tasks.find(t => t.id === rv.taskId), { now: NOW });
  assert.equal(ctx2.tasks.find(t => t.id === rv.taskId).status, 'completed');
});

test('"not yet" does not complete anything; a question from you changes nothing', () => {
  const ctx = fresh();
  run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 900e3 }), mine('Not yet', { id: 'b', at: NOW - 600e3 }), mine('Did you send the contract?', { id: 'c', at: NOW - 300e3 })], ctx);
  assert.equal(ctx.tasks[0].status, 'pending');
});

test('Nienke cancelling or thanking you is a question for you, never an automatic change', () => {
  const ctx = fresh();
  run([msg('Heb je de offerte van Acme al ontvangen?', { id: 'a', at: NOW - 900e3 }), msg('Laat maar over die offerte van Acme, hoeft niet meer.', { id: 'b', at: NOW - 600e3 })], ctx);
  assert.equal(ctx.tasks[0].status, 'pending');
  const rv = ctx.state.reviews.find(r => r.kind === 'status');
  assert.ok(rv && /no longer needed/.test(rv.reason));
  assert.equal(ctx.state.log.filter(e => e.msgId === 'b').length, 1, 'one log line for that message, not two');
  const ctx2 = fresh();
  run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 900e3 }), msg('Thanks for sending the contract!', { id: 'b', at: NOW - 600e3 })], ctx2);
  assert.equal(ctx2.tasks[0].status, 'pending'); assert.ok(ctx2.state.reviews.some(r => r.kind === 'status' && /thanked you/.test(r.reason)));
});

test('a follow-up on an open task adds a note instead of a new task; on a completed task it asks to reopen', () => {
  const ctx = fresh();
  run([msg('Kun je de treinkaartjes boeken?', { id: 'a', at: NOW - 7200e3 }), msg('Nog nieuws over de treinkaartjes?', { id: 'b', at: NOW - 3600e3 })], ctx);
  assert.equal(ctx.tasks.length, 1); assert.equal(ctx.tasks[0].sourceMessages.length, 2); assert.equal(ctx.tasks[0].sourceMessages[1].note, 'Follow-up');
  assert.ok(ctx.tasks[0].history.some(h => /followed up/.test(h.text)));
  ctx.tasks[0].status = 'completed';
  run([msg('Any update on the train tickets?', { id: 'c', at: NOW - 600e3 })], ctx);
  assert.equal(ctx.tasks.length, 1);
  assert.ok(ctx.state.reviews.some(r => r.kind === 'status' && r.proposedStatus === 'pending' && /Reopen/.test(r.reason)));
});

test('"I still haven\'t heard from Sam about the contract" matches the contract task already on the board', () => {
  const ctx = fresh();
  run([msg('Can you send Sam the signed contract?', { id: 'a', at: NOW - 7200e3 })], ctx);
  const r = run([msg("I still haven't heard from Sam about the contract", { id: 'b', at: NOW - 3600e3 })], ctx);
  assert.equal(ctx.tasks.length, 1); assert.equal(r.counts.followups, 1);
});

test('context across messages: "it" is resolved from the message before, and a continuation waits for review', () => {
  const ctx = fresh();
  run([msg('I just finished the Q3 expense overview.', { id: 'a', at: NOW - 600e3 }), msg('Can you look at it when you get a chance?', { id: 'b', at: NOW - 540e3 })], ctx);
  assert.equal(ctx.tasks[0].title, 'Look at the Q3 expense overview'); assert.equal(ctx.tasks[0].detection.confidence, 'medium');
  assert.equal(ctx.tasks[0].context, 'I just finished the Q3 expense overview.', 'the earlier message is kept as context');
  const ctx2 = fresh();
  run([msg('Stuur Sam de factuur', { id: 'a', at: NOW - 300e3 }), msg('En ook de begroting', { id: 'b', at: NOW - 240e3 })], ctx2);
  assert.equal(ctx2.tasks.length, 1); assert.equal(ctx2.state.reviews[0].suggestion.title, 'Stuur de begroting');
  const ctx3 = fresh(); // far apart: no antecedent, no continuation
  run([msg('I just finished the Q3 expense overview.', { id: 'a', at: NOW - 40 * 3600e3 }), msg('Can you look at it?', { id: 'b', at: NOW - 600e3 })], ctx3);
  assert.equal(ctx3.tasks.length, 0); assert.equal(ctx3.state.reviews.length, 1);
});

test('same request in different words is merged; different requests are not', () => {
  const r = run(['Please send me the Q3 expense overview ASAP', msg('Another one: could you send me the Q3 expenses overview? I need it asap', { agoMin: 1 })]);
  assert.equal(r.ctx.tasks.length, 1); assert.equal(r.counts.duplicates, 1); assert.equal(r.ctx.tasks[0].sourceMessages.length, 2);
  const d = run(['Send Sam the contract', 'Send Sam the invoice']);
  assert.equal(d.ctx.tasks.length, 2); assert.equal(d.counts.duplicates, 0);
});

test('a repeat can raise priority, but a new or changed deadline only asks you first', () => {
  const ctx = fresh();
  run(['Please send the Q3 expense overview'], ctx);
  run([msg('Could you send the Q3 expense overview by Friday? Urgent!', { agoMin: 1 })], ctx);
  assert.equal(ctx.tasks[0].priority, 'High');
  assert.equal(ctx.tasks[0].due, '', 'a deadline is NOT added silently');
  let dl = ctx.state.reviews.filter(r => r.kind === 'deadline' && r.status === 'open');
  assert.equal(dl.length, 1); assert.equal(dl[0].proposedDue, '2026-12-04'); assert.equal(dl[0].currentDue, '');
  assert.ok(ctx.tasks[0].history.some(h => /NOT applied/.test(h.text)));
  assert.ok(ctx.state.notifications.some(n => n.kind === 'review' && n.reviewId === dl[0].id));
  C.applyDeadlineReview(dl[0], ctx.tasks[0], { now: NOW });
  assert.equal(ctx.tasks[0].due, '2026-12-04'); assert.equal(dl[0].status, 'converted');
  run([msg('Please send the Q3 expense overview by Thursday', { agoMin: 0 })], ctx);
  assert.equal(ctx.tasks[0].due, '2026-12-04', 'a changed deadline is not applied either'); assert.equal(ctx.tasks.length, 1);
  dl = ctx.state.reviews.filter(r => r.kind === 'deadline' && r.status === 'open');
  assert.equal(dl.length, 1); assert.equal(dl[0].currentDue, '2026-12-04');
  C.dismissReview(dl[0], { now: NOW, tasks: ctx.tasks });
  assert.equal(ctx.tasks[0].due, '2026-12-04', 'keeping it as is changes nothing');
  assert.ok(ctx.tasks[0].history.some(h => /kept the deadline/.test(h.text)));
});

test('similar to another agent\'s task, or a completed one, goes to review', () => {
  const r = run(['Can you chase Acme about invoice 1042? Still not paid'], fresh(makeDemoTasks(NOW)));
  assert.equal(r.counts.reviews, 1); assert.equal(r.counts.tasks, 0); assert.equal(r.ctx.state.reviews[0].similarTo.kind, 'open_other');
  const ctx = fresh(); run(['Please book the train tickets for Utrecht'], ctx); ctx.tasks[0].status = 'completed';
  const r2 = run([msg('Did you book the train tickets for Utrecht?', { agoMin: 1 })], ctx);
  assert.equal(r2.counts.reviews, 1); assert.equal(ctx.state.reviews[0].similarTo.kind, 'completed_wa'); assert.equal(ctx.tasks.length, 1);
});

test('demo export: exact documented outcome, then an updated export adds only what is new', () => {
  const ex = makeDemoExports(NOW);
  const ctx = fresh(makeDemoTasks(NOW));
  const r1 = importAndRun(ex.v1, ctx);
  assert.deepEqual(r1.counts, { own: 1, discussion: 1, forOthers: 1, read: 32, mine: 9, tasks: 18, duplicates: 1, reviews: 4, chat: 7, skipped: 0, alreadySeen: 0, followups: 1, statusUpdates: 6, attachments: 1, learned: 0 });
  const wa = ctx.tasks.filter(t => t.source === C.SOURCE_LABEL);
  assert.equal(wa.length, 18);
  assert.ok(wa.every(t => t.sourceMessages[0].at && t.sourceMessages[0].text && t.detection.reasons.length), 'every task keeps the original message with its date and time');
  const status = Object.fromEntries(['Send Sam the signed contract', 'Look at the Q3 expense overview', 'Send Nienke the travel expense overview'].map(t => [t, wa.find(x => x.title === t).status]));
  assert.deepEqual(Object.values(status), ['completed', 'pending', 'completed'], 'done in the chat means completed. A "Done!" four hours later, with several requests in between, is not guessed');
  assert.equal(wa.find(t => /Treinkaartjes/.test(t.title)).status, 'completed', 'the reply names the tickets');
  assert.equal(wa.find(t => /LinkedIn carousel/.test(t.title)).status, 'in_progress', 'in progress in the chat means in progress');
  assert.equal(wa.find(t => /Status checken/.test(t.title)).status, 'in_progress', 'named in the reply: in progress');
  assert.equal(wa.find(t => /Take the LinkedIn post/.test(t.title)).forWho, 'other'); assert.equal(wa.find(t => /Take the LinkedIn post/.test(t.title)).forName, 'John');
  assert.ok(!wa.some(t => /pay the VAT|podcast/i.test(t.title)), 'her own to-do and a general discussion are not tasks');
  assert.equal(wa.find(t => /Domeinnaam/.test(t.title)).status, 'pending');

  const before = JSON.stringify(ctx.tasks), taskCount = ctx.tasks.length;
  const r2 = importAndRun(ex.v2, ctx); // newer export, different app format, 4 new messages
  assert.deepEqual(r2.counts, { own: 0, discussion: 0, forOthers: 0, read: 3, mine: 1, tasks: 1, duplicates: 0, reviews: 1, chat: 1, skipped: 0, alreadySeen: 42, followups: 0, statusUpdates: 1, attachments: 0, learned: 0 });
  assert.equal(ctx.tasks.length, taskCount + 1);
  for (const again of [ex.v2, ex.v1, ex.v2]) { const r = importAndRun(again, ctx); assert.equal(r.counts.tasks + r.counts.reviews + r.counts.duplicates + r.counts.statusUpdates + r.counts.followups, 0); }
  assert.equal(ctx.tasks.length, taskCount + 1);
  assert.equal(JSON.stringify(ctx.tasks).length > before.length, true);
});

test('the same export imported twice in a row changes nothing at all', () => {
  const ex = makeDemoExports(NOW); const ctx = fresh(makeDemoTasks(NOW));
  importAndRun(ex.v1, ctx);
  const snap = JSON.stringify({ t: ctx.tasks, s: ctx.state });
  for (let i = 0; i < 3; i++) importAndRun(ex.v1, ctx);
  assert.equal(JSON.stringify({ t: ctx.tasks, s: ctx.state }), snap, 'tasks and Whiskers memory are byte-identical');
});

test('if Whiskers memory is lost, re-importing does not duplicate tasks', () => {
  const ex = makeDemoExports(NOW); const ctx = fresh(makeDemoTasks(NOW));
  importAndRun(ex.v1, ctx);
  const tasks = ctx.tasks.length, reviews = ctx.state.reviews.length;
  const lost = { ...ctx, state: Object.assign(C.emptyState(), { reviews: ctx.state.reviews }) };
  const r = importAndRun(ex.v1, lost);
  assert.equal(ctx.tasks.length, tasks, 'no new tasks'); assert.equal(lost.state.reviews.length, reviews, 'no new reviews');
  assert.equal(r.counts.tasks, 0);
});

test('messages edited in the chat are not duplicated as tasks', () => {
  const a = '31/11/2026, 09:00 - Nienke Budde: Kun je de treinkaartjes boeken?'.replace('31/11', '27/11');
  const b = '27/11/2026, 09:00 - Nienke Budde: Kun je de treinkaartjes boeken voor donderdag? <This message was edited>';
  const ctx = fresh();
  importAndRun(a + '\n27/11/2026, 09:05 - Alex: ok', ctx);
  const r = importAndRun(b + '\n27/11/2026, 09:05 - Alex: ok', ctx);
  assert.equal(ctx.tasks.length, 1, 'the edited text is the same request');
  assert.equal(r.counts.duplicates, 1);
});

test('a task with an old date shows up overdue in the daily summary', () => {
  const ctx = fresh();
  run([msg('Kun je de kaartjes boeken voor vrijdag?', { at: new Date('2026-11-20T09:00:00').getTime() })], ctx);
  const s = C.buildSummary(ctx.tasks, ctx.state, NOW);
  assert.equal(s.counts.overdue, 1);
});

test('resolving reviews: create, merge, dismiss, and status questions', () => {
  const ctx = fresh(makeDemoTasks(NOW));
  run(['Can you chase Acme about invoice 1042? Still not paid', 'Can you look at it when you get a chance?', 'Maybe you could update the website at some point'], ctx);
  const find = re => ctx.state.reviews.find(r => re.test(r.messages[0].text));
  const website = find(/website/), look = find(/look at it/), acme = find(/chase Acme/);
  const t = C.taskFromReview(look, ctx);
  assert.equal(look.status, 'converted'); assert.equal(t.source, C.SOURCE_LABEL); assert.equal(t.sourceMessages[0].text, 'Can you look at it when you get a chance?');
  const existing = ctx.tasks.find(x => x.id === acme.similarTo.taskId); C.mergeReview(acme, existing, ctx);
  assert.equal(acme.status, 'merged'); assert.equal(existing.sourceMessages.at(-1).text, acme.messages[0].text);
  C.dismissReview(website, ctx); assert.equal(website.status, 'dismissed');
  assert.equal(ctx.state.reviews.filter(r => r.status === 'open').length, 0);
});
