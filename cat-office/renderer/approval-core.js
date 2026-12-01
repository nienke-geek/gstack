// Approval rules for work the cats prepare. Pure functions: no DOM, no network, and nothing here can send anything.
//
// Two separate steps, and the approval is tied to the exact version you reviewed:
//   1. "Approve draft": you reviewed the complete draft, recipient, destination and proposed action.
//   2. "Approve sending": a separate explicit step, only for tasks with an external action.
// If any part of that package changes afterwards (draft, recipient, destination or proposed action), the approval is cancelled
// and you must review the complete revised version again.
// In this milestone external execution is switched off: approving sending only records your decision on the board.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ApprovalCore = factory();
})(this, function () {
  const EXECUTION_ENABLED = false;
  const FIELDS = ['draft', 'action', 'recipient', 'destination'];
  const FIELD_LABEL = { draft: 'the draft', action: 'the proposed action', recipient: 'the recipient', destination: 'the destination' };
  const norm = s => String(s == null ? '' : s).replace(/\r\n/g, '\n');
  const log = (t, now, text) => { (t.history = t.history || []).push({ t: now, text }); };
  const approved = t => !!t.approval && ['draft_approved', 'send_approved', 'approved'].includes(t.approval.state);

  const packageOf = t => ({ draft: norm(t.output), action: norm(t.proposedAction), recipient: norm(t.recipient), destination: norm(t.destination) });
  const changedFields = (a, b) => FIELDS.filter(k => norm(a[k]) !== norm(b[k]));
  const samePackage = (a, b) => changedFields(a, b).length === 0;
  // Anything with an external action needs the second, separate approval: the task is marked external, or the cat proposed an action.
  const needsSend = t => !!t.external || !!norm(t.proposedAction).trim();
  const target = t => (norm(t.recipient).trim() || norm(t.destination).trim());

  function approveDraft(t, now) {
    if (t.status !== 'awaiting_approval') return { ok: false, error: 'This task is not waiting for your review.' };
    if (!norm(t.output).trim()) return { ok: false, error: 'There is no draft to approve yet.' };
    const snapshot = packageOf(t);
    const version = ((t.approval && t.approval.version) || 0) + 1;
    if (!needsSend(t)) {
      t.approval = { state: 'approved', version, snapshot, draftApprovedAt: now, sendApprovedAt: null };
      t.status = 'completed'; t.feedback = ''; t.touchedAt = now;
      log(t, now, 'You approved the draft. It has no external action, so nothing is sent.');
      return { ok: true, completed: true };
    }
    t.approval = { state: 'draft_approved', version, snapshot, draftApprovedAt: now, sendApprovedAt: null };
    log(t, now, 'You approved this draft. Sending still needs a separate approval.');
    return { ok: true, completed: false };
  }

  function approveSend(t, now) {
    const a = t.approval;
    if (!needsSend(t)) return { ok: false, error: 'This task has no external action to approve.' };
    if (!a || a.state !== 'draft_approved') return { ok: false, error: 'Approve the draft first. Sending is a separate step.' };
    if (!samePackage(a.snapshot, packageOf(t))) return { ok: false, error: 'The draft changed. Review the complete revised version first.' };
    if (!target(t)) return { ok: false, error: 'Add the recipient or destination first, so you know where this would go.' };
    a.state = 'send_approved'; a.sendApprovedAt = now;
    t.status = 'completed'; t.feedback = ''; t.touchedAt = now;
    log(t, now, `You approved sending to ${target(t)}. Your approval is recorded. External sending is disabled in this milestone, so nothing was sent.`);
    return { ok: true, completed: true };
  }

  // Call after anything that could change the package. Cancels the approval if the package no longer matches what you approved.
  function checkChanged(t, now) {
    if (!approved(t)) return false;
    const fields = changedFields(t.approval.snapshot, packageOf(t));
    if (!fields.length) return false;
    invalidate(t, now, fields);
    return true;
  }
  function invalidate(t, now, fields) {
    const was = t.approval;
    t.approval = { state: 'invalidated', version: was.version, snapshot: null, previous: was.snapshot, draftApprovedAt: null, sendApprovedAt: null, invalidatedAt: now, invalidatedFields: fields };
    if (t.status === 'completed' && norm(t.output).trim()) t.status = 'awaiting_approval';
    log(t, now, `Approval cancelled because ${fields.map(f => FIELD_LABEL[f]).join(' and ')} changed. Nothing was sent. Review the complete revised version and approve again.`);
  }
  // Re-running or sending back always replaces the draft, so an earlier approval can no longer apply.
  function reset(t, now, why) {
    if (!approved(t)) return false;
    invalidate(t, now, ['draft']);
    t.history[t.history.length - 1].text = `Approval cancelled because ${why}. Nothing was sent. Review the complete new version and approve again.`;
    return true;
  }

  function status(t) {
    const a = t.approval;
    if (!a) return { code: 'none', text: 'Not approved yet' };
    if (a.state === 'draft_approved') return { code: 'draft_approved', text: 'Draft approved. Sending still needs a separate approval.' };
    if (a.state === 'send_approved') return { code: 'send_approved', text: 'Sending approved and recorded. Not sent: external sending is disabled in this milestone.' };
    if (a.state === 'approved') return { code: 'approved', text: 'Approved. This task has no external action.' };
    if (a.state === 'invalidated') return { code: 'invalidated', text: `Approval cancelled: ${(a.invalidatedFields || []).map(f => FIELD_LABEL[f]).join(' and ')} changed. Review the complete revised version.` };
    return { code: 'none', text: 'Not approved yet' };
  }

  return { EXECUTION_ENABLED, FIELDS, packageOf, changedFields, samePackage, needsSend, target, approveDraft, approveSend, checkChanged, reset, status, approved };
});
