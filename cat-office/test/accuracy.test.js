const test = require('node:test');
const assert = require('node:assert/strict');
const { C, L, NOW, OWNER, msg, mine, fresh, run, kinds, items } = require('./helpers.js');

// Wording patterns seen in a real year-long chat, rewritten with made-up content.
const withJohn = { ...OWNER, coworkers: ['John'] };
const cls = t => L.classifyMessage({ text: t }, NOW, withJohn, {}).items;

test('"can/could/would you" with ANY verb is a request, also with a greeting, adverbs or a detour in between', () => {
  const requests = [
    'could you try to find this book?', 'can you process these and also cancel the old plan', 'Hi Alex, could you try to make an overview for the club',
    'and can you on the shared drive make a folder for the receipts', 'could you for 2024 in the books change the category for the three shops',
    'could you also already make the invoice for march?', 'great, could you click on share and open it in the new account?', 'can you please click it on send so it has today\'s date?',
    'would you mind double checking?', 'are you able to find the transactions that are still open?', 'see if you can find pictures of the participants',
    'Hi Alex would you be able to split the invoices in two and send them today?', 'could you login to my account and request a return', 'can you match them and remove the rest please?',
    'Could you help me create a white line around these pictures?', 'can you keep on chasing the other ones till the money is back', 'could you reroute these alerts to the other address',
  ];
  for (const t of requests) assert.ok(kinds(t).includes('task'), `should be a task: "${t}" -> ${kinds(t)}`);
});

test('questions and politeness that only look like requests stay chat', () => {
  const chat = ['How will you celebrate your father today?', 'Can you believe it?', 'Will you be at the conference?', 'Yes please cause I have no cash left right now', 'if you have any questions please let me know',
    'Can you see my screen?', 'Phone is back on, let us try again', 'Thank you!!', 'thank you!!!', 'How much would you need till the next payment?', 'do you know how to change this?'];
  for (const t of chat) assert.ok(!kinds(t).includes('task') && !kinds(t).includes('unclear'), `should be chat: "${t}" -> ${kinds(t)}`);
});

test('automated and pasted text never becomes a task', () => {
  for (const t of ['Your code is 482913. Do not share this code with anyone', 'Beste klant, voor verificatie in 2 stappen is je code 91064. Deel code nooit met anderen', 'Join me and over 80 million users who love this app. Sign up with my link below: https://x.example/r/abc',
    'Waiting for this message. This may take a while.', 'https://docs.example.com/document/d/abc123/edit']) assert.deepEqual(kinds(t), [], t);
});

test('a "thank you!!" is not urgency and does not clutter Needs review', () => {
  const r = run(['Thank you!!', 'thanks!!!', 'Thank you so much!!']);
  assert.equal(r.ctx.state.reviews.length, 0); assert.equal(r.ctx.tasks.length, 0);
});

test('who is it for: her own plans and "we" talk are not your tasks', () => {
  const own = ['I need to upload this myself in the other system', 'I will email the organisers this weekend', "I'll make a video for you on the weekend", 'I still need to pay the course', 'let me check that tomorrow', 'ik moet dit zelf nog betalen', 'ik ga morgen de boekhouder bellen'];
  for (const t of own) assert.deepEqual(cls(t).map(i => i.kind), ['own'], `${t} -> ${cls(t).map(i => i.kind)}`);
  const general = ['We need to change that', 'we should plan the podcast episodes together', 'We could try that next month', 'laten we dat volgende week plannen', "Let's try again?", "Yes let's try", 'we can also look for books on design', "Thank you! let's see when they pay"];
  for (const t of general) assert.deepEqual(cls(t).map(i => i.kind), ['discussion'], `${t} -> ${cls(t).map(i => i.kind)}`);
  assert.deepEqual(kinds("I don't need the audio file, I want text"), [], 'a negated need is not a request');
  assert.deepEqual(kinds("I don't think we need slides for all of them"), []);
});

test('who is it for: you, John, or both', () => {
  const who = t => { const i = cls(t)[0]; return i && [i.kind, i.for || 'me', i.forName || ''].join('/'); };
  assert.equal(who('Could you ask John and Maria for their hours?'), 'task/me/');
  assert.equal(who('Could you also teach John how to upload the files?'), 'task/me/');
  assert.equal(who('John can take the LinkedIn post for next week.'), 'task/other/John');
  assert.equal(who('John, could you update the website photos?'), 'task/other/John');
  assert.equal(who('maybe John should check the numbers'), 'task/other/John');
  assert.equal(who('Could you and John check the numbers before Friday?'), 'task/both/');
  assert.equal(who('Could you both check the numbers?'), 'task/both/');
  assert.equal(who('Please send me the invoice'), 'task/me/');
  const noJohn = L.classifyMessage({ text: 'John can take the LinkedIn post for next week.' }, NOW, OWNER, {}).items;
  assert.ok(!noJohn.length || noJohn[0].for !== 'other', 'without a co-worker list, no one is assumed');
});

