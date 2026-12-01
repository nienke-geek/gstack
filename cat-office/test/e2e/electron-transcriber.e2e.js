// End-to-end test of the Transcriber cat in the real Electron app (needs Playwright, see test/e2e/README.md).
// Uses the stand-in engine (transcribe/demo-engine.js), so no recording is read and no Whisper model is needed.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { _electron: electron } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ENGINE = path.join(ROOT, 'transcribe', 'demo-engine.js');
const UD = S + '/ud-tr', FILES = S + '/tr-files', OUT = S + '/tr-out';
rmrf(UD); rmrf(FILES); rmrf(OUT);
for (const d of [UD, FILES, OUT]) fs.mkdirSync(d, { recursive: true });
const rec = path.join(FILES, 'Team meeting.m4a'), vid = path.join(FILES, 'Interview.mp4'), txt = path.join(FILES, 'notes.txt');
fs.writeFileSync(rec, Buffer.alloc(2 * 1048576, 1)); fs.writeFileSync(vid, Buffer.alloc(3 * 1048576, 1)); fs.writeFileSync(txt, 'not a recording');

const launch = (env = {}) => electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${UD}`],
  env: { ...process.env, NODE_OPTIONS: '', CAT_TRANSCRIBE_ENGINE: ENGINE, FAKE_DELAY_MS: '60', ...env } });
const pickFile = (app, f) => app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: !file, filePaths: file ? [file] : [] }); }, f);
const saveTo = (app, f) => app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: !file, filePath: file || '' }); }, f);
const tasks = p => p.evaluate(() => Board.getTasks().map(t => JSON.parse(JSON.stringify(t))));
const echoTask = async p => (await tasks(p)).find(t => t.assignee === 'transcriber');

async function open(app) {
  const p = await app.firstWindow(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office'); await sleep(300);
  return { p, errs };
}
async function clickCat(p, index) {
  const b = await p.locator('#office').boundingBox();
  await p.mouse.click(b.x + (140 + (index % 4) * 175) * b.width / 800, b.y + (160 + Math.floor(index / 4) * 200) * b.height / 560);
}
async function newTask(p) {
  await clickCat(p, 4); await p.waitForSelector('#tBlock:not([hidden])');
  await p.click('#tNew'); await p.waitForSelector('#drawer .rec');
}
const waitStatus = (p, st, ms = 15000) => p.waitForFunction(s => Board.getTasks().some(t => t.assignee === 'transcriber' && t.status === s), st, { timeout: ms });

(async () => {
  // ---------- an existing office from before the Transcriber: nothing is lost, Echo is added once ----------
  fs.writeFileSync(UD + '/agents.json', JSON.stringify([
    { id: 'a1', name: 'Mochi', role: 'Email follow-up writer', color: '#f4a259', prompt: 'x' },
    { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer', color: '#8ecae6', prompt: 'x' },
    { id: 'a3', name: 'Biscuit', role: 'Proposal and tender helper', color: '#cdb4db', prompt: 'x' },
    { id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', color: '#b9fbc0', kind: 'monitor', prompt: 'x' }]));
  fs.writeFileSync(UD + '/whiskers.json', JSON.stringify({ processed: { m1: 1 }, reviews: [], log: [], notifications: [], settings: { demoMode: true } }));
  let app = await launch(); let { p, errs } = await open(app);
  const agents = await p.evaluate(() => window.cats.list());
  ok(agents.map(a => a.name).join() === 'Mochi,Pixel,Biscuit,Whiskers,Echo,Michael', 'existing cats kept in order, Echo and Michael added: ' + agents.map(a => a.name));
  const echo = agents.find(a => a.id === 'transcriber');
  ok(echo && echo.kind === 'transcriber' && /transcriber/i.test(echo.role), 'Echo is the audio and video transcriber: ' + (echo && echo.role));
  ok(fs.existsSync(UD + '/agents-seeded.json'), 'Echo is only added once (marker saved)');
  ok(JSON.parse(fs.readFileSync(UD + '/whiskers.json', 'utf8')).processed.m1 === 1, 'Whiskers memory is untouched');

  // ---------- the office panel ----------
  await clickCat(p, 4);
  const panel = await p.innerText('#panel');
  ok(/Echo/.test(panel) && /never leave/.test(panel) && /English and Dutch/.test(panel), 'the office panel explains it: local, English and Dutch');
  ok(await p.isHidden('#taskControls') && await p.isVisible('#tNew'), 'no free-text run box for Echo, a New transcription task button instead');
  ok(await p.evaluate(() => document.getElementById('dName').textContent) === 'Echo', 'the cat is named Echo');
  const shot = await p.locator('#office').screenshot(); fs.writeFileSync(S + '/echo-office.png', shot);

  // ---------- a new task, choosing files ----------
  await p.click('#tNew'); await p.waitForSelector('#drawer .rec');
  ok(!(await p.locator('#tabBoard.active').count() === 0), 'it opens the Task board');
  let t = await echoTask(p);
  ok(t && t.assignee === 'transcriber' && t.status === 'pending' && t.external === false, 'a pending task assigned to Echo, no external action');
  ok(await p.isDisabled('#drawer button:has-text("Start transcribing")'), 'Start is disabled until a file is chosen');
  await p.waitForFunction(() => /Local Whisper is ready/.test(document.querySelector('#drawer .rec').innerText), null, { timeout: 8000 });
  ok(true, 'the setup status says Whisper is ready, and the recording stays on this computer');
  ok(/never uploaded or copied/.test(await p.innerText('#drawer .rec')), 'the drawer states the recording is never uploaded or copied');

  await pickFile(app, txt); await p.click('#drawer button:has-text("Choose audio or video file")');
  await p.waitForSelector('#drawer .rec .err');
  ok(/not supported/.test(await p.innerText('#drawer .rec .err')), 'a .txt file is refused with a clear message');
  ok(!(await echoTask(p)).media, 'and nothing was attached');

  await pickFile(app, null); await p.click('#drawer button:has-text("Choose audio or video file")'); await sleep(200);
  ok(!(await echoTask(p)).media, 'cancelling the dialog changes nothing');

  await pickFile(app, rec); await p.click('#drawer button:has-text("Choose audio or video file")');
  await p.waitForFunction(() => /Team meeting\.m4a/.test(document.querySelector('#drawer .rec').innerText));
  t = await echoTask(p);
  ok(t.media.name === 'Team meeting.m4a' && t.media.kind === 'audio' && t.media.sizeMB === 2, 'the audio file is attached: name, kind, size');
  ok(/Audio · 2 MB/.test(await p.innerText('#drawer .rec')), 'the drawer shows "Audio, 2 MB"');
  ok(t.title === 'Transcribe Team meeting.m4a', 'the task is titled after the file');
  ok(!JSON.stringify(t).includes(FILES) && !fs.readFileSync(UD + '/tasks.json', 'utf8').includes(FILES), 'the task data holds the file name only, never the folder path');
  ok(await p.isEnabled('#drawer button:has-text("Start transcribing")'), 'Start transcribing is enabled');
  ok((await p.$$eval('#drawer .rec select option', os => os.map(o => o.textContent))).join() === 'Detect automatically,English,Dutch', 'language: automatic, English or Dutch');

  // ---------- transcribe in Dutch, watch progress ----------
  await p.selectOption('#drawer .rec select', 'nl');
  await p.click('#drawer button:has-text("Start transcribing")');
  await p.waitForSelector('#tprog');
  ok(await p.evaluate(() => Board.getTasks().find(x => x.assignee === 'transcriber').status) === 'in_progress', 'status becomes In progress');
  ok(/Loading the Whisper model|Transcribing|Starting/.test(await p.innerText('#tprogtxt')), 'a progress bar and stage text are shown: ' + await p.innerText('#tprogtxt'));
  ok(await p.isDisabled('#drawer .rec select') && await p.isDisabled('#drawer button:has-text("Choose a different file")'), 'language and file cannot change while it runs');
  await waitStatus(p, 'awaiting_approval');
  t = await echoTask(p);
  ok(/^Hallo, dit is een demo transcript\./.test(t.output), 'the Dutch transcript is the task output');
  ok(/\n\nNa een lange pauze/.test(t.output), 'a long pause starts a new paragraph');
  ok(await p.locator('#tprog').count() === 0 && t.progress === null, 'progress is cleared when done');
  ok(t.proposedAction === '' && t.history.some(h => /finished the transcript \(\d+ words\)/.test(h.text)), 'no external action proposed, history records the word count');
  ok(/Detected language: Dutch/.test(await p.innerText('#drawer .rec')), 'the language used is shown');
  ok(/your review/i.test(await p.innerText('#drawer')) && /transcript/i.test(await p.innerText('#drawer')), 'it waits for your review like every other task');
  ok(await p.isVisible('#drawer button:has-text("Copy transcript")') && await p.isVisible('#drawer button:has-text("Save as .txt")'), 'Copy and Save as .txt are offered');

  // copy
  await p.evaluate(() => { window.__copied = null; const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = async x => { window.__copied = x; return w(x).catch(() => {}); }; });
  await p.click('#drawer button:has-text("Copy transcript")'); await sleep(200);
  ok(await p.evaluate(() => window.__copied) === t.output, 'Copy puts the exact transcript on the clipboard');

  // save as .txt
  const outFile = OUT + '/Team meeting transcript.txt';
  await saveTo(app, outFile); await p.click('#drawer button:has-text("Save as .txt")'); await sleep(300);
  ok(fs.existsSync(outFile) && fs.readFileSync(outFile, 'utf8') === t.output, 'Save as .txt writes the exact transcript to the file you chose');
  await saveTo(app, null); await p.click('#drawer button:has-text("Save as .txt")'); await sleep(200);
  ok(fs.readdirSync(OUT).length === 1, 'cancelling the save dialog writes nothing');
  await saveTo(app, OUT + '/no-extension'); await p.click('#drawer button:has-text("Save as .txt")'); await sleep(300);
  ok(fs.existsSync(OUT + '/no-extension.txt'), 'a missing .txt extension is added');
  ok(fs.readdirSync(FILES).length === 3, 'the recording folder gained no copies');

  // approve completes it
  await p.click('#drawer button:has-text("Approve")'); await sleep(200);
  ok((await echoTask(p)).status === 'completed', 'approve completes the task');

  // ---------- restart: transcript and file choice persist, and it can run again ----------
  await sleep(400); await app.close();
  app = await launch(); ({ p, errs } = await open(app));
  t = await echoTask(p);
  ok(t && t.status === 'completed' && /^Hallo/.test(t.output) && t.media.name === 'Team meeting.m4a', 'after a restart the transcript and the file name are still there');
  const ags = await p.evaluate(() => window.cats.list());
  ok(ags.filter(a => a.id === 'transcriber').length === 1 && ags.length === 6, 'Echo is not added twice');
  await p.evaluate(() => Board.go(Board.getTasks().find(x => x.assignee === 'transcriber').id)); await p.waitForSelector('#drawer .rec');
  await p.selectOption('#drawer .rec select', 'en');
  await p.click('#drawer button:has-text("Transcribe again")');
  await waitStatus(p, 'awaiting_approval');
  t = await echoTask(p);
  ok(/^Hello, this is a demo transcript\./.test(t.output), 'after a restart it remembers the file and transcribes again, now in English');

  // ---------- video file, automatic language ----------
  await p.evaluate(() => Board.newTranscription('transcriber')); await p.waitForSelector('#drawer .rec');
  await pickFile(app, vid); await p.click('#drawer button:has-text("Choose audio or video file")');
  await p.waitForFunction(() => /Interview\.mp4/.test(document.querySelector('#drawer .rec').innerText));
  ok(/Video · 3 MB/.test(await p.innerText('#drawer .rec')), 'a video file is accepted: "Video, 3 MB"');
  await p.click('#drawer button:has-text("Start transcribing")');
  await p.waitForFunction(() => Board.getTasks().filter(x => x.assignee === 'transcriber' && x.status === 'awaiting_approval').length === 2, null, { timeout: 15000 });
  ok(/Detected language: English \(97% sure\)/.test(await p.innerText('#drawer .rec')), 'automatic detection reports the language and how sure it is');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  await app.close();

  // ---------- Stop keeps partial text, clearly marked ----------
  app = await launch({ FAKE_MODE: 'slow' }); ({ p, errs } = await open(app));
  await newTask(p); await pickFile(app, rec); await p.click('#drawer button:has-text("Choose audio or video file")');
  await p.waitForFunction(() => /Team meeting/.test(document.querySelector('#drawer .rec').innerText));
  const idsBefore = (await tasks(p)).length;
  await p.click('#drawer button:has-text("Start transcribing")');
  await p.waitForFunction(() => (Board.getTasks().find(x => x.assignee === 'transcriber' && x.status === 'in_progress') || {}).output, null, { timeout: 10000 });
  await p.click('#drawer button:has-text("Stop")'); await waitStatus(p, 'pending');
  t = (await tasks(p)).find(x => x.assignee === 'transcriber' && /Team meeting/.test(x.title));
  ok(t.status === 'pending' && /\[Stopped early\. This transcript is incomplete\.\]$/.test(t.output), 'Stop returns it to Pending and marks the partial transcript as incomplete');
  ok(t.history.some(h => /Stopped before finishing/.test(h.text)), 'the stop is in the activity history');
  ok(await p.isVisible('#drawer button:has-text("Transcribe again")'), 'it can be run again');
  ok((await tasks(p)).length === idsBefore, 'no extra tasks');
  await app.close();

  // ---------- errors are shown clearly and leave no fake transcript ----------
  for (const [mode, re] of [['error-no_audio', /No audio track/], ['error-decode_failed', /could not be read/], ['error-out_of_memory', /ran out of memory/], ['crash', /stopped unexpectedly/]]) {
    app = await launch({ FAKE_MODE: mode }); ({ p, errs } = await open(app));
    await newTask(p); await pickFile(app, vid); await p.click('#drawer button:has-text("Choose audio or video file")');
    await p.waitForFunction(() => /Interview/.test(document.querySelector('#drawer .rec').innerText));
    await p.click('#drawer button:has-text("Start transcribing")');
    await p.waitForSelector('#drawer .rec .err', { timeout: 10000 });
    await waitStatus(p, 'pending');
    t = await echoTask(p);
    ok(re.test(await p.innerText('#drawer .rec .err')) && t.status === 'pending' && t.output === '', `${mode}: a clear red message, back to Pending, no transcript`);
    ok(t.history.some(h => /Transcription failed/.test(h.text)), `${mode}: the failure is in the activity history`);
    await app.close();
  }

  // ---------- setup problems are explained before you start ----------
  app = await launch({ FAKE_MODE: 'check-nomodel' }); ({ p, errs } = await open(app));
  await newTask(p);
  await p.waitForSelector('#drawer .rec .err');
  const setupMsg = await p.innerText('#drawer .rec .err');
  ok(/model is not downloaded/.test(setupMsg) && /transcribe[\\/]setup\.py/.test(setupMsg) && /Check again/.test(setupMsg), 'a missing model says what to run, with a Check again button: ' + setupMsg.replace(/\n/g, ' '));
  await app.close();

  // ---------- an office with Echo removed by hand stays that way ----------
  const list = JSON.parse(fs.readFileSync(UD + '/agents.json', 'utf8')).filter(a => a.id !== 'transcriber'); fs.writeFileSync(UD + '/agents.json', JSON.stringify(list));
  app = await launch(); ({ p, errs } = await open(app));
  ok((await p.evaluate(() => window.cats.list())).every(a => a.id !== 'transcriber'), 'an Echo you removed does not come back');
  await app.close();

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', String(e.stack || e.message).slice(0, 1500)); process.exit(1); });
