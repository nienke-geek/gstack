// Transcriber cat: file checks, engine protocol, errors, progress, cancel, and the privacy rules. Uses the stand-in engine, never a real recording.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const TR = require('../transcribe.js');

const ROOT = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-tr-'));
const mk = (name, size = 10) => { const p = path.join(tmp, name); fs.writeFileSync(p, Buffer.alloc(size, 1)); return p; };
const ENGINE = path.join(ROOT, 'transcribe', 'demo-engine.js');
const baseEnv = extra => ({ ...process.env, CAT_TRANSCRIBE_ENGINE: ENGINE, FAKE_DELAY_MS: '5', ...extra });

function run(opts = {}) {
  return new Promise(resolve => {
    const texts = [], events = [];
    const h = TR.runTranscription({ root: ROOT, file: mk('a.mp3'), language: 'auto', env: baseEnv(opts.env), platform: opts.platform || process.platform,
      onText: t => texts.push(t), onEvent: e => events.push(e), onDone: code => resolve({ code, texts, events, text: texts.join('') }) });
    if (opts.killAfter) setTimeout(() => h.kill(), opts.killAfter);
  });
}

test('common audio and video formats are accepted, others are refused with a clear message', () => {
  for (const ext of ['mp3', 'm4a', 'wav', 'mp4', 'MP3', 'Mp4', 'ogg', 'flac', 'mov', 'webm']) {
    const r = TR.checkFile(mk('clip.' + ext));
    assert.ok(!r.error, ext + ': ' + r.error); assert.equal(r.name, 'clip.' + ext);
  }
  assert.equal(TR.checkFile(mk('x.mp3')).kind, 'audio'); assert.equal(TR.checkFile(mk('x.mp4')).kind, 'video');
  for (const bad of ['notes.txt', 'doc.docx', 'archive.zip', 'noextension']) assert.match(TR.checkFile(mk(bad)).error, /not supported/);
  assert.match(TR.checkFile(path.join(tmp, 'gone.mp3')).error, /not there any more/);
  assert.match(TR.checkFile(mk('empty.mp3', 0)).error, /empty/);
  fs.mkdirSync(path.join(tmp, 'folder.mp3'), { recursive: true });
  assert.match(TR.checkFile(path.join(tmp, 'folder.mp3')).error, /not a file/);
  assert.match(TR.checkFile('').error, /No file/);
});

test('engine choice: test engine, demo mode, private Python environment, then PATH', () => {
  const exists = p => /\.venv/.test(p);
  const win = TR.engineCommand({ root: 'C:\\co', env: {}, platform: 'win32', exists, execPath: 'node' });
  assert.equal(win.kind, 'python'); assert.match(win.cmd, /\.venv[\\/]Scripts[\\/]python\.exe$/);
  assert.deepEqual(win.common.slice(0, 2), ['--model', 'small'], 'small is the default model');
  const lin = TR.engineCommand({ root: '/co', env: {}, platform: 'linux', exists, execPath: 'node' });
  assert.match(lin.cmd, /\.venv\/bin\/python$/);
  assert.equal(TR.engineCommand({ root: '/co', env: {}, platform: 'win32', exists: () => false }).cmd, 'python');
  assert.equal(TR.engineCommand({ root: '/co', env: {}, platform: 'linux', exists: () => false }).cmd, 'python3');
  assert.equal(TR.engineCommand({ root: '/co', env: { CAT_PYTHON: 'D:\\py\\python.exe' }, platform: 'win32', exists }).cmd, 'D:\\py\\python.exe');
  const demo = TR.engineCommand({ root: '/co', env: { CAT_DEMO: '1' }, execPath: 'node' });
  assert.equal(demo.kind, 'script'); assert.match(demo.args[0], /demo-engine\.js$/);
  assert.equal(TR.engineCommand({ root: '/co', env: { CAT_WHISPER_MODEL: 'base', CAT_WHISPER_MODELS: '/m' } }).common.join(' '), '--model base --model-dir /m');
});

test('protocol lines: noise is ignored, text is split into paragraphs after a pause', () => {
  assert.equal(TR.parseLine('Warning: something'), null); assert.equal(TR.parseLine('{bad json'), null); assert.equal(TR.parseLine('{"x":1}'), null);
  assert.deepEqual(TR.parseLine('{"type":"done","segments":2}'), { type: 'done', segments: 2 });
  const f = TR.makeFormatter();
  assert.equal(f({ start: 0, end: 2, text: ' Hello. ' }), 'Hello.');
  assert.equal(f({ start: 2.5, end: 4, text: 'More.' }), ' More.');
  assert.equal(f({ start: 7, end: 9, text: 'New thought.' }), '\n\nNew thought.');
  assert.equal(f({ start: 9, end: 9.5, text: '  ' }), '');
});

