const test = require('node:test');
const assert = require('node:assert/strict');
const { L, NOW, OWNER, kinds, items } = require('./helpers.js');

test('ordinary conversation in English and Dutch never becomes a task or a review', () => {
  const chat = [
    'Good morning! Hope you had a nice weekend', 'haha that was so funny', 'How was your day?', 'Can you believe it?', 'See you tomorrow!', 'I need coffee',
    'Good night', "Thanks so much, you're the best", "Let's grab lunch tomorrow", "I'm running late", 'Happy birthday!', 'Yes', 'No problem', 'Sounds good',
    'On my way', 'Will you be at the conference?', 'Would you like some coffee?', 'I got the tickets', 'ok', 'Check out this video lol', 'Thanks for sorting that!', 'Done!', 'Got it',
    'Goedemorgen! Hoe was je weekend?', 'Dank je!', 'Top, bedankt!', 'Haha ok', 'Lekker, tot morgen!', 'Zullen we vrijdag lunchen?', 'Fijn weekend!',
    'Kun je geloven dat het alweer maandag is?', 'Ik heb koffie nodig', 'Maak je geen zorgen', 'Prima, dat is goed', 'Welterusten!', 'Gezellig gisteren', 'Graag gedaan!', 'Tot zo!',
  ];
  for (const t of chat) assert.deepEqual(kinds(t), [], `should be chat: "${t}" got ${kinds(t)}`);
});

test('English requests become tasks with clean titles', () => {
  const cases = {
    'Can you send the invoice to Acme?': 'Send the invoice to Acme', 'Could you please book a room for Friday': 'Book a room',
    'Please call Sam back': 'Call Sam back', 'Send me the slides': 'Send Nienke the slides', "Don't forget to renew the domain": 'Renew the domain',
    'I need the report by Friday': 'Report needed', 'Make sure to update the website': 'Update the website', 'Please send me my invoice': 'Send Nienke her invoice',
  };
  for (const [text, title] of Object.entries(cases)) {
    const it = items(text);
    assert.equal(it.length, 1, text); assert.equal(it[0].kind, 'task', text);
    assert.ok(it[0].title.startsWith(title), `${text} -> "${it[0].title}"`);
  }
});

test('Dutch requests become tasks with clean Dutch titles', () => {
  const cases = {
    'Kun je de treinkaartjes naar Utrecht voor de workshop boeken?': 'Treinkaartjes naar Utrecht voor de workshop boeken',
    'Graag de domeinnaam verlengen voor 15 december, het is dringend!': 'Domeinnaam verlengen',
    'Stuur Sam ook de factuur voor het project': 'Stuur Sam ook de factuur voor het project',
    'Zou je even de offerte van Acme doorsturen naar het bestuur?': 'Offerte van Acme doorsturen naar het bestuur',
    'Vergeet niet de domeinnaam te verlengen': 'Domeinnaam verlengen', 'Ik heb het rapport nodig voor vrijdag': 'Rapport nodig',
    'Herinner me eraan om de boekhouder te bellen op woensdagochtend': 'Nienke eraan herinneren: boekhouder bellen',
    'Kan je morgen de agenda voor het bestuursoverleg klaarzetten?': 'Agenda voor het bestuursoverleg klaarzetten', 'Bel Sam terug als je tijd hebt': 'Bel Sam terug',
    'Wil je me het contract mailen?': 'Nienke het contract mailen',
  };
  for (const [text, title] of Object.entries(cases)) {
    const it = items(text);
    assert.equal(it.length, 1, text); assert.equal(it[0].kind, 'task', text);
    assert.ok(it[0].title.startsWith(title), `${text} -> "${it[0].title}"`);
  }
});

test('indirect requests (English and Dutch) are tasks marked medium confidence', () => {
  const cases = ["I still haven't received the signed contract from Sam", 'Still waiting for the Acme quote', 'Is the deck ready?', 'Did you send the invoice?',
    'Heb je de offerte van Acme al ontvangen?', 'Ik heb nog niets gehoord van Sam over het contract', 'Ik wacht nog op de factuur van Acme', 'Is de presentatie al klaar?', "It would be great if the website had new photos", "Het zou fijn zijn als de website nieuwe foto's krijgt"];
  for (const t of cases) { const [i] = items(t); assert.equal(i && i.kind, 'task', t); assert.equal(i.confidence, 'medium', t); }
});

test('follow-up questions are recognised in both languages', () => {
  for (const t of ['Any update on the tickets?', "What's the status of the tender?", 'Nog nieuws over de treinkaartjes?', 'Hoe staat het met de visumaanvraag?', 'Any update on that?', 'Is dat al klaar?']) assert.deepEqual(kinds(t), ['followup'], t);
});

