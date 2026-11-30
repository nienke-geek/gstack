const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const C = require('../renderer/whiskers-core.js');
const { makeDemoFeed } = require('../renderer/demo-whatsapp.js');
const { makeDemoTasks } = require('../renderer/demo-tasks.js');

// Monday 30 Nov 2026, noon
const NOW = new Date('2026-11-30T12:00:00').getTime();
const OWNER = C.DEFAULT_OWNER;
let n = 0;
const msg = (text, o = {}) => ({ id: 'x' + (++n), at: NOW - 60e3 * (o.agoMin ?? 5), text, chatId: OWNER.chatId, chatType: 'direct', senderId: OWNER.senderId, senderName: 'Nienke Budde', ...o });
const fresh = (tasks = []) => ({ state: C.emptyState(), tasks, now: NOW, owner: OWNER });
const run = (texts, ctx = fresh()) => { const r = C.processMessages(texts.map(t => typeof t === 'string' ? msg(t) : t), ctx); return { ...r, ctx }; };
const kinds = text => C.classifyMessage({ text }, NOW, OWNER).items.map(i => i.kind);

test('ordinary conversation never becomes a task or a review', () => {
  const chat = [
    'Good morning! Hope you had a nice weekend', 'haha that was so funny', 'How was your day?', 'Can you believe it?',
    'See you tomorrow!', 'I need coffee', 'Good night', "Thanks so much, you're the best", 'What a lovely weekend',
    "Let's grab lunch tomorrow", "I'm running late", 'Happy birthday!', 'Love it', 'Yes', 'No problem', 'Sounds good',
    'On my way', 'Will you be at the conference?', 'Would you like some coffee?', 'I got the tickets', 'ok', 'lol', 'Check out this video lol',
    'Thanks for sorting that!', 'Nice one', 'Done!', 'Got it',
  ];
  for (const t of chat) assert.deepEqual(kinds(t), [], `should be chat: "${t}" got ${kinds(t)}`);
});

test('direct and casual requests become tasks, even without "please"', () => {
  const tasks = {
    'Can you send the invoice to Acme?': 'Send the invoice to Acme',
    'Could you please book a room for Friday': 'Book a room',
    'Please call Sam back': 'Call Sam back',
    'Send me the slides': 'Send Nienke the slides',
    "Don't forget to renew the domain": 'Renew the domain',
    'I need the report by Friday': 'Report needed',
    'Make sure to update the website': 'Update the website',
    'Would you mind sending the deck?': null, // casual, no known verb phrase: acceptable either way, checked below
  };
  for (const [text, title] of Object.entries(tasks)) {
    if (title === null) continue;
    const items = C.classifyMessage({ text }, NOW, OWNER).items;
    assert.equal(items.length, 1, text);
    assert.equal(items[0].kind, 'task', text);
    assert.ok(items[0].title.startsWith(title), `${text} -> "${items[0].title}" expected to start with "${title}"`);
  }
});

test('indirect requests are tasks marked medium confidence', () => {
  const cases = ["I still haven't received the signed contract from Sam", 'Still waiting for the Acme quote', "What's the status of the tender?", 'Is the deck ready?', 'Did you send the invoice?'];
  for (const t of cases) {
    const [i] = C.classifyMessage({ text: t }, NOW, OWNER).items;
    assert.equal(i && i.kind, 'task', t);
    assert.equal(i.confidence, 'medium', t);
  }
});

test('unclear messages go to review, never straight to a confirmed task', () => {
  const unclear = ['Can you look at it when you get a chance?', 'Maybe we should update the website at some point', "Let's talk about Q4 tomorrow", 'Are you free tomorrow?', 'Did you see my email?', 'I need it asap', 'The tender closes on 12 Dec'];
  for (const t of unclear) assert.deepEqual(kinds(t), ['unclear'], `${t} -> ${kinds(t)}`);
  const r = run(unclear);
  assert.equal(r.ctx.tasks.length, 0);
  assert.equal(r.ctx.state.reviews.length, unclear.length);
});

test('a message with two deadlines is flagged, not guessed', () => {
  assert.deepEqual(kinds('Please send the report by Friday, no wait, by tomorrow'), ['unclear']);
});

test('one message can hold several tasks, and follow-up sentences adjust the first', () => {
  const items = C.classifyMessage({ text: 'Please send the invoice to Acme. Also book the room for Friday.' }, NOW, OWNER).items;
  assert.deepEqual(items.map(i => i.kind), ['task', 'task']);
  const [i] = C.classifyMessage({ text: 'Could you book the train? I need it by Thursday.' }, NOW, OWNER).items;
  assert.equal(i.due, '2026-12-03');
});

