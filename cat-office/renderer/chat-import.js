// Chat export importer. Reads the text of a WhatsApp "Export chat" file (Android or iPhone, English or Dutch).
// Pure parsing: nothing here reads files or talks to the network. The app hands it text the user chose.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.ChatImport = factory();
})(this, function () {
  const CLEAN = s => s.replace(/[‎‏‪-‮﻿]/g, '').replace(/[  ]/g, ' ');
  const DATE = '(\\d{1,4}[\\/.\\-]\\d{1,2}[\\/.\\-]\\d{1,4})';
  const TIME = '(\\d{1,2}[:.]\\d{2}(?::\\d{2})?(?:\\s?[AaPp]\\.?\\s?[Mm]\\.?)?)';
  const IOS = new RegExp(`^\\[${DATE},?\\s+${TIME}\\]\\s?(.*)$`);
  const ANDROID = new RegExp(`^${DATE},?\\s+${TIME}\\s+[-\\u2013\\u2014]\\s+(.*)$`);
  const SYSTEM_START = /^(messages and calls are end-to-end|berichten en gesprekken zijn|your security code|je beveiligingscode|you created|je hebt .* gemaakt|messages to this chat)/i;
  const SYSTEM_WORDS = /\b(changed (?:this group's|the group|their phone|the subject|your phone)|added|removed|left|joined|created group|toegevoegd|verwijderd|verlaten|gewijzigd|veranderd|is lid geworden|nummer)\b/i;
  const ATTACH = /^(?:<media omitted>|<attached: .*>|(?:image|video|audio|sticker|document|gif|contact card|location) omitted|(?:afbeelding|video|audio|sticker|document|gif|contactkaart|locatie) weggelaten|.* \((?:file attached|bestand bijgevoegd)\))$/i;
  const DELETED = /^(?:this message was deleted|you deleted this message|dit bericht is verwijderd|je hebt dit bericht verwijderd)\.?$/i;
  const EDITED = /\s*<(?:this message was edited|dit bericht is bewerkt)>\s*$/i;

  function fnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  const pad = n => String(n).padStart(2, '0');
  const minuteKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;

  function parseTime(t) {
    const m = t.match(/^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?\s?([AaPp])?/);
    let h = +m[1]; const mi = +m[2], s = m[3] ? +m[3] : 0;
    if (m[4]) { const pm = /p/i.test(m[4]); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    return [h, mi, s];
  }

  // Step 1: split into lines of messages and keep the raw date numbers (order is decided later).
  function parseExport(text, opts) {
    opts = opts || {};
    const lines = CLEAN(text).split(/\r?\n/);
    const raw = [];
    let format = '', current = null;
    for (const line of lines) {
      let m = line.match(IOS), kind = 'ios';
      if (!m) { m = line.match(ANDROID); kind = 'android'; }
      if (m) {
        format = format || kind;
        const rest = m[3];
        let sender = '', body = '', system = false;
        const sm = rest.match(/^([^:]{1,80}?):\s([\s\S]*)$/);
        if (SYSTEM_START.test(rest) || !sm || SYSTEM_WORDS.test(sm[1])) { system = true; body = rest; }
        else { sender = sm[1].trim(); body = sm[2]; }
        current = { dateStr: m[1], timeStr: m[2], sender, text: body, system };
        raw.push(current);
      } else if (current) {
        current.text += '\n' + line;
      }
    }
    // date order: look at every message
    let dayFirst = false, monthFirst = false, ymd = false;
    for (const r of raw) {
      const p = r.dateStr.split(/[\/.\-]/);
      if (p[0].length === 4) { ymd = true; continue; }
      if (+p[0] > 12) dayFirst = true;
      if (+p[1] > 12) monthFirst = true;
    }
    let order = ymd ? 'ymd' : dayFirst && !monthFirst ? 'dmy' : monthFirst && !dayFirst ? 'mdy' : 'ambiguous';
    const useOrder = opts.dateOrder || (order === 'ambiguous' ? 'dmy' : order);
    let invalid = 0;
    const messages = [];
    const counts = {};
    for (const r of raw) {
      if (r.system) continue;
      const p = r.dateStr.split(/[\/.\-]/).map(Number);
      let y, mo, d;
      if (useOrder === 'ymd' || r.dateStr.split(/[\/.\-]/)[0].length === 4) [y, mo, d] = p;
      else if (useOrder === 'mdy') [mo, d, y] = p;
      else [d, mo, y] = p;
      if (y < 100) y += 2000;
      const [h, mi, s] = parseTime(r.timeStr);
      const at = new Date(y, mo - 1, d, h, mi, s);
      if (at.getMonth() !== mo - 1 || at.getDate() !== d) { invalid++; continue; }
      let body = r.text.replace(EDITED, '').trim();
      if (DELETED.test(body)) continue;
      const attachment = ATTACH.test(body);
      counts[r.sender] = (counts[r.sender] || 0) + 1;
      messages.push({ at: at.getTime(), sender: r.sender, text: attachment ? '[attachment]' : body, attachment });
    }
    const participants = Object.entries(counts).map(([name, count]) => ({ name, count }));
    return { format, dateOrder: order, usedOrder: useOrder, ambiguousDates: order === 'ambiguous', invalidDates: invalid, messages, participants, systemLines: raw.filter(r => r.system).length };
  }

  // Step 2: decide who is Nienke, refuse anything that is not a 1:1 chat, and give every message a stable ID.
  function buildImport(parsed, opts) {
    opts = opts || {};
    const names = parsed.participants.map(p => p.name);
    const fail = (code, error) => ({ ok: false, code, error, participants: names });
    if (parsed.invalidDates) return fail('dates', `${parsed.invalidDates} dates do not make sense with the current day/month setting. Switch between "day first" and "month first".`);
    if (!parsed.messages.length) return fail('empty', 'No messages found. Export the chat from WhatsApp (Export chat, without media) and try again.');
    if (names.length > 2) return fail('group', `This looks like a group chat (${names.length} people). Whiskers only reads your one-to-one chat with Nienke, so nothing was imported.`);

    const match = names.filter(n => /nienke/i.test(n));
    let nienkeName = opts.nienkeName;
    if (!nienkeName) {
      if (match.length === 1) nienkeName = match[0];
      else return { ok: false, code: 'choose', error: 'Please choose which person is Nienke.', participants: names, needsSelection: true };
    }
    if (!names.includes(nienkeName)) return fail('choose', 'The selected person is not in this chat.');
    const meName = names.find(n => n !== nienkeName) || '';

    const seen = {};
    const messages = parsed.messages.map(m => {
      const role = m.sender === nienkeName ? 'nienke' : 'me';
      const key = `${role}|${minuteKey(new Date(m.at))}|${m.text}`;
      const n = seen[key] = (seen[key] || 0) + 1; // the same text twice in one minute stays two messages
      return { id: `wx-${fnv(key)}-${n}`, at: m.at, role, text: m.text, attachment: m.attachment, chatId: 'chat-nienke', chatType: 'direct' };
    });
    const warnings = [];
    if (opts.fileName && !/nienke/i.test(opts.fileName) && !new RegExp(nienkeName.split(' ')[0].replace(/[^\w]/g, ''), 'i').test(opts.fileName)) warnings.push('The file name does not mention Nienke. Check that this is the right chat.');
    if (parsed.ambiguousDates) warnings.push('Dates like 03/04 could be 3 April or 4 March. Whiskers read them as day first. Switch below if that is wrong.');
    return {
      ok: true, messages, nienke: nienkeName, me: meName, participants: names,
      first: messages[0].at, last: messages[messages.length - 1].at,
      counts: { nienke: messages.filter(m => m.role === 'nienke').length, me: messages.filter(m => m.role === 'me').length, attachments: messages.filter(m => m.attachment).length },
      format: parsed.format, dateOrder: parsed.usedOrder, ambiguousDates: parsed.ambiguousDates, warnings,
    };
  }

  function importText(text, opts) {
    opts = opts || {};
    const parsed = parseExport(text, { dateOrder: opts.dateOrder });
    return { parsed, result: buildImport(parsed, opts) };
  }

  return { parseExport, buildImport, importText, fnv };
});
