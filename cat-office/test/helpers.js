const zlib = require('zlib');
const C = require('../renderer/whiskers-core.js');
const I = require('../renderer/chat-import.js');
const L = require('../renderer/whiskers-lang.js');
const { makeDemoTasks } = require('../renderer/demo-tasks.js');
const { makeDemoExports } = require('../renderer/demo-chat.js');

// Monday 30 Nov 2026, noon
const NOW = new Date('2026-11-30T12:00:00').getTime();
const OWNER = C.DEFAULT_OWNER;
let n = 0;
const msg = (text, o = {}) => ({ id: 'x' + (++n), at: NOW - 60e3 * (o.agoMin ?? 5), text, role: 'nienke', chatId: OWNER.chatId, chatType: 'direct', ...o });
const mine = (text, o = {}) => msg(text, { role: 'me', ...o });
const fresh = (tasks = []) => ({ state: C.emptyState(), tasks, now: NOW, owner: OWNER });
const run = (list, ctx = fresh()) => { const r = C.processMessages(list.map(t => (typeof t === 'string' ? msg(t) : t)), ctx); return { ...r, ctx }; };
const kinds = (text, cx) => L.classifyMessage({ text }, NOW, OWNER, cx).items.map(i => i.kind);
const items = (text, cx) => L.classifyMessage({ text }, NOW, OWNER, cx).items;

// Build a zip in memory (stored or deflated) to test the reader.
function makeZip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), comp = f.deflate ? zlib.deflateRawSync(f.data) : f.data, method = f.deflate ? 8 : 0;
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(method, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(f.data.length, 22); lh.writeUInt16LE(name.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(method, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(f.data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, comp); centrals.push(ch, name); off += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

module.exports = { C, I, L, NOW, OWNER, msg, mine, fresh, run, kinds, items, makeZip, makeDemoTasks, makeDemoExports };
