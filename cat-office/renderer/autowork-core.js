// Auto-work rules. Pure functions: no DOM, no network, no files, and nothing here can send or approve anything.
// Michael looks at tasks on the Task Board. For each new, clear, eligible task he picks the cat and starts the work.
// Everything the cats make stops at "Awaiting approval". Anything unclear, needing access, or failing becomes "needs your input".
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./michael-core.js'));
  else root.AutoworkCore = factory(root.MichaelCore);
})(this, function (MC) {
  const CATEGORIES = ['Admin', 'Invoices & receipts', 'Follow-ups', 'Documents', 'Research', 'Content'];
  const MAX_ATTEMPTS = 3;

  const defaults = () => ({ enabled: false, paused: false, since: 0, categories: Object.fromEntries(CATEGORIES.map(c => [c, true])), maxConcurrent: 2 });
  function normalize(raw) {
    const s = Object.assign(defaults(), raw || {});
    s.categories = Object.assign(defaults().categories, (raw && raw.categories) || {});
    return s;
  }

  const createdAt = t => t.createdAt || (t.history && t.history.length ? Math.min(...t.history.map(h => h.t || Infinity)) : 0) || 0;

  // Words that mean the cat would need access it does not have (a login, an inbox, an attachment, a private file).
  const ACCESS_RE = /\blog ?in\b|\bsign ?in\b|\bpasswords?\b|\bcredentials?\b|\binbox\b|\bmailbox\b|\battach(?:ed|ment|ments)\b|\bbank (?:account|login|app)\b|\bgoogle (?:drive|sheets?|docs?)\b|\bdropbox\b|\bspreadsheet\b|\bexcel file\b|inloggen|wachtwoord|bijlage|postvak/i;
  const text = t => [t.title, t.description, t.notes].filter(Boolean).join(' ');

  const REASONS = {
    ambiguous: 'This request was inferred from indirect wording, so it may not be a task at all. Please check it.',
    access: 'It looks like this needs access a cat does not have (a login, an inbox, an attachment or a private file).',
    recording: 'This needs a recording that only you can choose. Open the task, choose the file, and start it.',
    agent: 'The cat assigned to this task cannot do work on its own.',
    'no-specialist': 'No cat is a clear fit for this task.',
    unsure: 'Michael is not sure which cat should do this.',
    failed: 'The cat could not finish this task.',
    empty: 'The cat finished but made no result.',
    interrupted: 'Cat Office was closed while this task was being worked on, so the work was cut off. It was not started again by itself.',
    attempts: `Auto-work already tried this ${MAX_ATTEMPTS} times.`,
  };

  // Decide what Auto-work should do right now. It only reads: the caller applies the actions.
  // ctx: { tasks, agents, settings, busy:Set<agentId>, running:number }
  function plan({ tasks, agents, settings, busy = new Set(), running = 0 }) {
    const actions = [], notes = [];
    const st = normalize(settings);
    let slots = Math.max(0, st.maxConcurrent - running);
    const used = new Set(busy);
    const counts = { backlog: 0, category: 0, other: 0, reminder: 0, waiting: 0 };
    const list = tasks.filter(t => t.status === 'pending' && !t.archived && !t.needsInput && (!t.autowork || t.autowork.state === 'retry'))
      .sort((a, b) => (a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : createdAt(a) - createdAt(b));
    for (const t of list) {
      if (createdAt(t) < st.since) { counts.backlog++; continue; }            // already on the board before Auto-work was turned on
      if (!st.categories[t.category]) { counts.category++; continue; }          // a category you did not allow
      if (t.forWho === 'other') { counts.other++; continue; }                   // for a co-worker, not for a cat
      if (t.reminder) { counts.reminder++; continue; }                          // a reminder for you, not work
      const needs = (code, reason) => actions.push({ type: 'needs_input', taskId: t.id, code, reason: reason || REASONS[code] });
      if (t.autowork && t.autowork.attempts >= MAX_ATTEMPTS) { needs('attempts'); continue; }
      if (t.detection && t.detection.confidence === 'medium') { needs('ambiguous'); continue; }
      const body = text(t);
      if (ACCESS_RE.test(body)) { needs('access'); continue; }
      let agent = null, assign = false, why = '';
      if (t.assignee) {
        agent = agents.find(a => a.id === t.assignee);
        if (!agent || !MC.isWorker(agent)) { needs('agent'); continue; }
        why = `You had already assigned this to ${agent.name}.`;
      } else {
        const p = MC.propose(t, agents);
        if (!p.agentId) { needs('no-specialist', p.reason); continue; }
        if (p.confidence !== 'clear') { needs('unsure', p.reason); continue; }
        agent = agents.find(a => a.id === p.agentId); assign = true; why = p.reason;
      }
      if (agent.kind === 'transcriber' && !t.media) { needs('recording'); continue; }   // only you can choose the recording
      if (slots <= 0 || used.has(agent.id)) { counts.waiting++; continue; }   // that cat is busy: it is picked up on a later check
      used.add(agent.id); slots--;
      actions.push({ type: 'start', taskId: t.id, agentId: agent.id, assign, why });
    }
    return { actions, counts };
  }

  // Counts for the screen: how many pending tasks were already on the board before Auto-work was turned on.
  const backlog = (tasks, settings) => tasks.filter(t => t.status === 'pending' && !t.archived && !t.needsInput && !t.autowork && createdAt(t) < normalize(settings).since).length;

  // --- the claim: written (and saved) BEFORE the work starts, so a task can never be started twice, not even after a restart ---
  function claim(t, agentId, now, assigned) {
    const attempts = ((t.autowork && t.autowork.attempts) || 0) + 1;
    t.autowork = { by: 'auto', state: 'running', claimedAt: now, attempts, agentId, assignedByAuto: !!assigned, runId: `aw-${now}-${attempts}` };
  }
  function flag(t, code, reason, now) {
    t.needsInput = { code, reason, at: now };
    (t.history = t.history || []).push({ t: now, text: `Needs your input: ${reason}` });
  }
  // You looked at it: try again (once more, up to the limit) or take it yourself (Auto-work never touches it again).
  function tryAgain(t, now) {
    t.needsInput = null;
    t.autowork = { ...(t.autowork || { attempts: 0 }), state: 'retry' };
    t.history.push({ t: now, text: 'You asked Auto-work to try this task again.' });
  }
  function takeMyself(t, now) {
    t.needsInput = null; t.autowork = { ...(t.autowork || {}), state: 'skipped' };
    t.history.push({ t: now, text: 'You said you will handle this yourself. Auto-work leaves it alone.' });
  }
  const needsInput = t => !!t.needsInput && !t.archived && t.status !== 'completed';

  return { CATEGORIES, MAX_ATTEMPTS, REASONS, defaults, normalize, createdAt, plan, backlog, claim, flag, tryAgain, takeMyself, needsInput };
});
