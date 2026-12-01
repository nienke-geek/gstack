// Optional export-folder watcher for Whiskers (main process). READ-ONLY.
// It looks at ONE folder you chose, every few seconds, for new WhatsApp export files (.zip and .txt) in that folder.
// It only lists, inspects and reads files. It never writes, moves, renames or deletes anything, and it never follows links
// out of the folder. It does not decide anything about a file: it hands the bytes to the app, which does the usual checks.
const path = require('path');
const crypto = require('crypto');
const realFs = require('fs');

const EXPORT_EXT = ['.zip', '.txt'];
const MAX_BYTES = 50 * 1048576;           // an export without media is small. Anything bigger is left alone.
const POLL_MS = 3000;
const STABLE_MS = 2000;                   // a file touched in the last 2 seconds may still be being saved: wait

const isCandidateName = name => {
  if (!name || name[0] === '.' || name[0] === '~') return false;      // hidden and temporary files
  if (/\.(crdownload|part|tmp|download|partial)$/i.test(name)) return false;
  return EXPORT_EXT.includes(path.extname(name).toLowerCase());
};

class FolderWatcher {
  constructor({ dir, since = 0, isHandled = () => false, isPending = () => false, onFound, onEvent = () => {}, fsImpl = realFs, pollMs = POLL_MS, stableMs = STABLE_MS, maxBytes = MAX_BYTES, now = Date.now }) {
    Object.assign(this, { dir, since, isHandled, isPending, onFound, onEvent, fs: fsImpl, pollMs, stableMs, maxBytes, now });
    this.timer = null; this.paused = false; this.busy = false; this.seen = new Map(); this.lastError = ''; this.lastCheck = 0; this.older = 0; this.running = false;
  }

  start(paused = false) { if (this.running) return; this.running = true; this.paused = !!paused; this.timer = setInterval(() => { if (!this.paused) this.scan(false); }, this.pollMs); if (!paused) this.scan(false); }
  stop() { this.running = false; if (this.timer) clearInterval(this.timer); this.timer = null; }
  pause() { this.paused = true; }
  resume() { this.paused = false; this.scan(false); }
  status() { return { running: this.running, paused: this.paused, error: this.lastError, lastCheck: this.lastCheck, older: this.older }; }

  // all = true also looks at files that were already in the folder before watching began ("Check folder now").
  async scan(all) {
    if (this.busy) return { skipped: true };
    this.busy = true;
    const found = [];
    try {
      let names;
      try { names = this.fs.readdirSync(this.dir); this.setError(''); }
      catch (e) { this.setError(e.code === 'ENOENT' ? 'The folder was not found. It may have been moved, renamed or disconnected.' : 'The folder cannot be read.'); return { found }; }
      this.lastCheck = this.now();
      let older = 0;
      for (const name of names) {
        if (!isCandidateName(name)) continue;
        const file = path.join(this.dir, name);
        let st;
        try { st = this.fs.lstatSync(file); } catch { continue; }
        if (!st.isFile() || st.isSymbolicLink()) continue;                 // no links, no folders
        const sig = `${name}|${st.size}|${Math.round(st.mtimeMs)}`;
        if (this.seen.get(name) === sig) continue;                          // this exact file state was already dealt with
        if (!all && st.mtimeMs < this.since) { older++; continue; }          // was there before watching: only offered on "Check folder now"
        if (this.now() - st.mtimeMs < this.stableMs) continue;               // still being saved: look again next time
        if (st.size === 0) { this.seen.set(name, sig); continue; }
        if (st.size > this.maxBytes) { this.seen.set(name, sig); this.onEvent({ type: 'too-big', name, size: st.size }); continue; }
        let buf;
        try { buf = this.fs.readFileSync(file); } catch { continue; }       // locked right now: try again next time
        this.seen.set(name, sig);
        const hash = crypto.createHash('sha256').update(buf).digest('hex');
        if (this.isHandled(hash)) { this.onEvent({ type: 'same', name, hash }); continue; }   // the same content was already dealt with
        if (this.isPending(hash)) continue;                                                    // it is already waiting for you
        const c = { hash, name, size: st.size, mtimeMs: Math.round(st.mtimeMs), buffer: buf };
        found.push(c);
        await this.onFound(c);
      }
      if (older !== this.older) { this.older = older; this.onEvent({ type: 'older', older }); }
    } finally { this.busy = false; }
    return { found: found.map(f => f.name) };
  }
  setError(msg) { if (msg !== this.lastError) { this.lastError = msg; this.onEvent({ type: 'error', message: msg }); } }
}

module.exports = { FolderWatcher, isCandidateName, EXPORT_EXT, MAX_BYTES, POLL_MS, STABLE_MS };
