// Whiskers core: pure detection logic, no DOM, no network, no sending.
// Demo mode uses these rules. A real integration would feed the same
// processMessages() with messages from an authorized, read-only source.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.WhiskersCore = factory();
})(this, function () {
  const SOURCE_LABEL = 'WhatsApp – Nienke';
  const DEFAULT_OWNER = { chatId: 'chat-nienke', senderId: 'sender-nienke', name: 'Nienke Budde', short: 'Nienke' };

  // ---------- dates ----------
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const WEEKDAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5 };
  const MONTHS = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
  const PRE = '(?:(?:by|before|until|on|for|due|due on|no later than)\\s+)?';
  const DAYPART = '(?:\\s+(?:morning|afternoon|evening|night))?';
  const MON_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sept|sep|oct|nov|dec)[a-z]*';

  function parseDeadline(text, nowMs) {
    const base = new Date(nowMs); base.setHours(12, 0, 0, 0);
    const plus = n => { const d = new Date(base); d.setDate(d.getDate() + n); return iso(d); };
    const hits = [];
    const add = (re, fn) => { const m = text.match(re); if (m) { const r = fn(m); if (r) hits.push({ phrase: m[0].trim(), index: m.index, exact: true, ...r }); } };

    add(/\b(\d{4})-(\d{2})-(\d{2})\b/, m => ({ due: m[0] }));
    add(new RegExp(`\\b${PRE}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MON_RE}\\b`, 'i'), m => dateFrom(+m[1], MONTHS[m[2].toLowerCase()], base));
    add(new RegExp(`\\b${PRE}${MON_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'), m => dateFrom(+m[2], MONTHS[m[1].toLowerCase()], base));
    add(/\b(?:by|before|until|on|due)?\s*(\d{1,2})[\/.](\d{1,2})(?:[\/.](\d{2,4}))?\b/, m => dateFrom(+m[1], +m[2] - 1, base, m[3]));
    add(new RegExp(`\\b${PRE}(today|tonight|this evening|this afternoon|this morning|eod|end of (?:the )?day)\\b`, 'i'), () => ({ due: plus(0) }));
    add(/\b(?:by|before)\s+(?:noon|\d{1,2}(?::\d{2})?\s?(?:am|pm))\b/i, () => ({ due: plus(0) }));
    add(new RegExp(`\\b${PRE}tomorrow${DAYPART}\\b`, 'i'), () => ({ due: plus(1) }));
    add(new RegExp(`\\b${PRE}(?:in\\s+)?(\\d+)\\s+(day|days|week|weeks)\\b`, 'i'), m => /\bin\b/i.test(m[0]) ? ({ due: plus(+m[1] * (/week/i.test(m[2]) ? 7 : 1)) }) : null);
    add(/\bend of (?:the )?week\b/i, () => { const off = (5 - base.getDay() + 7) % 7; return { due: plus(off) }; });
    add(/\bend of (?:the )?month\b/i, () => ({ due: iso(new Date(base.getFullYear(), base.getMonth() + 1, 0)) }));
    add(new RegExp(`\\b${PRE}(next\\s+|this\\s+|coming\\s+)?(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri)${DAYPART}\\b`, 'i'), m => {
      const target = WEEKDAYS[m[2].toLowerCase()];
      if (m[1] && /next/i.test(m[1])) return { due: '', exact: false }; // "next Friday" is ambiguous, do not guess
      let off = (target - base.getDay() + 7) % 7; if (off === 0) off = 7;
      return { due: plus(off) };
    });
    add(/\b(next week|next month|later this week|this week|sometime|soon|shortly|in a bit)\b/i, () => ({ due: '', exact: false }));

    if (!hits.length) return { found: false, due: '', phrase: '', exact: false, conflict: false };
    const exact = hits.filter(h => h.exact && h.due);
    const dues = [...new Set(exact.map(h => h.due))];
    const best = exact[0] || hits[0];
    return { found: true, due: dues.length === 1 ? dues[0] : '', phrase: best.phrase, phrases: hits.map(h => h.phrase), exact: dues.length === 1, conflict: dues.length > 1 };
  }

  function dateFrom(day, month, base, yearStr) {
    if (day < 1 || day > 31 || month < 0 || month > 11) return null;
    let year = base.getFullYear();
    if (yearStr) { year = +yearStr; if (year < 100) year += 2000; }
    let d = new Date(year, month, day, 12);
    if (d.getMonth() !== month) return null;
    if (!yearStr && d < new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1)) d = new Date(year + 1, month, day, 12);
    return { due: iso(d) };
  }

  const daysUntil = (dueIso, nowMs) => {
    const a = new Date(nowMs); a.setHours(12, 0, 0, 0);
    return Math.round((new Date(dueIso + 'T12:00') - a) / 864e5);
  };

  // ---------- priority and category ----------
  const HIGH_RE = /\b(urgent|urgently|asap|a\.s\.a\.p|immediately|right away|right now|critical|top priority|high priority|as soon as possible|emergency|important)\b|!{2,}/i;
  const LOW_RE = /\b(no rush|no hurry|whenever|when you (?:have|get|find) (?:a )?(?:chance|time|moment)|low priority|not urgent|at your convenience)\b/i;
  function detectPriority(text, due, nowMs) {
    if (LOW_RE.test(text)) return 'Low';
    if (HIGH_RE.test(text)) return 'High';
    if (due && daysUntil(due, nowMs) <= 1) return 'High';
    return 'Normal';
  }
  function detectCategory(text) {
    const t = text.toLowerCase();
    if (/\b(invoice|invoices|receipt|receipts|payment|pay|paid|expense|expenses|bill|vat|refund)\b/.test(t)) return 'Invoices & receipts';
    if (/\b(follow up|follow-up|chase|reply|respond|haven'?t (?:received|heard)|waiting for)\b/.test(t)) return 'Follow-ups';
    if (/\b(post|linkedin|article|blog|carousel|newsletter|content|caption|website)\b/.test(t)) return 'Content';
    if (/\b(file|folder|document|contract|sign|signed|pdf|drive|rename|upload|bio|form)\b/.test(t)) return 'Documents';
    if (/\b(research|look into|find out|compare|investigate|options)\b/.test(t)) return 'Research';
    return 'Admin';
  }

  // ---------- language rules ----------
  const VERBS = 'send|call|phone|book|check|update|prepare|draft|review|share|forward|schedule|arrange|pay|file|order|find|confirm|reply|respond|email|mail|write|sort|organise|organize|upload|print|sign|submit|cancel|move|add|fix|chase|renew|buy|collect|make|create|setup|look|follow|bring|post|publish|invite|translate|proofread|remind|ask|tell|contact|transfer|download|scan|research|compare|finalise|finalize|complete|finish|handle|plan|reserve|register|apply|attach|fill|approve|deliver|return|text|message|reach|pick|set|get|take|put|give|cc|fwd|resend|rebook|reschedule';
  const VERB_SET = new Set(VERBS.split('|'));
  const PRON = new Set(['it', 'that', 'this', 'them', 'those', 'these', 'everything', 'something', 'anything']);
  const PERSONAL = /\b(coffee|lunch|dinner|drinks?|holiday|vacation|weekend|party|movie|walk|birthday|sleep|a break|cake|beer|wine|hug)\b/i;
  const HEDGE = /\b(maybe|perhaps|might|not sure|i wonder|at some point|sometime|eventually|probably|we could|we should probably|should we|what if|one of these days|thinking (?:about|of)|think about)\b/i;
  const TOPIC = /\b(website|invoice|contract|proposal|report|plan|budget|presentation|deck|client|workshop|conference|booking|email|document|schedule|calendar|training|post|article|newsletter|tender|offer|quote|travel|flight|hotel)\b/i;
  const FILLER_START = /^\s*(?:another one|one more thing|one more|quick one|quick question|oh and|and also|also|and|btw|by the way|hey|hi|hello|ok|okay|so|then|oh)\b[\s:,!\-]*/i;
  const STOP = new Set('a an the to of for on in at by and or but with from about as is are was were be been it this that these those i we you me my our your us them they he she his her their please can could would will shall should may might just so if then than also still yet already not no do does did have has had get got need needs want wants asap urgent urgently today tomorrow tonight morning afternoon evening monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri next week any some all more very really nienke when what how who which there here up out over again another one two ok okay hey hi hello thanks thank pls jan feb mar apr may jun jul aug sep sept oct nov dec'.split(' '));

  const splitSentences = text => text
    .split(/\n+|(?<=[.!?])\s+/)
    .map(s => s.replace(/^\s*[-*•\d.)]+\s+/, '').trim())
    .filter(Boolean);

  const stripFillers = s => { let prev; do { prev = s; s = s.replace(FILLER_START, ''); } while (s !== prev); return s; };

  function matchDirect(s0) {
    const s = stripFillers(s0);
    const lower = s.toLowerCase();
    const verbCheck = v => VERB_SET.has(v);
    let m;
    if ((m = lower.match(/\b(?:can|could|would|will)\s+you\s+(?:please\s+|also\s+|just\s+|maybe\s+)*(\w+)/)) && verbCheck(m[1])) return { cue: 'asks "can you"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if ((m = lower.match(/\bplease\s+(?:also\s+)?(\w+)/)) && verbCheck(m[1])) return { cue: 'says "please"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if ((m = lower.match(/\b(?:i need you to|i'd like you to|i would like you to|i want you to|you need to|you have to|you should|you must|make sure (?:you |to )|be sure to|remember to|don'?t forget to|need you to)\s*(?:please\s+)?(\w+)/)) && verbCheck(m[1])) return { cue: 'gives an instruction', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if ((m = lower.match(/\bdon'?t forget (?:about )?(?!to\b)(.+)/))) return { cue: 'says "don\'t forget"', verb: '', at: m.index + m[0].length - m[1].length, strength: 'high', s, objectOnly: true };
    if ((m = lower.match(/\bremind me (?:to|about)\s+(.+)/))) return { cue: 'asks for a reminder', verb: 'remind', at: m.index + m[0].length - m[1].length, strength: 'high', s, remind: true };
    if ((m = lower.match(/^(\w+)\b/)) && verbCheck(m[1]) && !/^(get|take|put|give|set|make|add|move|look|check|pick)$/.test(m[1]) ) return { cue: 'is phrased as an instruction', verb: m[1], at: 0, strength: 'high', s };
    if ((m = lower.match(/^(get|take|put|give|set|make|add|move|look|check|pick)\s+(\w+)/)) && !/^(it|that|this|me|us|you|a|an)$/.test(m[2]) ) return { cue: 'is phrased as an instruction', verb: m[1], at: 0, strength: 'high', s };
    if ((m = lower.match(/\b(?:i|we)\s+(?:really\s+|still\s+|also\s+)?(?:need|want)\s+(?!you\b)(?:to\s+)?(.+)/))) return { cue: /^i\b|\bi\s/.test(m[0]) ? 'says "I need"' : 'says "we need"', verb: '', at: m.index + m[0].length - m[1].length, strength: /\bi\s/.test(m[0]) ? 'high' : 'medium', s, need: true };
    return null;
  }

  function matchIndirect(s0) {
    const s = stripFillers(s0), lower = s.toLowerCase();
    let m;
    if ((m = lower.match(/\b(?:i|we)\s+(?:still\s+)?haven'?t\s+(?:received|seen|got|heard|had)\b\s*(.*)/))) return { type: 'missing', cue: 'something has not arrived', obj: s.slice(m.index + m[0].length - m[1].length).replace(/[.!?]+$/, '') };
    if ((m = lower.match(/\b(?:still\s+)?waiting (?:for|on)\s+(.+)/))) return { type: 'waiting', cue: 'is waiting on something', obj: s.slice(m.index + m[0].length - m[1].length).replace(/[.!?]+$/, '') };
    if ((m = lower.match(/\b(?:what'?s|what is) the status (?:of|on)\s+(.+)/))) return { type: 'status', cue: 'asks for a status', obj: s.slice(m.index + m[0].length - m[1].length).replace(/[.!?]+$/, '') };
    if ((m = lower.match(/\bany (?:news|update|updates) (?:on|about)\s+(.+)/))) return { type: 'status', cue: 'asks for an update', obj: s.slice(m.index + m[0].length - m[1].length).replace(/[.!?]+$/, '') };
    if ((m = lower.match(/\bis (?:the|my|our)\s+(.+?)\s+(?:ready|done|finished|sorted|booked|sent)\b/))) return { type: 'status', cue: 'asks if something is ready', obj: s.slice(m.index + 3, m.index + 3 + m[0].length - 3).replace(/\s+(ready|done|finished|sorted|booked|sent)$/i, '').replace(/^(the|my|our)\s+/i, '').trim() };
    if ((m = lower.match(/\b(?:did|have|has)\s+(?:you|we|they)\s+(?:already\s+)?(sent|send|booked|book|paid|pay|replied|reply|confirmed|confirm|finished|submitted|filed|called|emailed)\b\s*(.*)/))) return { type: 'check', cue: 'asks if something was done', obj: `${m[1]} ${m[2]}`.trim().replace(/[.!?]+$/, '') };
    if ((m = lower.match(/\b(?:it would be|would be) (?:great|good|nice|helpful) if\b\s*(.*)/)) && !PERSONAL.test(lower)) return { type: 'soft', cue: 'makes a soft request', obj: s.slice(m.index + m[0].length - m[1].length).replace(/[.!?]+$/, '') };
    return null;
  }

  const UNCLEAR_CUES = [
    [/\b(?:let'?s|we need to|we should)\s+(?:talk|discuss|chat|speak|catch up|meet|go over|have a call|sync|align)\b/i, 'Might be a meeting or a discussion, but no time is agreed'],
    [/\b(?:are you|will you be)\s+(?:free|available|around)\b/i, 'Scheduling question, not clear what it is for'],
    [/\bdid you (?:see|get|read) (?:my|the) (?:email|message|mail|whatsapp|text)\b/i, 'Refers to another message, so the request itself is unknown'],
    [/\b(?:that|the)\s+(?:thing|stuff|matter|situation|issue)\b.*\b(?:we|i|you)\b/i, 'Refers to something without naming it'],
  ];
  const DEADLINE_WORDS = /\b(deadline|due|closes|closing|expires|cut-?off|submission)\b/i;

  function contentWords(text) {
    return (text.toLowerCase().replace(/['’]/g, '').match(/[a-z0-9]+/g) || []).filter(w => !STOP.has(w) && !/^\d{1,2}$/.test(w));
  }

  function removeDeadline(t, dl) {
    if (!dl.found) return t;
    for (const ph of dl.phrases || [dl.phrase]) t = t.replace(new RegExp(ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '');
    return t;
  }

  const stripPolite = t => t
    .replace(/[,;]?\s*(?:and\s+)?(?:i|we)\s+(?:really\s+|still\s+)?(?:need|want)\s+(?:it|this|that|them)\b.*$/i, '')
    .replace(/\b(asap|a\.s\.a\.p\.?|as soon as possible|urgent(?:ly)?|immediately|right away)\b/gi, '')
    .replace(/\b(when you (?:get|have|find) (?:a )?(?:chance|moment|minute|time)|if you (?:can|could|have time|get a chance)|at your convenience)\b/gi, '')
    .replace(/\bplease\b|\bthanks!?|\bthank you!?/gi, '');

  function cleanTitle(raw, dl, short) {
    let t = removeDeadline(raw, dl);
    t = t.replace(/[,;]?\s*(?:it'?s|this is|that'?s)\s+(?:very\s+)?(?:urgent|important|critical)\b.*$/i, '');
    t = stripPolite(t);
    t = t.replace(/\bme\b/gi, short).replace(/\bmy\b/gi, short + "'s");
    t = t.replace(/[\s,;:!?.\-]+$/, '').replace(/^[\s,;:\-]+/, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.])/g, '$1');
    if (t.length > 90) t = t.slice(0, 88).replace(/\s+\S*$/, '') + '…';
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const tidyHedge = t => cap(t.replace(/\b(maybe|perhaps|probably|at some point|sometime|eventually|one of these days)\b/gi, '').replace(/\bwe (?:should|could)(?: probably)? /i, '').replace(/\s{2,}/g, ' ').replace(/[\s,]+$/, '').trim());

  // Classify one sentence. Returns {kind: 'task'|'unclear'|'modifier'|'deadline'|'chat', ...}
  function classifySentence(raw, nowMs, owner) {
    const short = (owner && owner.short) || 'Nienke';
    const s = raw.trim();
    const lower = s.toLowerCase();
    const dl = parseDeadline(s, nowMs);
    const hedge = HEDGE.test(lower);
    const urgent = HIGH_RE.test(lower);
    const reasons = [];
    const base = { sentence: s, dl };

    const direct = matchDirect(s);
    const indirect = direct ? null : matchIndirect(s);

    if (/^(?:check|look)\s+(?:out|at this|at that)\b/i.test(stripFillers(s))) return { ...base, kind: 'chat', reasons: ['Sharing something, not asking for work'] };
    if (direct && direct.cue === 'is phrased as an instruction' && /\b(?:lol|haha+|hehe)\b|[\u{1F600}-\u{1F64F}]/iu.test(s)) return { ...base, kind: 'chat', reasons: ['Joking tone, not a request'] };
    if (!direct && urgent && !contentWords(lower.replace(HIGH_RE, '')).length) return { ...base, kind: 'modifier', reasons: ['Adds urgency to the previous request'] };
    if (direct && PERSONAL.test(lower) && direct.need) return { ...base, kind: 'chat', reasons: ['Personal remark'] };

    if (direct) {
      const rest = direct.s.slice(direct.at);
      const afterVerb = direct.objectOnly || direct.need ? rest : rest.replace(/^\w+\s*/, '').replace(/^(?:at|into|for|up|over|through|on|with)\s+/i, '');
      const restClean = stripPolite(removeDeadline(afterVerb, dl));
      const first = (restClean.toLowerCase().match(/[a-z']+/) || [''])[0];
      const content = contentWords(restClean).filter(w => !PRON.has(w));
      const pronounOnly = !direct.remind && (!restClean.trim() || (PRON.has(first) && content.length === 0) || (!content.length && !direct.need));
      if (direct.need && pronounOnly && (dl.found || urgent)) return { ...base, kind: 'modifier', reasons: ['Adds urgency or a deadline to the previous request'] };
      if (pronounOnly) return { ...base, kind: 'unclear', reasons: [`Message ${direct.cue}, but does not say what (only "${first || 'nothing'}")`], suggestion: null };
      if (hedge) return { ...base, kind: 'unclear', reasons: ['Sounds like a possible request, but the wording is tentative'], suggestion: null };
      if (dl.conflict) return { ...base, kind: 'unclear', reasons: ['Two different deadlines are mentioned'], suggestion: null };
      let title;
      if (direct.remind) {
        const what = cleanTitle(direct.s.slice(direct.at), dl, short);
        title = `Remind ${short} to ${what.charAt(0).toLowerCase() + what.slice(1)}`;
      } else if (direct.need) {
        const what = cleanTitle(rest.replace(/^to\s+/i, ''), dl, short);
        const startsWithVerb = VERB_SET.has((what.toLowerCase().match(/^\w+/) || [''])[0]);
        title = startsWithVerb ? what : cap(what.replace(/^(?:the|a|an|my|our)\s+/i, '')) + ' needed';
      } else title = cleanTitle(direct.s.slice(direct.at), dl, short);
      reasons.push(`Message ${direct.cue}`);
      if (dl.exact) reasons.push(`Deadline: "${dl.phrase}"`);
      else if (dl.found) reasons.push(`Timing "${dl.phrase}" is not an exact date`);
      if (urgent) reasons.push('Urgent wording');
      return { ...base, kind: 'task', confidence: direct.strength === 'medium' ? 'medium' : 'high', title, reasons, verb: direct.verb };
    }

    if (indirect) {
      const objWords = contentWords(indirect.obj || '').filter(w => !PRON.has(w));
      if (hedge) return { ...base, kind: 'unclear', reasons: ['Possible request, but the wording is tentative'], suggestion: null };
      if (!objWords.length) return { ...base, kind: 'unclear', reasons: [`Message ${indirect.cue}, but does not say what`], suggestion: null };
      const obj = removeDeadline(indirect.obj, dl).replace(/[\s,;:]+$/, '').replace(/^(?:the|my|our)\s+/i, '');
      const o = obj.trim();
      const titles = {
        missing: `Follow up: ${o} not received`,
        waiting: `Follow up: waiting for ${o}`,
        status: `Check status: ${o}`,
        check: `Confirm status: ${o}`,
        soft: cap(o),
      };
      reasons.push(`Indirect request: ${indirect.cue}`);
      if (dl.exact) reasons.push(`Deadline: "${dl.phrase}"`);
      return { ...base, kind: 'task', confidence: 'medium', title: titles[indirect.type].replace(/\bme\b/gi, short).replace(/\bmy\b/gi, short + "'s"), reasons, indirect: true };
    }

    for (const [re, why] of UNCLEAR_CUES) {
      if (re.test(lower)) {
        if (/(coffee|lunch|dinner|drinks?)/i.test(lower)) return { ...base, kind: 'chat', reasons: ['Social plan'] };
        return { ...base, kind: 'unclear', reasons: [why], suggestion: null };
      }
    }
    if (/^(?:it|this|that|they)\b/i.test(lower) && (dl.found || urgent)) return { ...base, kind: 'modifier', reasons: ['Adds urgency or a deadline to the previous request'] };
    if (hedge && (TOPIC.test(lower) || [...VERB_SET].some(v => new RegExp(`\\b${v}(?:ing|e|s)?\\b`).test(lower)))) return { ...base, kind: 'unclear', reasons: ['Possible task mentioned, but nothing is asked or agreed'], suggestion: null };
    if (DEADLINE_WORDS.test(lower) && dl.found) return { ...base, kind: 'deadline', reasons: ['Mentions a deadline without saying what to do'] };
    return { ...base, kind: 'chat', reasons: ['No request or deadline found'] };
  }

  // Classify a whole message: returns {items: [...]} where each item is task or unclear. Empty items = ordinary chat.
  function classifyMessage(msg, nowMs, owner) {
    const sentences = splitSentences(msg.text || '');
    const items = [];
    const chatReasons = [];
    for (const s of sentences) {
      const r = classifySentence(s, nowMs, owner);
      if (r.kind === 'chat') { chatReasons.push(r.reasons[0]); continue; }
      if (r.kind === 'modifier') {
        const prev = [...items].reverse().find(i => i.kind === 'task');
        if (prev) {
          if (HIGH_RE.test(r.sentence)) prev.priority = 'High';
          if (!prev.due && r.dl.exact) { prev.due = r.dl.due; prev.deadlineText = r.dl.phrase; prev.reasons.push(`Deadline from next sentence: "${r.dl.phrase}"`); }
          if (r.dl.found && !r.dl.exact && !prev.deadlineText) { prev.deadlineText = r.dl.phrase; prev.reasons.push(`Timing "${r.dl.phrase}" is not an exact date`); }
          if (prev.due) prev.priority = detectPriority(prev.sentence + ' ' + r.sentence, prev.due, nowMs);
          continue;
        }
        items.push({ ...r, kind: 'unclear', reasons: ['Mentions urgency or a deadline but not for what'], suggestion: null });
        continue;
      }
      items.push(r);
    }
    // a lone deadline sentence next to exactly one task without a date: attach it
    const tasks = items.filter(i => i.kind === 'task');
    const dls = items.filter(i => i.kind === 'deadline');
    for (const d of dls) {
      if (tasks.length === 1 && !tasks[0].due && d.dl.exact) {
        tasks[0].due = d.dl.due; tasks[0].deadlineText = d.dl.phrase;
        tasks[0].reasons.push(`Deadline from another sentence: "${d.dl.phrase}"`);
        items.splice(items.indexOf(d), 1);
      }
    }
    for (const i of items) {
      if (i.kind === 'task') {
        if (!i.due && i.dl.exact) { i.due = i.dl.due; }
        if (!i.deadlineText && i.dl.found) i.deadlineText = i.dl.phrase;
        i.due = i.due || '';
        i.priority = detectPriority(i.sentence + (i.priority === 'High' ? ' urgent' : ''), i.due, nowMs);
        i.category = detectCategory(i.sentence + ' ' + i.title);
      } else if (i.kind === 'deadline') {
        i.kind = 'unclear';
        i.suggestion = { title: `Deadline: ${i.sentence.replace(/[.!?]+$/, '')}`.slice(0, 90), due: i.dl.exact ? i.dl.due : '', priority: detectPriority(i.sentence, i.dl.due, nowMs), category: detectCategory(i.sentence), deadlineText: i.dl.phrase };
      } else if (i.kind === 'unclear') {
        i.suggestion = i.suggestion || {
          title: tidyHedge(cleanTitle(stripFillers(i.sentence), i.dl, (owner && owner.short) || 'Nienke')) || i.sentence,
          due: i.dl.exact ? i.dl.due : '', priority: detectPriority(i.sentence, i.dl.due, nowMs), category: detectCategory(i.sentence), deadlineText: i.dl.found ? i.dl.phrase : '',
        };
        if (/^\s*(?:i need|we need|can you|could you)/i.test(i.sentence) && /^(?:it|that|this)\b/i.test(i.suggestion.title)) i.suggestion.title = i.sentence.slice(0, 90);
      }
    }
    return { items, chatReason: chatReasons[0] || 'No request or deadline found' };
  }

  // ---------- duplicates ----------
  const stem = w => (w.length > 5 && w.endsWith('ing') ? w.slice(0, -3) : w.length > 4 && w.endsWith('ed') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  const tokens = text => new Set(contentWords(text).map(stem));
  const hasId = t => /\d/.test(t) && t.length >= 3;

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

  const taskText = t => [t.title, ...(t.sourceMessages || []).map(m => m.text)].join(' ');
  const isWA = t => t.source === SOURCE_LABEL;
  const isOpen = t => t.status !== 'completed';

  function findMatch(text, ctx) {
    let best = null;
    const consider = (kind, target, ref, text2) => {
      const r = similarity(text, text2);
      if (r.rule === 'none') return;
      if (!best || r.score > best.score) best = { kind, target, ...r, ref };
    };
    for (const t of ctx.tasks) {
      if (isWA(t) && isOpen(t)) consider('open_wa', t, t.id, taskText(t));
      else if (isWA(t)) consider('completed_wa', t, t.id, taskText(t));
      else if (isOpen(t)) consider('open_other', t, t.id, t.title);
    }
    for (const r of ctx.state.reviews) if (r.status === 'open') consider('open_review', r, r.id, r.messages.map(m => m.text).join(' ') + ' ' + ((r.suggestion && r.suggestion.title) || ''));
    return best;
  }

  const PRIO_RANK = { Low: 0, Normal: 1, High: 2 };
  const fmtShort = ms => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  function addNote(task, text, now) { task.history.push({ t: now, text }); }

  function mergeIntoTask(task, item, msg, now, note) {
    if (!task.sourceMessages) task.sourceMessages = [];
    if (task.sourceMessages.some(m => m.id === msg.id)) return; // this exact message is already on the task
    if (!task.sourceMessages.some(m => m.id === msg.id)) task.sourceMessages.push({ id: msg.id, text: msg.text, at: msg.at, note: note || 'Repeated request' });
    addNote(task, `${SOURCE_LABEL} repeated this request. Not added as a new task.`, now);
    if (item && PRIO_RANK[item.priority] > PRIO_RANK[task.priority]) { addNote(task, `Priority raised to ${item.priority} (urgent wording in the repeat)`, now); task.priority = item.priority; }
    if (item && item.due && !task.due) { task.due = item.due; task.deadlineText = item.deadlineText; addNote(task, `Deadline added from the repeat: ${item.deadlineText || item.due}`, now); }
    else if (item && item.due && task.due && item.due !== task.due) addNote(task, `The repeat mentions a different deadline: ${item.deadlineText || item.due}. Check which one is right.`, now);
  }

  function buildTask(item, msg, ctx, idx) {
    const prev = ctx.state.lastMsg && ctx.state.lastMsg.id !== msg.id && msg.at - ctx.state.lastMsg.at <= 10 * 60e3 && msg.at >= ctx.state.lastMsg.at ? ctx.state.lastMsg : null;
    return {
      id: `wa-${msg.id}-${idx}`,
      title: item.title, category: item.category || 'Admin',
      description: item.deadlineText ? `Deadline mentioned: "${item.deadlineText}"` : '',
      notes: '', assignee: '', status: 'pending', priority: item.priority || 'Normal', due: item.due || '',
      external: false, output: '', proposedAction: '', feedback: '',
      source: SOURCE_LABEL, sourceMessages: [{ id: msg.id, text: msg.text, at: msg.at }],
      context: prev ? prev.text : '', deadlineText: item.deadlineText || '',
      detection: { confidence: item.confidence || 'high', reasons: item.reasons || [] },
      history: [{ t: ctx.now, text: `Detected by Whiskers from a WhatsApp message (${item.confidence === 'medium' ? 'indirect wording, please double-check' : 'clear request'})` }],
    };
  }

  function notify(state, n, now) {
    state.notifications.unshift({ id: `n-${now}-${Math.random().toString(36).slice(2, 6)}`, at: now, read: false, ...n });
    state.notifications.length = Math.min(state.notifications.length, 30);
  }
  function log(state, entry) { state.log.unshift(entry); state.log.length = Math.min(state.log.length, 80); }

  function isFromOwner(msg, owner) {
    return msg.chatType === 'direct' && msg.chatId === owner.chatId && msg.senderId === owner.senderId;
  }

  // Main entry. Mutates ctx.state and ctx.tasks. Messages from anywhere except the owner's 1:1 chat are dropped
  // immediately: only a counter is kept, never the text.
  function processMessages(messages, ctx) {
    const owner = ctx.owner || DEFAULT_OWNER;
    const state = ctx.state;
    const counts = { read: 0, tasks: 0, duplicates: 0, reviews: 0, chat: 0, skipped: 0, alreadySeen: 0 };
    const created = [], reviewed = [];
    const sorted = [...messages].sort((a, b) => a.at - b.at);
    for (const msg of sorted) {
      if (!isFromOwner(msg, owner)) { counts.skipped++; continue; }
      if (state.processed[msg.id]) { counts.alreadySeen++; continue; }
      counts.read++;
      const { items, chatReason } = classifyMessage(msg, ctx.now, owner);
      const slim = { id: msg.id, text: msg.text, at: msg.at };
      if (!items.length) {
        counts.chat++;
        log(state, { id: `${msg.id}-0`, at: msg.at, text: msg.text, outcome: 'chat', reason: chatReason });
      }
      items.forEach((item, idx) => {
        const entryId = `${msg.id}-${idx}`;
        const match = findMatch(item.kind === 'task' ? item.title + ' ' + item.sentence : item.sentence, ctx);
        const sentenceText = items.length > 1 ? item.sentence : msg.text;
        if (item.kind === 'task' && match && match.rule === 'same' && match.kind === 'open_wa') {
          mergeIntoTask(match.target, item, msg, ctx.now);
          counts.duplicates++;
          log(state, { id: entryId, at: msg.at, text: sentenceText, outcome: 'duplicate', taskId: match.target.id, reason: `Same request as "${match.target.title}". Not added again.` });
          return;
        }
        if (match && match.rule === 'same' && match.kind === 'open_review') {
          match.target.messages.push(slim);
          counts.duplicates++;
          log(state, { id: entryId, at: msg.at, text: sentenceText, outcome: 'duplicate', reviewId: match.target.id, reason: 'Same message is already waiting in Needs review.' });
          return;
        }
        if (item.kind === 'task' && !match && ctx.tasks.some(t => t.id === `wa-${msg.id}-${idx}`)) { counts.duplicates++; return; }
        const similar = match && item.kind === 'task' ? {
          taskId: match.kind === 'open_review' ? '' : match.target.id,
          title: match.target.title || (match.target.suggestion && match.target.suggestion.title) || 'Waiting in Needs review',
          kind: match.kind, rule: match.rule,
        } : null;
        if (item.kind === 'task' && !similar) {
          const task = buildTask(item, msg, ctx, idx);
          ctx.tasks.unshift(task); created.push(task); counts.tasks++;
          log(state, { id: entryId, at: msg.at, text: sentenceText, outcome: 'task', taskId: task.id, title: task.title, reason: item.reasons.join('. ') });
          notify(state, { kind: 'task', title: task.title, taskId: task.id }, ctx.now);
          return;
        }
        // unclear, or a task that may already exist elsewhere: needs the user's eyes
        const why = similar
          ? (similar.kind === 'completed_wa' ? `Similar to a task you already completed: "${similar.title}". Is this a new request?`
            : similar.kind === 'open_other' ? `May already be on your board: "${similar.title}"`
            : `Might be the same as "${similar.title}"`)
          : item.reasons[0];
        const review = {
          id: `r-${msg.id}-${idx}`, status: 'open', createdAt: ctx.now, reason: why,
          messages: [slim], suggestion: item.kind === 'task' ? { title: item.title, due: item.due, priority: item.priority, category: item.category, deadlineText: item.deadlineText } : item.suggestion,
          similarTo: similar, confidence: item.confidence || null,
        };
        state.reviews.unshift(review); reviewed.push(review); counts.reviews++;
        log(state, { id: entryId, at: msg.at, text: sentenceText, outcome: 'review', reviewId: review.id, reason: why });
        notify(state, { kind: 'review', title: why.length > 80 ? why.slice(0, 78) + '…' : why, reviewId: review.id }, ctx.now);
      });
      state.processed[msg.id] = { at: ctx.now };
      state.lastMsg = slim;
    }
    if (state.reviews.length > 80) state.reviews.length = 80;
    return { counts, created, reviewed };
  }

  // ---------- resolving reviews (user decisions) ----------
  function taskFromReview(review, ctx) {
    const sg = review.suggestion || {};
    const m = review.messages[0];
    const title = sg.title || (m.text.length > 80 ? m.text.slice(0, 78) + '…' : m.text);
    const task = {
      id: `wa-${review.id.replace(/^r-/, '')}-c`, title, category: sg.category || 'Admin', description: sg.deadlineText ? `Deadline mentioned: "${sg.deadlineText}"` : '',
      notes: '', assignee: '', status: 'pending', priority: sg.priority || 'Normal', due: sg.due || '', external: false,
      output: '', proposedAction: '', feedback: '', source: SOURCE_LABEL,
      sourceMessages: review.messages.map(x => ({ ...x })), context: '', deadlineText: sg.deadlineText || '',
      detection: { confidence: 'confirmed', reasons: ['You confirmed this from Needs review'] },
      history: [{ t: ctx.now, text: `Created by you from Needs review (${review.reason})` }],
    };
    review.status = 'converted'; review.resolvedAt = ctx.now; review.taskId = task.id;
    ctx.tasks.unshift(task);
    return task;
  }
  function mergeReview(review, task, ctx) {
    for (const m of review.messages) mergeIntoTask(task, review.suggestion, m, ctx.now, 'Added from Needs review');
    review.status = 'merged'; review.resolvedAt = ctx.now; review.taskId = task.id;
  }
  function dismissReview(review, ctx) { review.status = 'dismissed'; review.resolvedAt = ctx.now; }

  function suggestFromText(text, nowMs, owner) {
    const { items } = classifyMessage({ text }, nowMs, owner);
    const i = items[0];
    if (i && i.kind === 'task') return { title: i.title, due: i.due, priority: i.priority, category: i.category, deadlineText: i.deadlineText };
    if (i && i.suggestion) return i.suggestion;
    const dl = parseDeadline(text, nowMs);
    return { title: text.length > 80 ? text.slice(0, 78) + '…' : text, due: dl.exact ? dl.due : '', priority: detectPriority(text, dl.due, nowMs), category: detectCategory(text), deadlineText: dl.found ? dl.phrase : '' };
  }

  function emptyState() {
    return { processed: {}, reviews: [], log: [], notifications: [], cursor: 0, lastMsg: null, lastCheck: null, lastSummary: null, settings: { interval: 0 } };
  }

  return { SOURCE_LABEL, DEFAULT_OWNER, parseDeadline, classifyMessage, similarity, processMessages, taskFromReview, mergeReview, dismissReview, suggestFromText, emptyState, isFromOwner, fmtShort };
});
