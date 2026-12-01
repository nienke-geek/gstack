// Export-folder watching: finds new exports, ignores everything else, never writes, and the same export twice adds nothing.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { FolderWatcher, isCandidateName } = require('../folder-watch.js');
const W = require('../renderer/watch-core.js');
const { C, I, NOW, fresh, makeZip } = require('./helpers.js');

const ROOT = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-watch-'));
let n = 0;
const mkdir = () => { const d = path.join(tmp, 'd' + (++n)); fs.mkdirSync(d); return d; };
const put = (dir, name, data, ageMs = 10000) => { const f = path.join(dir, name); fs.writeFileSync(f, data); const t = new Date(Date.now() - ageMs); fs.utimesSync(f, t, t); return f; };
const watcher = (dir, o = {}) => { const found = [], events = []; const handled = o.handled || new Set(), pending = new Set();
  const w = new FolderWatcher({ dir, since: 0, stableMs: 0, pollMs: 20, isHandled: h => handled.has(h), isPending: h => pending.has(h), onFound: c => { pending.add(c.hash); found.push(c); }, onEvent: e => events.push(e), ...o });
  return { w, found, events, handled, pending }; };

const ME = 'Alex', N = 'Nienke Budde';
const line = (d, hm, who, text) => `${d}, ${hm} - ${who}: ${text}`;
const CHAT = [line('27/11/2026', '09:00', N, 'Could you send Sam the signed contract by Friday?'), line('27/11/2026', '09:05', ME, 'Sure, on it'), line('27/11/2026', '09:30', N, 'Please book the train tickets for Utrecht')].join('\n');
const GROUP = [line('27/11/2026', '09:00', N, 'Please send the report'), line('27/11/2026', '09:05', ME, 'ok'), line('27/11/2026', '09:06', 'Maria', 'me too')].join('\n');
const OTHER = [line('27/11/2026', '09:00', 'Maria', 'Could you send the invoice?'), line('27/11/2026', '09:05', ME, 'ok')].join('\n');

test('new .txt and .zip exports are found; other files, hidden files, temp files, folders and links are ignored', async () => {
  const dir = mkdir();
  put(dir, 'WhatsApp Chat with Nienke Budde.txt', CHAT);
  put(dir, 'WhatsApp Chat - Nienke Budde.zip', makeZip([{ name: '_chat.txt', data: Buffer.from(CHAT + '\n' + line('28/11/2026', '10:00', N, 'Also call the bank')), deflate: true }]));
  put(dir, 'notes.docx', 'x'); put(dir, 'photo.jpg', 'x'); put(dir, '.hidden.txt', 'x'); put(dir, '~$lock.txt', 'x'); put(dir, 'export.txt.crdownload', 'x'); put(dir, 'empty.txt', '');
  fs.mkdirSync(path.join(dir, 'sub.txt')); put(path.join(dir, 'sub.txt'), 'inner.txt', CHAT);
  const outside = put(tmp, 'outside-' + n + '.txt', CHAT); fs.symlinkSync(outside, path.join(dir, 'link.txt'));
  const { w, found } = watcher(dir);
  await w.scan(false);
  assert.deepEqual(found.map(f => f.name).sort(), ['WhatsApp Chat - Nienke Budde.zip', 'WhatsApp Chat with Nienke Budde.txt']);
  assert.ok(found.every(f => /^[0-9a-f]{64}$/.test(f.hash) && Buffer.isBuffer(f.buffer)));
  await w.scan(false); assert.equal(found.length, 2, 'the same files are not offered again on the next check');
  assert.equal(isCandidateName('a.TXT'), true); assert.equal(isCandidateName('a.rtf'), false);
});

test('files that were there before watching began are not opened, until you press "Check folder now"', async () => {
  const dir = mkdir(); put(dir, 'old.txt', CHAT, 5 * 864e5);
  const { w, found } = watcher(dir, { since: Date.now() - 60000 });
  await w.scan(false); assert.equal(found.length, 0); assert.equal(w.status().older, 1);
  await w.scan(true); assert.deepEqual(found.map(f => f.name), ['old.txt']);
});

test('a file that is still being saved is left alone until it is quiet', async () => {
  const dir = mkdir(); put(dir, 'saving.txt', CHAT, 100);
  const { w, found } = watcher(dir, { stableMs: 1500 });
  await w.scan(false); assert.equal(found.length, 0, 'modified 0.1 s ago: wait');
  const t = new Date(Date.now() - 5000); fs.utimesSync(path.join(dir, 'saving.txt'), t, t);
  await w.scan(false); assert.equal(found.length, 1);
});

