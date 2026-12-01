// Whiskers core: processing, context, status, duplicates, corrections, daily summary.
// Pure logic: no DOM, no network, and nothing here can send or reply to a message.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./whiskers-lang.js'));
  else root.WhiskersCore = factory(root.WhiskersLang);
})(this, function (Lang) {
  const SOURCE_LABEL = 'WhatsApp – Nienke';
  const DEFAULT_OWNER = { chatId: 'chat-nienke', name: 'Nienke Budde', short: 'Nienke' };
  const STATUS_LABEL = { pending: 'Pending', in_progress: 'In progress', awaiting_approval: 'Awaiting approval', completed: 'Completed' };
  const PRIO_RANK = { Low: 0, Normal: 1, High: 2 };
  const fmtShort = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const isWA = t => t.source === SOURCE_LABEL;
  const isOpen = t => t.status !== 'completed' && !t.archived;
  const short = (t, n = 70) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

  function emptyState() {
    return {
      processed: {}, reviews: [], log: [], notifications: [], recent: [], removed: [],
      learned: { rules: [], examples: [], distinct: [] },
      summaries: {}, lastSummaryDate: '', lastImport: null,
      settings: { demoMode: true, coworkers: ['John'], followUp: { enabled: true, days: 14 } },
    };
  }
  // Fill in anything an older saved file does not have.
  function normalizeState(raw) {
    const s = Object.assign(emptyState(), raw || {});
    s.learned = Object.assign({ rules: [], examples: [], distinct: [] }, s.learned);
    s.settings = Object.assign({ demoMode: true, coworkers: ['John'] }, s.settings);
    s.settings.followUp = Object.assign({ enabled: true, days: 14 }, s.settings.followUp);
    s.settings.watch = Object.assign({ myNames: [], activity: [] }, s.settings.watch);   // optional export-folder watching: your own names, and a short log
    return s;
  }

  // ---------- similarity (shared by duplicates and learning) ----------
  const hasId = t => /\d/.test(t) && t.length >= 3;
  const tokens = text => new Set(Lang.contentWords(text).map(Lang.stem));
  const normalize = text => Lang.contentWords(text).map(Lang.stem).sort().join(' ');
  function similarity(a, b) {
    const A = tokens(a), B = tokens(b);
    if (!A.size || !B.size) return { score: 0, shared: 0, rule: 'none' };
    const inter = [...A].filter(x => B.has(x));
    const union = new Set([...A, ...B]).size;
    const jac = inter.length / union, overlap = inter.length / Math.min(A.size, B.size);
    if (jac >= 0.6) return { score: jac, shared: inter.length, rule: 'same' };
    if (inter.some(hasId) && inter.length >= 2) return { score: Math.max(jac, 0.6), shared: inter.length, rule: 'same' };
    if (overlap >= 0.8 && inter.length >= 3) return { score: overlap, shared: inter.length, rule: 'same' };
    if (jac >= 0.45 && inter.length >= 3) return { score: jac, shared: inter.length, rule: 'maybe' };
    return { score: jac, shared: inter.length, rule: 'none' };
  }
  // Looser: does a short phrase ("the contract", "treinkaartjes") refer to this task?
  function nounMatch(text, task) {
    const A = Lang.nounTokens(text);
    if (!A.size) return 0;
    const B = Lang.nounTokens([task.title, ...(task.sourceMessages || []).map(partOf)].join(' '));
    const shared = [...A].filter(x => B.has(x)).length;
    return shared >= 2 || (shared === 1 && A.size === 1) ? shared / A.size + shared * 0.01 : 0; // two shared nouns, or a one-word reference like "the contract"
  }

  // ---------- corrections Whiskers has learned ----------
  function learnedDecision(text, learned) {
    const lower = text.toLowerCase();
    for (const r of [...learned.rules].reverse()) if (r.phrase && lower.includes(r.phrase.toLowerCase())) return { action: r.type === 'task' ? 'task' : 'chat', why: `your rule "${r.phrase}"` };
    const norm = normalize(text);
    for (const ex of [...learned.examples].reverse()) {
      const hit = ex.exact ? norm && norm === normalize(ex.text) : similarity(text, ex.text).rule === 'same';
      if (hit) return { action: ex.label === 'task' ? 'task' : 'chat', why: ex.exact ? 'your earlier correction of this exact message' : 'your earlier correction of a similar message' };
    }
    return null;
  }
  function teach(state, { label, text, scope, phrase, now }) {
    const L = state.learned, made = [];
    const ex = { id: `l-${now}-${L.examples.length}`, label, text, exact: scope === 'exact', createdAt: now };
    L.examples = L.examples.filter(e => !(e.label !== label && normalize(e.text) === normalize(text) && e.exact === ex.exact)); // a newer correction replaces an older opposite one
    if (!L.examples.some(e => e.label === label && e.exact === ex.exact && normalize(e.text) === normalize(text))) { L.examples.push(ex); made.push(ex.id); }
    const ph = (phrase || '').trim();
    if (ph && !L.rules.some(r => r.type === (label === 'task' ? 'task' : 'ignore') && r.phrase.toLowerCase() === ph.toLowerCase())) {
      const rule = { id: `r-${now}-${L.rules.length}`, type: label === 'task' ? 'task' : 'ignore', phrase: ph, createdAt: now }; L.rules.push(rule); made.push(rule.id);
    }
    L.examples = L.examples.slice(-200); L.rules = L.rules.slice(-100);
    return made;
  }
  function forget(state, id) {
    const L = state.learned;
    L.rules = L.rules.filter(r => r.id !== id); L.examples = L.examples.filter(e => e.id !== id); L.distinct = L.distinct.filter(d => d.id !== id);
  }
  const isDistinct = (state, a, b) => state.learned.distinct.some(d => (normalize(d.a) === normalize(a) && normalize(d.b) === normalize(b)) || (normalize(d.a) === normalize(b) && normalize(d.b) === normalize(a)));
  const markDistinct = (state, a, b, now) => { if (!isDistinct(state, a, b)) state.learned.distinct.push({ id: `d-${now}-${state.learned.distinct.length}`, a, b }); };

  // ---------- helpers on tasks ----------
  const partOf = m => m.part || m.text; // the sentence a task came from, not the whole message
  const taskText = t => [t.title, ...(t.sourceMessages || []).map(partOf)].join(' ');

  function mergeIntoTask(task, item, msg, now, note) {
    if (!task.sourceMessages) task.sourceMessages = [];
    if (task.sourceMessages.some(m => m.id === msg.id)) return {}; // this exact message is already on the task
    task.sourceMessages.push({ id: msg.id, text: msg.text, at: msg.at, note: note || 'Repeated request' });
    task.history.push({ t: now, text: `${SOURCE_LABEL} repeated this request (${fmtShort(msg.at)}). Not added as a new task.` });
    if (item && PRIO_RANK[item.priority] > PRIO_RANK[task.priority]) { task.history.push({ t: now, text: `Priority raised to ${item.priority} (urgent wording in the repeat)` }); task.priority = item.priority; }
    // A deadline is never added or changed on its own. It becomes a question for you in Needs review.
    if (item && item.due && item.due !== task.due) {
      const text = item.deadlineText || item.due;
      task.history.push({ t: now, text: `The repeat mentions ${task.due ? 'a different' : 'a'} deadline: ${text}. It was NOT applied. It is waiting for your confirmation in Needs review.` });
      return { deadlineProposal: { due: item.due, text, current: task.due || '' } };
    }
    return {};
  }

  // Ask before touching a deadline. Idempotent: the same message never asks twice.
  function proposeDeadline(state, task, proposal, msg, now) {
    const id = `r-${msg.id}-dl-${task.id}`;
    const existing = state.reviews.find(r => r.id === id);
    if (existing) return existing;
    const fmtDue = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const why = proposal.current
      ? `Nienke mentioned a different deadline (${proposal.text}) for "${short(task.title, 50)}". Your task says ${fmtDue(proposal.current)}. Change it to ${fmtDue(proposal.due)}?`
      : `Nienke mentioned a deadline (${proposal.text}) for "${short(task.title, 50)}", which has none. Set it to ${fmtDue(proposal.due)}?`;
    const review = { id, kind: 'deadline', status: 'open', createdAt: now, reason: why, messages: [{ id: msg.id, text: msg.text, at: msg.at }], suggestion: null, similarTo: { taskId: task.id, title: task.title, kind: 'deadline' },
      taskId: task.id, proposedDue: proposal.due, deadlineText: proposal.text, currentDue: proposal.current };
    state.reviews.unshift(review);
    notify(state, { kind: 'review', title: short(why, 90), reviewId: id }, now);
    return review;
  }
  // Only your click applies it.
  function applyDeadlineReview(review, task, ctx) {
    const from = task.due;
    task.due = review.proposedDue; task.deadlineText = review.deadlineText; task.touchedAt = ctx.now;
    task.history.push({ t: ctx.now, text: `You approved the deadline: ${from || 'none'} to ${review.proposedDue} (${review.deadlineText}).` });
    review.status = 'converted'; review.resolvedAt = ctx.now; review.taskId = task.id;
  }

  function buildTask(item, msg, ctx, idx, prevText) {
    return {
      id: `wa-${msg.id}-${idx}`,
      title: item.title, category: item.category || 'Admin',
      description: item.deadlineText ? `Deadline mentioned: "${item.deadlineText}"` : '',
      notes: '', assignee: '', status: 'pending', priority: item.priority || 'Normal', due: item.due || '',
      external: false, output: '', proposedAction: '', feedback: '',
      source: SOURCE_LABEL, sourceMessages: [{ id: msg.id, text: msg.text, at: msg.at, part: item.sentence }], updates: [],
      context: prevText || '', deadlineText: item.deadlineText || '', lang: item.lang || 'en',
      forWho: ['other', 'both', 'shared'].includes(item.for) ? item.for : 'me', forName: item.forName || '', reminder: !!item.reminder,
      detection: { confidence: item.confidence || 'high', reasons: item.reasons || [] },
      history: [{ t: ctx.now, text: `Detected by Whiskers from the chat message of ${fmtShort(msg.at)} (${item.confidence === 'medium' ? 'indirect or inferred wording, please double-check' : item.confidence === 'confirmed' ? 'confirmed by your correction' : 'clear request'})` }],
    };
  }

  function setStatus(task, to, why, msg, ctx, role) {
    const from = task.status;
    task.status = to;
    task.history.push({ t: ctx.now, text: `Whiskers set this to ${STATUS_LABEL[to]} from the chat (${fmtShort(msg.at)}): "${short(msg.text, 90)}"${why ? '. ' + why : ''}` });
    (task.updates = task.updates || []).push({ at: msg.at, text: msg.text, role, set: to });
    return from;
  }

  function notify(state, n, now) {
    state.notifications.unshift({ id: `n-${now}-${Math.random().toString(36).slice(2, 6)}`, at: now, read: false, ...n });
    state.notifications.length = Math.min(state.notifications.length, 40);
  }

  // ---------- scope ----------
  // Only the exported 1:1 conversation with Nienke is processed. Her messages can create tasks. Your own messages in
  // that same chat are used only as context and to see whether a task is done or in progress. Everything else is dropped.
  function inScope(msg, owner) {
    return msg.chatType === 'direct' && msg.chatId === owner.chatId && (msg.role === 'nienke' || msg.role === 'me');
  }

  // ---------- main entry ----------
  function processMessages(messages, ctx) {
    const state = ctx.state;
    const owner = { ...DEFAULT_OWNER, ...(ctx.owner || {}) };
    if (!owner.coworkers) owner.coworkers = (state.settings && state.settings.coworkers) || [];
    const counts = { own: 0, discussion: 0, forOthers: 0, read: 0, mine: 0, tasks: 0, duplicates: 0, reviews: 0, chat: 0, skipped: 0, alreadySeen: 0, followups: 0, statusUpdates: 0, attachments: 0, learned: 0 };
    const created = [], reviewed = [], entries = [];
    const log = e => { entries.push(e); state.log.unshift(e); state.log.length = Math.min(state.log.length, 120); };
    const taskById = id => ctx.tasks.find(t => t.id === id);

    const sorted = messages.map((m, i) => [m, i]).sort((a, b) => a[0].at - b[0].at || a[1] - b[1]).map(x => x[0]);

    const contextFor = msg => {
      const win = state.recent.filter(r => r.at <= msg.at && msg.at - r.at <= 12 * 3600e3).slice(-8);
      let antecedent = '';
      for (let i = win.length - 1; i >= 0 && !antecedent; i--) antecedent = win[i].np || '';
      const last = [...win].reverse().find(r => r.role === 'nienke');
      let prevRequest = null;
      if (last && msg.at - last.at <= 15 * 60e3 && last.taskIds.length) { const t = taskById(last.taskIds[last.taskIds.length - 1]); if (t) prevRequest = { title: t.title, text: last.text }; }
      const prevText = last && msg.at - last.at <= 10 * 60e3 ? last.text : '';
      return { antecedent, prevRequest, prevText, win };
    };

    // Which task does a message talk about? By the words it uses, otherwise by what was discussed just before.
    const resolveTarget = (objTokens, cx, msg, wordsOnly, includeArchived) => {
      const waTasks = ctx.tasks.filter(isWA).filter(t => includeArchived || !t.archived);
      if (objTokens.length) {
        const scored = waTasks.map(t => [t, nounMatch(objTokens.join(' '), t)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
        if (scored.length === 1 || (scored.length > 1 && scored[0][1] > scored[1][1])) return { task: scored[0][0], how: 'words' };
        if (scored.length > 1) return { ambiguous: scored.map(x => x[0]) };
      }
      if (wordsOnly) return {};
      const recentTasks = []; let age = 0;
      for (const r of [...cx.win].reverse().slice(0, 6)) {
        if (msg.at - r.at > 48 * 3600e3) break;
        for (const id of r.taskIds) { const t = taskById(id); if (t && !recentTasks.includes(t) && (includeArchived || !t.archived)) recentTasks.push(t); }
        if (recentTasks.length) { age = msg.at - r.at; break; }
      }
      if (recentTasks.length === 1) return { task: recentTasks[0], how: 'recent', age };
      if (recentTasks.length > 1) return { ambiguous: recentTasks, age };
      return {};
    };

    const addReview = (r, why, msg, entryId, extra = {}) => {
      const existing = state.reviews.find(x => x.id === `r-${entryId}`);
      if (existing) return existing; // the same message was seen before, nothing new to ask
      const review = { id: `r-${entryId}`, kind: 'task', status: 'open', createdAt: ctx.now, reason: why, messages: [{ id: msg.id, text: msg.text, at: msg.at }], suggestion: null, similarTo: null, ...r };
      state.reviews.unshift(review); reviewed.push(review); counts.reviews++;
      log({ id: entryId, msgId: msg.id, at: msg.at, text: extra.text || msg.text, outcome: 'review', reviewId: review.id, reason: why });
      notify(state, { kind: 'review', title: short(why, 80), reviewId: review.id }, ctx.now);
      return review;
    };

    const findMatch = (text, msgId) => {
      let best = null;
      const consider = (kind, target, text2) => {
        if ((target.sourceMessages || target.messages || []).some(m => m.id === msgId)) return; // same message, a different sentence
        const r = similarity(text, text2);
        if (r.rule === 'none') return;
        if (isDistinct(state, text, text2)) return;
        if (!best || r.score > best.score) best = { kind, target, ...r };
      };
      for (const t of ctx.tasks) {
        if (isWA(t) && isOpen(t)) consider('open_wa', t, taskText(t));
        else if (isWA(t)) consider(t.archived ? 'archived_wa' : 'completed_wa', t, taskText(t));
        else if (isOpen(t)) consider('open_other', t, t.title);
      }
      for (const r of state.reviews) if (r.status === 'open' && r.kind === 'task') consider('open_review', r, r.messages.map(m => m.text).join(' ') + ' ' + ((r.suggestion && r.suggestion.title) || ''));
      return best;
    };

    // ----- Nienke's messages -----
    // A message that is already attached to a task or a review has been dealt with, whatever Whiskers remembers.
    const handledBy = msg => ctx.tasks.find(t => (t.sourceMessages || []).some(m => m.id === msg.id))
      || state.reviews.find(r => r.messages.some(m => m.id === msg.id));
    const handleNienke = (msg, rec) => {
      const prior = handledBy(msg);
      if (prior) { counts.alreadySeen++; if (prior.sourceMessages) rec.taskIds.push(prior.id); return; }
      counts.read++;
      const cx = contextFor(msg);
      const decision = learnedDecision(msg.text, state.learned);
      let { items, chatReason, lang } = Lang.classifyMessage(msg, msg.at, owner, cx);

      if (decision && decision.action === 'chat') {
        counts.chat++; counts.learned++;
        log({ id: `${msg.id}-0`, msgId: msg.id, at: msg.at, text: msg.text, outcome: 'chat', reason: `Ignored because of ${decision.why}`, learned: true });
        return;
      }
      if (decision && decision.action === 'task') {
        counts.learned++;
        if (!items.some(i => i.kind === 'task' || i.kind === 'followup')) {
          const sg = items.find(i => i.kind === 'unclear' && i.suggestion);
          const s = sg ? sg.suggestion : suggestFromText(msg.text, msg.at, owner);
          items = [{ kind: 'task', sentence: msg.text, title: s.title, due: s.due, priority: s.priority, category: s.category, deadlineText: s.deadlineText, confidence: 'confirmed', reasons: [`Made a task because of ${decision.why}`], lang }];
        }
      }

      // status signals from Nienke: she cancels, or thanks you for finishing something
      let statusHandled = false;
      for (const sig of Lang.statusSignals(msg.text, 'nienke')) {
        const target = resolveTarget(sig.obj, cx, msg);
        const t = target.task && (target.how === 'words' || target.age <= 3 * 3600e3) ? target.task : null;
        if (!t || t.status === 'completed') continue;
        if (sig.type === 'cancel') {
          addReview({ kind: 'status', taskId: t.id, proposedStatus: 'completed', similarTo: { taskId: t.id, title: t.title, kind: 'cancel' } }, `Nienke says "${t.title}" is no longer needed. Mark it completed?`, msg, `${msg.id}-c`, { text: sig.text }); statusHandled = true;
        } else if (sig.type === 'done') {
          addReview({ kind: 'status', taskId: t.id, proposedStatus: 'completed', similarTo: { taskId: t.id, title: t.title, kind: 'thanks' } }, `Nienke thanked you for "${t.title}". Is it completed?`, msg, `${msg.id}-t`, { text: sig.text }); statusHandled = true;
        }
      }

      if (!items.length) {
        if (statusHandled) return;
        counts.chat++;
        log({ id: `${msg.id}-0`, msgId: msg.id, at: msg.at, text: msg.text, outcome: 'chat', reason: chatReason });
        return;
      }

      items.forEach((item, idx) => {
        const entryId = `${msg.id}-${idx}`;
        const sentenceText = items.length > 1 ? item.sentence : msg.text;

        if (item.kind === 'own' || item.kind === 'discussion') {
          counts[item.kind]++;
          log({ id: entryId, msgId: msg.id, at: msg.at, text: sentenceText, outcome: item.kind, reason: item.reasons[0] });
          return;
        }

        if (item.kind === 'followup') {
          const objTok = item.obj ? [...Lang.nounTokens(item.obj)] : [];
          const target = resolveTarget(objTok, cx, msg, false, true);
          const t = target.task || (target.ambiguous && target.ambiguous.length === 1 && target.ambiguous[0]);
          if (t && isOpen(t)) {
            if (!t.sourceMessages) t.sourceMessages = [];
            if (t.sourceMessages.some(m => m.id === msg.id)) { rec.taskIds.push(t.id); return; } // already noted
            t.sourceMessages.push({ id: msg.id, text: msg.text, at: msg.at, note: 'Follow-up' });
            t.history.push({ t: ctx.now, text: `Nienke followed up (${fmtShort(msg.at)}): "${short(sentenceText, 90)}"` });
            counts.followups++; rec.taskIds.push(t.id);
            log({ id: entryId, msgId: msg.id, at: msg.at, text: sentenceText, outcome: 'followup', taskId: t.id, reason: `Follow-up on "${t.title}". No new task.` });
            notify(state, { kind: 'followup', title: `Nienke followed up: ${short(t.title, 60)}`, taskId: t.id }, ctx.now);
            return;
          }
          if (t) { // completed
            addReview({ kind: 'status', taskId: t.id, proposedStatus: 'pending', similarTo: { taskId: t.id, title: t.title, kind: 'completed_wa' } }, `Nienke followed up on "${t.title}", which ${t.archived ? 'you archived. Restore it' : 'is marked completed. Reopen it'}?`, msg, entryId, { text: sentenceText });
            return;
          }
          if (!item.obj) { addReview({ suggestion: null }, 'Asks for an update, but it is not clear on what', msg, entryId, { text: sentenceText }); return; }
          item = { ...item, kind: 'task', title: (item.lang === 'nl' ? 'Status checken: ' : 'Check status: ') + item.obj, confidence: 'medium', priority: Lang.detectPriority(item.sentence, '', msg.at), category: Lang.detectCategory(item.sentence), due: '', deadlineText: '', reasons: ['Asks for an update on something not yet on your board'] };
        }

        // "I still haven't heard from Sam about the contract": is this about something already on the board?
        if (item.kind === 'task' && item.indirect && item.objText) {
          const target = resolveTarget([...Lang.nounTokens(item.objText)], cx, msg, true, true);
          const t = target.task;
          if (t && isOpen(t)) {
            if (!t.sourceMessages) t.sourceMessages = [];
            if (t.sourceMessages.some(m => m.id === msg.id)) { rec.taskIds.push(t.id); return; } // already noted
            t.sourceMessages.push({ id: msg.id, text: msg.text, at: msg.at, note: 'Follow-up' });
            t.history.push({ t: ctx.now, text: `Nienke followed up (${fmtShort(msg.at)}): "${short(sentenceText, 90)}"` });
            counts.followups++; rec.taskIds.push(t.id);
            log({ id: entryId, msgId: msg.id, at: msg.at, text: sentenceText, outcome: 'followup', taskId: t.id, reason: `Follow-up on "${t.title}". No new task.` });
            notify(state, { kind: 'followup', title: `Nienke followed up: ${short(t.title, 60)}`, taskId: t.id }, ctx.now);
            return;
          }
          if (t) {
            addReview({ kind: 'status', taskId: t.id, proposedStatus: 'pending', similarTo: { taskId: t.id, title: t.title, kind: 'completed_wa' } }, `Nienke followed up on "${t.title}", which ${t.archived ? 'you archived. Restore it' : 'is marked completed. Reopen it'}?`, msg, entryId, { text: sentenceText });
            return;
          }
        }

        const matchText = item.kind === 'task' ? item.title + ' ' + item.sentence : item.sentence;
        const match = findMatch(matchText, msg.id);
        if (item.kind === 'task' && match && match.rule === 'same' && match.kind === 'open_wa') {
          const merged = mergeIntoTask(match.target, item, msg, ctx.now);
          rec.taskIds.push(match.target.id); counts.duplicates++;
          log({ id: entryId, msgId: msg.id, at: msg.at, text: sentenceText, outcome: 'duplicate', taskId: match.target.id, reason: `Same request as "${match.target.title}". Not added again.${merged.deadlineProposal ? ` A deadline (${merged.deadlineProposal.text}) was mentioned. It was NOT applied: please confirm it in Needs review.` : ''}` });
          if (merged.deadlineProposal) { const rv = proposeDeadline(state, match.target, merged.deadlineProposal, msg, ctx.now); reviewed.push(rv); counts.reviews++; }
          return;
        }
        if (match && match.rule === 'same' && match.kind === 'open_review') {
          match.target.messages.push({ id: msg.id, text: msg.text, at: msg.at });
          counts.duplicates++;
          log({ id: entryId, msgId: msg.id, at: msg.at, text: sentenceText, outcome: 'duplicate', reviewId: match.target.id, reason: 'Same message is already waiting in Needs review.' });
          return;
        }
        if (item.kind === 'task' && !match && taskById(`wa-${msg.id}-${idx}`)) { counts.duplicates++; return; }
        const similar = match && item.kind === 'task' ? {
          taskId: match.kind === 'open_review' ? '' : match.target.id,
          title: match.target.title || (match.target.suggestion && match.target.suggestion.title) || 'Waiting in Needs review',
          kind: match.kind, rule: match.rule,
        } : null;
        if (item.kind === 'task' && !similar) {
          const task = buildTask(item, msg, ctx, idx, cx.prevText);
          ctx.tasks.unshift(task); created.push(task); rec.taskIds.push(task.id); counts.tasks++;
          if (task.forWho === 'other') counts.forOthers++;
          log({ id: entryId, msgId: msg.id, at: msg.at, text: sentenceText, outcome: 'task', taskId: task.id, title: task.title, reason: item.reasons.join('. ') });
          notify(state, { kind: 'task', title: task.title, taskId: task.id }, ctx.now);
          return;
        }
        const why = similar
          ? (similar.kind === 'archived_wa' ? `Similar to a task you archived: "${similar.title}". Is this a new request?`
            : similar.kind === 'completed_wa' ? `Similar to a task you already completed: "${similar.title}". Is this a new request?`
            : similar.kind === 'open_other' ? `May already be on your board: "${similar.title}"`
            : `Might be the same as "${similar.title}"`)
          : item.reasons[0];
        addReview({
          suggestion: item.kind === 'task' ? { title: item.title, due: item.due, priority: item.priority, category: item.category, deadlineText: item.deadlineText } : item.suggestion,
          similarTo: similar, confidence: item.confidence || null,
        }, why, msg, entryId, { text: sentenceText });
      });
    };

    // ----- your own messages: context and status only, never a new task -----
    // A change is made on its own only when the reply names the task, or is a very short "Done" right after one request.
    // Anything less certain becomes a question for you, or is ignored.
    const handleMine = (msg, rec) => {
      counts.mine++;
      const cx = contextFor(msg);
      const sigs = Lang.statusSignals(msg.text, 'me');
      if (!sigs.length) return;
      const sig = sigs.find(s => s.type === 'done') || sigs[0];
      const target = resolveTarget(sig.obj, cx, msg);
      const text = short(msg.text, 90);
      const to = sig.type === 'done' ? 'completed' : 'in_progress';
      const apply = (t, how) => {
        const next = to === 'completed' ? 'completed' : (t.status === 'pending' ? 'in_progress' : t.status);
        rec.taskIds.push(t.id);
        if (next === t.status) return;
        const prev = setStatus(t, next, how, msg, ctx, 'me');
        counts.statusUpdates++;
        log({ id: `${msg.id}-s`, msgId: msg.id, at: msg.at, text: msg.text, outcome: 'status', taskId: t.id, status: next, prevStatus: prev, reason: `You said it is ${next === 'completed' ? 'done' : 'in progress'}: "${t.title}" is now ${STATUS_LABEL[next]}.` });
        notify(state, { kind: 'status', title: `${STATUS_LABEL[next]}: ${short(t.title, 55)}`, taskId: t.id }, ctx.now);
      };
      const ask = t => {
        if (!t || t.status === 'completed' || sig.type !== 'done') return;
        addReview({ kind: 'status', taskId: t.id, proposedStatus: 'completed', similarTo: { taskId: t.id, title: t.title, kind: 'status_guess' } }, `You wrote "${text}". Is "${t.title}" done?`, msg, `${msg.id}-s`, { text: msg.text });
      };
      if (target.task && target.how === 'words') return apply(target.task, 'Matched by the words you used');
      if (target.task && target.how === 'recent') {
        if (sig.obj.length) { rec.taskIds.push(target.task.id); return; } // it names something else: not a reason to touch this task
        const veryShort = sig.wordCount <= 8 && target.age <= 3 * 3600e3;
        if (sig.type === 'done' && veryShort) return apply(target.task, 'Matched to the request just before it');
        rec.taskIds.push(target.task.id); return; // not clear enough to touch a task, and not worth a question
      }
      // the words fit several tasks: that is worth a question. A guess from "the last request" is not.
      if (target.ambiguous && target.ambiguous.length) {
        if (target.age === undefined) ask(target.ambiguous[0]);
        else if (sig.type === 'done' && !sig.obj.length && sig.wordCount <= 8 && target.age <= 3 * 3600e3) ask(target.ambiguous[0]); // a bare "Done" right after a message with several requests
      }
    };

    for (const msg of sorted) {
      if (!inScope(msg, owner)) { counts.skipped++; continue; }
      if (state.processed[msg.id]) { counts.alreadySeen++; continue; }
      const rec = { id: msg.id, at: msg.at, role: msg.role, text: msg.attachment ? '[attachment]' : msg.text, np: msg.attachment ? '' : Lang.lastNounPhrase(msg.text), taskIds: [] };
      if (msg.attachment) { counts.attachments++; }
      else if (msg.role === 'nienke') handleNienke(msg, rec);
      else handleMine(msg, rec);
      state.processed[msg.id] = { at: ctx.now };
      state.recent.push(rec);
      state.recent = state.recent.slice(-60);
    }
    let kept = 0; state.reviews = state.reviews.filter(r => r.status === 'open' || ++kept <= 100); // never drop a question you have not answered
    return { counts, created, reviewed, entries };
  }

  // ---------- resolving reviews (your decisions) ----------
  function taskFromReview(review, ctx) {
    const sg = review.suggestion || {};
    const m = review.messages[0];
    const title = sg.title || short(m.text, 80);
    const task = {
      id: `wa-${review.id.replace(/^r-/, '')}-c`, title, category: sg.category || 'Admin', description: sg.deadlineText ? `Deadline mentioned: "${sg.deadlineText}"` : '',
      notes: '', assignee: '', status: 'pending', priority: sg.priority || 'Normal', due: sg.due || '', external: false,
      output: '', proposedAction: '', feedback: '', source: SOURCE_LABEL,
      sourceMessages: review.messages.map(x => ({ ...x })), updates: [], context: '', deadlineText: sg.deadlineText || '',
      detection: { confidence: 'confirmed', reasons: ['You confirmed this from Needs review'] },
      history: [{ t: ctx.now, text: `Created by you from Needs review (${review.reason})` }],
    };
    review.status = 'converted'; review.resolvedAt = ctx.now; review.taskId = task.id;
    ctx.tasks.unshift(task);
    return task;
  }
  function mergeReview(review, task, ctx) {
    let proposal = null;
    for (const m of review.messages) { const r = mergeIntoTask(task, review.suggestion, m, ctx.now, 'Added from Needs review'); if (r.deadlineProposal) proposal = { p: r.deadlineProposal, m }; }
    review.status = 'merged'; review.resolvedAt = ctx.now; review.taskId = task.id;
    if (proposal && ctx.state) proposeDeadline(ctx.state, task, proposal.p, proposal.m, ctx.now); // still asks first
    return { deadlineProposal: proposal ? proposal.p : null };
  }
  function dismissReview(review, ctx) {
    review.status = 'dismissed'; review.resolvedAt = ctx.now;
    if (review.kind === 'deadline' && ctx.tasks) { const t = ctx.tasks.find(x => x.id === review.taskId); if (t) t.history.push({ t: ctx.now, text: `You kept the deadline as it was (${t.due || 'none'}). The mentioned deadline ${review.deadlineText} was not applied.` }); }
  }
  // status reviews: apply the proposed status
  function applyStatusReview(review, task, ctx) {
    const from = task.status;
    if (task.archived) { task.archived = false; task.archivedAt = 0; }
    task.status = review.proposedStatus;
    task.history.push({ t: ctx.now, text: `You confirmed: ${STATUS_LABEL[from]} to ${STATUS_LABEL[task.status]} (${review.reason})` });
    review.status = 'converted'; review.resolvedAt = ctx.now; review.taskId = task.id;
  }

  function suggestFromText(text, nowMs, owner) {
    const { items } = Lang.classifyMessage({ text }, nowMs, owner || DEFAULT_OWNER, {});
    const i = items.find(x => x.kind === 'task') || items[0];
    if (i && i.kind === 'task') return { title: i.title, due: i.due, priority: i.priority, category: i.category, deadlineText: i.deadlineText };
    if (i && i.suggestion) return i.suggestion;
    const dl = Lang.parseDeadline(text, nowMs);
    return { title: short(text, 80), due: dl.exact ? dl.due : '', priority: Lang.detectPriority(text, dl.due, nowMs), category: Lang.detectCategory(text), deadlineText: dl.found ? dl.phrase : '' };
  }

  // ---------- corrections that change the board ----------
  // "This was not a task": take it off the board (kept so you can undo) and teach Whiskers.
  function rejectTask(state, tasks, taskId, { scope, phrase, now }) {
    const i = tasks.findIndex(t => t.id === taskId); if (i < 0) return null;
    const [task] = tasks.splice(i, 1);
    const text = (task.sourceMessages && task.sourceMessages[0] && task.sourceMessages[0].text) || task.title;
    const removedId = `x-${now}`;
    state.removed.unshift({ id: removedId, at: now, task });
    state.removed.length = Math.min(state.removed.length, 20);
    const lessonIds = teach(state, { label: 'chat', text, scope, phrase, now });
    state.removed[0].lessonIds = lessonIds;
    for (const e of state.log) if (e.taskId === taskId) { e.outcome = 'chat'; e.reason = 'You said this is not a task'; e.removedId = removedId; delete e.taskId; }
    return task;
  }
  function restoreRemoved(state, tasks, removedId) {
    const i = state.removed.findIndex(r => r.id === removedId); if (i < 0) return null;
    const [r] = state.removed.splice(i, 1);
    tasks.unshift(r.task);
    for (const e of state.log) if (e.removedId === removedId) { e.outcome = 'task'; e.taskId = r.task.id; e.reason = 'Restored by you'; delete e.removedId; }
    for (const id of r.lessonIds || []) forget(state, id); // undoing also forgets what it taught
    return r.task;
  }
  // "This is not a duplicate": give the repeated message its own task and remember the pair.
  function splitDuplicate(state, tasks, entry, ctx) {
    const target = tasks.find(t => t.id === entry.taskId); if (!target) return null;
    const msgText = entry.text;
    target.sourceMessages = (target.sourceMessages || []).filter(m => m.id !== entry.msgId);
    target.history.push({ t: ctx.now, text: 'You said the repeated message is a separate request, so it was moved to its own task.' });
    markDistinct(state, msgText, taskText(target), ctx.now);
    const sg = suggestFromText(msgText, entry.at, DEFAULT_OWNER);
    const review = { id: `r-${entry.id}-d`, status: 'open', reason: 'You said this is not a duplicate', messages: [{ id: entry.msgId, text: msgText, at: entry.at }], suggestion: sg };
    const task = taskFromReview(review, { tasks, now: ctx.now });
    entry.outcome = 'task'; entry.taskId = task.id; entry.title = task.title; entry.reason = 'Separate task, as you asked';
    return task;
  }
  // Undo a status Whiskers set from the conversation.
  function undoStatus(state, tasks, entry, ctx) {
    const t = tasks.find(x => x.id === entry.taskId); if (!t || !entry.prevStatus) return null;
    t.status = entry.prevStatus;
    t.history.push({ t: ctx.now, text: `You undid the status change Whiskers made (back to ${STATUS_LABEL[entry.prevStatus]}).` });
    entry.outcome = 'chat'; entry.reason = 'You undid this status change'; delete entry.taskId;
    return t;
  }

  // ---------- old tasks: "Needs follow-up" and archive ----------
  // Nothing here completes a task. An old task is only flagged. You decide: keep waiting, mark completed, or archive.
  const DAY = 864e5;
  const lastTouched = t => Math.max(0, t.touchedAt || 0, ...(t.sourceMessages || []).map(m => m.at || 0), ...(t.updates || []).map(u => u.at || 0));
  function ageDays(task, now) { const lt = lastTouched(task); return lt ? Math.max(0, Math.floor((now - lt) / DAY)) : 0; }
  function refreshFollowUps(tasks, settings, now) {
    const f = (settings && settings.followUp) || { enabled: false, days: 14 };
    let flagged = 0, cleared = 0;
    for (const t of tasks) {
      if (!isWA(t)) continue;
      const age = ageDays(t, now);
      const open = (t.status === 'pending' || t.status === 'in_progress') && !t.archived;
      const snoozed = t.snoozedUntil && t.snoozedUntil > now;
      const should = !!(f.enabled && f.days > 0 && open && !snoozed && age >= f.days);
      if (should && !t.needsFollowUp) {
        t.needsFollowUp = true; t.followUpSince = now;
        t.history.push({ t: now, text: `Flagged as Needs follow-up: no news about this for ${age} days. Nothing was changed.` }); flagged++;
      } else if (!should && t.needsFollowUp) { t.needsFollowUp = false; cleared++; }
    }
    return { flagged, cleared };
  }
  function keepWaiting(task, days, now) {
    task.snoozedUntil = now + days * DAY; task.needsFollowUp = false;
    task.history.push({ t: now, text: `You chose to keep waiting. Whiskers will look at it again in ${days} days.` });
  }
  function archiveTask(task, now) {
    task.archived = true; task.archivedAt = now; task.needsFollowUp = false;
    task.history.push({ t: now, text: 'Archived by you (no longer relevant). It was not marked completed.' });
  }
  function restoreTask(task, now) {
    task.archived = false; task.archivedAt = 0; task.touchedAt = now;
    task.history.push({ t: now, text: 'Restored from the archive by you.' });
  }
  function completeTask(task, now) {
    const from = task.status; task.status = 'completed'; task.needsFollowUp = false; task.touchedAt = now;
    task.history.push({ t: now, text: `Marked completed by you (${STATUS_LABEL[from]} to Completed).` });
  }
  const bulkArchive = (tasks, ids, now) => { let n = 0; for (const t of tasks) if (ids.includes(t.id) && !t.archived) { archiveTask(t, now); n++; } return n; };
  const bulkKeepWaiting = (tasks, ids, days, now) => { let n = 0; for (const t of tasks) if (ids.includes(t.id)) { keepWaiting(t, days, now); n++; } return n; };

  // ---------- daily summary ----------
  const dayKey = ms => Lang.iso(new Date(ms));
  function buildSummary(tasks, state, nowMs) {
    const wa = tasks.filter(isWA).filter(t => !t.archived);
    const open = wa.filter(isOpen).filter(t => t.forWho !== 'other');
    const forOthers = wa.filter(isOpen).filter(t => t.forWho === 'other');
    const today = dayKey(nowMs), tomorrow = dayKey(nowMs + 864e5);
    const weekEnd = dayKey(nowMs + 7 * 864e5);
    const prio = t => -PRIO_RANK[t.priority];
    const byDue = (a, b) => prio(a) - prio(b) || (a.due || '9').localeCompare(b.due || '9');
    const g = { overdue: [], dueToday: [], dueTomorrow: [], thisWeek: [], later: [], noDeadline: [] };
    for (const t of open) {
      if (!t.due) g.noDeadline.push(t);
      else if (t.due < today) g.overdue.push(t);
      else if (t.due === today) g.dueToday.push(t);
      else if (t.due === tomorrow) g.dueTomorrow.push(t);
      else if (t.due <= weekEnd) g.thisWeek.push(t);
      else g.later.push(t);
    }
    Object.values(g).forEach(a => a.sort(byDue));
    const since = nowMs - 24 * 3600e3;
    const firstAt = t => (t.history[0] && t.history[0].t) || 0;
    const newToday = wa.filter(t => firstAt(t) >= since);
    const completedRecently = wa.filter(t => t.status === 'completed' && t.history.some(h => h.t >= since && /completed|Approved by you/i.test(h.text)));
    const reviews = state.reviews.filter(r => r.status === 'open').length;
    const inProgress = open.filter(t => t.status === 'in_progress');
    const counts = { needsFollowUp: open.filter(t => t.needsFollowUp).length, forOthers: forOthers.length, open: open.length, pending: open.filter(t => t.status === 'pending').length, inProgress: inProgress.length, awaiting: open.filter(t => t.status === 'awaiting_approval').length, overdue: g.overdue.length, dueToday: g.dueToday.length, dueTomorrow: g.dueTomorrow.length, noDeadline: g.noDeadline.length, newToday: newToday.length, completedRecently: completedRecently.length, review: reviews };
    const fmtDay = d => new Date(d + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const line = t => `- ${t.title}${t.due ? ` (due ${fmtDay(t.due)})` : ''}${t.priority === 'High' ? ', High priority' : ''}${t.status === 'in_progress' ? ', in progress' : ''}${t.reminder ? ', reminder' : ''}${t.needsFollowUp ? ', needs follow-up' : ''}`;
    const sec = (title, arr) => (arr.length ? [`${title} (${arr.length})`, ...arr.map(line), ''] : []);
    const lines = [
      `Tasks from Nienke, ${new Date(nowMs).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}`,
      `${counts.open} open (${counts.inProgress} in progress), ${counts.overdue} overdue, ${counts.dueToday} due today, ${counts.needsFollowUp} need follow-up, ${counts.review} waiting for your review`, '',
      ...sec('OVERDUE', g.overdue), ...sec('DUE TODAY', g.dueToday), ...sec('DUE TOMORROW', g.dueTomorrow), ...sec('LATER THIS WEEK', g.thisWeek), ...sec('LATER', g.later), ...sec('NO DEADLINE', g.noDeadline),
      ...(forOthers.length ? [`FOR ${[...new Set(forOthers.map(t => t.forName || 'someone else'))].join(' / ').toUpperCase()} (${forOthers.length})`, ...forOthers.map(t => `- ${t.title}${t.due ? ` (due ${fmtDay(t.due)})` : ''}`), ''] : []),
      ...(completedRecently.length ? [`Completed in the last 24 hours (${completedRecently.length})`, ...completedRecently.map(t => `- ${t.title}`), ''] : []),
    ];
    return { date: today, counts, groups: g, forOthers, inProgress, newToday, completedRecently, text: lines.join('\n').trim() };
  }
  // Once per calendar day: remember the numbers and raise one alert.
  function dailyCheck(state, tasks, nowMs) {
    const date = dayKey(nowMs);
    if (state.lastSummaryDate === date) return null;
    const sum = buildSummary(tasks, state, nowMs);
    state.lastSummaryDate = date;
    state.summaries[date] = sum.counts;
    const keys = Object.keys(state.summaries).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 14))) delete state.summaries[k];
    notify(state, { kind: 'summary', title: `Daily summary: ${sum.counts.open} open, ${sum.counts.overdue} overdue, ${sum.counts.dueToday} due today` }, nowMs);
    return sum;
  }

  return {
    notify,
    SOURCE_LABEL, DEFAULT_OWNER, emptyState, normalizeState, processMessages, similarity, nounMatch, normalize,
    taskFromReview, mergeReview, dismissReview, applyStatusReview, applyDeadlineReview, proposeDeadline, suggestFromText,
    teach, forget, learnedDecision, markDistinct, isDistinct, rejectTask, restoreRemoved, splitDuplicate, undoStatus,
    ageDays, refreshFollowUps, keepWaiting, archiveTask, restoreTask, completeTask, bulkArchive, bulkKeepWaiting,
    buildSummary, dailyCheck, fmtShort, parseDeadline: Lang.parseDeadline, classifyMessage: Lang.classifyMessage,
  };
});
