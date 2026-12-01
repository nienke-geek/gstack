// Transcriber cat: the part of the main process that talks to the local speech-to-text engine.
// No network code here. It only runs the local engine (transcribe/transcribe.py) on a file the user picked.
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

const AUDIO = ['mp3', 'm4a', 'wav', 'aac', 'flac', 'ogg', 'oga', 'opus', 'wma'];
const VIDEO = ['mp4', 'm4v', 'mov', 'mkv', 'webm', 'avi', 'mpeg', 'mpg'];
const EXTENSIONS = [...AUDIO, ...VIDEO];
const LANGUAGES = { auto: 'Detect automatically', en: 'English', nl: 'Dutch' };
const DEFAULT_MODEL = 'small';

function checkFile(file, fsImpl = fs) {
  const ext = path.extname(file || '').slice(1).toLowerCase();
  if (!file) return { error: 'No file was chosen.' };
  if (!EXTENSIONS.includes(ext)) return { error: `This file type (.${ext || '?'}) is not supported. Choose an audio or video file such as MP3, M4A, WAV or MP4.` };
  let st;
  try { st = fsImpl.statSync(file); } catch { return { error: 'That file is not there any more. Choose it again.' }; }
  if (!st.isFile()) return { error: 'That is not a file. Choose an audio or video file.' };
  if (st.size === 0) return { error: 'That file is empty (0 bytes). Choose a different recording.' };
  return { name: path.basename(file), ext, kind: AUDIO.includes(ext) ? 'audio' : 'video', sizeMB: Math.round(st.size / 1048576 * 10) / 10 };
}

// Which engine to run. Order: a test engine, demo mode, then Python (private environment first, then PATH).
function engineCommand({ root, env = process.env, platform = process.platform, exists = fs.existsSync, execPath = process.execPath }) {
  const modelDir = env.CAT_WHISPER_MODELS || path.join(root, 'transcribe', 'models');
  const model = env.CAT_WHISPER_MODEL || DEFAULT_MODEL;
  const common = ['--model', model, '--model-dir', modelDir];
  const script = (env.CAT_TRANSCRIBE_ENGINE) || (env.CAT_DEMO === '1' ? path.join(root, 'transcribe', 'demo-engine.js') : '');
  if (script) return { kind: 'script', cmd: execPath, args: [script], common, env: { ELECTRON_RUN_AS_NODE: '1' }, model, modelDir };
  const venvPy = platform === 'win32' ? path.join(root, 'transcribe', '.venv', 'Scripts', 'python.exe') : path.join(root, 'transcribe', '.venv', 'bin', 'python');
  const py = env.CAT_PYTHON || (exists(venvPy) ? venvPy : (platform === 'win32' ? 'python' : 'python3'));
  return { kind: 'python', cmd: py, args: [path.join(root, 'transcribe', 'transcribe.py')], common, env: {}, model, modelDir };
}

function parseLine(line) {
  const s = String(line || '').trim();
  if (!s || s[0] !== '{') return null;
  try { const o = JSON.parse(s); return o && typeof o.type === 'string' ? o : null; } catch { return null; }
}

// Turns segments into plain text. A pause of 2 seconds or more starts a new paragraph.
function makeFormatter(gapSeconds = 2) {
  let lastEnd = null;
  return seg => {
    const text = String(seg.text || '').trim(); if (!text) return '';
    const lead = lastEnd === null ? '' : (seg.start - lastEnd >= gapSeconds ? '\n\n' : ' ');
    lastEnd = seg.end;
    return lead + text;
  };
}

function setupHint(platform = process.platform) {
  const cmd = platform === 'win32' ? 'py -3.12 transcribe\\setup.py' : 'python3 transcribe/setup.py';
  return `Run the one-time setup in the cat-office folder: ${cmd} (see transcribe/README.md).`;
}

function friendly(code, extra, platform = process.platform) {
  const hint = setupHint(platform);
  const m = {
    python_missing: `Python was not found on this computer. ${hint}`,
    missing_package: `The local Whisper tools are not installed yet. ${hint}`,
    no_model: `The Whisper model is not downloaded yet. ${hint}`,
    file_missing: 'The recording is not there any more. Choose the file again.',
    decode_failed: 'This file could not be read as audio or video. It may be damaged or in an unsupported format. Try another file, or convert it to MP3 or WAV.',
    no_audio: 'No audio track was found in this file. If it is a video, check that it has sound.',
    out_of_memory: 'The computer ran out of memory while transcribing. Close other programs, try a shorter recording, or use the smaller "base" model.',
    bad_language: 'Only English, Dutch or automatic language detection are supported.',
    crashed: `The transcription stopped unexpectedly.${extra ? ' Details: ' + extra : ''}`,
    unknown: `Transcription failed.${extra ? ' ' + extra : ''}`,
  };
  return m[code] || m.unknown;
}