test('tasks for John are on the board but clearly his, and the summary keeps them apart', () => {
  const r = run(['Please send me the invoice', 'John can take the LinkedIn post for next week.', 'Could you and John check the numbers by Friday?']);
  const byTitle = re => r.ctx.tasks.find(t => re.test(t.title));
  assert.equal(byTitle(/invoice/).forWho, 'me'); assert.equal(byTitle(/LinkedIn post/).forWho, 'other'); assert.equal(byTitle(/LinkedIn post/).forName, 'John'); assert.equal(byTitle(/check the numbers/i).forWho, 'both');
  assert.equal(r.counts.forOthers, 1);
  const s = C.buildSummary(r.ctx.tasks, r.ctx.state, NOW);
  assert.equal(s.counts.open, 2, 'only your tasks count as yours'); assert.equal(s.counts.forOthers, 1); assert.match(s.text, /FOR JOHN \(1\)/);
});

test('co-workers are configurable', () => {
  const ctx = fresh(); ctx.state.settings.coworkers = ['Sam'];
  const r = run(['Sam can take the LinkedIn post for next week.', 'John can take the website update next week.'], ctx);
  assert.equal(r.ctx.tasks.find(t => /LinkedIn/.test(t.title)).forName, 'Sam');
  assert.ok(!r.ctx.tasks.some(t => /website update/.test(t.title) && t.forWho === 'other'), 'John is not a co-worker in this list');
});

test('two requests in one message stay two tasks (no merging with its own sentence)', () => {
  const r = run(['can you resend me the links of the annual overview? and could you also put last years numbers to the left of this years numbers']);
  assert.equal(r.ctx.tasks.length, 2); assert.equal(r.counts.duplicates, 0);
  const r2 = run(['Could you make an invoice for this one please, and could you also make an invoice for next month?']);
  assert.ok(r2.ctx.tasks.length >= 1);
});

test('status from your reply: only when the reply names the task, or is a very short "Done" right after one request', () => {
  const setup = () => { const ctx = fresh(); run([msg('Can you send Sam the contract? And could you also book the train tickets for Utrecht?', { id: 'a', at: NOW - 3600e3 })], ctx); return ctx; };
  let ctx = setup();
  run([mine('Contract sent', { id: 'c', at: NOW - 600e3 })], ctx);
  assert.equal(ctx.tasks.find(t => /contract/.test(t.title)).status, 'completed', 'names the task');
  ctx = setup();
  run([mine('Done', { id: 'c', at: NOW - 600e3 })], ctx);
  assert.equal(ctx.tasks.length, 2); assert.ok(ctx.tasks.every(t => t.status === 'pending'), 'two tasks from one message: a bare "Done" is not guessed');
  assert.ok(ctx.state.reviews.some(r => r.kind === 'status'), 'it asks instead');
  const solo = fresh(); run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 3600e3 })], solo);
  run([mine('Done', { id: 'c', at: NOW - 1800e3 })], solo); assert.equal(solo.tasks[0].status, 'completed', 'one request, short reply, soon after');
  const longReply = fresh(); run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 3600e3 })], longReply);
  run([mine('Hi Nienke, how are you? I finished the other thing and also uploaded the files you asked for last week', { id: 'c', at: NOW - 1800e3 })], longReply);
  assert.equal(longReply.tasks[0].status, 'pending', 'a long reply about something else changes nothing');
  const old = fresh(); run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 30 * 3600e3 })], old);
  run([mine('Done', { id: 'c', at: NOW - 600e3 })], old); assert.equal(old.tasks[0].status, 'pending', 'a day later with no words: not guessed');
  const noise = fresh(); run([msg('Can you send Sam the contract?', { id: 'a', at: NOW - 3600e3 })], noise);
  for (const [i, t] of ["You have another list that you sent me.", "I don't think we've sent the email yet.", 'And for this one I just need to transfer the files', 'I will go and check it', 'Both refunds are sorted', 'Almost done'].entries()) run([mine(t, { id: 'n' + i, at: NOW - 600e3 + i })], noise);
  assert.equal(noise.tasks[0].status, 'pending', 'wishes, plans, negations and chatter never complete anything');
});

