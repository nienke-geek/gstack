// Demo WhatsApp feed. Entirely fake: no real account is connected.
// Includes messages from other people and a group chat on purpose, to prove they are skipped.
function makeDemoFeed(now) {
  const MIN = 60e3, H = 3600e3;
  const m = (id, ago, text, o = {}) => ({
    id, at: now - ago, text,
    chatId: o.chatId || 'chat-nienke', chatType: o.chatType || 'direct',
    senderId: o.senderId || 'sender-nienke', senderName: o.senderName || 'Nienke Budde',
  });
  const other = (id, ago, who, text) => m(id, ago, text, { chatId: 'chat-' + who, senderId: 'sender-' + who, senderName: who });
  const m07 = m('m07', 5 * H, 'Can you look at it when you get a chance?');
  return [
    [
      m('m01', 8 * H, 'Good morning! Hope you had a nice weekend 😊'),
      m('m02', 7.8 * H, 'Could you please book the train tickets for the Utrecht workshop? I need them by Thursday.'),
      m('m03', 7.7 * H, 'haha yes that meeting was something 😂'),
      other('o01', 7.6 * H, 'mum', 'Dinner on Sunday? Bring wine!'),
      m('m04', 7.5 * H, "I still haven't received the signed contract from Sam"),
      m('m05', 7.4 * H, "Don't forget to renew the domain before 15 Dec, it's urgent!"),
      m('o02', 7.3 * H, 'Can you all send your hours by Friday?', { chatId: 'chat-workgroup', chatType: 'group' }),
    ],
    [
      m('m06', 6 * H, 'Thanks for sorting that!'),
      m07,
      m('m08', 5.5 * H, 'Maybe we should think about updating the website at some point'),
      m('m09', 5 * H, 'Please send me the Q3 expense overview ASAP'),
      m('m10', 5 * H - 3 * MIN, 'Another one: could you send me the Q3 expenses overview? I need it asap'),
      other('o03', 4.9 * H, 'colleague', 'Standup moved to 10'),
      m('m11', 4.5 * H, "Let's talk about the Q4 plan tomorrow"),
    ],
    [
      m('m12', 2 * H, 'Can you chase Acme about invoice 1042? Still not paid'),
      m('m13', 1.9 * H, "lol that's so true"),
      m('m14', 1.8 * H, 'Remind me to call the accountant on Wednesday morning'),
      m('m15', 1.5 * H, 'Is the LinkedIn carousel ready? It needs to go out Thursday.'),
      m('m16', 1.4 * H, 'ok'),
      m('m17', 1 * H, 'The conference deadline is 3 Dec and we still need the speaker bio'),
      { ...m07 }, // delivered a second time on purpose: must not create anything
    ],
  ];
}
if (typeof module !== 'undefined') module.exports = { makeDemoFeed };