// Runs one transcription. Calls onText(textChunk) for transcript text, onEvent(e) for everything else, onDone(code) once.
// code: 0 = finished, -1 = failed (an error event was sent first), null = stopped by the user.
function runTranscription({ root, file, language = 'auto', env = process.env, platform = process.platform, spawnFn = spawn, onText, onEvent, onDone }) {
  const eng = engineCommand({ root, env, platform });
  const args = [...eng.args, '--file', file, '--language', language, ...eng.common];
  let child, finished = false, killed = false, sawDone = false, sawError = false, buf = '', errTail = '', duration = 0;
  const fmt = makeFormatter();
  const finish = code => { if (finished) return; finished = true; onDone(code); };
  const fail = (code, extra) => { if (sawError) return; sawError = true; onEvent({ kind: 'error', code, message: friendly(code, extra, platform) }); };
  const handle = o => {
    if (o.type === 'stage') onEvent({ kind: 'stage', stage: o.stage });
    else if (o.type === 'info') { duration = Number(o.duration) || 0; onEvent({ kind: 'info', language: o.language, probability: o.probability, duration }); }
    else if (o.type === 'segment') {
      const t = fmt(o); if (t) onText(t);
      if (duration > 0) onEvent({ kind: 'progress', pct: Math.max(0, Math.min(99, Math.round(o.end / duration * 100))) });
    } else if (o.type === 'done') { sawDone = true; onEvent({ kind: 'progress', pct: 100 }); }
    else if (o.type === 'error') fail(o.code, '');
  };
  try { child = spawnFn(eng.cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...env, ...eng.env, HF_HUB_OFFLINE: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }); }
  catch (e) { fail('python_missing'); finish(-1); return { kill() {}, engine: eng }; }
  child.stdout.on('data', d => { buf += d.toString('utf8'); let i; while ((i = buf.indexOf('\n')) >= 0) { const o = parseLine(buf.slice(0, i)); buf = buf.slice(i + 1); if (o) handle(o); } });
  child.stderr.on('data', d => { errTail = (errTail + d.toString('utf8')).slice(-400); });
  child.on('error', e => { fail(e && e.code === 'ENOENT' ? 'python_missing' : 'unknown', e && e.code); finish(-1); });
  child.on('close', code => {
    if (buf.trim()) { const o = parseLine(buf); if (o) handle(o); buf = ''; }
    if (killed) return finish(null);
    if (code === 0 && sawDone) return finish(0);
    if (!sawError) fail('crashed', (errTail.split(/\r?\n/).filter(Boolean).pop() || '').slice(0, 160));
    finish(-1);
  });
  return { kill() { killed = true; try { child.kill(); } catch { /* already gone */ } }, engine: eng };
}

// Asks the engine whether everything is installed. Never reads any recording.
function checkSetup({ root, env = process.env, platform = process.platform, spawnFn = spawn }) {
  const eng = engineCommand({ root, env, platform });
  return new Promise(resolve => {
    let out = '', done = false;
    const end = r => { if (!done) { done = true; resolve({ ...r, engine: eng.kind, model: eng.model, hint: r.ok ? '' : setupHint(platform) }); } };
    let child;
    try { child = spawnFn(eng.cmd, [...eng.args, '--check', ...eng.common], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: { ...env, ...eng.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } }); }
    catch { return end({ ok: false, problem: 'python_missing', message: friendly('python_missing', '', platform) }); }
    const timer = setTimeout(() => { try { child.kill(); } catch { /* gone */ } end({ ok: false, problem: 'crashed', message: friendly('crashed', 'the check took too long', platform) }); }, 30000);
    child.stdout.on('data', d => { out += d.toString('utf8'); });
    child.on('error', e => { clearTimeout(timer); end({ ok: false, problem: 'python_missing', message: friendly(e && e.code === 'ENOENT' ? 'python_missing' : 'unknown', e && e.code, platform) }); });
    child.on('close', () => {
      clearTimeout(timer);
      const o = out.split(/\r?\n/).map(parseLine).filter(Boolean).find(x => x.type === 'check');
      if (!o) return end({ ok: false, problem: 'crashed', message: friendly('crashed', 'the setup check gave no answer', platform) });
      if (!o.faster_whisper) return end({ ok: false, problem: 'missing_package', message: friendly('missing_package', '', platform) });
      if (!o.model_ok) return end({ ok: false, problem: 'no_model', message: friendly('no_model', '', platform) });
      end({ ok: true, python: o.python, version: o.faster_whisper });
    });
  });
}

module.exports = { AUDIO, VIDEO, EXTENSIONS, LANGUAGES, DEFAULT_MODEL, checkFile, engineCommand, parseLine, makeFormatter, friendly, setupHint, runTranscription, checkSetup };
