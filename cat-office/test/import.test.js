const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), os = require('os'), path = require('path');
const { C, I, NOW, fresh, makeZip, makeDemoExports } = require('./helpers.js');
const { readExportFile } = require('../zip-read.js');

const parse = (text, o) => I.importText(text, o);
const msgs = (text, o) => { const r = parse(text, o).result; assert.ok(r.ok, r.error); return r.messages; };

test('Android, English, 24 hour', () => {
  const t = '27/11/2026, 09:14 - Nienke Budde: Can you book the tickets?\n27/11/2026, 09:20 - Alex: On it';
  const { parsed, result } = parse(t);
  assert.equal(parsed.format, 'android'); assert.equal(result.ok, true); assert.equal(result.nienke, 'Nienke Budde'); assert.equal(result.me, 'Alex');
  assert.deepEqual(result.messages.map(m => m.role), ['nienke', 'me']);
  assert.equal(new Date(result.messages[0].at).toISOString().slice(0, 16), new Date(2026, 10, 27, 9, 14).toISOString().slice(0, 16));
});

test('Android 12 hour clock with narrow no-break spaces, US order (month first is detected from a 27)', () => {
  const t = '11/27/26, 9:14 AM - Nienke Budde: Can you book the tickets?\n11/27/26, 9:20 PM - Alex: On it';
  const { parsed, result } = parse(t);
  assert.equal(parsed.dateOrder, 'mdy');
  const [a, b] = result.messages.map(m => new Date(m.at));
  assert.deepEqual([a.getFullYear(), a.getMonth(), a.getDate(), a.getHours(), a.getMinutes()], [2026, 10, 27, 9, 14]);
  assert.equal(b.getHours(), 21);
  assert.equal(new Date(msgs('27/11/2026, 12:05 am - Nienke Budde: x\n27/11/2026, 12:05 pm - Alex: y')[0].at).getHours(), 0);
  assert.equal(new Date(msgs('27/11/2026, 12:05 am - Nienke Budde: x\n27/11/2026, 12:05 pm - Alex: y')[1].at).getHours(), 12);
});

test('iPhone: brackets, seconds, invisible direction marks, Dutch text', () => {
  const t = '‎[27-11-2026 09:14:07] Nienke Budde: ‎Kun je de kaartjes boeken?\n‎[27-11-2026 09:20:41] Alex: Komt goed';
  const { parsed, result } = parse(t);
  assert.equal(parsed.format, 'ios'); assert.equal(result.messages.length, 2); assert.equal(result.messages[0].text, 'Kun je de kaartjes boeken?');
});

test('Dutch Android: dd-mm-yyyy without a comma, dots as time separator', () => {
  const t = '27-11-2026 09.14 - Nienke Budde: Kun je de kaartjes boeken?\n27-11-2026 09.20 - Alex: Komt goed';
  const r = parse(t).result; assert.equal(r.ok, true); assert.equal(new Date(r.messages[0].at).getHours(), 9);
});

test('multi-line messages are kept together; system lines, deleted messages and edit marks are handled', () => {
  const t = [
    '27/11/2026, 08:00 - Messages and calls are end-to-end encrypted. No one outside of this chat can read them.',
    '27/11/2026, 09:14 - Nienke Budde: Twee dingen:', '- Bevestig de zaal', '- Stuur de lijst',
    '27/11/2026, 09:15 - Alex: ok', '27/11/2026, 09:16 - Nienke Budde: This message was deleted',
    '27/11/2026, 09:17 - Nienke Budde changed the subject to "Work: plans"',
    '27/11/2026, 09:18 - Nienke Budde: Check it <This message was edited>',
  ].join('\n');
  const { parsed, result } = parse(t);
  assert.equal(parsed.systemLines, 2); assert.equal(result.messages.length, 3);
  assert.equal(result.messages[0].text, 'Twee dingen:\n- Bevestig de zaal\n- Stuur de lijst');
  assert.equal(result.messages[2].text, 'Check it');
  assert.deepEqual(parsed.participants.map(p => p.name).sort(), ['Alex', 'Nienke Budde']);
});

