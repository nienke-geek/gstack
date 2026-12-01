// Approval rules: two separate steps, tied to the exact version you reviewed. Editing any part cancels the approval.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const AP = require('../renderer/approval-core.js');

const NOW = 1_800_000_000_000;
const task = (o = {}) => ({ id: 't1', title: 'Follow up with Sunrise Travel', status: 'awaiting_approval', external: true, output: 'Hi Sam,\n\nA friendly reminder about the quote.\n\nThanks!', proposedAction: 'Send this email',
  recipient: 'sam@example.com', destination: 'Email', history: [], ...o });
const last = t => t.history[t.history.length - 1].text;

test('approving sending is a separate second step, and only records the decision', () => {
  const t = task();
  assert.equal(AP.EXECUTION_ENABLED, false, 'external execution is switched off');
  assert.equal(AP.approveSend(t, NOW).ok, false, 'step 2 is refused before step 1');
  assert.match(AP.approveSend(t, NOW).error, /Approve the draft first/);
  const r1 = AP.approveDraft(t, NOW);
  assert.deepEqual(r1, { ok: true, completed: false });
  assert.equal(t.status, 'awaiting_approval', 'step 1 does not complete the task'); assert.equal(t.approval.state, 'draft_approved');
  assert.match(last(t), /Sending still needs a separate approval/);
  const r2 = AP.approveSend(t, NOW + 1);
  assert.deepEqual(r2, { ok: true, completed: true });
  assert.equal(t.status, 'completed'); assert.equal(t.approval.state, 'send_approved');
  assert.match(last(t), /approved sending to sam@example\.com/); assert.match(last(t), /nothing was sent/);
  assert.equal(AP.status(t).code, 'send_approved'); assert.match(AP.status(t).text, /Not sent/);
});

test('step 2 needs to know where it goes: recipient or destination', () => {
  const t = task({ recipient: '', destination: '' });
  AP.approveDraft(t, NOW);
  assert.match(AP.approveSend(t, NOW).error, /recipient or destination/); assert.equal(t.status, 'awaiting_approval');
  t.destination = 'LinkedIn'; AP.checkChanged(t, NOW);
  assert.equal(t.approval.state, 'invalidated', 'adding a destination changes what you approved');
  AP.approveDraft(t, NOW); assert.equal(AP.approveSend(t, NOW).ok, true); assert.match(last(t), /sending to LinkedIn/);
});

test('a task with no external action completes at step 1', () => {
  const t = task({ external: false, proposedAction: '', recipient: '', destination: '' });
  assert.deepEqual(AP.approveDraft(t, NOW), { ok: true, completed: true });
  assert.equal(t.status, 'completed'); assert.equal(t.approval.state, 'approved'); assert.match(last(t), /nothing is sent/);
  assert.equal(AP.approveSend(t, NOW).ok, false);
});

test('a cat that proposes an action needs the separate step even if the task was not marked external', () => {
  const t = task({ external: false, proposedAction: 'Move the files in Drive', recipient: '', destination: 'Google Drive' });
  assert.equal(AP.needsSend(t), true);
  assert.equal(AP.approveDraft(t, NOW).completed, false);
});

test('there must be a draft, and the task must be waiting for your review', () => {
  assert.equal(AP.approveDraft(task({ output: '  \n' }), NOW).ok, false);
  assert.equal(AP.approveDraft(task({ status: 'pending' }), NOW).ok, false);
  assert.equal(AP.approveDraft(task({ status: 'in_progress' }), NOW).ok, false);
});

for (const [field, edit] of [['draft', t => { t.output += ' Best, Mochi'; }], ['recipient', t => { t.recipient = 'other@example.com'; }], ['destination', t => { t.destination = 'LinkedIn'; }], ['action', t => { t.proposedAction = 'Send and copy the manager'; }]]) {
  test(`changing the ${field} after step 1 cancels the approval and needs a new review`, () => {
    const t = task(); AP.approveDraft(t, NOW);
    assert.equal(AP.checkChanged(t, NOW), false, 'nothing changed yet');
    edit(t);
    assert.equal(AP.checkChanged(t, NOW + 5), true);
    assert.equal(t.approval.state, 'invalidated'); assert.deepEqual(t.approval.invalidatedFields, [field]);
    assert.match(last(t), /Approval cancelled/); assert.match(last(t), /Nothing was sent/);
    assert.equal(AP.approveSend(t, NOW + 6).ok, false, 'sending cannot be approved from a cancelled approval');
    assert.equal(AP.status(t).code, 'invalidated');
    assert.ok(t.approval.previous, 'the version you approved before is kept so you can compare');
    // a fresh review of the complete revised version works
    assert.equal(AP.approveDraft(t, NOW + 7).ok, true); assert.equal(t.approval.version, 2);
    assert.equal(AP.approveSend(t, NOW + 8).ok, true);
  });
  test(`changing the ${field} after sending was approved takes the task back to review`, () => {
    const t = task(); AP.approveDraft(t, NOW); AP.approveSend(t, NOW);
    assert.equal(t.status, 'completed');
    edit(t); assert.equal(AP.checkChanged(t, NOW + 9), true);
    assert.equal(t.status, 'awaiting_approval', 'it comes back for your review, with the complete revised version');
    assert.equal(t.approval.state, 'invalidated'); assert.equal(t.approval.sendApprovedAt, null);
  });
}

test('an unchanged package keeps the approval, even with different line endings', () => {
  const t = task(); AP.approveDraft(t, NOW);
  t.output = t.output.replace(/\n/g, '\r\n');
  assert.equal(AP.checkChanged(t, NOW), false); assert.equal(t.approval.state, 'draft_approved');
});

test('step 2 re-checks the version itself, even if nobody called checkChanged', () => {
  const t = task(); AP.approveDraft(t, NOW); t.output += ' (edited)';
  const r = AP.approveSend(t, NOW); assert.equal(r.ok, false); assert.match(r.error, /changed/); assert.equal(t.status, 'awaiting_approval');
});

test('running again or sending back cancels an earlier approval', () => {
  const a = task(); AP.approveDraft(a, NOW); AP.approveSend(a, NOW);
  assert.equal(AP.reset(a, NOW, 'the work was started again'), true);
  assert.equal(a.approval.state, 'invalidated'); assert.match(last(a), /because the work was started again/); assert.match(last(a), /Nothing was sent/);
  const b = task(); assert.equal(AP.reset(b, NOW, 'x'), false, 'nothing to cancel');
});

test('privacy: the approval module has no network, file or process code, so it cannot send anything', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'approval-core.js'), 'utf8');
  assert.ok(!/require\(|fetch\(|XMLHttpRequest|WebSocket|child_process|spawn|exec\(|writeFile|navigator\./.test(src));
});
