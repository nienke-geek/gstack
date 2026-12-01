// Michael, the Office Manager: review of open work and specialist proposals. He only proposes.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const M = require('../renderer/michael-core.js');
const { makeDemoTasks } = require('../renderer/demo-tasks.js');

const ROOT = path.resolve(__dirname, '..');
const NOW = new Date('2026-11-30T12:00:00').getTime();
const AGENTS = [
  { id: 'a1', name: 'Mochi', role: 'Email follow-up writer', color: '#f4a259' },
  { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer', color: '#8ecae6' },
  { id: 'a3', name: 'Biscuit', role: 'Proposal and tender helper', color: '#cdb4db' },
  { id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', kind: 'monitor' },
  { id: 'transcriber', name: 'Echo', role: 'Audio and video transcriber', kind: 'transcriber' },
  { id: 'michael', name: 'Michael', role: 'Office Manager', kind: 'manager' },
];
const T = (title, o = {}) => ({ id: 't' + Math.random().toString(36).slice(2, 7), title, description: '', notes: '', category: 'Admin', status: 'pending', assignee: '', priority: 'Normal', due: '', external: true, output: '', proposedAction: '', history: [], ...o });
const pick = (title, o) => M.propose(T(title, o), AGENTS);

test('each kind of task is proposed to the right specialist, with a reason (English and Dutch)', () => {
  const cases = [
    ['Follow up with Sunrise Travel about the quote', 'a1', /Mochi/], ['Please send a reminder email to Jan about the invoice', 'a1', /"email"|"remind/],
    ['Stuur een herinnering mail naar Jan', 'a1', /Mochi/], ['Draft a LinkedIn post about the webinar', 'a2', /"linkedin"/],
    ['Schrijf een artikel voor de nieuwsbrief', 'a2', /Pixel/], ['Write a tender proposal for ACME', 'a3', /"proposal"|"tender"/],
    ['Kun je de offerte voor Acme maken?', 'a3', /Biscuit/], ['Transcribe the interview recording', 'transcriber', /Echo/],
    ['Schrijf de opname van het gesprek uit (audio)', 'transcriber', /Echo/],
  ];
  for (const [title, id, re] of cases) { const p = pick(title); assert.equal(p.agentId, id, title + ' -> ' + JSON.stringify(p)); assert.match(p.reason, re, title); assert.ok(p.reason.length > 20); assert.ok(['clear', 'likely'].includes(p.confidence)); }
  assert.equal(pick('Anything', { media: { name: 'a.mp3' } }).agentId, 'transcriber', 'a task with a recording attached goes to Echo');
  assert.equal(pick('Chase Acme', { category: 'Follow-ups' }).agentId, 'a1', 'the category counts too');
});

test('no fit means no suggestion, and a task for a co-worker is not given to a cat', () => {
  const p = pick('Fix the printer in the office'); assert.equal(p.agentId, null); assert.equal(p.confidence, 'none'); assert.match(p.reason, /No specialist/);
  const j = pick('Send John the email about the invoice', { forWho: 'other', forName: 'John' });
  assert.equal(j.agentId, null); assert.match(j.reason, /for John/);
});

test('Whiskers (monitor) and Michael (manager) are never proposed, and a hired cat can be matched by its role', () => {
  for (const title of ['Monitor the WhatsApp chat', 'Review pending work and manage the office', 'Send the email']) assert.ok(!['whiskers', 'michael'].includes(pick(title).agentId), title);
  const hired = [...AGENTS, { id: 'a9', name: 'Pip', role: 'Travel booking helper', prompt: 'You handle travel bookings' }];
  const p = M.propose(T('Check the travel booking for Rome'), hired);
  assert.equal(p.agentId, 'a9'); assert.match(p.reason, /Pip/);
});

test('the review summarises open tasks, deadlines and follow-ups, and only proposes for tasks not started', () => {
  const tasks = makeDemoTasks(NOW);
  tasks.push(T('Old invoice chase', { needsFollowUp: true, due: '2026-11-25', source: 'WhatsApp – Nienke' }), T('Finished thing', { status: 'completed' }), T('Archived thing', { archived: true }));
  const r = M.review({ tasks, agents: AGENTS, now: NOW, whiskersReviews: 3 });
  const s = r.summary;
  assert.equal(s.open, tasks.filter(t => t.status !== 'completed' && !t.archived).length);
  assert.equal(s.open, s.pending + s.inProgress + s.awaiting);
  assert.ok(r.items.every(i => i.title !== 'Finished thing' && i.title !== 'Archived thing'), 'completed and archived tasks are left out');
  assert.equal(s.followUps.length, 1); assert.equal(s.needsReview, 3);
  assert.ok(s.overdue.some(i => i.title === 'Old invoice chase') && s.overdue[0].dueText.endsWith('overdue'));
  assert.ok(s.dueSoon.length >= 1 && s.dueSoon.every(i => i.dueDays >= 0 && i.dueDays <= 7));
  for (const i of r.items) { assert.equal(i.locked, i.status !== 'pending'); assert.equal(!!i.suggestion, !i.locked, i.title); }
  const days = r.items.map(i => (i.dueDays == null ? 1e6 : i.dueDays)); assert.deepEqual(days, [...days].sort((a, b) => a - b), 'most urgent first');
  const text = M.lines(s).join('\n');
  assert.match(text, /open tasks/); assert.match(text, /overdue/); assert.match(text, /Needs follow-up/); assert.match(text, /3 items from Whiskers/);
});

test('a review changes nothing: no assignment, no edit', () => {
  const tasks = makeDemoTasks(NOW); tasks.forEach(t => { t.assignee = ''; });
  const before = JSON.stringify(tasks);
  M.review({ tasks, agents: AGENTS, now: NOW });
  assert.equal(JSON.stringify(tasks), before);
});

test('proposals are recorded once, and only your confirmation assigns', () => {
  const t = T('Follow up with Sunrise Travel about the quote'); const s = M.propose(t, AGENTS);
  assert.equal(M.recordProposal(t, s, AGENTS, NOW), true);
  assert.equal(t.assignee, '', 'proposing assigns nothing'); assert.equal(t.suggestion.state, 'proposed');
  assert.match(t.history[0].text, /Michael suggests Mochi/); assert.match(t.history[0].text, /Waiting for your confirmation/);
  assert.equal(M.recordProposal(t, s, AGENTS, NOW + 1), false, 'the same proposal is not logged twice'); assert.equal(t.history.length, 1);
  assert.equal(M.confirm(t, 'a1', AGENTS, NOW + 2), 'confirmed');
  assert.equal(t.assignee, 'a1'); assert.equal(t.suggestion.state, 'confirmed'); assert.match(t.history[1].text, /You confirmed Michael's suggestion: assigned to Mochi/);
  assert.equal(M.recordProposal(t, s, AGENTS, NOW + 3), false, 'a decision is respected');
});

test('you can change the suggestion or keep the task unassigned, and Michael does not ask again', () => {
  const a = T('Draft a LinkedIn post'); M.recordProposal(a, M.propose(a, AGENTS), AGENTS, NOW);
  assert.equal(M.confirm(a, 'a3', AGENTS, NOW), 'changed'); assert.equal(a.assignee, 'a3'); assert.match(a.history.at(-1).text, /chose Biscuit instead of Michael's suggestion \(Pixel\)/);
  assert.equal(M.recordProposal(a, { agentId: 'a2', reason: 'again', confidence: 'clear' }, AGENTS, NOW + 1), false);
  const b = T('Draft a LinkedIn post'); M.recordProposal(b, M.propose(b, AGENTS), AGENTS, NOW);
  assert.equal(M.confirm(b, '', AGENTS, NOW), 'kept'); assert.equal(b.assignee, ''); assert.match(b.history.at(-1).text, /kept this task unassigned/);
});

test('assigning a task Michael had no suggestion for is recorded as your own choice', () => {
  const t = T('Fix the printer'); M.recordProposal(t, M.propose(t, AGENTS), AGENTS, NOW);
  assert.equal(M.confirm(t, 'a3', AGENTS, NOW), 'assigned'); assert.equal(t.assignee, 'a3'); assert.match(t.history.at(-1).text, /You assigned this task to Biscuit\. Michael had no suggestion/);
});

test('Mochi starts disconnected and nothing in the app can read any mailbox', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  assert.match(main, /name: 'Mochi'[^\n]*connections: \{ email: 'disconnected' \}/);
  const files = ['main.js', 'preload.js', 'transcribe.js', ...fs.readdirSync(path.join(ROOT, 'renderer')).filter(f => f.endsWith('.js')).map(f => 'renderer/' + f)];
  for (const f of files) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/\bimap\b|\bpop3\b|smtp|googleapis|gmail\.|oauth|microsoftonline|graph\.microsoft|nodemailer|mailto:/i.test(src), f + ' has no email or sign-in code');
  }
  const html = fs.readFileSync(path.join(ROOT, 'renderer', 'index.html'), 'utf8');
  assert.ok(!/Connect (email|account)|Sign in/i.test(html), 'no sign-in button yet');
});

test('privacy: Michael has no network, file or process code', () => {
  const src = fs.readFileSync(path.join(ROOT, 'renderer', 'michael-core.js'), 'utf8');
  assert.ok(!/require\(|fetch\(|XMLHttpRequest|WebSocket|child_process|writeFile|navigator\./.test(src));
});