test('saving the same export twice offers it once, and a copy with another name is recognised by its content', async () => {
  const dir = mkdir(); put(dir, 'WhatsApp Chat with Nienke Budde.txt', CHAT);
  const { w, found, events, handled } = watcher(dir);
  await w.scan(false); assert.equal(found.length, 1);
  // saved again (overwritten) while still waiting for your decision: not offered twice
  put(dir, 'WhatsApp Chat with Nienke Budde.txt', CHAT, 4000); await w.scan(false); assert.equal(found.length, 1);
  // you imported it. Now the same file saved again under a new name, and again over the old one
  handled.add(found[0].hash);
  put(dir, 'WhatsApp Chat with Nienke Budde (1).txt', CHAT); put(dir, 'WhatsApp Chat with Nienke Budde.txt', CHAT, 3000);
  await w.scan(false);
  assert.equal(found.length, 1, 'no new offer');
  assert.ok(events.filter(e => e.type === 'same').length >= 2, 'both copies are recognised as already handled');
});

test('a missing folder is reported, and watching recovers when it comes back', async () => {
  const dir = path.join(tmp, 'later'); const { w, found, events } = watcher(dir);
  await w.scan(false); assert.match(w.status().error, /not found/); assert.equal(events.filter(e => e.type === 'error').length, 1);
  await w.scan(false); assert.equal(events.filter(e => e.type === 'error').length, 1, 'reported once, not every check');
  fs.mkdirSync(dir); put(dir, 'a.txt', CHAT); await w.scan(false);
  assert.equal(w.status().error, ''); assert.equal(found.length, 1);
});

test('pause stops checking, resume starts again, stop ends it', async () => {
  const dir = mkdir(); const { w, found } = watcher(dir);
  w.start(true); assert.equal(w.status().paused, true);
  put(dir, 'a.txt', CHAT); await new Promise(r => setTimeout(r, 120)); assert.equal(found.length, 0, 'paused: nothing is read');
  w.resume(); await new Promise(r => setTimeout(r, 120)); assert.equal(found.length, 1);
  w.pause(); put(dir, 'b.txt', CHAT + '\n' + line('28/11/2026', '09:00', N, 'Please call the bank')); await new Promise(r => setTimeout(r, 120)); assert.equal(found.length, 1);
  w.stop(); assert.equal(w.status().running, false);
});

test('files over the size limit are left alone and reported', async () => {
  const dir = mkdir(); put(dir, 'big.zip', Buffer.alloc(2000)); const { w, found, events } = watcher(dir, { maxBytes: 1000 });
  await w.scan(false); assert.equal(found.length, 0); assert.ok(events.some(e => e.type === 'too-big'));
});