test('unclear messages go to review, in both languages', () => {
  for (const t of ['Can you look at it when you get a chance?', "Let's talk about Q4 tomorrow", 'Are you free tomorrow?', 'Did you see my email?', 'I need it asap', 'The tender closes on 12 Dec', 'Maybe you can take this course?',
    'Laten we morgen even bellen over het Q4 plan', 'Kun je er even naar kijken?', 'Heb je morgen tijd?', 'Heb je mijn mail gezien?']) assert.deepEqual(kinds(t), ['unclear'], `${t} -> ${kinds(t)}`);
  // a tentative idea that is not addressed to you is just discussion, it does not clutter Needs review
  for (const t of ['Maybe we should update the website at some point', 'Misschien moeten we de website een keer vernieuwen', 'maybe making training videos is easier to start with']) assert.ok(!kinds(t).includes('unclear'), `${t} -> ${kinds(t)}`);
});

test('two deadlines in one message are flagged, not guessed', () => {
  assert.deepEqual(kinds('Please send the report by Friday, no wait, by tomorrow'), ['unclear']);
  assert.deepEqual(kinds('Stuur het rapport voor vrijdag, nee voor morgen'), ['unclear']);
});

test('one message can hold several tasks; the next sentence can add the deadline', () => {
  assert.deepEqual(kinds('Please send the invoice to Acme. Also book the room for Friday.'), ['task', 'task']);
  assert.equal(items('Could you book the train? I need it by Thursday.')[0].due, '2026-12-03');
  assert.equal(items('Kun je de kaartjes boeken? Ik heb ze nodig voor donderdag.')[0].due, '2026-12-03');
  assert.deepEqual(kinds('Twee dingen:\n- Bevestig de zaal\n- Stuur de deelnemerslijst'), ['task', 'task']);
});

test('deadline parsing: English and Dutch', () => {
  const d = t => L.parseDeadline(t, NOW);
  assert.equal(d('by today').due, '2026-11-30'); assert.equal(d('before 5pm').due, '2026-11-30'); assert.equal(d('by tomorrow morning').due, '2026-12-01');
  assert.equal(d('by Friday').due, '2026-12-04'); assert.equal(d('on Monday').due, '2026-12-07'); assert.equal(d('in 3 days').due, '2026-12-03');
  assert.equal(d('end of the week').due, '2026-12-04'); assert.equal(d('end of the month').due, '2026-11-30');
  assert.equal(d('15 Dec').due, '2026-12-15'); assert.equal(d('Dec 15th').due, '2026-12-15'); assert.equal(d('before 1 Jan').due, '2027-01-01');
  assert.equal(d('on 12/12').due, '2026-12-12'); assert.equal(d('2026-12-05').due, '2026-12-05');
  assert.equal(d('vandaag').due, '2026-11-30'); assert.equal(d('voor vanavond').due, '2026-11-30'); assert.equal(d('morgen').due, '2026-12-01'); assert.equal(d('overmorgen').due, '2026-12-02');
  assert.equal(d('voor donderdag').due, '2026-12-03'); assert.equal(d('uiterlijk vrijdag').due, '2026-12-04'); assert.equal(d('woensdagochtend').due, '2026-12-02');
  assert.equal(d('over 3 dagen').due, '2026-12-03'); assert.equal(d('eind van de week').due, '2026-12-04'); assert.equal(d('eind van de maand').due, '2026-11-30');
  assert.equal(d('voor 15 december').due, '2026-12-15'); assert.equal(d('op 3 maart').due, '2027-03-03'); assert.equal(d('voor 17:00').due, '2026-11-30');
  assert.equal(d('1 mei').due, '2027-05-01'); assert.equal(d('15-12-2026 uiterlijk').found, false, 'bare numeric dates need a deadline word');
  for (const vague of ['next Friday', 'next week', 'soon', 'volgende week', 'volgende vrijdag', 'binnenkort']) { const r = d(vague); assert.equal(r.found, true, vague); assert.equal(r.exact, false, vague); assert.equal(r.due, '', vague); }
  const c = d('by tomorrow or 3 Dec'); assert.equal(c.conflict, true); assert.equal(c.due, '');
  assert.equal(d('nothing here').found, false); assert.equal(d('Goedemorgen!').found, false, '"goedemorgen" is not "morgen"'); assert.equal(d('it takes 3.5 hours').found, false);
});