test('"almost done" is progress at most, never done', () => {
  const s = L.statusSignals('Working on the carousel now, almost done.', 'me').map(x => x.type);
  assert.deepEqual(s, ['progress']);
});

test('one-word filler matches do not attach a reply to a task', () => {
  const ctx = fresh(); run([msg('Can you send Sam the good news letter?', { id: 'a', at: NOW - 7 * 3600e3 }), msg('Please book the train tickets', { id: 'b', at: NOW - 6.5 * 3600e3 })], ctx);
  run([mine('Great, sure, will do', { id: 'c', at: NOW - 600e3 })], ctx);
  assert.ok(ctx.tasks.every(t => t.status === 'pending'));
});

test('a follow-up needs two shared words, not one common word', () => {
  const ctx = fresh();
  run([msg('John can take the LinkedIn post for next week.', { id: 'a', at: NOW - 3600e3 }), msg('Is the LinkedIn carousel ready?', { id: 'b', at: NOW - 1800e3 })], ctx);
  assert.equal(ctx.tasks.length, 2, 'the carousel question is its own task, not a note on the post');
});

test('Needs Review keeps every open question, however many there are', () => {
  const ctx = fresh(); const list = [];
  for (let i = 0; i < 160; i++) list.push(msg(`Can you look at it when you get a chance, item ${i}?`, { id: 'q' + i, at: NOW - (200 - i) * 3600e3 * 24 }));
  const r = run(list, ctx);
  assert.equal(r.ctx.state.reviews.filter(x => x.status === 'open').length, r.counts.reviews, 'none were dropped');
});

test('hesitant ideas: only the ones addressed to you reach Needs Review', () => {
  assert.ok(kinds('maybe you can take this course?').includes('unclear'));
  assert.ok(!kinds('maybe making training videos is easier to start with').includes('unclear'));
  assert.ok(!kinds('maybe i also just ask him more complicated things').includes('unclear'));
});

test('imperative at the start of a sentence is not a task when a verb like "is" follows', () => {
  assert.deepEqual(kinds('Phone is back on'), []); assert.deepEqual(kinds('Check is in the mail'), []); assert.ok(kinds('Phone Sam about the contract').includes('task'));
});

test('"we / let\'s / would be great to" with a clear thing to do is a shared task, flagged to double-check', () => {
  const sh = ['so we need to change the year of some of the invoices', 'lets just add the date in the description', "let's also make sure we have one list", 'would be great to find some design books for this', 'and can we try to process all the open amounts?'];
  for (const t of sh) { const i = cls(t)[0]; assert.ok(i && i.kind === 'task' && i.for === 'shared' && i.confidence === 'medium', `${t} -> ${JSON.stringify(i && [i.kind, i.for, i.confidence])}`); }
});

test('"as well" is not "we\'ll" and "ill" is not "I\'ll"', () => {
  assert.deepEqual(cls('yes you can remove the price in total as well').map(i => i.kind + '/' + i.for), ['task/me']);
  assert.deepEqual(cls('I feel ill today, please check the numbers').map(i => i.kind), ['task']);
});

test('"you can <verb>" is a soft instruction; "so you can", "if you can" and "you can see" are not', () => {
  for (const t of ['you can check with the email too', 'you can use the template for this one', 'yes you can remove the price']) assert.equal(cls(t)[0].kind, 'task', t);
  assert.equal(cls('you can check with the email too')[0].confidence, 'medium');
  for (const t of ['so you can enjoy the celebrations', 'you can see it here', 'I will make sure you can do it later']) assert.ok(!cls(t).some(i => i.kind === 'task'), t);
});

test('"you and John can ..." is for both of you, not just John', () => {
  const i = cls('so both you and John can help me build agents')[0];
  assert.equal(i.kind, 'task'); assert.equal(i.for, 'both');
});

test('a shared contact card and "if we feel we need it" statements are not tasks', () => {
  assert.deepEqual(kinds('Contact: BEGIN:VCARD VERSION:3.0 N:Sam FN:Sam'), []);
  assert.ok(!kinds("lets cancel it, if we feel we need it we can start it again").some(k => k === 'unclear'), 'no review for this');
  assert.ok(!cls("if we feel we need it we can start it again").some(i => i.kind === 'task'));
});