test('a transcription streams text, progress and the detected language, then finishes', async () => {
  const r = await run();
  assert.equal(r.code, 0);
  assert.match(r.text, /^Hello, this is a demo transcript\. It is placeholder text/);
  assert.match(r.text, /\n\nAfter a long pause/, 'a long pause becomes a new paragraph');
  const kinds = r.events.map(e => e.kind);
  assert.ok(kinds.indexOf('stage') === 0 && r.events[0].stage === 'loading', 'loading comes first');
  const info = r.events.find(e => e.kind === 'info'); assert.equal(info.language, 'en'); assert.ok(info.duration > 0);
  const pct = r.events.filter(e => e.kind === 'progress').map(e => e.pct);
  assert.ok(pct.length >= 3 && pct.every((v, i) => i === 0 || v >= pct[i - 1]) && pct[pct.length - 1] === 100, 'progress only goes up, ends at 100: ' + pct);
  assert.ok(!r.events.some(e => e.kind === 'error'));
});

test('a manual language choice is passed to the engine (Dutch)', async () => {
  const done = await new Promise(resolve => {
    const texts = [];
    TR.runTranscription({ root: ROOT, file: mk('nl.wav'), language: 'nl', env: baseEnv({ FAKE_LANG: 'en' }), onText: t => texts.push(t), onEvent() {}, onDone: () => resolve(texts.join('')) });
  });
  assert.match(done, /^Hallo, dit is een demo transcript/);
});

test('errors are clear, and the cat reports failure exactly once', async () => {
  for (const [mode, re] of [['error-no_audio', /No audio track/], ['error-decode_failed', /could not be read/], ['error-no_model', /model is not downloaded/], ['error-missing_package', /not installed yet/], ['error-out_of_memory', /ran out of memory/]]) {
    const r = await run({ env: { FAKE_MODE: mode } });
    assert.equal(r.code, -1, mode); const errs = r.events.filter(e => e.kind === 'error');
    assert.equal(errs.length, 1, mode + ' reported once'); assert.match(errs[0].message, re);
    assert.equal(r.text, '', 'no text on failure');
  }
  const c = await run({ env: { FAKE_MODE: 'crash' } });
  assert.equal(c.code, -1); assert.match(c.events.find(e => e.kind === 'error').message, /stopped unexpectedly.*Traceback: something broke/);
  const s = await run({ env: { FAKE_MODE: 'silent-exit' } });
  assert.equal(s.code, -1, 'an engine that exits without finishing is an error, never a success');
  assert.equal(s.events.filter(e => e.kind === 'error').length, 1);
});

test('missing Python gives a setup message that names the setup command', async () => {
  const r = await new Promise(resolve => {
    const events = [];
    TR.runTranscription({ root: ROOT, file: mk('p.mp3'), env: { ...process.env, CAT_TRANSCRIBE_ENGINE: '', CAT_DEMO: '', CAT_PYTHON: path.join(tmp, 'no-such-python') }, platform: 'win32',
      onText() {}, onEvent: e => events.push(e), onDone: code => resolve({ code, events }) });
  });
  assert.equal(r.code, -1);
  const msg = r.events.find(e => e.kind === 'error').message;
  assert.match(msg, /Python was not found/); assert.match(msg, /py -3\.12 transcribe\\setup\.py/);
});

test('Stop ends the run as "stopped" (null), not as a success or an error', async () => {
  const r = await run({ env: { FAKE_MODE: 'slow' }, killAfter: 400 });
  assert.equal(r.code, null); assert.ok(!r.events.some(e => e.kind === 'error'));
});

test('setup check: ready, no model, no package, no Python', async () => {
  const ok = await TR.checkSetup({ root: ROOT, env: baseEnv() }); assert.equal(ok.ok, true);
  const nm = await TR.checkSetup({ root: ROOT, env: baseEnv({ FAKE_MODE: 'check-nomodel' }) });
  assert.equal(nm.ok, false); assert.equal(nm.problem, 'no_model'); assert.match(nm.message, /model is not downloaded/); assert.match(nm.hint, /setup\.py/);
  const np = await TR.checkSetup({ root: ROOT, env: baseEnv({ FAKE_MODE: 'check-nopackage' }) }); assert.equal(np.problem, 'missing_package');
  const nopy = await TR.checkSetup({ root: ROOT, env: { ...process.env, CAT_TRANSCRIBE_ENGINE: '', CAT_DEMO: '', CAT_PYTHON: path.join(tmp, 'nope') }, platform: 'win32' });
  assert.equal(nopy.ok, false); assert.equal(nopy.problem, 'python_missing');
});

