// Real local Whisper through the real Electron app, with a short audio clip and a short video clip.
// Skips itself unless setup has been done (transcribe/.venv and the "tiny" model) and espeak-ng and ffmpeg can make the made-up clips.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const { makeClips } = require(path.join(ROOT, 'test', 'helpers-clips.js'));
const venv = path.join(ROOT, 'transcribe', '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const clips = fs.existsSync(venv) && fs.existsSync(path.join(ROOT, 'transcribe', 'models', 'tiny', 'model.bin')) ? makeClips(S + '/real-clips') : null;
if (!clips) { console.log('SKIP real Whisper test: needs transcribe/setup.py (tiny model), espeak-ng and ffmpeg'); process.exit(0); }
const { _electron: electron } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const UD = S + '/ud-real'; fs.rmSync(UD, { recursive: true, force: true }); fs.mkdirSync(UD, { recursive: true });
const pickFile = (app, f) => app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, f);
(async () => {
  const env = { ...process.env, NODE_OPTIONS: '', CAT_WHISPER_MODEL: 'tiny' }; delete env.CAT_TRANSCRIBE_ENGINE; delete env.CAT_DEMO;
  const app = await electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${UD}`], env });
  const p = await app.firstWindow(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office');
  const run = async (file, lang, label) => {
    await p.evaluate(() => Board.newTranscription('transcriber')); await p.waitForSelector('#drawer .rec');
    await pickFile(app, file); await p.click('#drawer button:has-text("Choose audio or video file")');
    await p.waitForFunction(n => document.querySelector('#drawer .rec').innerText.includes(n), path.basename(file));
    await p.selectOption('#drawer .rec select', lang);
    await p.click('#drawer button:has-text("Start transcribing")');
    await p.waitForFunction(() => Board.getTasks().some(x => x.assignee === 'transcriber' && x.status !== 'in_progress' && x.status !== 'pending' || x.transcribeError), null, { timeout: 120000 });
    const t = (await p.evaluate(() => Board.getTasks().filter(x => x.assignee === 'transcriber')))[0];
    console.log(`     ${label}: ${JSON.stringify(t.output.slice(0, 140))}`);
    return t;
  };
  await p.waitForFunction(() => typeof Board !== 'undefined' && Board.getTasks().length > 0); await new Promise(r => setTimeout(r, 500)); // let the app finish starting
  let t = await run(clips.en.mp3, 'auto', 'English MP3, automatic language');
  ok(t.status === 'awaiting_approval' && /short test/i.test(t.output) && /friday/i.test(t.output), 'audio clip (MP3): transcript is the task output');
  ok(t.media.detected && t.media.detected.language === 'en', 'English detected automatically');
  await p.evaluate(() => Board.getTasks().splice(0, 1));
  t = await run(clips.nl.mp4, 'nl', 'Dutch MP4 video, Dutch chosen');
  ok(t.status === 'awaiting_approval' && /hallo/i.test(t.output) && t.media.kind === 'video', 'video clip (MP4): transcript is the task output');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  await app.close();
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', String(e.stack || e.message).slice(0, 1200)); process.exit(1); });
