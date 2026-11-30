// Whiskers language layer: English + Dutch rules. Pure functions, no DOM, no network.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.WhiskersLang = factory();
})(this, function () {
  // ---------- dates ----------
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const WEEKDAYS = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5,
    zondag: 0, maandag: 1, dinsdag: 2, woensdag: 3, donderdag: 4, vrijdag: 5, zaterdag: 6 };
  const WD_RE = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues|tue|wed|thurs|thur|thu|fri|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag';
  const MONTH_RE = '(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec|januari|februari|maart|mrt|mei|juni|juli|augustus|oktober|okt)';
  const monthIndex = w => {
    w = w.toLowerCase();
    const t = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    if (w.startsWith('maa') || w === 'mrt') return 2;
    if (w === 'mei') return 4;
    if (w === 'okt' || w.startsWith('okt')) return 9;
    return t.indexOf(w.slice(0, 3));
  };
  const PRE = '(?:(?:by|before|until|on|for|due|due on|no later than|voor|vóór|tegen|uiterlijk|op)\\s+)?';
  const DAYPART = '(?:\\s?(?:morning|afternoon|evening|night|ochtend|middag|avond|nacht|ochtends|middags|avonds))?';
  const PRE2 = '(?:by|before|until|on|due|deadline|voor|vóór|tegen|uiterlijk|op|dd|d\\.d\\.)';

  function dateFrom(day, month, base, yearStr) {
    if (day < 1 || day > 31 || month < 0 || month > 11) return null;
    let year = base.getFullYear();
    if (yearStr) { year = +yearStr; if (year < 100) year += 2000; }
    let d = new Date(year, month, day, 12);
    if (d.getMonth() !== month) return null;
    if (!yearStr && d < new Date(base.getFullYear(), base.getMonth(), base.getDate() - 1)) d = new Date(year + 1, month, day, 12);
    return { due: iso(d) };
  }

  function parseDeadline(text, nowMs) {
    const base = new Date(nowMs); base.setHours(12, 0, 0, 0);
    const plus = n => { const d = new Date(base); d.setDate(d.getDate() + n); return iso(d); };
    const hits = [];
    const add = (re, fn) => { const m = text.match(re); if (m) { const r = fn(m); if (r) hits.push({ phrase: m[0].trim(), index: m.index, exact: true, ...r }); } };

    add(/\b(\d{4})-(\d{2})-(\d{2})\b/, m => ({ due: m[0] }));
    add(new RegExp(`\\b${PRE}(\\d{1,2})(?:st|nd|rd|th|ste|de|e)?\\s+${MONTH_RE}\\b`, 'i'), m => dateFrom(+m[1], monthIndex(m[2]), base));
    add(new RegExp(`\\b${PRE}${MONTH_RE}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i'), m => dateFrom(+m[2], monthIndex(m[1]), base));
    add(new RegExp(`\\b${PRE2}\\s+(\\d{1,2})[\\/-](\\d{1,2})(?:[\\/-](\\d{2,4}))?\\b`, 'i'), m => dateFrom(+m[1], +m[2] - 1, base, m[3]));
    add(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/, m => dateFrom(+m[1], +m[2] - 1, base, m[3]));
    add(new RegExp(`\\b${PRE}(today|tonight|this evening|this afternoon|this morning|eod|end of (?:the )?day|vandaag|vanavond|vanmiddag|vanochtend|vanmorgen|nog vandaag|eind van (?:de )?dag)\\b`, 'i'), () => ({ due: plus(0) }));
    add(/\b(?:by|before)\s+(?:noon|\d{1,2}(?::\d{2})?\s?(?:am|pm))\b/i, () => ({ due: plus(0) }));
    add(/\b(?:voor|vóór|tot|uiterlijk(?: om)?)\s+\d{1,2}(?:[:.]\d{2}\s?(?:uur|u)?|\s?(?:uur|u))\b/i, () => ({ due: plus(0) }));
    add(new RegExp(`\\b${PRE}(?:tomorrow|morgen)${DAYPART}\\b`, 'i'), () => ({ due: plus(1) }));
    add(/\bovermorgen\b/i, () => ({ due: plus(2) }));
    add(/\b(?:in|over|binnen)\s+(\d+)\s+(day|days|week|weeks|dag|dagen|weken)\b/i, m => ({ due: plus(+m[1] * (/we(?:ek|eks|ken)/i.test(m[2]) ? 7 : 1)) }));
    add(/\b(?:end of (?:the )?week|(?:eind|einde)\s+(?:van\s+)?(?:de\s+|deze\s+)?week)\b/i, () => ({ due: plus((5 - base.getDay() + 7) % 7) }));
    add(/\b(?:end of (?:the )?month|(?:eind|einde)\s+(?:van\s+)?(?:de\s+|deze\s+)?maand)\b/i, () => ({ due: iso(new Date(base.getFullYear(), base.getMonth() + 1, 0)) }));
    add(new RegExp(`\\b${PRE}(next\\s+|this\\s+|coming\\s+|volgende\\s+|komende\\s+|aanstaande\\s+|deze\\s+)?(${WD_RE})${DAYPART}\\b`, 'i'), m => {
      const target = WEEKDAYS[m[2].toLowerCase()];
      if (m[1] && /^(next|volgende)/i.test(m[1])) return { due: '', exact: false }; // "next Friday" is ambiguous, never guess
      let off = (target - base.getDay() + 7) % 7; if (off === 0) off = 7;
      return { due: plus(off) };
    });
    add(/\b(next week|next month|later this week|this week|sometime|soon|shortly|in a bit|volgende week|volgende maand|binnenkort|later deze week|deze week|straks)\b/i, () => ({ due: '', exact: false }));

    if (!hits.length) return { found: false, due: '', phrase: '', phrases: [], exact: false, conflict: false };
    const exact = hits.filter(h => h.exact && h.due);
    const dues = [...new Set(exact.map(h => h.due))];
    const best = exact[0] || hits[0];
    return { found: true, due: dues.length === 1 ? dues[0] : '', phrase: best.phrase, phrases: hits.map(h => h.phrase), exact: dues.length === 1, conflict: dues.length > 1 };
  }

  const daysUntil = (dueIso, nowMs) => { const a = new Date(nowMs); a.setHours(12, 0, 0, 0); return Math.round((new Date(dueIso + 'T12:00') - a) / 864e5); };

  // ---------- priority and category ----------
  const HIGH_RE = /\b(urgent|urgently|asap|a\.s\.a\.p|immediately|right away|right now|critical|top priority|high priority|as soon as possible|emergency|important|dringend|zsm|z\.s\.m|zo snel mogelijk|meteen|onmiddellijk|spoed|belangrijk|kritiek)\b|!{2,}/i;
  const LOW_RE = /\b(no rush|no hurry|whenever|when you (?:have|get|find) (?:a )?(?:chance|time|moment)|low priority|not urgent|at your convenience|geen haast|geen stress|geen spoed|niet dringend|als je tijd hebt|wanneer het uitkomt|op je gemak|als je er tijd voor hebt)\b/i;
  function detectPriority(text, due, nowMs) {
    if (LOW_RE.test(text)) return 'Low';
    if (HIGH_RE.test(text)) return 'High';
    if (due && daysUntil(due, nowMs) <= 1) return 'High';
    return 'Normal';
  }
  function detectCategory(text) {
    const t = text.toLowerCase();
    if (/\b(invoice|invoices|receipt|receipts|payment|pay|paid|expense|expenses|bill|vat|refund|factuur|facturen|betaling|betalen|bonnetje|bonnetjes|declaratie|declaraties|onkosten|btw|btw-aangifte|rekening|reiskosten\w*)\b/.test(t)) return 'Invoices & receipts';
    if (/\b(follow up|follow-up|chase|reply|respond|haven'?t (?:received|heard)|waiting for|opvolgen|herinnering|navragen|terugbellen|reageren|beantwoorden|nog niets gehoord|wacht(?:en)? op)\b/.test(t)) return 'Follow-ups';
    if (/\b(post|linkedin|article|blog|carousel|newsletter|content|caption|website|artikel|carrousel|nieuwsbrief)\b/.test(t)) return 'Content';
    if (/\b(file|folder|document|contract|sign|signed|pdf|drive|rename|upload|bio|form|offerte|bestand|map|ondertekenen|getekend|ondertekend|hernoemen|uploaden|formulier|presentatie)\b/.test(t)) return 'Documents';
    if (/\b(research|look into|find out|compare|investigate|options|onderzoek|uitzoeken|vergelijken|opzoeken)\b/.test(t)) return 'Research';
    return 'Admin';
  }

  // ---------- vocabulary ----------
  const EN_VERBS = 'send|call|phone|book|check|update|prepare|draft|review|share|forward|schedule|arrange|pay|file|order|find|confirm|reply|respond|email|mail|write|sort|organise|organize|upload|print|sign|submit|cancel|move|add|fix|chase|renew|buy|collect|make|create|setup|look|follow|bring|post|publish|invite|translate|proofread|remind|ask|tell|contact|transfer|download|scan|research|compare|finalise|finalize|complete|finish|handle|plan|reserve|register|apply|attach|fill|approve|deliver|return|text|message|reach|pick|set|get|take|put|give|cc|fwd|resend|rebook|reschedule';
  const VERB_SET = new Set(EN_VERBS.split('|'));
  const NL_INF = new Set(('boeken|sturen|versturen|doorsturen|bellen|terugbellen|regelen|plannen|inplannen|mailen|betalen|bestellen|checken|controleren|bevestigen|opzoeken|invullen|printen|afdrukken|ondertekenen|uitzoeken|maken|schrijven|voorbereiden|reserveren|afspreken|verplaatsen|annuleren|aanpassen|updaten|opsturen|terugsturen|organiseren|uploaden|downloaden|delen|toevoegen|verwijderen|vertalen|nakijken|bekijken|reageren|beantwoorden|herinneren|doorgeven|ophalen|kopen|scannen|afronden|invoeren|indienen|opstellen|vastleggen|afhandelen|nagaan|uitnodigen|aanvragen|opvolgen|navragen|verlengen|klaarzetten|opruimen|archiveren|ordenen|sorteren|kijken|contacteren|benaderen|informeren|laten weten|doen|zoeken|vinden|halen|brengen|geven|nemen|zetten|leggen|plaatsen|publiceren|posten|vragen|opschrijven|bijwerken|invoeren|inleveren|ophangen|aanmelden|inschrijven|afmelden|bijhouden').split('|'));
  const NL_IMP = new Set(('stuur|bel|boek|check|controleer|maak|regel|plan|mail|bevestig|betaal|bestel|zoek|vul|print|teken|schrijf|bereid|reserveer|verplaats|annuleer|update|upload|download|deel|voeg|verwijder|vertaal|kijk|reageer|beantwoord|haal|koop|scan|stel|nodig|vraag|geef|neem|zet|leg|breng|herinner|plaats|verleng|archiveer|sorteer|publiceer|post|vind|zorg|leg|stuur').split('|'));
  const IRREGULAR = { sent: 'send', paid: 'pay', bought: 'buy', made: 'make', gave: 'give', took: 'take', wrote: 'write', told: 'tell', got: 'get', booked: 'book', called: 'call', looked: 'look' };
  const PRON_EN = ['it', 'that', 'this', 'them', 'those', 'these', 'everything', 'something', 'anything'];
  const PRON_NL = ['het', 'dat', 'die', 'deze', 'dit', 'ze', 'ermee', 'ernaar', 'eraan', 'daarmee', 'ervan', 'alles', 'iets', 'er', 'daar'];
  const PRON = new Set([...PRON_EN, ...PRON_NL]);
  // After "can/could/would you" almost any verb is a request. These words are not.
  const REQ_EXTRA = 'try|click|copy|use|process|login|log|match|reroute|escalate|include|mark|keep|let|teach|split|help|double|switch|install|open|request|remove|delete|rename|merge|combine|convert|save|store|rewrite|edit|adjust|correct|redo|retry|answer|explain|show|join|claim|refund|withdraw|deposit|screenshot|record|summarise|summarize|list|compile|calculate|count|clean|clear|fill|link|connect|sync|import|export|print|scan|sort|tag|label|categorise|categorize|reconcile|book|rebook|invoice|bill|charge|reimburse|transfer|pay|cancel|unsubscribe|subscribe|sign|verify|confirm|double-check|check|review|test|build|design|draft|post|publish|schedule|plan|prepare|organise|organize|create|make|add|put|find|search|look|download|upload|send|forward|share|call|email|text|message|reply|respond|follow|chase|remind|ask|tell|write|update|change|move|take|bring|get|give|set|fix|finish|complete|handle|arrange|attach|submit|file|ship|deliver|pick|order|buy|translate|proofread|read|watch|listen|go|come|meet|visit|ping|contact|reach|approve|decline|accept|reject|ignore|skip|stop|start|continue|resume|pause|add';
  const REQ_VERBS = new Set([...VERB_SET, ...REQ_EXTRA.split('|')]);
  const NON_ACTION = new Set('believe imagine see hear be guess remember afford understand know think feel say than like as if so that what how why where when who which whether because cause cuz coz and but or then while since though although once just really actually very quite too also even still already again always never ever only both all some any each every other another one two the a an this these those it them him her us me my your our his their its there here yes no ok okay maybe perhaps probably please kindly'.split(' '));
  const ADV = new Set('please also just maybe now already then rather first again still even kindly quickly really actually both all always never once finally rather directly instead'.split(' '));
  const PREP = new Set('on in for with at from to via using by during under about into over per'.split(' '));
  // Find the verb in the words right after "can you": skips adverbs and a short "on X in Y" detour.
  function requestVerbAt(rest, generic) {
    const re = /[a-z\u00e0-\u00ff'-]+/g; let m; const toks = [];
    while ((m = re.exec(rest))) toks.push({ w: m[0].replace(/^'+|'+$/g, ''), i: m.index });
    let k = 0; while (k < toks.length && (ADV.has(toks[k].w) || (toks[k].w === 'and' && k + 1 < toks.length && k === 0 && (k += 1)))) k++;
    if (k >= toks.length) return null;
    const t = toks[k];
    if (PREP.has(t.w)) { for (let j = k + 1; j < Math.min(toks.length, k + 9); j++) if (REQ_VERBS.has(toks[j].w) && !NON_ACTION.has(toks[j].w)) return toks[j]; return null; }
    if (REQ_VERBS.has(t.w)) return t;
    if (generic && t.w.length >= 3 && !NON_ACTION.has(t.w) && !PRON.has(t.w) && !/ly$/.test(t.w) && !/^(i|you|u|we|they|he|she|my|your)$/.test(t.w)) return t;
    return null;
  }
  const PERSONAL = /\b(coffee|lunch|dinner|drinks?|holiday|vacation|weekend|party|movie|walk|birthday|sleep|a break|cake|beer|wine|hug|koffie|lunchen|diner|borrel|vakantie|weekendje|feestje|film|wandeling|verjaardag|slapen|taart|bier|wijn|knuffel)\b/i;
  // A reminder is a light flag on a task, not a priority: "don't forget", "remember to", "reminder"
  const REMINDER_RE = /\b(?:don'?t forget|do not forget|remember to|remind me|reminder|keep in mind|vergeet niet|denk eraan|herinner(?:ing)?)\b/i;
  const HEDGE = /\b(maybe|perhaps|might|not sure|i wonder|at some point|sometime|eventually|probably|we could|we should probably|should we|what if|one of these days|thinking (?:about|of)|think about|misschien|wellicht|eventueel|ooit|op een gegeven moment|zou kunnen|we zouden|we kunnen|denk eens na|zullen we|laat me weten of)\b/i;
  const TOPIC = /\b(website|invoice|contract|proposal|report|plan|budget|presentation|deck|client|workshop|conference|booking|email|document|schedule|calendar|training|post|article|newsletter|tender|offer|quote|travel|flight|hotel|factuur|offerte|rapport|begroting|presentatie|klant|workshop|conferentie|boeking|agenda|training|artikel|nieuwsbrief|aanbesteding|reis|vlucht|hotel)\b/i;
  const NAME_GREET = /^\s*(?:Hi|Hey|Hello|Dear|Hoi|Hallo|HI|HEY|HELLO)\s+[A-Z][\w'-]*[,!:]?\s+/;
  const FILLER_START = /^\s*(?:yes and|yes|yep|yeah|great|perfect|thanks and|thank you and|well|but|lol|haha|just|now|and then|another one|one more thing|one more|quick one|quick question|oh and|and also|also|and|btw|by the way|hey|hi|hello|ok|okay|so|then|oh|nog een ding|nog een|even tussendoor|trouwens|hoi|hallo|hey|oké|oke|dus|en dan|o ja|oh ja|ook nog|ook)\b[\s:,!\-]*/i;
  const STOP = new Set(('a an the to of for on in at by and or but with from about as is are was were be been it this that these those i we you me my our your us them they he she his her their please can could would will shall should may might just so if then than also still yet already not no do does did have has had get got need needs want wants asap urgent urgently today tomorrow tonight morning afternoon evening monday tuesday wednesday thursday friday saturday sunday mon tue wed thu fri next week any some all more very really nienke when what how who which there here up out over again another one two ok okay hey hi hello thanks thank pls jan feb mar apr may jun jul aug sep sept oct nov dec ' +
    'de het een en of maar van voor naar met op aan bij om te door uit tot als dan dat die dit deze er ook nog al wel geen niet ik je jij u wij jullie ze zij hij hem haar mijn onze ons uw zijn ben bent waren heb hebt heeft hebben had kun kan kunt zou zouden wil wilt willen mag moet moeten zal zullen even graag alsjeblieft alstublieft svp dank bedankt hoi hallo goedemorgen goedemiddag goedenavond vandaag morgen overmorgen vanavond maandag dinsdag woensdag donderdag vrijdag zaterdag zondag volgende week alvast heel erg zeer dus omdat want hoe wat wie waar wanneer waarom nodig ermee ernaar eraan daarmee ervan alles iets daar januari februari maart mei juni juli augustus oktober okt mrt gisteren eergisteren yesterday laat hoeft niets niks').split(' '));
  const NOT_NOUN = new Set([...STOP, ...VERB_SET, ...NL_INF, ...NL_IMP, ...Object.keys(IRREGULAR), 'sent', 'done', 'finished', 'completed', 'klaar', 'gedaan', 'verstuurd', 'geboekt', 'betaald', 'geregeld', 'afgerond', 'gemaild', 'gebeld', 'besteld', 'doorgestuurd', 'opgestuurd', 'gedeeld', 'gestuurd', 'bevestigd', 'ontvangen', 'received', 'ready', 'bezig', 'opmerkingen', 'comments', 'almost', 'bijna', 'finishing', 'just', 'now', 'zo', 'later', 'nu', 'goed', 'good', 'great', 'nice', 'fine', 'sure', 'thanks', 'thank', 'komt', 'hoi', 'hi', 'hey', 'hello', 'ok', 'okay', 'yes', 'yeah', 'lekker', 'fijn', 'mooi', 'perfect', 'sorry', 'maybe', 'also', 'too', 'got', 'went', 'both', 'ill', 'ive', 'im', 'id', 'youll', 'youve', 'youre', 'theyll', 'weve', 'dont', 'didnt', 'cant', 'wont', 'isnt', 'thats', 'its', 'whats', 'lets', 'hes', 'shes', 'theres', 'couldnt', 'wouldnt', 'shouldnt', 'havent', 'looks', 'look', 'works', 'work', 'time', 'today', 'tomorrow', 'thing', 'things', 'something', 'lot']);

  const WORD_RE = /[a-z0-9À-ɏ]+/g;
  const words = text => text.toLowerCase().replace(/['’]/g, '').match(WORD_RE) || [];
  const contentWords = text => words(text).filter(w => !STOP.has(w) && !/^\d{1,2}$/.test(w));
  const stem = w => (IRREGULAR[w] || (w.length > 5 && w.endsWith('ing') ? w.slice(0, -3) : w.length > 4 && w.endsWith('ed') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  const nounTokens = text => new Set(words(text).filter(w => !NOT_NOUN.has(w) && !/^\d{1,2}$/.test(w)).map(stem));

  const DUTCH_MARK = /\b(de|het|een|ik|je|jij|u|niet|nog|van|voor|naar|met|ook|dat|die|deze|dit|zijn|heb|hebt|heeft|kun|kan|wil|wilt|zou|graag|dank|bedankt|goedemorgen|goedemiddag|hoi|ja|nee|maar|want|dan|nu|er|aan|bij|om|op|te|en|al|wel|geen|mijn|onze|ons|jullie|ze|hem|haar|even|alsjeblieft|morgen|vandaag|donderdag|vrijdag|maandag|dinsdag|woensdag|laat|hoe|wat|klaar|gedaan|prima|top|fijn)\b/gi;
  const ENGLISH_MARK = /\b(the|a|an|i|you|your|we|our|my|are|were|have|has|had|can|could|would|will|please|thanks|thank|not|yet|still|for|to|of|with|also|that|this|it|and|but|on|at|by|from|me|us|them|just|if|so|hi|hey)\b/gi;
  function detectLang(text) {
    const nl = (text.match(DUTCH_MARK) || []).length, en = (text.match(ENGLISH_MARK) || []).length;
    return nl > en ? 'nl' : 'en';
  }

  // ---------- sentence utilities ----------
  const splitSentences = text => text.split(/\n+|(?<=[.!?])\s+/).map(s => s.replace(/^\s*[-*•\d.)]+\s+/, '').trim()).filter(Boolean);
  const stripFillers = s => { let prev; do { prev = s; s = s.replace(NAME_GREET, '').replace(FILLER_START, ''); } while (s !== prev); return s; };
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const lcFirst = s => s.charAt(0).toLowerCase() + s.slice(1);

  function removeDeadline(t, dl) {
    if (!dl.found) return t;
    for (const ph of dl.phrases || [dl.phrase]) t = t.replace(new RegExp(ph.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), '');
    return t;
  }

  const stripPolite = t => t
    .replace(/[,;]?\s*(?:and\s+)?(?:i|we)\s+(?:really\s+|still\s+)?(?:need|want)\s+(?:it|this|that|them)\b.*$/i, '')
    .replace(/[,;]?\s*(?:want\s+)?(?:ik|we)\s+(?:heb|hebben)\s+(?:het|ze|die|dat|dit)\s+(?:nog\s+)?nodig\b.*$/i, '')
    .replace(/\b(asap|a\.s\.a\.p\.?|as soon as possible|urgent(?:ly)?|immediately|right away|dringend|z\.?s\.?m\.?|zo snel mogelijk|onmiddellijk|meteen)\b/gi, '')
    .replace(/\b(when you (?:get|have|find) (?:a )?(?:chance|moment|minute|time)|if you (?:can|could|have time|get a chance)|at your convenience|als je tijd hebt|wanneer het uitkomt|als het kan)\b/gi, '')
    .replace(/\b(alsjeblieft|alstublieft|a\.u\.b\.?|svp|graag|alvast|eens|nog even|even)\b/gi, '')
    .replace(/\bplease\b|\bthanks!?|\bthank you!?|\bbedankt!?|\bdank je!?/gi, '');

  function cleanTitle(raw, dl, short, lang) {
    let t = removeDeadline(raw, dl);
    t = t.replace(/[,;]?\s*(?:it'?s|this is|that'?s|het is|dat is)\s+(?:very\s+|erg\s+)?(?:urgent|important|critical|dringend|belangrijk)\b.*$/i, '');
    t = stripPolite(t);
    if (lang === 'nl') t = t.replace(/\b(?:me|mij)\b/gi, short).replace(/\bmijn\b/gi, 'haar');
    else t = t.replace(/\bme\b/gi, short).replace(/\bmy\b/gi, 'her');
    t = t.replace(/[\s,;:!?.\-]+$/, '').replace(/^[\s,;:\-]+/, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.])/g, '$1');
    t = t.replace(/\s+(?:for|by|on|before|until|in|at|to|voor|op|tegen)\s*$/i, '');
    if (lang === 'nl') t = t.replace(/\b(?:om\s+)?te\s+(?=[a-z\u00e0-\u00ff]+(?:en|n)\b)/i, '').replace(/^(?:de|het|een)\s+/i, '');
    if (t.length > 90) t = t.slice(0, 88).replace(/\s+\S*$/, '') + '…';
    return cap(t);
  }

  // Last noun phrase in a text ("I just finished the Q3 report" -> "Q3 report").
  const NP_DET = new Set(['the', 'a', 'an', 'my', 'our', 'this', 'that', 'de', 'het', 'een', 'mijn', 'onze', 'dit', 'dat', 'deze', 'die']);
  const NP_BREAK = new Set(['is', 'are', 'was', 'were', 'will', 'have', 'has', 'had', 'and', 'but', 'which', 'who', 'for', 'to', 'from', 'with', 'in', 'on', 'at', 'by', 'of', 'zijn', 'en', 'maar', 'voor', 'naar', 'van', 'met', 'in', 'op', 'aan', 'door', 'bij', 'heeft', 'hebben', 'af', 'klaar', 'gereed', 'ready', 'done', 'finished', 'now', 'just', 'nu', 'net', 'al']);
  function lastNounPhrase(text) {
    const toks = text.replace(/[^\wÀ-ɏ' -]/g, ' ').split(/\s+/).filter(Boolean);
    let best = '';
    for (let i = 0; i < toks.length; i++) {
      if (!NP_DET.has(toks[i].toLowerCase())) continue;
      const np = [];
      for (let j = i + 1; j < toks.length && np.length < 4; j++) {
        const w = toks[j].toLowerCase();
        if (NP_BREAK.has(w) || VERB_SET.has(w) || NL_INF.has(w) || NP_DET.has(w)) break;
        np.push(toks[j]);
      }
      if (np.length) best = np.join(' ');
    }
    return best;
  }

  // ---------- matchers ----------
  const lastInf = tokens => { for (let i = tokens.length - 1; i >= 0; i--) if (NL_INF.has(tokens[i])) return tokens[i]; return ''; };

  function matchDirect(s0) {
    const s = stripFillers(s0), lower = s.toLowerCase();
    let m;
    const en = v => VERB_SET.has(v);
    // --- English ---
    const wh = /^(?:how|what|where|when|why|who|which)\b/.test(lower);
    if (!wh && (m = lower.match(/\b(?:can|could|would|will)\s+(?:you|u)\b/))) {
      const restStart = m.index + m[0].length;
      const tok = requestVerbAt(lower.slice(restStart), true);
      if (tok) return { lang: 'en', cue: 'asks "can you"', verb: tok.w, at: restStart + tok.i, strength: 'high', s };
    }
    if (!wh && (m = lower.match(/\b(?:can|could|shall)\s+we\s+(?:please\s+|also\s+|just\s+|now\s+)*(\w+)/)) && REQ_VERBS.has(m[1]) && !NON_ACTION.has(m[1]) && !/^(?:go|have|get|meet|see|start)$/.test(m[1])) {
      const tryTo = m[1] === 'try' && lower.slice(m.index + m[0].length).match(/^\s+to\s+(?:also\s+)?(\w+)/);
      if (m[1] !== 'try' || tryTo) { const verb = tryTo ? tryTo[1] : m[1]; const at = tryTo ? m.index + m[0].length + tryTo[0].length - tryTo[1].length : m.index + m[0].length - m[1].length; return { lang: 'en', cue: 'asks "can we"', verb, at, strength: 'medium', s, shared: true }; }
    }
    if ((m = lower.match(/\byou can\s+(?:also\s+|just\s+|first\s+|maybe\s+)*(\w+)/)) && REQ_VERBS.has(m[1]) && !NON_ACTION.has(m[1]) && !/(?:\b(?:if|so|that|how|where|when|what|as|and then|see if)\s*)$/.test(lower.slice(Math.max(0, m.index - 14), m.index)) && !/^(?:find|see|go|do|get|have|look|come)$/.test(m[1])) return { lang: 'en', cue: 'says "you can"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'medium', s };
    if (!wh && (m = lower.match(/\b(?:would|could|can) you (?:please )?be able to\s+(?:also\s+)?(\w+)/))) return { lang: 'en', cue: 'asks "would you be able to"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if (!wh && (m = lower.match(/\b(?:would|do) you mind\s+(\w+)/))) return { lang: 'en', cue: 'asks politely', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if (!wh && (m = lower.match(/\bare you able to\s+(?:also\s+)?(\w+)/))) return { lang: 'en', cue: 'asks "are you able to"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if ((m = lower.match(/\bsee if you can\s+(?:also\s+)?(\w+)/))) return { lang: 'en', cue: 'says "see if you can"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if (!/\bplease let me know\b|\bplease don'?t worry\b/.test(lower) && (m = lower.match(/\bplease\s+(?:also\s+|just\s+|always\s+)*(\w+)/)) && REQ_VERBS.has(m[1]) && !NON_ACTION.has(m[1])) return { lang: 'en', cue: 'says "please"', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if ((m = lower.match(/\b(?:i need you to|i'd like you to|i would like you to|i want you to|you need to|you have to|you should|you must|make sure (?:you |to )|be sure to|remember to|don'?t forget to|need you to)\s*(?:please\s+)?(\w+)/)) && REQ_VERBS.has(m[1])) return { lang: 'en', cue: 'gives an instruction', verb: m[1], at: m.index + m[0].length - m[1].length, strength: 'high', s };
    if ((m = lower.match(/\bdon'?t forget (?:about )?(?!to\b)(.+)/))) return { lang: 'en', cue: 'says "don\'t forget"', verb: '', at: m.index + m[0].length - m[1].length, strength: 'high', s, objectOnly: true };
    if ((m = lower.match(/\bremind me (?:to|about)\s+(.+)/))) return { lang: 'en', cue: 'asks for a reminder', verb: 'remind', at: m.index + m[0].length - m[1].length, strength: 'high', s, remind: true };
    // --- Dutch ---
    if ((m = lower.match(/\b(?:kun|kan|zou|wil|wilt|zouden|willen)\s+(?:je|jij|u|jullie)\s+(.*)/)) && lastInf(words(m[1]))) return { lang: 'nl', cue: 'asks "kun je"', verb: lastInf(words(m[1])), at: m.index + m[0].length - m[1].length, strength: 'high', s, nlInf: true };
    if ((m = lower.match(/\b(?:vergeet niet(?: om| te)?|vergeet (?:niet )?(?:om )?|denk eraan(?: om)?|zorg (?:ervoor )?dat(?: je)?|ik wil (?:graag )?dat je|je moet|je zou moeten|ik zou graag willen dat je)\s+(.*)/)) && lastInf(words(m[1]))) return { lang: 'nl', cue: 'gives an instruction', verb: lastInf(words(m[1])), at: m.index + m[0].length - m[1].length, strength: 'high', s, nlInf: true };
    if ((m = lower.match(/\b(?:graag|alsjeblieft|alstublieft|a\.u\.b\.?|svp)\s+(.*)/)) && (lastInf(words(m[1])) || NL_IMP.has(words(m[1])[0] || ''))) return { lang: 'nl', cue: 'says "graag"', verb: lastInf(words(m[1])) || words(m[1])[0], at: m.index + m[0].length - m[1].length, strength: 'high', s, nlInf: !!lastInf(words(m[1])) };
    if ((m = lower.match(/\bherinner (?:me|mij)(?: er(?:aan)?)?(?: ook)?(?: aan| om)?\s+(.+)/))) return { lang: 'nl', cue: 'asks for a reminder', verb: 'herinner', at: m.index + m[0].length - m[1].length, strength: 'high', s, remind: true };
    // --- imperatives ---
    const copula = /^\w+\s+(?:is|are|was|were|has|have|had|will|would|does|did|can|could|am|isn'?t|aren'?t|wasn'?t)\b/.test(lower);
    if (!copula && (m = lower.match(/^(\w+)\b/)) && en(m[1]) && !/^(get|take|put|give|set|make|add|move|look|check|pick)$/.test(m[1])) return { lang: 'en', cue: 'is phrased as an instruction', verb: m[1], at: 0, strength: 'high', s };
    if (!copula && (m = lower.match(/^(get|take|put|give|set|make|add|move|look|check|pick)\s+(\w+)/)) && !/^(it|that|this|me|us|you|a|an|is|are|was)$/.test(m[2])) return { lang: 'en', cue: 'is phrased as an instruction', verb: m[1], at: 0, strength: 'high', s };
    if (!copula && (m = lower.match(/^([a-zà-ÿ]+)\s+(\S+)/)) && NL_IMP.has(m[1]) && !/^(je|jij|u|maar|even)$/.test(m[2]) && !/^(maak|kijk|zorg)\s+(je|jij)\b/.test(lower)) return { lang: 'nl', cue: 'is phrased as an instruction', verb: m[1], at: 0, strength: 'high', s };
    // --- need ---
    const negNeed = /\b(?:don'?t|dont|do not|doesn'?t|didn'?t|no|not|never)\b[^.!?]{0,30}\b(?:need|want)\b/.test(lower);
    if (!negNeed && (m = lower.match(/\b(?:i|we)\s+(?:really\s+|still\s+|also\s+)?need\s+(?!you\b|to\b)(.+)/)) && m[1].split(/\s+/).length <= 9) return { lang: 'en', cue: /\bi\s/.test(m[0]) ? 'says "I need"' : 'says "we need"', verb: '', at: m.index + m[0].length - m[1].length, strength: /\bi\s/.test(m[0]) ? 'high' : 'medium', s, need: true };
    if (!/\b(?:niet|geen|nooit)\b[^.!?]{0,30}\bnodig\b/.test(lower) && (m = lower.match(/\b(ik|we|wij) heb(?:ben)? (?:nog )?(.+?) (?:nog )?nodig\b/))) return { lang: 'nl', cue: m[1] === 'ik' ? 'says "ik heb ... nodig"' : 'says "we hebben ... nodig"', verb: '', at: m.index + m[0].indexOf(m[2]), strength: m[1] === 'ik' ? 'high' : 'medium', s, need: true, needObj: m[2] };
    return null;
  }

  const trimEnd = x => x.replace(/[.!?]+$/, '').trim();
  function matchIndirect(s0) {
    const s = stripFillers(s0), lower = s.toLowerCase();
    let m;
    const tail = (mm, g) => trimEnd(s.slice(mm.index + mm[0].length - mm[g].length));
    // English
    if ((m = lower.match(/\b(?:i|we)\s+(?:still\s+)?haven'?t\s+heard\b\s*(.*)/))) return { lang: 'en', type: 'heard', cue: 'has not heard back', obj: tail(m, 1) };
    if ((m = lower.match(/\b(?:i|we)\s+(?:still\s+)?haven'?t\s+(?:received|seen|got|had)\b\s*(.*)/))) return { lang: 'en', type: 'missing', cue: 'something has not arrived', obj: tail(m, 1) };
    if ((m = lower.match(/\b(?:still\s+)?waiting (?:for|on)\s+(.+)/))) return { lang: 'en', type: 'waiting', cue: 'is waiting on something', obj: tail(m, 1) };
    if ((m = lower.match(/\bis (?:the|my|our)\s+(.+?)\s+(?:ready|done|finished|sorted|booked|sent)\b/))) return { lang: 'en', type: 'status', cue: 'asks if something is ready', obj: s.slice(m.index + 3, m.index + m[0].length).replace(/\s+(ready|done|finished|sorted|booked|sent)$/i, '').replace(/^(the|my|our)\s+/i, '').trim() };
    if ((m = lower.match(/\b(?:did|have|has)\s+(?:you|we|they)\s+(?:already\s+)?(sent|send|booked|book|paid|pay|replied|reply|confirmed|confirm|finished|submitted|filed|called|emailed)\b\s*(.*)/))) return { lang: 'en', type: 'check', cue: 'asks if something was done', obj: `${m[1]} ${trimEnd(m[2])}`.trim() };
    if ((m = lower.match(/\b(?:it would be|would be) (?:great|good|nice|helpful) if\b\s*(.*)/)) && !PERSONAL.test(lower)) return { lang: 'en', type: 'soft', cue: 'makes a soft request', obj: tail(m, 1) };
    // Dutch
    if ((m = lower.match(/\bik heb (?:nog )?(?:niets|niks|geen\s+\w+)\s+(?:ontvangen|gehoord|gezien)\b\s*(.*)/))) return { lang: 'nl', type: 'missing', cue: 'something has not arrived', obj: ('nog niets gehoord ' + tail(m, 1)).trim() };
    if ((m = lower.match(/\bik heb (.+?) (?:nog )?niet (?:ontvangen|gezien|gekregen)\b/))) return { lang: 'nl', type: 'missing', cue: 'something has not arrived', obj: s.slice(m.index + 7, m.index + 7 + m[1].length).replace(/^(?:de|het|een|mijn|onze)\s+/i, '').trim() + ' niet ontvangen' };
    if ((m = lower.match(/\b(?:ik )?wacht (?:nog )?(?:al )?op\s+(.+)/))) return { lang: 'nl', type: 'waiting', cue: 'is waiting on something', obj: tail(m, 1) };
    if ((m = lower.match(/\bis (?:de|het|mijn|onze|dat|die)\s+(.+?)\s+(?:al\s+)?(?:klaar|af|gedaan|verstuurd|geregeld|geboekt|rond|binnen)\b/))) return { lang: 'nl', type: 'status', cue: 'asks if something is ready', obj: s.slice(m.index + 3, m.index + m[0].length).replace(/\s+(al\s+)?(klaar|af|gedaan|verstuurd|geregeld|geboekt|rond|binnen)$/i, '').replace(/^(de|het|mijn|onze|dat|die)\s+/i, '').trim() };
    if ((m = lower.match(/\b(?:heb|had|hebben|hadden)\s+(?:je|jij|u)\s+(?:al\s+)?(.+?)\s*(?:al\s+)?(verstuurd|geboekt|betaald|gebeld|gemaild|ontvangen|gedaan|geregeld|besteld|bevestigd|ingediend|afgerond)\b/))) return { lang: 'nl', type: 'check', cue: 'asks if something was done', obj: `${s.slice(m.index + m[0].indexOf(m[1]), m.index + m[0].indexOf(m[1]) + m[1].length).replace(/^(?:de|het|een|mijn|onze)\s+/i, '').replace(/\s+al$/i, '').trim()} ${m[2]}` };
    if ((m = lower.match(/\bhet (?:zou|was) (?:fijn|mooi|handig|top|geweldig)(?: zijn)? (?:als|dat)\b\s*(.*)/)) && !PERSONAL.test(lower)) return { lang: 'nl', type: 'soft', cue: 'makes a soft request', obj: tail(m, 1) };
    return null;
  }

  // Follow-ups: Nienke asks how an earlier request is going.
  function matchFollowup(s0) {
    const s = stripFillers(s0), lower = s.toLowerCase();
    let m;
    const obj = (mm, g) => trimEnd(s.slice(mm.index + mm[0].length - mm[g].length)).replace(/^(?:the|my|our|de|het|mijn|onze)\s+/i, '');
    const pats = [
      [/\bany (?:news|update|updates|luck|progress)(?:\s+(?:on|about|with))?\s*(.*)/, 'en'],
      [/\b(?:what'?s|what is) the (?:status|update)(?:\s+(?:of|on|with))?\s*(.*)/, 'en'],
      [/\bhow(?:'s| is) it going with\s+(.*)/, 'en'],
      [/\bhave you (?:had a chance|got(?:ten)? (?:to|round to))\s*(?:to\s+)?(.*)/, 'en'],
      [/\bdid you (?:get a chance|get to|manage)\s*(?:to\s+)?(.*)/, 'en'],
      [/\b(?:is|was) (?:that|it) (?:done|sorted|ready)(?: yet)?\b()/, 'en'],
      [/\bnog (?:geen )?(?:nieuws|iets gehoord|reactie)(?:\s+(?:over|van))?\s*(.*)/, 'nl'],
      [/\bhoe staat het (?:er )?(?:mee|met)\s*(.*)/, 'nl'],
      [/\bwat is de status (?:van|met)\s*(.*)/, 'nl'],
      [/\bben je er al aan toegekomen\b()/, 'nl'],
      [/\bis (?:dat|het) al (?:klaar|gedaan|af|geregeld|verstuurd)\b()/, 'nl'],
      [/\bheb je (?:het|dat) al (?:gedaan|geregeld|verstuurd|geboekt)\b()/, 'nl'],
      [/\bal (?:iets|nieuws) gehoord\b\s*(?:over|van)?\s*(.*)/, 'nl'],
    ];
    for (const [re, lang] of pats) if ((m = lower.match(re))) return { lang, obj: m[1] === undefined || m[1] === '' ? '' : obj(m, 1) };
    return null;
  }

  const UNCLEAR_CUES = [
    [/\b(?:let'?s|we need to|we should)\s+(?:talk|discuss|chat|speak|catch up|meet|go over|have a call|sync|align|call)\b/i, 'Might be a meeting or a discussion, but no time is agreed'],
    [/\b(?:laten we|zullen we)\s+(?:[\w\u00e0-\u00ff]+\s+){0,3}?(?:bellen|overleggen|praten|afstemmen|bespreken|afspreken|sparren|zitten|kletsen)\b/i, 'Might be a meeting or a discussion, but no time is agreed'],
    [/\b(?:are you|will you be)\s+(?:free|available|around)\b/i, 'Scheduling question, not clear what it is for'],
    [/\b(?:heb|ben)\s+je\s+(?:morgen |vandaag |deze week )?(?:tijd|vrij|beschikbaar)\b/i, 'Scheduling question, not clear what it is for'],
    [/\bdid you (?:see|get|read) (?:my|the) (?:email|message|mail|whatsapp|text)\b/i, 'Refers to another message, so the request itself is unknown'],
    [/\bheb je (?:mijn|de) (?:mail|e-?mail|bericht|appje|app|whatsapp) (?:gezien|gelezen|gekregen)\b/i, 'Refers to another message, so the request itself is unknown'],
    [/\b(?:that|the)\s+(?:thing|stuff|matter|situation|issue)\b.*\b(?:we|i|you)\b/i, 'Refers to something without naming it'],
    [/\b(?:dat|het)\s+(?:ding|gedoe|dingetje|zaakje)\b/i, 'Refers to something without naming it'],
  ];
  const DEADLINE_WORDS = /\b(deadline|due|closes|closing|expires|cut-?off|submission|sluit|sluiting|uiterste datum|inschrijving)\b/i;


  // ---------- who is a message for? ----------
  const escRe = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const namesRe = names => (names && names.length ? names.map(escRe).join('|') : '');
  // 'me' (the person reading the chat), 'both' (you and a co-worker), or a co-worker's name
  function whoFor(s, owner) {
    const names = namesRe(owner && owner.coworkers);
    if (/\b(?:you both|both of you|you two|you guys|you all|jullie)\b/i.test(s)) return { who: 'both', name: '' };
    if (!names) return { who: 'me', name: '' };
    if (new RegExp(`\\b(?:you and|and you)\\s+(?:${names})\\b|\\b(?:${names})\\s+and\\s+you\\b|\\byou\\s*(?:\\+|&)\\s*(?:${names})\\b`, 'i').test(s)) return { who: 'both', name: '' };
    const actor = s.match(new RegExp(`(?:^|[,;:.!?]\\s*|\\b(?:and|but|so|also|maybe|then|oh)\\s+)(${names})\\s*(?:,\\s*)?(?:can|could|should|will|would|needs? to|has to|must|kan|zou|moet|gaat)\\b|^(${names})[,:]\\s|\\bfor\\s+(${names})\\s+to\\b`, 'i'));
    if (actor) return { who: 'other', name: actor[1] || actor[2] || actor[3] };
    return { who: 'me', name: '' };
  }
  // "you and John can help me with this"
  function matchBothActor(s, owner) {
    const names = namesRe(owner && owner.coworkers);
    const pat = names ? `(?:you and|and you)\\s+(?:${names})|(?:${names})\\s+and\\s+you|you both|both of you|you two` : 'you both|both of you|you two';
    const m = s.match(new RegExp(`(?:${pat})\\s+(?:can|could|should|will|would|need to|have to|must)\\s+(?:also\\s+|please\\s+)?([a-z][\\w'-]*)\\b(.*)`, 'i'));
    if (!m || !REQ_VERBS.has(m[1].toLowerCase()) || NON_ACTION.has(m[1].toLowerCase())) return null;
    return (m[1] + m[2]).trim();
  }
  // A coworker doing something, said about them: "John can take the LinkedIn post next week."
  function matchOtherActor(s, owner) {
    const names = namesRe(owner && owner.coworkers); if (!names) return null;
    const m = s.match(new RegExp(`(?:^|[,;:.!?]\\s*|\\b(?:and|but|so|also|maybe|then|oh)\\s+)(${names})\\s*(?:,\\s*)?(?:can|could|should|will|would|needs? to|has to|must)\\s+(?:also\\s+|please\\s+|first\\s+|then\\s+)?([a-z][\\w'-]*)\\b(.*)`, 'i'));
    if (!m || !REQ_VERBS.has(m[2].toLowerCase()) || NON_ACTION.has(m[2].toLowerCase())) return null;
    return { name: m[1], rest: (m[2] + m[3]).trim() };
  }
  // Nienke talking about her own plan, or about "we"
  function matchSelfOrGeneral(s) {
    const lower = s.toLowerCase();
    const hasAction = [...words(lower)].some(w => REQ_VERBS.has(w) || NL_INF.has(w));
    if (!hasAction || contentWords(lower).length < 1) return null;
    if (/\b(?:i|ik)\s+(?:still\s+|also\s+|really\s+|just\s+|only\s+|then\s+)?(?:need to|have to|must|should|will|am going to|want to|wanna|moet|zal|wil|ga)\b|\bi['\u2019]ll\b|\bi['\u2019]m going to\b|\blet me\b|\bik ga\b/.test(lower)) return { kind: 'own', reason: 'Nienke says she will do this herself, so it is not a task for you' };
    // "we need to change X", "let's add the date", "would be great to find X": said as "we", but in practice a task that includes you
    let sm;
    const soft = /^(?:try|see|talk|go|wait|start|do|keep|think|hope|ask|stop|check back|continue|begin|celebrate|meet|eat|get|have)$/;
    if ((sm = lower.match(/\bwe need to\s+(?:also\s+|still\s+|first\s+|really\s+)?(\w+)/)) && REQ_VERBS.has(sm[1]) && !NON_ACTION.has(sm[1])) return { kind: 'shared', at: sm.index + sm[0].length - sm[1].length };
    if ((sm = lower.match(/\b(?:let'?s|lets)\s+(?:also\s+|just\s+|then\s+|now\s+|please\s+|always\s+)*(\w+)/)) && REQ_VERBS.has(sm[1]) && !soft.test(sm[1]) && !NON_ACTION.has(sm[1])) return { kind: 'shared', at: sm.index + sm[0].length - sm[1].length };
    if ((sm = lower.match(/\b(?:it )?would be (?:great|good|nice|helpful|useful) to\s+(?:also\s+)?(\w+)/)) && REQ_VERBS.has(sm[1]) && !NON_ACTION.has(sm[1])) return { kind: 'shared', at: sm.index + sm[0].length - sm[1].length };
    if (/\b(?:we|wij)\s+(?:also\s+|still\s+|really\s+|maybe\s+|just\s+)?(?:need to|should|could|can|have to|must|will|want to|moeten|kunnen|zullen)\b|\bwe['\u2019]ll\b|\b(?:let['\u2019]?s|lets|laten we)\b/.test(lower)) return { kind: 'discussion', reason: 'General discussion ("we" or "let\'s"), not a request to you' };
    return null;
  }
  const AUTOMATED = /BEGIN:VCARD|\b(?:verification code|verificatie|bevestigingscode|your code is|je code is|do not share (?:this|your) code|deel (?:deze )?code|one-?time (?:password|code))\b|\b(?:referral|promo(?:tion)? code|invite code|use my code|sign up with (?:my|her) link|join me and over \d+)\b|waiting for this message\.? this may take a while/i;

  // ---------- sentence classification ----------
  // cx: { antecedent: string, prevRequest: { title, text } | null }
  function classifySentence(raw, nowMs, owner, cx) {
    cx = cx || {};
    const short = (owner && owner.short) || 'Nienke';
    const s = raw.trim(), lower = s.toLowerCase();
    const lang = detectLang(s);
    const dl = parseDeadline(s, nowMs);
    const hedge = HEDGE.test(lower), urgent = HIGH_RE.test(lower);
    const urgentWord = HIGH_RE.test(lower.replace(/!{2,}/g, ''));
    const base = { sentence: s, dl, lang };
    const reasons = [];
    const who = whoFor(s, owner);
    let forTag = who.who === 'other' ? { for: 'other', forName: who.name } : who.who === 'both' ? { for: 'both', forName: '' } : { for: 'me', forName: '' };

    if (/^(?:check|look)\s+(?:out|at this|at that)\b|^(?:kijk|bekijk)\s+(?:eens\s+)?(?:dit|deze|dat)\b/i.test(stripFillers(s))) return { ...base, kind: 'chat', reasons: ['Sharing something, not asking for work'] };
    const direct = matchDirect(s);
    if (direct && direct.cue === 'is phrased as an instruction' && /\b(?:lol|haha+|hehe)\b|[\u{1F600}-\u{1F64F}]/iu.test(s)) return { ...base, kind: 'chat', reasons: ['Joking tone, not a request'] };
    if (!direct && urgentWord && !contentWords(lower.replace(HIGH_RE, '')).length) return { ...base, kind: 'modifier', reasons: ['Adds urgency to the previous request'] };
    if (direct && PERSONAL.test(lower) && direct.need) return { ...base, kind: 'chat', reasons: ['Personal remark'] };

    if (direct && direct.shared) forTag = { for: 'shared', forName: '' };
    if (direct) {
      const rest = direct.s.slice(direct.at);
      const l = direct.lang;
      const afterVerb = direct.objectOnly || direct.need || direct.nlInf || direct.remind ? rest
        : rest.replace(/^\w+\s*/, '').replace(/^(?:at|into|for|up|over|through|on|with)\s+/i, '');
      const restForm = direct.needObj !== undefined ? direct.needObj : afterVerb;
      const restClean = stripPolite(removeDeadline(restForm, dl));
      const first = (restClean.toLowerCase().match(/[a-zà-ÿ']+/) || [''])[0];
      const cw = contentWords(restClean).filter(w => !PRON.has(w) && !NL_INF.has(w));
      const pronounOnly = !direct.remind && (!restClean.trim() || (PRON.has(first) && cw.length === 0) || (!cw.length && !direct.need));
      if (direct.need && pronounOnly && (dl.found || urgent)) return { ...base, kind: 'modifier', reasons: ['Adds urgency or a deadline to the previous request'] };
      if (direct.need && (direct.lang === 'en' ? /^(?:it|that|this|them|those|these)\b/i.test(restClean.trim()) : /^(?:het|dat|dit|ze)$/i.test(restClean.trim()))) return { ...base, kind: 'chat', reasons: ['A statement about a need, not a request'] };

      let resolved = null;
      if (pronounOnly && cx.antecedent) resolved = cx.antecedent;
      if (pronounOnly && !resolved) return { ...base, kind: 'unclear', reasons: [`Message ${direct.cue}, but does not say what (only "${first || 'nothing'}")`], suggestion: null };
      const hedgeAt = (lower.match(HEDGE) || { index: 1e9 }).index;
      if (hedge && hedgeAt < direct.at) return { ...base, kind: 'unclear', reasons: ['Sounds like a possible request, but the wording is tentative'], suggestion: null };
      if (dl.conflict) return { ...base, kind: 'unclear', reasons: ['Two different deadlines are mentioned'], suggestion: null };

      let title;
      if (direct.remind && l === 'nl') title = `${short} eraan herinneren: ${lcFirst(cleanTitle(rest, dl, short, 'nl'))}`;
      else if (direct.remind) title = `Remind ${short} to ${lcFirst(cleanTitle(rest, dl, short, 'en'))}`;
      else if (direct.need && l === 'nl') title = `${cap(cleanTitle(restForm, dl, short, 'nl'))} nodig`;
      else if (direct.need) {
        const what = cleanTitle(rest.replace(/^to\s+/i, ''), dl, short, 'en');
        title = VERB_SET.has((what.toLowerCase().match(/^\w+/) || [''])[0]) ? what : cap(what.replace(/^(?:the|a|an|my|our)\s+/i, '')) + ' needed';
      } else if (resolved) {
        if (l === 'nl') title = `${cap(direct.verb || 'Bekijken')}: ${resolved}`;
        else {
          const t0 = cleanTitle(direct.s.slice(direct.at), dl, short, 'en');
          title = /\b(it|this|that|them|those|these)\b/i.test(t0) ? t0.replace(/\b(it|this|that|them|those|these)\b/i, `the ${resolved}`) : `${t0} (${resolved})`;
        }
      } else title = cleanTitle(direct.s.slice(direct.at), dl, short, l);

      // "Can you send it to Sam?" after "I finished the proposal": name the thing
      let swapped = '';
      if (!resolved && cx.antecedent && !direct.remind && !direct.need) {
        const strong = l === 'nl' ? /\b(die|deze|dit|ze)\b/i : /\b(it|them|those|these)\b/i;
        const weak = l === 'nl' ? /^(?:\S+\s+)?(het|dat)\b/i : /^(?:\S+\s+)?(this|that)\b/i;
        const hit = strong.test(title) ? strong : weak.test(title) ? /\b(het|dat|this|that)\b/i : null;
        if (hit) { title = title.replace(hit, l === 'nl' ? cx.antecedent : `the ${cx.antecedent}`); swapped = cx.antecedent; }
        if (swapped) title = cap(title);
      }

      // "Send it to Sam" with nothing earlier that says what "it" is
      const strongPron = l === 'nl' ? /\b(die|deze|dit|ze)\b/i : /\b(it|them|those|these)\b/i;
      const unnamed = !resolved && !swapped && strongPron.test(title);
      reasons.push(`Message ${direct.cue}`);
      if (unnamed) reasons.push('Says "it" without naming it, please check the original message');
      if (swapped) reasons.push(`Resolved the pronoun to "${swapped}" from an earlier message`);
      if (resolved) reasons.push(`Resolved the pronoun to "${resolved}" from an earlier message`);
      if (dl.exact) reasons.push(`Deadline: "${dl.phrase}"`);
      else if (dl.found) reasons.push(`Timing "${dl.phrase}" is not an exact date`);
      if (urgent) reasons.push('Urgent wording');
      return { ...base, ...forTag, kind: 'task', reminder: REMINDER_RE.test(s), confidence: direct.strength === 'medium' || resolved || swapped || unnamed ? 'medium' : 'high', title, reasons, verb: direct.verb, resolved: resolved || swapped };
    }

    const follow = matchFollowup(s);
    if (follow) {
      const pronounOnly = !contentWords(follow.obj).filter(w => !PRON.has(w)).length;
      return { ...base, kind: 'followup', obj: pronounOnly ? '' : follow.obj, pronounOnly, reasons: ['Asks how an earlier request is going'] };
    }

    const indirect = matchIndirect(s);
    if (indirect) {
      const objWords = contentWords(indirect.obj || '').filter(w => !PRON.has(w));
      if (hedge) return { ...base, kind: 'unclear', reasons: ['Possible request, but the wording is tentative'], suggestion: null };
      if (!objWords.length) return { ...base, kind: 'unclear', reasons: [`Message ${indirect.cue}, but does not say what`], suggestion: null };
      const o = removeDeadline(indirect.obj, dl).replace(/[\s,;:]+$/, '').replace(/^(?:the|my|our|de|het|mijn|onze)\s+/i, '').trim();
      const nl = indirect.lang === 'nl';
      const titles = nl
        ? { missing: `Opvolgen: ${o}`, waiting: `Opvolgen: wachten op ${o}`, status: `Status checken: ${o}`, check: `Status checken: ${o}`, soft: cap(o) }
        : { heard: `Follow up: no news ${o}`, missing: `Follow up: ${o} not received`, waiting: `Follow up: waiting for ${o}`, status: `Check status: ${o}`, check: `Confirm status: ${o}`, soft: cap(o) };
      reasons.push(`Indirect request: ${indirect.cue}`);
      if (dl.exact) reasons.push(`Deadline: "${dl.phrase}"`);
      const fix = t => nl ? t.replace(/\bme\b|\bmij\b/gi, short).replace(/\bmijn\b/gi, 'haar') : t.replace(/\bme\b/gi, short).replace(/\bmy\b/gi, 'her');
      return { ...base, ...forTag, kind: 'task', confidence: 'medium', title: fix(titles[indirect.type]), reasons, indirect: true, objText: o };
    }

    for (const [re, why] of UNCLEAR_CUES) {
      if (re.test(lower)) {
        if (PERSONAL.test(lower)) return { ...base, kind: 'chat', reasons: ['Social plan'] };
        return { ...base, kind: 'unclear', reasons: [why], suggestion: { title: s.replace(/[?!.]+$/, '').slice(0, 90), due: dl.exact ? dl.due : '', priority: detectPriority(s, dl.due, nowMs), category: detectCategory(s), deadlineText: dl.found ? dl.phrase : '' } };
      }
    }
    const both = matchBothActor(s, owner);
    if (both) { reasons.push('Said about you and a co-worker together'); return { ...base, kind: 'task', for: 'both', forName: '', confidence: 'medium', title: cleanTitle(both, dl, short, lang), reasons }; }
    const actor = who.who === 'both' ? null : matchOtherActor(s, owner);
    if (actor) {
      reasons.push(`${actor.name} is named as the one to do it`);
      if (dl.exact) reasons.push(`Deadline: "${dl.phrase}"`);
      return { ...base, kind: 'task', for: 'other', forName: actor.name, confidence: 'medium', title: cleanTitle(actor.rest, dl, short, lang), reasons };
    }
    const sg = matchSelfOrGeneral(s);
    if (sg && sg.kind === 'shared' && contentWords(removeDeadline(s.slice(sg.at), dl)).filter(w => !PRON.has(w)).length < 2) return { ...base, kind: 'discussion', reasons: ['General "we" talk without a clear thing to do'] };
    if (sg && sg.kind === 'shared') {
      reasons.push('Said as "we" or "let\'s", it probably includes you, please check');
      if (dl.exact) reasons.push(`Deadline: "${dl.phrase}"`);
      return { ...base, kind: 'task', for: 'shared', forName: '', reminder: REMINDER_RE.test(s), confidence: 'medium', title: cleanTitle(s.slice(sg.at), dl, short, lang), reasons };
    }
    if (sg) return { ...base, kind: sg.kind, reasons: [sg.reason] };
    if (/^(?:it|this|that|they|het|dit|dat|ze)\b/i.test(lower) && (dl.found || urgent)) return { ...base, kind: 'modifier', reasons: ['Adds urgency or a deadline to the previous request'] };

    // short continuation of the previous request: "And also the budget" / "En ook de begroting"
    const cont = stripFillerOnly(s);
    if (cx.prevRequest && cont && cont.rest && !hedge) {
      const verb = (cx.prevRequest.title.split(/\s+/)[0] || '').toLowerCase();
      const hasVerb = VERB_SET.has(verb) || NL_IMP.has(verb);
      const title = hasVerb ? `${cap(verb)} ${lcFirst(cont.rest)}` : cap(cont.rest);
      return { ...base, kind: 'unclear', reasons: [`Short follow-up to your previous request ("${cx.prevRequest.title}"). Assumes the same action, please check.`], suggestion: { title: title.slice(0, 90), due: dl.exact ? dl.due : '', priority: detectPriority(s, dl.due, nowMs), category: detectCategory(s), deadlineText: dl.found ? dl.phrase : '' } };
    }

    if (hedge && /\b(?:you|your|u|jij|je|jouw)\b/.test(lower) && (TOPIC.test(lower) || [...VERB_SET].some(v => new RegExp(`\\b${v}(?:ing|e|s)?\\b`).test(lower)) || [...NL_INF].some(v => new RegExp(`\\b${v}\\b`).test(lower)))) return { ...base, kind: 'unclear', reasons: ['Possible task mentioned, but nothing is asked or agreed'], suggestion: null };
    if (DEADLINE_WORDS.test(lower) && dl.found) return { ...base, kind: 'deadline', reasons: ['Mentions a deadline without saying what to do'] };
    return { ...base, kind: 'chat', reasons: ['No request or deadline found'] };
  }

  // "And also the budget": conjunction + short noun phrase, no subject pronoun, no verb
  function stripFillerOnly(s) {
    const m = s.match(/^(?:(?:and|also|plus|and also|oh and|en|ook|en ook|daarnaast|nog)\s+)+(?:one more(?: thing)?:?\s+)?(.+)$/i);
    if (!m) return null;
    let rest = m[1].replace(/[.!?]+$/, '').trim();
    const ws = rest.split(/\s+/);
    if (ws.length > 6 || /\?$/.test(s)) return null;
    if (/^(?:i|we|you|he|she|they|ik|we|je|jij|hij|zij|ze|it|het)\b/i.test(rest)) return null;
    if (VERB_SET.has(ws[0].toLowerCase()) || NL_IMP.has(ws[0].toLowerCase())) return null;
    if (!NP_DET.has(ws[0].toLowerCase()) && ws.length > 3) return null;
    return { rest };
  }

  // ---------- status signals from the conversation ----------
  // Words that say "not finished": negations, plans and wishes. A "done" word in the same sentence does not count.
  const NEG = /\b(?:not yet|nog niet|nog niks|niet gelukt|haven'?t|hasn'?t|hadn'?t|couldn'?t|didn'?t|don'?t think|do not think|dont think|kon niet|nog geen|isn'?t (?:done|ready)|yet\b|need to|needs to|have to|going to|about to|plan to|trying to|will|i'?ll|should|can'?t|cannot|unable|let me know|moet|ga ik|zal)\b/i;
  // Clear "I finished it" wording. Plain "sent" is not enough: "you sent me ..." is not a completion.
  const DONE_WORD_EN = /\b(?:done|finished|completed|all set|sorted|handled|taken care of|all good now)\b/i;
  const DONE_I_EN = /\b(?:i|we)(?:'ve| have)?\s+(?:just\s+|already\s+|now\s+|also\s+)?(?:sent|booked|paid|submitted|filed|ordered|shared|forwarded|emailed|called|uploaded|downloaded|added|created|cancel(?:l)?ed|signed|transferred|processed|fixed|updated|checked|renamed|replied|reached out)\b/i;
  const DONE_LEAD_EN = /^(?:sent|booked|paid|submitted|filed|ordered|uploaded|added|cancel(?:l)?ed|forwarded|emailed|called)\b(?!\s+(?:you|me)\b)/i;
  const DONE_PASSIVE_EN = /\b(?:has|have|had) been\s+(?:sent|booked|paid|done|submitted|filed|ordered|uploaded|added|processed|cancel(?:l)?ed)\b|\b(?:it|they|them|this|that|everything|all)\s*(?:is|are|was|were)\s+(?:now\s+)?(?:sent|booked|paid|done|ready|sorted|uploaded|added)\b|\b[a-z]+(?:s)?\s+(?:sent|booked|paid|submitted|uploaded)[.!\s]*$/i;
  const DONE_NL = /\b(?:klaar|gedaan|verstuurd|verzonden|geboekt|betaald|geregeld|afgerond|ingediend|gemaild|gebeld|besteld|doorgestuurd|opgestuurd|gedeeld|gelukt|afgehandeld|gestuurd|bevestigd|ondertekend|geplaatst|gepland|het is rond)\b/i;
  const PROGRESS_EN = /\b(?:working on|on it|i'?ll (?:do|send|book|call|check|get|take care|handle|sort|look|have|arrange|pay|email|text|reach|follow|start|try)\b|doing it now|in progress|looking into|almost (?:done|ready|there)|nearly (?:done|there)|finishing|starting (?:now|on)|busy with|i(?:'m| am) on it|i(?:'ll| will)\s+(?:go and\s+)?(?:do|check|look|have a look|process|handle|sort|try|add|send|book|call|email|pay|get|start|fix|find|make|put)\b)\b/i;
  const PROGRESS_NL = /\b(?:ik ben ermee bezig|ben ermee bezig|bezig (?:met|ermee)|ik regel|komt goed|komt voor elkaar|ik pak (?:het|dat) op|ik stuur|ik boek|ik bel|ik mail|doe ik|dat doe ik|ik kijk (?:ernaar|er naar)|ik duik|bijna (?:klaar|af|rond)|ik ben aan het|ik ga (?:het|dat|dit|ze|die)?\s*\w+|ik zal)\b/i;
  const CANCEL = /\b(never ?mind|no need (?:anymore|any more)|no need for (?:it|this|that|the)|no need to (?:do|send|check|make|worry about) (?:it|this|that)|forget (?:it|about it|about that|that)|scratch that|not needed (?:anymore|any more)|don'?t bother|laat maar|hoeft niet meer|niet meer nodig|vergeet maar|vergeet dat|toch niet|schrap dat|laat zitten)\b/i;
  const THANKS_DONE = /\b(?:(?:thanks|thank you|thx) for (?:sending|booking|sorting|arranging|handling|doing|taking care|getting|paying|filing|sharing|forwarding)|(?:bedankt|dank je|dankjewel|dank u) voor (?:het )?(?:sturen|boeken|regelen|doorsturen|opsturen|betalen|plannen|bevestigen|versturen|doen))\b/i;

  // role: 'me' (you, in the exported chat) or 'nienke'. Returns [{type, strength, obj}]
  const plainQuotes = t => (t || '').replace(/[\u2018\u2019\u02bc]/g, "'");
  function statusSignals(text, role) {
    const out = [];
    for (const raw of splitSentences(plainQuotes(text))) {
      const s = raw.trim(), q = /\?\s*$/.test(s);
      const obj = [...nounTokens(s)];
      const wordCount = words(s).length;
      if (PERSONAL.test(s)) continue;
      if (role === 'me') {
        if (q) continue;
        const almost = /\b(?:almost|nearly|bijna|vrijwel|not|nog niet)\s+(?:\w+\s+)?(?:done|finished|ready|klaar|af)\b/i.test(s);
        const explicitDone = !almost && (DONE_WORD_EN.test(s) || DONE_NL.test(s));
        const aboutOther = /\b(?:that|which|who|when|if|once|after|before|because|since)\b[^.!?]{0,40}\b(?:was|were|is|are|been)\s+(?:sent|booked|paid|done|submitted|uploaded|added|ready)/i.test(s);
        const doneByI = DONE_I_EN.test(s) || DONE_LEAD_EN.test(s) || (!aboutOther && DONE_PASSIVE_EN.test(s));
        const negated = NEG.test(s) && !(/\b(?:done|finished|completed)\b/i.test(s) && !/\b(?:not|n'?t|yet|need to|going to)\b/i.test(s));
        if ((explicitDone || doneByI) && !negated) out.push({ type: 'done', strength: explicitDone ? 'high' : 'medium', obj, text: s, wordCount });
        else if (PROGRESS_EN.test(s) || PROGRESS_NL.test(s)) out.push({ type: 'progress', strength: 'medium', obj, text: s, wordCount });
      } else {
        if (CANCEL.test(s)) out.push({ type: 'cancel', strength: 'high', obj, text: s, wordCount });
        else if (THANKS_DONE.test(s)) out.push({ type: 'done', strength: 'medium', obj, text: s, wordCount });
      }
    }
    return out;
  }

  // ---------- message level ----------
  // cx: { antecedent, prevRequest }  (from earlier messages in the conversation)
  function classifyMessage(msg, nowMs, owner, cx) {
    cx = cx || {};
    if (AUTOMATED.test(msg.text || '') || /^\s*https?:\/\/\S+\s*$/.test(msg.text || '')) return { items: [], chatReason: 'Looks like an automated or pasted message (code, link or promotion)', lang: detectLang(msg.text || ''), antecedentOut: '' };
    const sentences = splitSentences(plainQuotes(msg.text));
    const items = [];
    const chatReasons = [];
    let antecedent = cx.antecedent || '';
    for (const sentence of sentences) {
      const r = classifySentence(sentence, nowMs, owner, { antecedent, prevRequest: cx.prevRequest });
      const np = lastNounPhrase(sentence);
      if (r.kind === 'chat') { chatReasons.push(r.reasons[0]); if (np) antecedent = np; continue; }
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
      if (np) antecedent = np;
    }
    const tasks = items.filter(i => i.kind === 'task');
    for (const d of items.filter(i => i.kind === 'deadline')) {
      if (tasks.length === 1 && !tasks[0].due && d.dl.exact) {
        tasks[0].due = d.dl.due; tasks[0].deadlineText = d.dl.phrase;
        tasks[0].reasons.push(`Deadline from another sentence: "${d.dl.phrase}"`);
        items.splice(items.indexOf(d), 1);
      }
    }
    const shortName = (owner && owner.short) || 'Nienke';
    for (const i of items) {
      if (i.kind === 'task') {
        if (!i.due && i.dl.exact) i.due = i.dl.due;
        if (!i.deadlineText && i.dl.found) i.deadlineText = i.dl.phrase;
        i.due = i.due || '';
        i.priority = detectPriority(i.sentence + (i.priority === 'High' ? ' urgent' : ''), i.due, nowMs);
        i.category = detectCategory(i.sentence + ' ' + i.title);
      } else if (i.kind === 'deadline') {
        i.kind = 'unclear';
        i.suggestion = { title: `${i.lang === 'nl' ? 'Deadline' : 'Deadline'}: ${i.sentence.replace(/[.!?]+$/, '')}`.slice(0, 90), due: i.dl.exact ? i.dl.due : '', priority: detectPriority(i.sentence, i.dl.due, nowMs), category: detectCategory(i.sentence), deadlineText: i.dl.phrase };
      } else if (i.kind === 'unclear') {
        i.suggestion = i.suggestion || {
          title: tidyHedge(cleanTitle(stripFillers(i.sentence), i.dl, shortName, i.lang)) || i.sentence,
          due: i.dl.exact ? i.dl.due : '', priority: detectPriority(i.sentence, i.dl.due, nowMs), category: detectCategory(i.sentence), deadlineText: i.dl.found ? i.dl.phrase : '',
        };
        if (/^\s*(?:i need|we need|can you|could you|kun je|kan je)/i.test(i.sentence) && /^(?:it|that|this|het|dat|dit)\b/i.test(i.suggestion.title)) i.suggestion.title = i.sentence.slice(0, 90);
      }
    }
    return { items, chatReason: chatReasons[0] || 'No request or deadline found', lang: detectLang(msg.text || ''), antecedentOut: antecedent };
  }
  const tidyHedge = t => cap(t.replace(/\b(maybe|perhaps|probably|at some point|sometime|eventually|one of these days|misschien|wellicht|eventueel|ooit|op een gegeven moment)\b/gi, '').replace(/\b(?:we (?:should|could)(?: probably)?|we zouden|we kunnen) /i, '').replace(/\s{2,}/g, ' ').replace(/[\s,]+$/, '').trim());

  return { REMINDER_RE, whoFor, matchSelfOrGeneral, requestVerbAt, parseDeadline, daysUntil, detectPriority, detectCategory, detectLang, classifySentence, classifyMessage, statusSignals, splitSentences, contentWords, nounTokens, stem, lastNounPhrase, cap, HIGH_RE, VERB_SET, NL_INF, PRON, iso };
});