test('privacy: no network code, offline model use, nothing copied, only the user can pick the file', () => {
  const js = fs.readFileSync(path.join(ROOT, 'transcribe.js'), 'utf8');
  const py = fs.readFileSync(path.join(ROOT, 'transcribe', 'transcribe.py'), 'utf8');
  const main = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
  const demo = fs.readFileSync(ENGINE, 'utf8');
  for (const [name, src] of [['transcribe.js', js], ['demo-engine.js', demo]]) assert.ok(!/require\(['"](https?|net|dns|tls|dgram|http2)['"]\)|fetch\(|XMLHttpRequest|WebSocket/.test(src), name + ' has no network code');
  assert.ok(!/^\s*(import|from)\s+(requests|urllib|http|socket|httpx|aiohttp|huggingface_hub|ftplib|smtplib)/m.test(py), 'transcribe.py imports no network library');
  assert.ok(/local_files_only=True/.test(py) && /HF_HUB_OFFLINE/.test(py), 'the model is only ever opened from disk');
  assert.ok(/HF_HUB_OFFLINE: '1'/.test(js), 'the engine is started with offline mode on');
  assert.ok(!/copyFile|createWriteStream|writeFile/.test(js), 'transcribe.js never writes or copies files');
  const tsec = main.slice(main.indexOf('// ---- Transcriber'), main.indexOf("ipcMain.handle('agents:list'"));
  assert.ok(!/copyFile/.test(main), 'recordings are never copied');
  assert.ok(!/https?:\/\//.test(tsec), 'no URL in the transcriber handlers');
  assert.ok(/showOpenDialog/.test(tsec) && /transcribe:choose/.test(tsec), 'the file is chosen in a native dialog');
  assert.ok(!/ipcMain\.handle\('transcribe:start', \(_e, \{[^}]*\b(file|path)\b/.test(tsec), 'the window cannot pass a path to start');
  const pre = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
  assert.ok(!/transcribe[A-Za-z]*: *\(?[a-z, ]*(file|path)/i.test(pre.replace('transcribeChoose: taskId', '')), 'the window API takes no file path');
});

test('the download script is the only part that uses the internet, and it never reads recordings', () => {
  const dl = fs.readFileSync(path.join(ROOT, 'transcribe', 'download_model.py'), 'utf8');
  assert.match(dl, /snapshot_download/); assert.ok(!/--file|args\.file|transcribe\(/.test(dl));
  const req = fs.readFileSync(path.join(ROOT, 'transcribe', 'requirements.txt'), 'utf8');
  assert.match(req, /^faster-whisper==\d/m); assert.match(req, /^av==\d/m, 'the audio decoder is pinned (a newer one breaks faster-whisper)');
});

// ---- real Whisper, only when it is installed here (the tiny model is enough to check the plumbing) ----
const { makeClips } = require('./helpers-clips.js');
const venvPy = path.join(ROOT, 'transcribe', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const realOk = fs.existsSync(venvPy) && fs.existsSync(path.join(ROOT, 'transcribe', 'models', 'tiny', 'model.bin'));
const clips = realOk ? makeClips(path.join(tmp, 'clips')) : null;
const realRun = (file, language) => new Promise(resolve => {
  const events = [], texts = [];
  TR.runTranscription({ root: ROOT, file, language, env: { ...process.env, CAT_TRANSCRIBE_ENGINE: '', CAT_DEMO: '', CAT_WHISPER_MODEL: 'tiny' }, onText: t => texts.push(t), onEvent: e => events.push(e), onDone: code => resolve({ code, events, text: texts.join('') }) });
});
const skip = !clips && 'real Whisper (tiny model), espeak-ng and ffmpeg are not all installed here';

test('REAL Whisper: English WAV, MP3 and M4A are transcribed locally', { skip, timeout: 120000 }, async () => {
  for (const f of [clips.en.wav, clips.en.mp3, clips.en.m4a]) {
    const r = await realRun(f, 'auto');
    assert.equal(r.code, 0, path.basename(f)); assert.match(r.text.toLowerCase(), /short test/); assert.match(r.text.toLowerCase(), /friday/);
    assert.equal(r.events.find(e => e.kind === 'info').language, 'en');
  }
});
test('REAL Whisper: a Dutch MP4 video is transcribed, with automatic and with manual language', { skip, timeout: 120000 }, async () => {
  const auto = await realRun(clips.nl.mp4, 'auto'); assert.equal(auto.code, 0); assert.equal(auto.events.find(e => e.kind === 'info').language, 'nl');
  const manual = await realRun(clips.nl.mp4, 'nl'); assert.equal(manual.code, 0); assert.match(manual.text.toLowerCase(), /hallo/);
});
test('REAL Whisper: a video without sound, a damaged file and a missing model give clear errors', { skip, timeout: 120000 }, async () => {
  const a = await realRun(clips.silentVideo, 'auto'); assert.equal(a.code, -1); assert.match(a.events.find(e => e.kind === 'error').message, /No audio track/);
  const b = await realRun(clips.broken, 'auto'); assert.equal(b.code, -1); assert.match(b.events.find(e => e.kind === 'error').message, /could not be read/);
  const c = await new Promise(resolve => { const ev = []; TR.runTranscription({ root: ROOT, file: clips.en.wav, language: 'auto', env: { ...process.env, CAT_TRANSCRIBE_ENGINE: '', CAT_DEMO: '', CAT_WHISPER_MODEL: 'small', CAT_WHISPER_MODELS: path.join(tmp, 'empty-models') }, onText() {}, onEvent: e => ev.push(e), onDone: code => resolve({ code, ev }) }); });
  assert.equal(c.code, -1); assert.match(c.ev.find(e => e.kind === 'error').message, /model is not downloaded/);
  const ok = await TR.checkSetup({ root: ROOT, env: { ...process.env, CAT_TRANSCRIBE_ENGINE: '', CAT_DEMO: '', CAT_WHISPER_MODEL: 'tiny' } }); assert.equal(ok.ok, true);
});