test('attachments are recognised in English and Dutch and never read as text', () => {
  for (const a of ['<Media omitted>', 'image omitted', '‎image omitted', 'afbeelding weggelaten', 'document omitted', 'sticker weggelaten', '<attached: 0001-PHOTO.jpg>', 'IMG-2026.jpg (file attached)']) {
    const t = `27/11/2026, 09:14 - Nienke Budde: ${a}\n27/11/2026, 09:15 - Alex: hi`;
    const m = msgs(t); assert.equal(m[0].attachment, true, a); assert.equal(m[0].text, '[attachment]');
  }
});

test('day/month order: detected from the data, defaulting to day first when ambiguous and switchable', () => {
  const amb = '03/04/2026, 09:14 - Nienke Budde: Kun je dit boeken?\n03/04/2026, 09:20 - Alex: ok';
  const p = parse(amb);
  assert.equal(p.parsed.dateOrder, 'ambiguous'); assert.equal(p.result.ambiguousDates, true); assert.ok(p.result.warnings.some(w => /day first/.test(w)));
  assert.equal(new Date(p.result.messages[0].at).getMonth(), 3);
  const m = parse(amb, { dateOrder: 'mdy' }); assert.equal(new Date(m.result.messages[0].at).getMonth(), 2);
  const bad = parse('13/13/2026, 09:14 - Nienke Budde: x', {}); assert.equal(bad.result.ok, false);
  const wrong = parse('27/11/2026, 09:14 - Nienke Budde: x\n27/11/2026, 09:15 - Alex: y', { dateOrder: 'mdy' }); assert.equal(wrong.result.ok, false); assert.equal(wrong.result.code, 'dates');
});

test('privacy: a group chat, an empty file and garbage are refused', () => {
  const ex = makeDemoExports(NOW);
  const g = parse(ex.group).result; assert.equal(g.ok, false); assert.equal(g.code, 'group'); assert.match(g.error, /group chat/); assert.equal(g.messages, undefined, 'no messages are handed on');
  assert.equal(parse('').result.code, 'empty'); assert.equal(parse('just some text\nnot a chat').result.code, 'empty');
});

test('a chat that is not with Nienke asks who is who instead of guessing', () => {
  const ex = makeDemoExports(NOW);
  const r = parse(ex.stranger).result; assert.equal(r.ok, false); assert.equal(r.needsSelection, true); assert.deepEqual(r.participants.sort(), ['Alex', 'Mum']);
  const picked = parse(ex.stranger, { nienkeName: 'Mum' }).result; assert.equal(picked.ok, true); assert.equal(picked.messages.filter(m => m.role === 'nienke').length, 2);
  assert.equal(parse(ex.stranger, { nienkeName: 'Somebody' }).result.ok, false);
});

test('warns when the file name does not mention Nienke', () => {
  const t = '27/11/2026, 09:14 - Nienke Budde: x\n27/11/2026, 09:15 - Alex: y';
  assert.ok(parse(t, { fileName: 'WhatsApp Chat with Sam.txt' }).result.warnings.some(w => /file name/.test(w)));
  assert.equal(parse(t, { fileName: 'WhatsApp Chat with Nienke Budde.txt' }).result.warnings.length, 0);
  assert.equal(parse(t, { fileName: 'WhatsApp-chat met Nienke.txt' }).result.warnings.length, 0);
});

test('message IDs are stable: same message, same ID, across formats, apps and exports', () => {
  const ex = makeDemoExports(NOW);
  const a = msgs(ex.v1), b = msgs(ex.v2);
  const idsA = new Set(a.map(m => m.id));
  assert.equal(new Set(b.map(m => m.id)).size, b.length, 'no duplicate IDs inside one export');
  assert.equal(b.filter(m => idsA.has(m.id)).length, a.length, 'every message of the older Android export is found again in the newer iPhone export');
  assert.equal(b.length - a.length, 4); assert.equal(a.length, 42);
  assert.deepEqual(msgs(ex.v1).map(m => m.id), a.map(m => m.id), 'importing twice gives the same IDs');
});