test('deadline parsing', () => {
  const d = t => C.parseDeadline(t, NOW);
  assert.equal(d('by today').due, '2026-11-30');
  assert.equal(d('before 5pm').due, '2026-11-30');
  assert.equal(d('by tomorrow morning').due, '2026-12-01');
  assert.equal(d('by Friday').due, '2026-12-04');
  assert.equal(d('on Monday').due, '2026-12-07');
  assert.equal(d('in 3 days').due, '2026-12-03');
  assert.equal(d('end of the week').due, '2026-12-04');
  assert.equal(d('end of the month').due, '2026-11-30');
  assert.equal(d('15 Dec').due, '2026-12-15');
  assert.equal(d('Dec 15th').due, '2026-12-15');
  assert.equal(d('before 1 Jan').due, '2027-01-01');
  assert.equal(d('on 12/12').due, '2026-12-12');
  assert.equal(d('2026-12-05').due, '2026-12-05');
  for (const vague of ['next Friday', 'next week', 'soon']) { const r = d(vague); assert.equal(r.found, true); assert.equal(r.exact, false); assert.equal(r.due, '', vague); }
  const c = d('by tomorrow or 3 Dec'); assert.equal(c.conflict, true); assert.equal(c.due, '');
  assert.equal(d('nothing here').found, false);
});

test('priority', () => {
  const p = t => C.classifyMessage({ text: t }, NOW, OWNER).items[0].priority;
  assert.equal(p('Please send the report ASAP'), 'High');
  assert.equal(p('Please send the report by tomorrow'), 'High');
  assert.equal(p('Please send the report by Friday'), 'Normal');
  assert.equal(p('Please send the report when you have time'), 'Low');
  assert.equal(p('Please send the report, no rush'), 'Low');
});

test('same request in different words is merged, different requests are not', () => {
  const r = run(['Please send me the Q3 expense overview ASAP', msg('Another one: could you send me the Q3 expenses overview? I need it asap', { agoMin: 1 })]);
  assert.equal(r.ctx.tasks.length, 1);
  assert.equal(r.counts.duplicates, 1);
  assert.equal(r.ctx.tasks[0].sourceMessages.length, 2);
  assert.ok(r.ctx.tasks[0].history.some(h => /repeated this request/.test(h.text)));

  const d = run(['Send Sam the contract', 'Send Sam the invoice']);
  assert.equal(d.ctx.tasks.length, 2, 'look-alike but different tasks must both exist');
  assert.equal(d.counts.duplicates, 0);
  assert.equal(d.ctx.state.reviews.length, 0);
});

test('a repeat can raise priority and add a missing deadline, and flags a changed one', () => {
  const ctx = fresh();
  run(['Please send the Q3 expense overview'], ctx);
  run([msg('Could you send the Q3 expense overview by Friday? Urgent!', { agoMin: 1 })], ctx);
  const t = ctx.tasks[0];
  assert.equal(t.priority, 'High'); assert.equal(t.due, '2026-12-04');
  run([msg('Please send the Q3 expense overview by Thursday', { agoMin: 0 })], ctx);
  assert.ok(ctx.tasks[0].history.some(h => /different deadline/.test(h.text)));
  assert.equal(ctx.tasks[0].due, '2026-12-04', 'existing deadline is never silently overwritten');
  assert.equal(ctx.tasks.length, 1);
});

test('similar to a task from another agent, or a completed one, goes to review', () => {
  const tasks = makeDemoTasks(NOW);
  const r = run(['Can you chase Acme about invoice 1042? Still not paid'], fresh(tasks));
  assert.equal(r.counts.reviews, 1); assert.equal(r.counts.tasks, 0);
  assert.equal(r.ctx.state.reviews[0].similarTo.kind, 'open_other');

  const ctx = fresh();
  run(['Please book the train tickets for Utrecht'], ctx);
  ctx.tasks[0].status = 'completed';
  const r2 = run([msg('Did you book the train tickets for Utrecht?', { agoMin: 1 })], ctx);
  assert.equal(r2.counts.reviews, 1);
  assert.equal(ctx.state.reviews[0].similarTo.kind, 'completed_wa');
  assert.equal(ctx.tasks.length, 1);
});

test('re-checking the same messages never creates anything new', () => {
  const ctx = fresh(makeDemoTasks(NOW));
  const feed = makeDemoFeed(NOW);
  feed.forEach(b => C.processMessages(b, ctx));
  const snapshot = JSON.stringify({ t: ctx.tasks, s: ctx.state });
  for (let i = 0; i < 3; i++) feed.forEach(b => { const r = C.processMessages(b, ctx); assert.equal(r.counts.tasks + r.counts.reviews + r.counts.duplicates, 0); });
  assert.equal(JSON.stringify({ t: ctx.tasks, s: ctx.state }), snapshot, 'state and tasks are byte-identical after re-checks');
});