test('READ-ONLY: only listing, inspecting and reading is used, and the folder is untouched', async () => {
  const dir = mkdir(); put(dir, 'a.txt', CHAT); put(dir, 'b.zip', makeZip([{ name: '_chat.txt', data: Buffer.from(OTHER), deflate: false }]));
  const before = fs.readdirSync(dir).map(f => [f, fs.statSync(path.join(dir, f)).mtimeMs, fs.readFileSync(path.join(dir, f)).toString('hex')]);
  const used = new Set();
  const spy = new Proxy(fs, { get: (t, k) => { const v = t[k]; if (typeof v !== 'function') return v; return (...a) => { used.add(k); if (!['readdirSync', 'lstatSync', 'readFileSync'].includes(k)) throw new Error('not allowed: ' + k); return v.apply(t, a); }; } });
  const { w } = watcher(dir, { fsImpl: spy }); await w.scan(false); await w.scan(true);
  assert.deepEqual([...used].sort(), ['lstatSync', 'readFileSync', 'readdirSync']);
  const after = fs.readdirSync(dir).map(f => [f, fs.statSync(path.join(dir, f)).mtimeMs, fs.readFileSync(path.join(dir, f)).toString('hex')]);
  assert.deepEqual(after, before, 'no file was added, removed, renamed or changed');
  const src = fs.readFileSync(path.join(ROOT, 'folder-watch.js'), 'utf8');
  const code = src.replace(/\/\/.*$/gm, '');   // the comments describe what it never does
  assert.ok(!/\.(writeFile|writeFileSync|appendFile|appendFileSync|unlink|unlinkSync|rm|rmSync|rename|renameSync|copyFile|copyFileSync|mkdir|mkdirSync|createWriteStream|chmod|chmodSync|truncate|truncateSync|symlink|symlinkSync|utimes|utimesSync)\b/.test(code), 'no write APIs in the watcher');
  assert.ok(!/require\(['"](https?|net|dns|tls|child_process)['"]\)|fetch\(/.test(code), 'no network or process code');
});

test('the window cannot choose a path: only the native folder dialog sets it', () => {
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), pre = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
  assert.match(main, /watch:choose[\s\S]{0,300}showOpenDialog[\s\S]{0,200}openDirectory/);
  assert.ok(!/watch:set', async \(_e, \{[^}]*(path|dir|folder)/.test(main) && !/watchSet: *\(?[a-z, ]*(path|dir|folder)/i.test(pre) && !/watchChoose: *\([a-z]/.test(pre), 'no watch call takes a path');
  assert.ok(!/writeFileSync\([^)]*cfg\.path|watchCfg\.path[^;]*write/.test(main));
});

// ---- who is allowed: only your one-to-one chat with Nienke ----
const names = text => I.parseExport(text).participants.map(p => p.name);
test('participants: accepted only when both people are verified', () => {
  const v = W.verify(names(CHAT), [ME]); assert.equal(v.decision, 'accept'); assert.equal(v.me, ME); assert.match(v.nienke, /Nienke/);
  assert.equal(W.verify(names(CHAT), ['alex']).decision, 'accept', 'upper and lower case do not matter');
  assert.equal(W.verify(names(CHAT), ['Maria', ME]).decision, 'accept', 'you may list more than one name');
});
test('participants: other chats are rejected', () => {
  const g = W.verify(names(GROUP), [ME]); assert.equal(g.decision, 'reject'); assert.equal(g.code, 'group'); assert.match(g.reason, /group chat/);
  const o = W.verify(names(OTHER), [ME]); assert.equal(o.decision, 'reject'); assert.equal(o.code, 'not-nienke'); assert.match(o.reason, /Nienke is not in this chat/);
  assert.equal(W.verify([], [ME]).decision, 'reject');
  assert.equal(W.verify(['Maria'], [ME]).decision, 'reject');
  assert.equal(W.verify(names(GROUP), []).decision, 'reject', 'a group chat is rejected even if your name is not set');
});
test('participants: when they cannot be verified, you are asked', () => {
  const none = W.verify(names(CHAT), []); assert.equal(none.decision, 'ask'); assert.equal(none.code, 'no-name'); assert.match(none.reason, /name is not set/);
  const diff = W.verify(names(CHAT), ['Sam']); assert.equal(diff.decision, 'ask'); assert.equal(diff.code, 'unverified-name'); assert.equal(diff.other, ME);
  assert.equal(W.verify(['Nienke Budde'], [ME]).decision, 'ask', 'only Nienke wrote: your name cannot be checked');
  assert.equal(W.verify(['Nienke B', 'Nienke Budde'], [ME]).decision, 'ask', 'two names that both look like Nienke');
});
test('your own names are a setting: no personal name is written in the code', () => {
  assert.deepEqual(W.addName([], '  Alex '), ['Alex']); assert.deepEqual(W.addName(['Alex'], 'alex'), ['Alex'], 'no duplicates');
  assert.deepEqual(W.addName([], 'Nienke Budde'), [], 'Nienke cannot be added as yourself'); assert.deepEqual(W.removeName(['Alex', 'Sam'], 'ALEX'), ['Sam']);
  const C2 = require('../renderer/whiskers-core.js');
  assert.deepEqual(C2.normalizeState({}).settings.watch.myNames, [], 'nobody is built in: your names start empty');
  assert.equal(W.verify(['Nienke Budde', 'Somebody'], []).decision, 'ask', 'with no names set, nothing is accepted without asking');
});

// ---- the same export twice adds no tasks (the existing import and duplicate checks) ----
function importText(text, ctx, fileName = 'WhatsApp Chat with Nienke Budde.txt') {
  const { result } = I.importText(text, { fileName }); assert.ok(result.ok, JSON.stringify(result));
  return C.processMessages(result.messages, ctx);
}
test('importing the same export twice creates no duplicate tasks, even as .txt and then .zip', () => {
  const ctx = fresh();
  const r1 = importText(CHAT, ctx); const count = ctx.tasks.length, srcs = ctx.tasks.map(t => t.sourceMessages.length).join();
  assert.ok(count >= 2);
  const zipText = require('../zip-read.js').readExportFile(makeZip([{ name: '_chat.txt', data: Buffer.from(CHAT), deflate: true }])).text;
  const r2 = importText(zipText, ctx, 'WhatsApp Chat - Nienke Budde.zip');
  assert.equal(ctx.tasks.length, count, 'no new tasks'); assert.equal(ctx.tasks.map(t => t.sourceMessages.length).join(), srcs, 'no repeated messages');
  assert.equal(r2.counts.alreadySeen, r1.counts.alreadySeen + 3); assert.equal(r2.counts.tasks, 0);
  const r3 = importText(CHAT + '\n' + line('28/11/2026', '10:00', N, 'Please call the bank on Monday'), ctx);
  assert.equal(ctx.tasks.length, count + 1, 'a newer export adds only what is new'); assert.equal(r3.counts.tasks, 1);
});
test('unclear requests from a watched export still wait in Needs review', () => {
  const ctx = fresh(); importText(CHAT + '\n' + line('28/11/2026', '10:00', N, "Let's discuss the budget next week"), ctx);
  assert.ok(ctx.state.reviews.some(r => r.status === 'open' && /budget/.test(r.messages[0].text)));
  assert.ok(!ctx.tasks.some(t => /budget/.test(t.title)));
});