test('IDs survive a renamed contact, and identical messages in the same minute stay separate', () => {
  const t1 = '27/11/2026, 09:14 - Nienke: Kun je de kaartjes boeken?\n27/11/2026, 09:15 - Alex: ok';
  const t2 = '27/11/2026, 09:14 - Nienke Budde: Kun je de kaartjes boeken?\n27/11/2026, 09:15 - Alexander: ok';
  assert.deepEqual(msgs(t1).map(m => m.id), msgs(t2).map(m => m.id));
  const twice = msgs('27/11/2026, 09:14 - Nienke Budde: ok\n27/11/2026, 09:14 - Nienke Budde: ok\n27/11/2026, 09:15 - Alex: y');
  assert.equal(new Set(twice.map(m => m.id)).size, 3); assert.equal(twice[0].id.replace(/-\d+$/, ''), twice[1].id.replace(/-\d+$/, ''));
});

test('importing in pieces, overlapping, or out of order never duplicates anything', () => {
  const ex = makeDemoExports(NOW); const all = msgs(ex.v2);
  const ctx = fresh();
  const half = Math.floor(all.length / 2);
  C.processMessages(all.slice(0, half + 5), ctx);
  C.processMessages(all.slice(half - 5), ctx);      // overlaps by 10 messages
  C.processMessages([...all].reverse(), ctx);       // whole thing again, backwards
  const ref = fresh(); C.processMessages(all, ref);
  assert.equal(ctx.tasks.length, ref.tasks.length);
  assert.deepEqual(ctx.tasks.map(t => t.title).sort(), ref.tasks.map(t => t.title).sort());
  assert.equal(Object.keys(ctx.state.processed).length, all.length);
});

test('zip exports (iPhone): stored and deflated, picks _chat.txt, ignores Mac junk, refuses non-chat zips', () => {
  const text = '‎[27/11/2026, 09:14:07] Nienke Budde: Kun je de kaartjes boeken?\n‎[27/11/2026, 09:20:41] Alex: Komt goed';
  for (const deflate of [false, true]) {
    const zip = makeZip([{ name: '__MACOSX/._chat', data: Buffer.from('junk') }, { name: 'IMG-0001.jpg', data: Buffer.from('jpg') }, { name: '_chat.txt', data: Buffer.from(text), deflate }]);
    const r = readExportFile(zip); assert.equal(r.text, text); assert.match(r.note, /zip/);
    assert.equal(msgs(r.text).length, 2);
  }
  assert.throws(() => readExportFile(makeZip([{ name: 'photo.jpg', data: Buffer.from('x') }])), /No chat text/);
  assert.throws(() => readExportFile(Buffer.from('PK\u0003\u0004 not really a zip')), /zip/i);
  assert.equal(readExportFile(Buffer.from('﻿' + text)).text, text, 'BOM removed');
  assert.equal(readExportFile(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')])).text, text, 'UTF-16 files are read too');
});

test('a real file on disk goes through the same path', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-')); const f = path.join(dir, 'WhatsApp Chat with Nienke Budde.txt');
  fs.writeFileSync(f, makeDemoExports(NOW).v1);
  const { text } = readExportFile(fs.readFileSync(f)); const ctx = fresh(); const r = C.processMessages(msgs(text), ctx);
  assert.equal(r.counts.read, 32); fs.rmSync(dir, { recursive: true });
});

test('the importer and the core cannot send, write files or reach the network', () => {
  for (const f of ['renderer/chat-import.js', 'renderer/whiskers-core.js', 'renderer/whiskers-lang.js', 'renderer/whiskers-ui.js', 'renderer/demo-chat.js', 'zip-read.js']) {
    const p = path.join(__dirname, '..', f); if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, 'utf8');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|require\(['"](?:https?|net|child_process|dgram)['"]\)|navigator\.sendBeacon|writeFile|appendFile|\.send\(/.test(src), f + ' must not touch the network or disk');
  }
  assert.ok(!Object.keys(C).some(k => /^(send|reply|respond|post|write)/i.test(k)));
});
