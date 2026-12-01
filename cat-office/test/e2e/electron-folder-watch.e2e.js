// Optional export-folder watching in the real Electron app. Made-up names and messages only.
// Checks: new exports are offered (never imported by themselves), the same export twice adds nothing, other chats are rejected,
// unverifiable ones ask first, pause and off work, nothing in your folder is ever changed, and the settings survive a restart.
const path = require('path'), os = require('os'), fs = require('fs'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { _electron: electron } = require('playwright');
const { makeZip } = require(path.join(ROOT, 'test', 'helpers.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UD = S + '/ud-fw', FOLDER = S + '/fw-folder', STAGE = S + '/fw-stage';
rmrf(UD); rmrf(FOLDER); rmrf(STAGE); for (const d of [UD, FOLDER, STAGE]) fs.mkdirSync(d, { recursive: true });

const day = n => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
const NI = 'Nienke Budde';
const ln = (n, hm, who, text) => `${day(n)}, ${hm} - ${who}: ${text}`;
const CHAT = ['Could you send Sam the signed contract by Friday?', 'Please book the train tickets for Utrecht', "Let's discuss the budget next week"].map((t, i) => ln(3, `09:${10 + i}`, NI, t)).concat(ln(3, '09:30', 'Alex', 'Sure, on it')).join('\n');
const NEWER = CHAT + '\n' + ln(1, '10:00', NI, 'Please call the bank on Monday');
const GROUP = [ln(3, '09:00', NI, 'Please send the group report'), ln(3, '09:05', 'Alex', 'ok'), ln(3, '09:06', 'Maria', 'me too')].join('\n');
const OTHER = [ln(3, '09:00', 'Maria', 'Could you pay the invoice for the venue?'), ln(3, '09:05', 'Alex', 'ok')].join('\n');
const NOTEXPORT = 'Shopping list\nmilk\neggs\nbread';
const SAM1 = [ln(2, '11:00', NI, 'Please renew the domain registration by Friday'), ln(2, '11:05', 'Sam', 'will do')].join('\n');
const SAM2 = [ln(2, '12:00', NI, 'Could you order the printer paper for the office?'), ln(2, '12:05', 'Sam', 'yes')].join('\n');
const PAUSED = [ln(1, '13:00', NI, 'Please file the expense receipts'), ln(1, '13:05', 'Alex', 'ok')].join('\n');
const OFFFILE = [ln(1, '14:00', NI, 'Could you update the website footer?'), ln(1, '14:05', 'Alex', 'ok')].join('\n');

const put = (name, data) => fs.writeFileSync(path.join(FOLDER, name), data);
const listing = () => fs.readdirSync(FOLDER).sort().map(f => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(FOLDER, f))).digest('hex')]);
const launch = () => electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${UD}`],
  env: { ...process.env, NODE_OPTIONS: '', CAT_DEMO: '1', CAT_WATCH_POLL_MS: '200', CAT_WATCH_STABLE_MS: '0' } });
const pickDir = (app, d) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, d);
const tasks = p => p.evaluate(() => JSON.parse(JSON.stringify(Board.getTasks().filter(t => t.source))));
const stats = async p => Object.fromEntries(await p.$$eval('.preview .stat', els => els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])));
const inbox = p => p.$$eval('#watchInbox .wfile', els => els.map(e => ({ cls: e.className, text: e.innerText })));
const waitInbox = (p, n, ms = 8000) => p.waitForFunction(k => document.querySelectorAll('#watchInbox .wfile').length === k, n, { timeout: ms });
const state = p => p.innerText('#watchState');

(async () => {
  let app = await launch(); let p = await app.firstWindow(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office'); await sleep(400);
  await p.click('#tabWhiskers');

  // ---------- demo mode: not available ----------
  ok(await p.isDisabled('#watchChoose') && /real exports/.test(await p.innerText('#watchCard')), 'in demo mode the folder feature is switched off, and says why');
  await p.click('#importCard button:has-text("Switch to my real export")'); await p.click('#importCard button:has-text("Click again")'); await sleep(500);
  ok(await p.isEnabled('#watchChoose'), 'in real mode you can choose a folder');
  ok(/It only reads the files/.test(await p.innerText('#watchCard')) && /never changes, moves or deletes/.test(await p.innerText('#watchCard')) && /nothing is imported until you press Import/.test(await p.innerText('#watchCard')), 'the card promises: read-only, nothing imported without your Import click');

  // ---------- your name, then the folder ----------
  ok(/No name set yet/.test(await p.innerText('#watchCard')), 'without your name every export will ask first (it says so)');
  await p.fill('#wmInput', 'Alex'); await p.click('#wmAdd'); await sleep(200);
  ok(/Alex/.test(await p.innerText('#watchCard .chips')), 'your name is added as a setting (it is not in the code)');
  await pickDir(app, FOLDER); await p.click('#watchChoose'); await p.waitForFunction(() => /Watching/.test(document.getElementById('watchState').textContent));
  ok((await p.innerText('#watchPath')) === FOLDER, 'the chosen folder is shown, and Whiskers says it is watching');
  const base = (await tasks(p)).length;

  // ---------- a new export is offered, not imported ----------
  put('WhatsApp Chat with Nienke Budde.txt', CHAT);
  await waitInbox(p, 1);
  let ib = await inbox(p);
  ok(/ready/.test(ib[0].cls) && /Verified: your one-to-one chat with Nienke/.test(ib[0].text) && /3 messages|4 messages/.test(ib[0].text), 'the new export is found and verified: ' + ib[0].text.replace(/\n/g, ' | '));
  ok((await tasks(p)).length === base, 'finding it created no tasks: nothing is imported without you');
  await p.click('#bell'); ok(/Export folder/.test(await p.innerText('#bellPanel')) && /New export found in your folder/.test(await p.innerText('#bellPanel')), 'an alert tells you about it'); await p.click('#bell');
  ok((await p.innerText('#bellCount')) !== '0', 'the cat alerts');

  // preview, then import
  await p.click('#watchInbox .wpreview'); await p.waitForSelector('#preview');
  let st = await stats(p);
  ok(st['new tasks'] === 2 && st['to review'] === 1 && (await tasks(p)).length === base, 'the preview shows the suggestions first: ' + JSON.stringify(st));
  await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 8000 }); await sleep(400);
  let ts = await tasks(p);
  ok(ts.length === base + 2 && ts.every(t => t.source), `import created exactly 2 tasks: ` + ts.map(t => t.title).join(' | '));
  ok(!ts.some(t => /budget/i.test(t.title)) && await p.evaluate(() => Whiskers.openReviews().some(r => /budget/.test(r.messages[0].text))), 'the ambiguous request stayed in Needs review');
  ok((await p.$$('#watchInbox .wfile')).length === 0 && /Imported an export from your folder/.test(await p.innerText('#watchLog')), 'the inbox is empty and the activity says it was imported');

  // ---------- the same export saved twice ----------
  const afterImport = ts.length, reviewsAfter = await p.evaluate(() => Whiskers.openReviews().length);
  put('WhatsApp Chat with Nienke Budde.txt', CHAT);                 // saved again over itself
  put('WhatsApp Chat with Nienke Budde (1).txt', CHAT);             // saved again under a new name
  fs.writeFileSync(STAGE + '/c.zip', makeZip([{ name: '_chat.txt', data: Buffer.from(CHAT), deflate: true }]));   // a zip holds the same chat, but it is a different file
  fs.copyFileSync(STAGE + '/c.zip', path.join(FOLDER, 'WhatsApp Chat - Nienke Budde.zip'));
  await sleep(1800);
  ib = await inbox(p);
  ok(ib.every(x => /\.zip/.test(x.text)) && ib.length <= 1, 'identical copies are recognised and not offered again (only the zip, a different file, may be offered)');
  if (ib.length) { await p.click('#watchInbox .wpreview'); await p.waitForSelector('#preview'); st = await stats(p); ok(st['new messages'] === 0 && st['new tasks'] === 0, 'and even the zip adds nothing: ' + JSON.stringify(st)); await p.click('#doImport').catch(() => {}); await sleep(500); if (await p.$('#preview')) await p.click('#preview button:has-text("Cancel")').catch(() => {}); await sleep(300); }
  ts = await tasks(p);
  ok(ts.length === afterImport && await p.evaluate(() => Whiskers.openReviews().length) === reviewsAfter, 'saving the same export twice created no duplicate tasks and no duplicate review cards');
  const dedupe = new Set(ts.map(t => t.title.toLowerCase())); ok(dedupe.size === ts.length, 'no two tasks have the same title');

  // ---------- a newer export: only what is new ----------
  fs.writeFileSync(STAGE + '/n.zip', makeZip([{ name: '_chat.txt', data: Buffer.from(NEWER), deflate: true }])); fs.copyFileSync(STAGE + '/n.zip', path.join(FOLDER, 'Newer export.zip'));
  await p.waitForFunction(() => [...document.querySelectorAll('#watchInbox .wfile')].some(e => /Newer export/.test(e.innerText)), null, { timeout: 8000 });
  await p.locator('#watchInbox .wfile', { hasText: 'Newer export' }).locator('.wpreview').click(); await p.waitForSelector('#preview');
  st = await stats(p); ok(st['new tasks'] === 1 && st['new messages'] === 1, 'a newer export previews only the new message: ' + JSON.stringify(st));
  await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 8000 }); await sleep(400);
  ts = await tasks(p); ok(ts.length === afterImport + 1 && ts.some(t => /bank/i.test(t.title)), 'exactly one new task was added: ' + ts.length);
  for (const b of await p.$$('#watchInbox .wdismiss')) await b.click().catch(() => {});   // clear any leftover identical zip offers
  await sleep(300);
  const baseline = (await tasks(p)).length;

  // ---------- other chats are rejected ----------
  const before = await p.evaluate(() => ({ r: Whiskers.openReviews().length }));
  put('Work group.txt', GROUP); put('Chat with Maria.txt', OTHER); put('shopping.txt', NOTEXPORT);
  fs.writeFileSync(STAGE + '/g.zip', makeZip([{ name: '_chat.txt', data: Buffer.from(GROUP + '\nextra'), deflate: true }])); fs.copyFileSync(STAGE + '/g.zip', path.join(FOLDER, 'Work group (zip).zip'));
  await p.waitForFunction(() => (document.getElementById('watchLog') || { innerText: '' }).innerText.split('\n').filter(l => /ignored|not a WhatsApp/i.test(l)).length >= 4, null, { timeout: 10000 });
  const logTxt = await p.innerText('#watchLog');
  ok(/group chat/.test(logTxt) && /Nienke is not in this chat/.test(logTxt) && /not a WhatsApp chat export/.test(logTxt), 'a group chat, a chat without Nienke and a non-export file are all rejected, with the reason');
  ok((await p.$$('#watchInbox .wfile')).length === 0, 'none of them is offered');
  ok((await tasks(p)).length === baseline && await p.evaluate(() => Whiskers.openReviews().length) === before.r, 'nothing from them became a task or a review item');
  ok(!/Work group|Maria|shopping/.test(await p.evaluate(() => JSON.stringify(Board.getTasks()))), 'nothing from them is on the board');
  await sleep(500);
  const wj = fs.readFileSync(UD + '/whiskers.json', 'utf8'), wf = fs.readFileSync(UD + '/watch-folder.json', 'utf8');
  ok(!/Maria|venue|Shopping list|milk|group report/.test(wj) && !/Maria|Work group|shopping/.test(wf), 'nothing from rejected files is stored: no names, no text');
  ok(/rejected/.test(wf), 'only the fact that they were rejected is remembered (by content hash), so they are not looked at again');

  // ---------- cannot verify: you are asked ----------
  put('Sam chat.txt', SAM1);
  await waitInbox(p, 1); ib = await inbox(p);
  ok(/ask/.test(ib[0].cls) && /not one of your names \(Alex\)/.test(ib[0].text) && /Nothing is processed until you confirm/.test(ib[0].text) && /Sam, Nienke Budde|Nienke Budde, Sam/.test(ib[0].text), 'an export whose participants cannot be verified asks you first: ' + ib[0].text.replace(/\n/g, ' | ').slice(0, 220));
  await p.locator('#watchCard').screenshot({ path: S + '/fw-card.png' });
  ok(await p.locator('#watchInbox .wpreview').count() === 0 && (await tasks(p)).length === baseline, 'it cannot be previewed or imported before you confirm');
  await p.click('#watchInbox .wconfirm'); await sleep(300);
  ib = await inbox(p); ok(/ready/.test(ib[0].cls) && /You confirmed/.test(ib[0].text), 'after you confirm it can be previewed');
  ok(/Sam/.test(await p.innerText('#watchCard .chips')), 'and "Sam" is now remembered as one of your names');
  await p.click('#watchInbox .wpreview'); await p.waitForSelector('#preview'); await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 8000 }); await sleep(300);
  ok((await tasks(p)).length === baseline + 1, 'the confirmed export imported its task');
  put('Sam chat 2.txt', SAM2); await waitInbox(p, 1); ib = await inbox(p);
  ok(/ready/.test(ib[0].cls) && /Verified/.test(ib[0].text), 'a later export under that name is now verified without asking');
  await p.click('#watchInbox .wdismiss'); await sleep(300);
  put('Sam chat 2 copy.txt', SAM2); await sleep(1200);
  ok((await p.$$('#watchInbox .wfile')).length === 0, 'an export you ignored is not offered again when saved again');
  const base2 = (await tasks(p)).length;

  // ---------- pause, resume, turn off ----------
  await p.click('#watchPause'); await p.waitForFunction(() => /Paused/.test(document.getElementById('watchState').textContent));
  put('while paused.txt', PAUSED); await sleep(1500);
  ok((await p.$$('#watchInbox .wfile')).length === 0, 'while paused nothing is checked or offered');
  await p.click('#watchResume'); await waitInbox(p, 1);
  ok(/while paused/.test((await inbox(p))[0].text) && /Watching/.test(await state(p)), 'after Resume the file saved during the pause is found');
  await p.click('#watchInbox .wdismiss'); await sleep(200);
  await p.click('#watchOff'); await p.waitForFunction(() => /Off/.test(document.getElementById('watchState').textContent));
  put('while off.txt', OFFFILE); await sleep(1500);
  ok((await p.$$('#watchInbox .wfile')).length === 0 && /Off/.test(await state(p)), 'turned off: nothing is checked');
  await p.click('#watchOn'); await p.waitForFunction(() => /Watching/.test(document.getElementById('watchState').textContent)); await sleep(1000);
  ok((await p.$$('#watchInbox .wfile')).length === 0 && /\d+ older files? in the folder/.test(await p.innerText('#watchCard')), 'turning it on again does not open files saved while it was off. It says so');
  await p.click('#watchScan'); await waitInbox(p, 1);
  ok(/while off/.test((await inbox(p))[0].text), '"Check folder now" finds it');
  await p.click('#watchInbox .wdismiss'); await sleep(200);

  // ---------- the folder is never changed ----------
  const expected = new Set(['WhatsApp Chat with Nienke Budde.txt', 'WhatsApp Chat with Nienke Budde (1).txt', 'WhatsApp Chat - Nienke Budde.zip', 'Newer export.zip', 'Work group.txt', 'Chat with Maria.txt', 'shopping.txt', 'Work group (zip).zip', 'Sam chat.txt', 'Sam chat 2.txt', 'Sam chat 2 copy.txt', 'while paused.txt', 'while off.txt']);
  const files = fs.readdirSync(FOLDER);
  ok(files.length === expected.size && files.every(f => expected.has(f)), 'the folder holds exactly the files you saved: nothing added, removed or renamed (' + files.length + ')');
  ok(fs.readFileSync(path.join(FOLDER, 'Work group.txt'), 'utf8') === GROUP && fs.readFileSync(path.join(FOLDER, 'Sam chat.txt'), 'utf8') === SAM1 && fs.readFileSync(path.join(FOLDER, 'Newer export.zip')).equals(fs.readFileSync(STAGE + '/n.zip')), 'and their contents are untouched');

  // ---------- a missing folder ----------
  const moved = FOLDER + '-moved'; rmrf(moved); fs.renameSync(FOLDER, moved);
  await p.waitForFunction(() => /Problem/.test(document.getElementById('watchState').textContent), null, { timeout: 6000 });
  ok(/folder was not found/.test(await p.innerText('#watchCard')), 'a moved folder is reported clearly');
  fs.renameSync(moved, FOLDER); await p.waitForFunction(() => /Watching/.test(document.getElementById('watchState').textContent), null, { timeout: 6000 });
  ok(true, 'and watching recovers when it is back');

  // ---------- restart: settings, handled exports and names survive ----------
  const tasksBefore = (await tasks(p)).length;
  await sleep(500); await app.close();
  app = await launch(); p = await app.firstWindow(); p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office'); await sleep(500); await p.click('#tabWhiskers'); await sleep(600);
  ok((await p.innerText('#watchPath')) === FOLDER && /Watching/.test(await state(p)) && /Alex/.test(await p.innerText('#watchCard .chips')) && /Sam/.test(await p.innerText('#watchCard .chips')), 'after a restart the folder, the on state and your names are still set');
  await sleep(1800);
  ok((await p.$$('#watchInbox .wfile')).length === 0, 'files that were already handled are not offered again after a restart');
  put('WhatsApp Chat with Nienke Budde.txt', CHAT); put('Again after restart.txt', CHAT); await sleep(1500);
  ok((await p.$$('#watchInbox .wfile')).length === 0 && (await tasks(p)).length === tasksBefore, 'saving the same export again after a restart still adds nothing');
  await p.click('#watchPause'); await sleep(300); await sleep(300); await app.close();
  app = await launch(); p = await app.firstWindow(); await p.waitForSelector('#office'); await sleep(500); await p.click('#tabWhiskers'); await sleep(500);
  ok(/Paused/.test(await state(p)), 'a paused watcher stays paused after a restart');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  await app.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', String(e.stack || e.message).slice(0, 1800)); process.exit(1); });
