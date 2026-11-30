// Minimal ZIP reader for WhatsApp exports (iPhone exports are a .zip holding _chat.txt).
// Reads one text entry in memory. Nothing is written to disk, nothing is run.
const zlib = require('zlib');

const MAX_BYTES = 50 * 1024 * 1024;

function decodeText(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return buf.slice(2).toString('utf16le');
  return buf.toString('utf8').replace(/^﻿/, '');
}

function readChatFromZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This does not look like a valid zip file.');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('The zip file is damaged.');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10);
    const comp = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    const off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nl).toString(flags & 0x800 ? 'utf8' : 'latin1');
    entries.push({ name, method, comp, size, off });
    p += 46 + nl + el + cl;
  }
  const texts = entries.filter(e => /\.txt$/i.test(e.name) && !/^__MACOSX\//.test(e.name) && !/(^|\/)\._/.test(e.name));
  const pick = texts.find(e => /(^|\/)_chat\.txt$/i.test(e.name)) || texts[0];
  if (!pick) throw new Error('No chat text file found inside the zip. Export the chat from WhatsApp again.');
  if (pick.size > MAX_BYTES) throw new Error('The chat file inside the zip is too large.');
  if (buf.readUInt32LE(pick.off) !== 0x04034b50) throw new Error('The zip file is damaged.');
  const start = pick.off + 30 + buf.readUInt16LE(pick.off + 26) + buf.readUInt16LE(pick.off + 28);
  const data = buf.slice(start, start + pick.comp);
  let out;
  if (pick.method === 0) out = data;
  else if (pick.method === 8) out = zlib.inflateRawSync(data, { maxOutputLength: MAX_BYTES });
  else throw new Error('Unsupported zip compression.');
  return { name: pick.name, text: decodeText(out) };
}

// buf: file contents. Returns { text, note }
function readExportFile(buf) {
  if (buf.length > MAX_BYTES) throw new Error('This file is too large to be a chat export.');
  if (buf.length > 3 && buf[0] === 0x50 && buf[1] === 0x4b) { const r = readChatFromZip(buf); return { text: r.text, note: `Read ${r.name} from the zip` }; }
  return { text: decodeText(buf), note: '' };
}

module.exports = { readExportFile, readChatFromZip, decodeText, MAX_BYTES };
