// Auto-work rules: which tasks Michael may start by himself, which need your input, and that nothing is ever started twice.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const A = require('../renderer/autowork-core.js');
const { makeDemoTasks } = require('../renderer/demo-tasks.js');

const ROOT = path.resolve(__dirname, '..');
const NOW = 1_800_000_000_000;
const AGENTS = [
  { id: 'a1', name: 'Mochi', role: 'Email follow-up writer' }, { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer' }, { id: 'a3', name: 'Biscuit', role: 'Proposal and tender helper' },
  { id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', kind: 'monitor' }, { id: 'transcriber', name: 'Echo', role: 'Audio and video transcriber', kind: 'transcriber' }, { id: 'michael', name: 'Michael', role: 'Office Manager', kind: 'manager' },
];
let n = 0;
const T = (title, o = {}) => ({ id: 't' + (++n), title, description: '', notes: '', category: 'Follow-ups', status: 'pending', assignee: '', priority: 'Normal', due: '', external: true, output: '', proposedAction: '', history: [{ t: NOW, text: 'Task created' }], ...o });
const S = o => ({ enabled: true, paused: false, since: NOW - 1000, ...o });
const plan = (tasks, o = {}) => A.plan({ tasks, agents: AGENTS, settings: S(o.settings), busy: o.busy || new Set(), running: o.running || 0 });
const one = (t, o) => plan([t], o).actions[0];

test('a clear new task is assigned to the right cat and started, with the reason', () => {
  const a = one(T('Send a follow-up email to Sunrise Travel about the quote'));
  assert.equal(a.type, 'start'); assert.equal(a.agentId, 'a1'); assert.equal(a.assign, true); assert.match(a.why, /Mochi/); assert.match(a.why, /"email"|"follow-up"/);
  assert.equal(one(T('Draft a LinkedIn post about the webinar', { category: 'Content' })).agentId, 'a2');
  assert.equal(one(T('Write a tender proposal for Acme Corp', { category: 'Documents' })).agentId, 'a3');
});

test('a task you already assigned to a cat is started with that cat, without a new assignment', () => {
  const a = one(T('Anything at all for Pixel', { assignee: 'a2' })); assert.equal(a.type, 'start'); assert.equal(a.agentId, 'a2'); assert.equal(a.assign, false);
});

test('tasks already on the board before Auto-work was turned on are left alone', () => {
  const old = T('Send a follow-up email to Sunrise Travel', { history: [{ t: NOW - 5 * 864e5, text: 'Task created' }] });
  const r = plan([old]); assert.equal(r.actions.length, 0); assert.equal(r.counts.backlog, 1);
  assert.equal(A.backlog([old], S()), 1);
  assert.equal(plan([old], { settings: { since: 0 } }).actions[0].type, 'start', 'unless you choose to include them');
  const demo = makeDemoTasks(NOW); assert.equal(plan(demo).actions.length, 0, 'the demo tasks are all older than "now"');
});

test('only the categories you allow are handled', () => {
  const t = T('Send a follow-up email to Sunrise Travel', { category: 'Follow-ups' });
  const r = plan([t], { settings: { categories: { 'Follow-ups': false } } });
  assert.equal(r.actions.length, 0); assert.equal(r.counts.category, 1);
  assert.equal(plan([t], { settings: { categories: { Content: false } } }).actions[0].type, 'start');
});

test('tasks for a co-worker and reminders are not work for a cat, and are skipped quietly', () => {
  assert.equal(plan([T('Send John the email', { forWho: 'other', forName: 'John' })]).actions.length, 0);
  assert.equal(plan([T('Do not forget to call the bank', { reminder: true })]).actions.length, 0);
});

test('ambiguous, access-needing, unclear and recording tasks need your input instead of being started', () => {
  const ask = (t, code) => { const a = one(t); assert.equal(a.type, 'needs_input', t.title); assert.equal(a.code, code, t.title); assert.ok(a.reason.length > 20); return a; };
  ask(T('Send a follow-up email to Sam', { detection: { confidence: 'medium', reasons: [] } }), 'ambiguous');
  ask(T('Check my inbox for the invoice and reply'), 'access');
  ask(T('Log in to the bank portal and download the statement'), 'access');
  ask(T('Open the attached spreadsheet and update it'), 'access');
  ask(T('Fix the printer in the office', { category: 'Admin' }), 'no-specialist');
  ask(T('Please arrange this', { assignee: 'whiskers' }), 'agent');
  ask(T('Please arrange this', { assignee: 'nobody' }), 'agent');
  ask(T('Transcribe the interview', { assignee: 'transcriber' }), 'recording');
  assert.equal(one(T('Transcribe the interview', { assignee: 'transcriber', media: { name: 'a.mp3', kind: 'audio' } })).type, 'start', 'with a recording you chose it can go');
  const tie = one(T('Draft the LinkedIn post and the tender proposal')); assert.equal(tie.type, 'needs_input'); assert.equal(tie.code, 'unsure');
});

test('a task is never planned twice: claimed, running, done, failed, flagged, skipped or no longer pending', () => {
  const base = () => T('Send a follow-up email to Sunrise Travel about the quote');
  for (const state of ['running', 'done', 'failed', 'skipped', 'interrupted']) assert.equal(plan([{ ...base(), autowork: { by: 'auto', state, attempts: 1 } }]).actions.length, 0, state);
  assert.equal(plan([{ ...base(), needsInput: { code: 'access', reason: 'x', at: NOW } }]).actions.length, 0, 'flagged tasks wait for you');
  for (const status of ['in_progress', 'awaiting_approval', 'completed']) assert.equal(plan([{ ...base(), status }]).actions.length, 0, status);
  assert.equal(plan([{ ...base(), archived: true }]).actions.length, 0);
  const t = base(); const first = plan([t]); assert.equal(first.actions.length, 1);
  A.claim(t, 'a1', NOW, true);
  assert.equal(plan([t]).actions.length, 0, 'once claimed (even before the work has started) it is not planned again');
  assert.deepEqual([t.autowork.by, t.autowork.state, t.autowork.attempts, t.autowork.assignedByAuto], ['auto', 'running', 1, true]);
});

test('try again allows one more attempt, up to a limit, and "I will handle it" ends it', () => {
  const t = T('Send a follow-up email to Sunrise Travel about the quote');
  A.claim(t, 'a1', NOW, true); t.autowork.state = 'failed'; A.flag(t, 'failed', 'failed', NOW);
  assert.equal(A.needsInput(t), true); assert.equal(plan([t]).actions.length, 0);
  A.tryAgain(t, NOW + 1); assert.equal(A.needsInput(t), false); assert.equal(plan([t]).actions[0].type, 'start');
  A.claim(t, 'a1', NOW + 2, false); assert.equal(t.autowork.attempts, 2); t.autowork.state = 'failed'; A.tryAgain(t, NOW + 3);
  A.claim(t, 'a1', NOW + 4, false); assert.equal(t.autowork.attempts, 3); t.autowork.state = 'failed'; A.tryAgain(t, NOW + 5);
  const a = plan([t]).actions[0]; assert.equal(a.type, 'needs_input'); assert.equal(a.code, 'attempts');
  const u = T('Send a follow-up email to Sam'); A.flag(u, 'access', 'x', NOW); A.takeMyself(u, NOW);
  assert.equal(plan([u]).actions.length, 0); A.tryAgain(u, NOW); assert.equal(plan([u]).actions[0].type, 'start', 'only an explicit "try again" brings it back');
});

test('each cat does one task at a time, and at most two run together', () => {
  const tasks = [T('Send a follow-up email to Sam'), T('Chase the invoice by email with Pat'), T('Draft a LinkedIn post about the webinar', { category: 'Content' }), T('Write a tender proposal for Acme Corp')];
  const r = plan(tasks); const starts = r.actions.filter(a => a.type === 'start');
  assert.equal(starts.length, 2, 'two at once'); assert.equal(new Set(starts.map(a => a.agentId)).size, 2, 'never two for the same cat');
  assert.equal(r.counts.waiting, 2);
  assert.equal(plan(tasks, { busy: new Set(['a1']), running: 1 }).actions.filter(a => a.type === 'start').every(a => a.agentId !== 'a1'), true, 'a busy cat is skipped');
  assert.equal(plan(tasks, { running: 2 }).actions.length, 0);
});

test('urgent tasks come first', () => {
  const late = T('Send a follow-up email to Sam later', { due: '2026-12-30' }), soon = T('Send a follow-up email to Pat soon', { due: '2026-12-01' });
  assert.equal(plan([late, soon], { settings: { maxConcurrent: 1 } }).actions[0].taskId, soon.id);
});

test('Auto-work is separate from WhatsApp and cannot approve or send anything', () => {
  for (const f of ['renderer/autowork-core.js', 'renderer/autowork-ui.js']) {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\/\/.*$/gm, '');
    assert.ok(!/approveDraft|approveSend|ApprovalCore|\.approval\b/.test(src), f + ' never approves');
    assert.ok(!/require\((?!'\.\/michael-core\.js')|fetch\(|XMLHttpRequest|WebSocket|child_process|navigator\./.test(src), f + ' has no network, file or process code');
    assert.ok(!/ChatImport|WhiskersCore|processMessages|importText|watch(Choose|Set|Status)/.test(src), f + ' does not read chats or folders');
  }
  const ui = fs.readFileSync(path.join(ROOT, 'renderer/autowork-ui.js'), 'utf8');
  assert.deepEqual([...new Set((ui.match(/Whiskers\.\w+/g) || []))], ['Whiskers.refreshBell'], 'the only link to Whiskers is refreshing the shared Alerts bell');
  const core = fs.readFileSync(path.join(ROOT, 'renderer/autowork-core.js'), 'utf8');
  assert.ok(!/Whiskers|whatsapp/i.test(core.replace(/\/\/.*$/gm, '')));
});
