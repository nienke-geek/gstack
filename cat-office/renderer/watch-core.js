// Export-folder rules for Whiskers. Pure functions: no files, no network.
// Decides whether an export found in the watched folder is the one-to-one chat between YOU and Nienke.
//   accept: both people are verified, so it can go to the preview.
//   ask:    the app cannot verify the participants, so you must confirm before anything is processed.
//   reject: it is clearly not your one-to-one chat with Nienke (a group chat, or Nienke is not in it), so it is ignored.
// Your own name(s) as they appear in your exports are a setting you type in. They are never written into the code.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.WatchCore = factory();
})(this, function () {
  const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const isNienke = name => /nienke/i.test(name);

  function verify(names, myNames) {
    const list = [...new Set((names || []).filter(Boolean))];
    const mine = new Set((myNames || []).map(norm).filter(Boolean));
    const n = list.filter(isNienke);
    if (list.length === 0) return { decision: 'reject', code: 'empty', reason: 'This file is not a WhatsApp chat export: no messages were found.' };
    if (list.length > 2) return { decision: 'reject', code: 'group', reason: `This is a group chat (${list.length} people), not your one-to-one chat with Nienke. It was ignored and nothing was read or kept.` };
    if (n.length === 0) return { decision: 'reject', code: 'not-nienke', reason: 'Nienke is not in this chat, so it is a different chat. It was ignored and nothing was read or kept.' };
    if (list.length === 1) return { decision: 'ask', code: 'one-sided', names: list, reason: 'Only Nienke wrote in this export, so your own name cannot be checked.' };
    if (n.length === 2) return { decision: 'ask', code: 'ambiguous', names: list, reason: 'Both names look like Nienke, so it is not clear who is who.' };
    const other = list.find(x => !isNienke(x));
    if (mine.has(norm(other))) return { decision: 'accept', code: 'verified', names: list, nienke: n[0], me: other, reason: 'Verified: your one-to-one chat with Nienke.' };
    return { decision: 'ask', code: mine.size ? 'unverified-name' : 'no-name', names: list, nienke: n[0], other,
      reason: mine.size ? `The other person in this chat is "${other}", which is not one of your names (${[...(myNames || [])].join(', ')}). Whiskers cannot verify that it is your chat.`
        : `Your own name is not set yet, so Whiskers cannot verify that "${other}" is you.` };
  }

  const addName = (myNames, name) => { const n = String(name || '').trim().slice(0, 60); if (!n || isNienke(n) || (myNames || []).some(x => norm(x) === norm(n))) return myNames || []; return [...(myNames || []), n]; };
  const removeName = (myNames, name) => (myNames || []).filter(x => norm(x) !== norm(name));

  return { verify, addName, removeName, norm, isNienke };
});