test('priority in both languages', () => {
  const p = t => items(t)[0].priority;
  assert.equal(p('Please send the report ASAP'), 'High'); assert.equal(p('Stuur het rapport zsm'), 'High'); assert.equal(p('Graag het rapport sturen, het is dringend'), 'High');
  assert.equal(p('Please send the report by tomorrow'), 'High'); assert.equal(p('Please send the report by Friday'), 'Normal');
  assert.equal(p('Please send the report when you have time'), 'Low'); assert.equal(p('Stuur het rapport, geen haast'), 'Low');
});

test('category in both languages', () => {
  const c = t => items(t)[0].category;
  assert.equal(c('Please pay the invoice'), 'Invoices & receipts'); assert.equal(c('Stuur de factuur naar Acme'), 'Invoices & receipts');
  assert.equal(c('Please post the LinkedIn carousel'), 'Content'); assert.equal(c('Stuur het getekende contract naar Sam'), 'Documents'); assert.equal(c('Please chase Sam'), 'Follow-ups');
});

test('context: a pronoun is resolved from an earlier message; without one it stays unclear', () => {
  const [a] = items('Can you look at it when you get a chance?', { antecedent: 'Q3 expense overview' });
  assert.equal(a.kind, 'task'); assert.equal(a.confidence, 'medium'); assert.equal(a.title, 'Look at the Q3 expense overview');
  assert.deepEqual(kinds('Can you look at it when you get a chance?'), ['unclear']);
  const [b] = items('Kun je er even naar kijken?', { antecedent: 'presentatie' }); assert.equal(b.kind, 'task'); assert.match(b.title, /presentatie/);
  const [c] = items('Can you send it to Sam by Friday?', { antecedent: 'proposal' }); assert.equal(c.title, 'Send the proposal to Sam'); assert.equal(c.confidence, 'medium');
  const [d] = items('Ik heb de presentatie af. Kun je die doorsturen naar de organisatie voor vrijdag?'); assert.equal(d.kind, 'task'); assert.match(d.title, /^Presentatie doorsturen/); assert.equal(d.confidence, 'medium');
  assert.equal(items('Please send it to Sam')[0].confidence, 'medium', '"it" with no earlier mention gets a double-check flag');
});

test('context: a short continuation of the previous request goes to review with a guessed action', () => {
  const [a] = items('And also the budget', { prevRequest: { title: 'Send Sam the invoice' } });
  assert.equal(a.kind, 'unclear'); assert.equal(a.suggestion.title, 'Send the budget');
  const [b] = items('En ook de begroting', { prevRequest: { title: 'Stuur Sam de factuur' } }); assert.equal(b.suggestion.title, 'Stuur de begroting');
  assert.deepEqual(kinds('And then we went home'), [], 'ordinary storytelling is not a continuation');
  assert.deepEqual(kinds('And also the budget'), [], 'no previous request, so nothing to continue');
});

test('status signals: done, in progress, cancel; "not yet" never means done', () => {
  const s = (t, role) => L.statusSignals(t, role).map(x => x.type).join(',');
  for (const t of ['Sent it just now!', 'Done! Sent you my comments.', 'Travel expenses sent.', 'Gisteren geboekt, ik stuur de bevestiging zo.', 'Klaar!', 'Het is geregeld', 'Booked it', 'Ik heb het verstuurd']) assert.match(s(t, 'me'), /done/, t);
  for (const t of ['Komt goed, ik ben ermee bezig.', 'On it, will send it this afternoon.', 'Almost, finishing the last slide now.', 'Nog niet, ik stuur ze een herinnering.', "I'll do it tomorrow", 'Ik ga het vandaag nog regelen']) assert.equal(s(t, 'me'), 'progress', t);
  for (const t of ['Not yet', 'Nog niet gelukt', "I haven't sent it", 'Did you send it?', 'Heb je het al verstuurd?', 'Hello!', 'Goedemorgen! Heel fijn, jij?']) assert.equal(s(t, 'me'), '', t);
  for (const t of ['Never mind about that', 'Laat maar over die offerte, hoeft niet meer', 'No need anymore', 'Dat is niet meer nodig']) assert.equal(s(t, 'nienke'), 'cancel', t);
  for (const t of ['Thanks for sorting that!', 'Bedankt voor het regelen!']) assert.equal(s(t, 'nienke'), 'done', t);
  assert.equal(s('Perfect, thanks!', 'nienke'), '');
});

test('language detection', () => {
  assert.equal(L.detectLang('Kun je de kaartjes boeken?'), 'nl'); assert.equal(L.detectLang('Can you book the tickets?'), 'en'); assert.equal(L.detectLang('Top, bedankt!'), 'nl');
});
