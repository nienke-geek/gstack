// Demo chat exports. Completely made up: names, messages and dates (relative to today) are fake.
// v1 is an Android export. v2 is a later iPhone export of the same chat with new messages at the end.
// group = a group chat (must be refused). stranger = a chat that is not with Nienke (must ask who is who).
function makeDemoExports(nowMs) {
  const NIENKE = 'Nienke Budde', ME = 'Alex';
  const now = new Date(nowMs);
  const day = off => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + off); return d; };
  // [dayOffset, 'HH:MM', who, text]
  const BASE = [
    [-6, '10:15', 'N', 'Could you chase the airline about my refund?'],
    [-5, '14:30', 'N', 'Please send Sam the March invoice'],
    [-4, '09:00', 'N', 'Could you check the room booking for the workshop?'],
    [-4, '09:30', 'N', "Don't forget to send the signed form to the board"],
    [-3, '09:02', 'N', 'Goedemorgen! Hoe was je weekend?'],
    [-3, '09:05', 'A', 'Goedemorgen! Heel fijn, jij?'],
    [-3, '09:14', 'N', 'Ook goed \u{1F60A} Kun je de treinkaartjes naar Utrecht voor de workshop boeken? Ik heb ze nodig voor donderdag.'],
    [-3, '09:20', 'A', 'Komt goed, ik ben ermee bezig.'],
    [-3, '09:41', 'N', 'Can you also send Sam the signed contract?'],
    [-3, '09:55', 'A', 'Sent it just now!'],
    [-3, '09:56', 'N', 'Perfect, thanks!'],
    [-2, '10:03', 'N', 'Heb je de offerte van Acme al ontvangen?'],
    [-2, '10:10', 'A', 'Nog niet, ik stuur Acme een herinnering voor de offerte.'],
    [-2, '10:12', 'N', 'Dank je!'],
    [-2, '11:30', 'N', 'I just finished the Q3 expense overview.'],
    [-2, '11:31', 'N', 'Can you look at it when you get a chance?'],
    [-2, '15:20', 'A', 'Done! Sent you my comments.'],
    [-1, '08:45', 'N', 'Maybe we should think about updating the website at some point'],
    [-1, '09:10', 'N', 'Graag de domeinnaam verlengen voor 15 december, het is dringend!'],
    [-1, '09:12', 'N', 'Please send me the travel expense overview ASAP'],
    [-1, '09:15', 'N', 'Another one: could you send me the travel expenses overview? I need it asap'],
    [-1, '09:20', 'A', 'On it, will send the travel expenses overview this afternoon.'],
    [-1, '11:00', 'N', 'Could you ask John to update the website photos?'],
    [-1, '11:05', 'N', 'John can take the LinkedIn post for next week.'],
    [-1, '11:10', 'N', 'I need to pay the VAT myself this week.'],
    [-1, '11:15', 'N', 'We should plan the podcast episodes together.'],
    [-1, '10:00', 'A', '<Media omitted>'],
    [-1, '14:05', 'A', 'Travel expenses sent.'],
    [-1, '14:06', 'N', 'Top, bedankt!'],
    [-1, '16:30', 'N', "Let's talk about the Q4 plan tomorrow"],
    [0, '08:30', 'N', 'Can you chase Acme about invoice 1042? Still not paid'],
    [0, '08:40', 'N', 'Remind me to call the accountant on Wednesday morning'],
    [0, '08:55', 'N', 'Twee dingen voor de workshop:\n- Bevestig de zaal\n- Stuur de deelnemerslijst'],
    [0, '09:00', 'N', 'Stuur Sam ook de factuur voor het project'],
    [0, '09:02', 'N', 'En ook de begroting'],
    [0, '09:30', 'N', 'Is the LinkedIn carousel ready? It needs to go out Thursday.'],
    [0, '09:35', 'A', 'Working on the LinkedIn carousel now, almost done.'],
    [0, '09:50', 'N', 'Nog nieuws over de treinkaartjes?'],
    [0, '10:05', 'A', 'Gisteren de treinkaartjes geboekt, ik stuur de bevestiging zo.'],
    [0, '10:07', 'N', 'Laat maar over die offerte van Acme, hoeft niet meer.'],
    [0, '10:20', 'N', 'Haha ok \u{1F602}'],
    [0, '10:45', 'N', 'Please send the report to the board by tomorrow.'],
  ];
  const NEW = [
    [0, '11:00', 'A', 'The report is sent.'],
    [0, '11:30', 'N', 'Nog een ding: kun je de agenda voor het bestuursoverleg klaarzetten voor vrijdag?'],
    [0, '11:45', 'N', "I still haven't heard from Sam about the contract"],
    [0, '11:50', 'N', 'Great, thanks \u{1F44D}'],
  ];
  const pad = n => String(n).padStart(2, '0');
  const when = (off, hm) => {
    const [h, m] = hm.split(':').map(Number);
    const d = day(off); d.setHours(h, m, 0, 0);
    return d.getTime() > nowMs ? new Date(nowMs - 60e3) : d; // never in the future
  };
  const name = w => (w === 'N' ? NIENKE : ME);
  const android = list => [
    `${pad(day(-6).getDate())}/${pad(day(-6).getMonth() + 1)}/${day(-6).getFullYear()}, 09:00 - Messages and calls are end-to-end encrypted. No one outside of this chat, not even WhatsApp, can read or listen to them.`,
    ...list.map(([o, hm, w, t]) => { const d = when(o, hm); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())} - ${name(w)}: ${t}`; }),
  ].join('\n');
  const ios = list => list.map(([o, hm, w, t]) => { const d = when(o, hm); const tx = t === '<Media omitted>' ? 'image omitted' : t; return `‎[${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}:07] ${name(w)}: ${tx}`; }).join('\n');
  const group = android([[-1, '09:00', 'N', 'Can you all send your hours by Friday?'], [-1, '09:05', 'A', 'Sure'], [-1, '09:10', 'N', 'Thanks'], [-1, '09:12', 'N', 'Mum: nope']]).replace(/Mum: nope/, 'x') + `\n${pad(day(-1).getDate())}/${pad(day(-1).getMonth() + 1)}/${day(-1).getFullYear()}, 09:20 - Sam Jansen: Standup moved to 10`;
  const stranger = android([[-1, '09:00', 'N', 'Dinner on Sunday?'], [-1, '09:05', 'A', 'Sure, bring wine'], [-1, '09:06', 'N', 'Can you send the recipe?']]).replace(/Nienke Budde/g, 'Mum');
  return { v1: android(BASE), v2: ios([...BASE, ...NEW]), group, stranger, names: { nienke: NIENKE, me: ME } };
}
if (typeof module !== 'undefined') module.exports = { makeDemoExports };
