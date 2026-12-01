// Michael, the Office Manager: reviews open work and proposes a specialist for each task, with a reason.
// Pure functions: no DOM, no network, no AI call. He only proposes. Nothing is assigned until you confirm or change it.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.MichaelCore = factory();
})(this, function () {
  const DAY = 864e5;
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const isWorker = a => a.kind !== 'monitor' && a.kind !== 'manager';

  // What each kind of specialist is good at. English and Dutch. "strong" words count double.
  const PROFILES = [
    { key: 'email', roleRe: /e-?mail|follow-?up|reply|correspond/i, categories: ['Follow-ups'],
      strong: ['email', 'e-mail', 'mail', 'follow up', 'follow-up', 'followup', 'reply', 'respond', 'chase', 'nudge', 'remind', 'opvolgen', 'opvolging', 'antwoord', 'herinner', 'bericht sturen', 'terugkoppelen'],
      weak: ['send', 'write to', 'contact', 'ask', 'stuur', 'schrijf', 'vraag'] },
    { key: 'linkedin', roleRe: /linkedin|social|content|post|blog/i, categories: ['Content'],
      strong: ['linkedin', 'post', 'carousel', 'article', 'blog', 'instagram', 'newsletter', 'social media', 'artikel', 'nieuwsbrief', 'caption'],
      weak: ['publish', 'share', 'webinar', 'content', 'deel', 'publiceer'] },
    { key: 'proposal', roleRe: /proposal|tender|bid|quote/i, categories: ['Research'],
      strong: ['proposal', 'tender', 'rfp', 'bid', 'quote', 'quotation', 'offer', 'pitch', 'offerte', 'aanbesteding', 'voorstel', 'inschrijving'],
      weak: ['contract', 'pricing', 'price', 'compare', 'portal', 'training', 'prijs', 'vergelijk'] },
  ];
  const STOP = new Set('the and for with from that this your our have will about into them they what when where which would could should please send make need want task work done doing item todo to-do een het van voor met naar dat deze die niet kun kunt jij jouw'.split(' '));
  const tokens = s => String(s || '').toLowerCase().split(/[^a-z0-9À-ɏ]+/).filter(w => w.length > 3 && !STOP.has(w));

  const hay = t => [t.title, t.description, t.notes, ...(t.sourceMessages || []).map(m => m.text)].filter(Boolean).join(' \n ').toLowerCase();
  const has = (text, w) => (/^[a-zÀ-ɏ]+$/.test(w) ? new RegExp(`(^|[^a-zÀ-ɏ])${w}`).test(text) : text.includes(w));

  function profileOf(agent) {
    if (agent.kind === 'transcriber') return { key: 'transcribe' };
    const p = PROFILES.find(p => p.roleRe.test(`${agent.role || ''} ${agent.name || ''}`));
    return p || { key: 'custom' };
  }

  function scoreFor(agent, t) {
    const text = hay(t), why = [];
    let score = 0;
    const prof = profileOf(agent);
    if (prof.key === 'transcribe') {
      const hits = ['transcribe', 'transcript', 'recording', 'audio', 'video', 'voice note', 'voice memo', 'podcast', 'interview', 'opname', 'transcriberen', 'uitschrijven', 'spraakbericht'].filter(w => has(text, w));
      if (t.media) { score += 6; why.push('a recording is attached'); }
      if (hits.length) { score += 3 * Math.min(2, hits.length); why.push(`mentions ${hits.slice(0, 3).map(w => `"${w}"`).join(', ')}`); }
    } else if (prof.key === 'custom') {
      const role = new Set(tokens(`${agent.role || ''} ${agent.prompt || ''}`));
      const shared = [...new Set(tokens(text))].filter(w => role.has(w));
      if (shared.length) { score += Math.min(4, shared.length * 2); why.push(`shares ${shared.slice(0, 3).map(w => `"${w}"`).join(', ')} with its role`); }
    } else {
      const strong = prof.strong.filter(w => has(text, w)), weak = prof.weak.filter(w => has(text, w));
      if (strong.length) { score += Math.min(6, strong.length * 3); why.push(`mentions ${strong.slice(0, 3).map(w => `"${w}"`).join(', ')}`); }
      if (weak.length && strong.length) { score += 1; }
      else if (weak.length) { score += 1; why.push(`hints at ${weak.slice(0, 2).map(w => `"${w}"`).join(', ')}`); }
      if (prof.categories.includes(t.category)) { score += 2; why.push(`is in the ${t.category} category`); }
    }
    return { agent, score, why };
  }

  function propose(t, agents) {
    if (t.forWho === 'other') return { agentId: null, confidence: 'none', reason: `This is for ${t.forName || 'a co-worker'}, not for a cat. Nothing to assign.` };
    const ranked = agents.filter(isWorker).map(a => scoreFor(a, t)).sort((a, b) => b.score - a.score);
    const best = ranked[0];
    if (!best || best.score < 2) return { agentId: null, confidence: 'none', reason: 'No specialist is a clear fit. Keep it yourself, or choose a cat.' };
    const second = ranked[1];
    const tie = second && second.score === best.score;
    const confidence = best.score >= 5 && !tie ? 'clear' : 'likely';
    const role = best.agent.role ? ` (${best.agent.role.toLowerCase()})` : '';
    let reason = `${best.agent.name}${role}: the task ${best.why.join(' and ')}.`;
    if (tie) reason += ` ${second.agent.name} fits equally well, so please check.`;
    return { agentId: best.agent.id, confidence, reason };
  }

  const dueInfo = (t, now) => {
    if (!t.due) return null;
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const d = new Date(t.due + 'T00:00:00');
    const days = Math.round((d - today) / DAY);
    return { days, text: days < 0 ? `${-days} day${days === -1 ? '' : 's'} overdue` : days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : `due in ${days} days` };
  };

  const OPEN = t => t.status !== 'completed' && !t.archived;
  const PRIO = { High: 0, Normal: 1, Low: 2 };

  // The review. Read-only: it returns what Michael sees and proposes, and changes nothing.
  function review({ tasks, agents, now, whiskersReviews = 0, dueSoonDays = 7 }) {
    const open = tasks.filter(OPEN);
    const items = open.map(t => {
      const due = dueInfo(t, now);
      const locked = t.status !== 'pending';
      const suggestion = locked ? null : propose(t, agents);
      return { taskId: t.id, title: t.title || 'Untitled task', source: t.source || '', status: t.status, assignee: t.assignee || '', due: t.due || '', dueText: due ? due.text : '', dueDays: due ? due.days : null,
        followUp: !!t.needsFollowUp, reminder: !!t.reminder, needsInput: !!t.needsInput, priority: t.priority, locked, suggestion };
    }).sort((a, b) => ((a.dueDays == null ? 1e6 : a.dueDays) - (b.dueDays == null ? 1e6 : b.dueDays)) || (PRIO[a.priority] - PRIO[b.priority]));
    const overdue = items.filter(i => i.dueDays != null && i.dueDays < 0);
    const soon = items.filter(i => i.dueDays != null && i.dueDays >= 0 && i.dueDays <= dueSoonDays);
    const summary = {
      open: items.length,
      pending: items.filter(i => i.status === 'pending').length,
      inProgress: items.filter(i => i.status === 'in_progress').length,
      awaiting: items.filter(i => i.status === 'awaiting_approval').length,
      unassigned: items.filter(i => !i.assignee).length,
      overdue, dueSoon: soon,
      followUps: items.filter(i => i.followUp),
      needsInput: items.filter(i => i.needsInput).length,
      reminders: items.filter(i => i.reminder).length,
      needsReview: whiskersReviews,
    };
    return { at: now, summary, items };
  }

  function lines(sum) {
    const out = [`${sum.open} open task${sum.open === 1 ? '' : 's'}: ${sum.pending} pending, ${sum.inProgress} in progress, ${sum.awaiting} waiting for your approval.`];
    out.push(`${sum.unassigned} not assigned to a cat yet.`);
    out.push(sum.overdue.length ? `${sum.overdue.length} overdue: ${sum.overdue.slice(0, 3).map(i => `"${i.title}" (${i.dueText})`).join('; ')}${sum.overdue.length > 3 ? '...' : ''}.` : 'Nothing is overdue.');
    out.push(sum.dueSoon.length ? `${sum.dueSoon.length} due in the next 7 days: ${sum.dueSoon.slice(0, 3).map(i => `"${i.title}" (${i.dueText})`).join('; ')}${sum.dueSoon.length > 3 ? '...' : ''}.` : 'Nothing else is due in the next 7 days.');
    out.push(sum.followUps.length ? `${sum.followUps.length} older task${sum.followUps.length === 1 ? '' : 's'} flagged "Needs follow-up".` : 'No tasks are flagged "Needs follow-up".');
    if (sum.needsInput) out.push(`${sum.needsInput} task${sum.needsInput === 1 ? '' : 's'} need${sum.needsInput === 1 ? 's' : ''} your input (Auto-work could not decide or finish).`);
    out.push(sum.needsReview ? `${sum.needsReview} item${sum.needsReview === 1 ? '' : 's'} from Whiskers still waiting in Needs review.` : 'Nothing is waiting in Whiskers\' Needs review.');
    return out;
  }

  // Remember Michael's proposal on the task (once per change, so the activity history stays tidy).
  function recordProposal(t, s, agents, now) {
    if (!s) return false;
    if (t.suggestion && t.suggestion.state && t.suggestion.state !== 'proposed') return false; // you already decided, so Michael does not ask again
    const same = t.suggestion && t.suggestion.state === 'proposed' && t.suggestion.agentId === s.agentId && t.suggestion.reason === s.reason;
    if (same) return false;
    if (t.suggestion && t.suggestion.state === 'confirmed' && t.suggestion.agentId === s.agentId) return false;
    t.suggestion = { agentId: s.agentId, confidence: s.confidence, reason: s.reason, at: now, state: 'proposed' };
    const name = s.agentId ? (agents.find(a => a.id === s.agentId) || {}).name : '';
    (t.history = t.history || []).push({ t: now, text: name ? `Michael suggests ${name}. ${s.reason} Waiting for your confirmation.` : `Michael has no specialist to suggest. ${s.reason}` });
    return true;
  }

  // Only these two change an assignment, and both are your decision.
  function confirm(t, agentId, agents, now) {
    const proposedId = t.suggestion ? t.suggestion.agentId : null;
    const name = id => (id ? (agents.find(a => a.id === id) || {}).name || id : 'nobody');
    const prev = t.assignee || '';
    t.assignee = agentId || ''; t.touchedAt = now;
    const how = agentId && agentId === proposedId ? 'confirmed' : agentId ? (proposedId ? 'changed' : 'assigned') : 'kept';
    t.suggestion = { ...(t.suggestion || {}), state: how, chosen: agentId || '', decidedAt: now };
    const text = how === 'confirmed' ? `You confirmed Michael's suggestion: assigned to ${name(agentId)}.`
      : how === 'changed' ? `You chose ${name(agentId)} instead of Michael's suggestion (${name(proposedId)}).`
      : how === 'assigned' ? `You assigned this task to ${name(agentId)}. Michael had no suggestion.`
      : `You kept this task unassigned${prev ? ` (it was ${name(prev)})` : ''}.`;
    (t.history = t.history || []).push({ t: now, text });
    return how;
  }

  return { review, lines, propose, recordProposal, confirm, dueInfo, iso, isWorker };
});