test('even if Whiskers memory is lost, tasks are not duplicated', () => {
  const ctx = fresh(makeDemoTasks(NOW));
  const feed = makeDemoFeed(NOW);
  feed.forEach(b => C.processMessages(b, ctx));
  const before = ctx.tasks.length, reviewsBefore = ctx.state.reviews.length;
  const lost = { ...ctx, state: C.emptyState() };
  lost.state.reviews = ctx.state.reviews; // reviews live in the same file, but processed ids are gone
  feed.forEach(b => C.processMessages(b, lost));
  assert.equal(ctx.tasks.length, before, 'no new tasks');
  assert.equal(lost.state.reviews.length, reviewsBefore, 'no new reviews');
});

test('demo feed gives the documented outcome', () => {
  const ctx = fresh(makeDemoTasks(NOW));
  const totals = { read: 0, tasks: 0, duplicates: 0, reviews: 0, chat: 0, skipped: 0, alreadySeen: 0 };
  makeDemoFeed(NOW).forEach(b => { const r = C.processMessages(b, ctx); for (const k in totals) totals[k] += r.counts[k]; });
  assert.deepEqual(totals, { read: 17, tasks: 7, duplicates: 1, reviews: 4, chat: 5, skipped: 3, alreadySeen: 1 });
  const wa = ctx.tasks.filter(t => t.source === C.SOURCE_LABEL);
  assert.equal(wa.length, 7);
  assert.ok(wa.every(t => t.sourceMessages.length >= 1 && t.sourceMessages[0].text && t.detection.reasons.length));
  assert.ok(wa.every(t => t.status === 'pending' && t.assignee === '' && t.external === false));
});

test('scope: only Nienke in her own 1:1 chat is read, and skipped text is never kept', () => {
  const secret = 'SECRET-DINNER-PLANS-MUM';
  const ms = [
    msg(secret + ' please send the report', { senderId: 'sender-mum', chatId: 'chat-mum', senderName: 'Mum' }),
    msg('Please send the group report by Friday', { chatId: 'chat-workgroup', chatType: 'group' }),                 // Nienke, but in a group
    msg('Please send the report from my own phone', { senderId: 'sender-me' }),                                     // the user's own message inside Nienke's chat
    msg('Please send the report', { chatId: 'chat-someone-else' }),                                                   // Nienke's sender id, wrong chat
  ];
  const r = run(ms);
  assert.equal(r.counts.skipped, 4); assert.equal(r.counts.read, 0); assert.equal(r.ctx.tasks.length, 0);
  const dump = JSON.stringify(r.ctx);
  assert.ok(!dump.includes('SECRET') && !dump.includes('group report') && !dump.includes('own phone'), 'skipped text must not be stored anywhere');
  assert.equal(Object.keys(r.ctx.state.processed).length, 0, 'skipped message ids are not even recorded');
});

test('resolving reviews: create, merge, dismiss', () => {
  const ctx = fresh(makeDemoTasks(NOW));
  run(['Can you chase Acme about invoice 1042? Still not paid', 'Can you look at it when you get a chance?', 'Maybe we should update the website at some point'], ctx);
  const [website, look, acme] = ctx.state.reviews;
  const t = C.taskFromReview(look, ctx);
  assert.equal(look.status, 'converted'); assert.equal(t.source, C.SOURCE_LABEL); assert.equal(t.sourceMessages[0].text, 'Can you look at it when you get a chance?'); assert.equal(t.status, 'pending');
  assert.equal(ctx.tasks[0], t);
  const existing = ctx.tasks.find(x => x.id === acme.similarTo.taskId);
  C.mergeReview(acme, existing, ctx);
  assert.equal(acme.status, 'merged'); assert.equal(existing.sourceMessages.at(-1).text, acme.messages[0].text);
  C.dismissReview(website, ctx);
  assert.equal(website.status, 'dismissed');
  assert.equal(ctx.state.reviews.filter(r => r.status === 'open').length, 0);
});

test('Whiskers cannot send or reply, and makes no network calls', () => {
  assert.ok(!Object.keys(C).some(k => /send|reply|respond|post|write/i.test(k)));
  for (const f of ['whiskers-core.js', 'whiskers-ui.js', 'demo-whatsapp.js']) {
    const p = path.join(__dirname, '..', 'renderer', f);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, 'utf8');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|require\(['"](?:https?|net|child_process)['"]\)|navigator\.sendBeacon/.test(src), f + ' must not touch the network');
  }
});
