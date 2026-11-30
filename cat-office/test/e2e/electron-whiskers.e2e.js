// End-to-end test (needs Playwright, see test/e2e/README.md). Uses made-up demo data only.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const PAGE = 'file://' + path.join(ROOT, 'renderer', 'index.html');
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { _electron: electron } = require('playwright');
const { makeDemoExports } = require(path.join(ROOT, 'renderer', 'demo-chat.js'));
const { makeZip } = require(path.join(ROOT, 'test', 'helpers.js'));
let pass = 0, fail = 0;
rmrf(S + '/ud3'); rmrf(S + '/exports');
fs.mkdirSync(S + '/ud3', { recursive: true }); fs.mkdirSync(S + '/exports', { recursive: true });
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ex = makeDemoExports(Date.now());
const txt = S + '/exports/WhatsApp Chat with Nienke Budde.txt', zip = S + '/exports/WhatsApp Chat - Nienke Budde.zip', grp = S + '/exports/WhatsApp Chat with Work group.txt', bad = S + '/exports/notes.docx';
fs.writeFileSync(txt, ex.v1); fs.writeFileSync(zip, makeZip([{ name: '_chat.txt', data: Buffer.from(ex.v2), deflate: true }, { name: 'IMG-1.jpg', data: Buffer.from('x') }]));
fs.writeFileSync(grp, ex.group); fs.writeFileSync(bad, 'nope');
const launch = () => electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${S}/ud3`], env: { ...process.env, NODE_OPTIONS: '', CAT_DEMO: '1' } });
const pick = (app, file) => app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: !f, filePaths: f ? [f] : [] }); }, file);
(async () => {
  let app = await launch(); let p = await app.firstWindow(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office'); await p.click('#tabWhiskers');
  const stats = async () => Object.fromEntries(await p.$$eval('.preview .stat', els => els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])));
  const importIt = async () => { await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 8000 }); await sleep(300); };
  const wa = () => p.evaluate(() => Board.getTasks().filter(t => t.source).length);

  // go real
  await p.click('#importCard button:has-text("Switch to my real export")'); await p.click('#importCard button:has-text("Click again")'); await sleep(400);
  ok(/Real export/.test(await p.innerText('.w-hero')), 'real mode on');

  // wrong file type
  await pick(app, bad); await p.click('#chooseFile'); await p.waitForSelector('#preview');
  ok(/\.txt or \.zip/.test(await p.innerText('#preview')), 'a .docx is refused with a clear message'); await p.click('#preview button:has-text("Close")');

  // group chat file
  await pick(app, grp); await p.click('#chooseFile'); await p.waitForSelector('#preview');
  ok(/group chat/.test(await p.innerText('#preview')) && await p.locator('#doImport').count() === 0, 'a real group-chat file is refused');
  await p.click('#preview button:has-text("Close")');
  ok(await wa() === 0 && !/Can you all send your hours|Standup moved/.test(JSON.stringify(fs.existsSync(S + '/ud3/whiskers.json') ? fs.readFileSync(S + '/ud3/whiskers.json', 'utf8') : '')), 'refusing it stored nothing');

  // cancelled dialog
  await pick(app, null); await p.click('#chooseFile'); await sleep(300);
  ok(await p.locator('#preview').count() === 0, 'cancelling the file dialog does nothing');

  // txt
  await pick(app, txt); await p.click('#chooseFile'); await p.waitForSelector('#preview');
  let st = await stats(); ok(st['new messages'] === 42 && st['new tasks'] === 18, 'real .txt file: preview ' + JSON.stringify(st));
  ok(await wa() === 0, 'preview created nothing'); await importIt(); ok(await wa() === 18, '18 tasks created from a real file');
  ok(JSON.parse(fs.readFileSync(S + '/ud3/whiskers-import-path.json', 'utf8')).path === txt, 'last file path remembered by the main process only');

  // zip with newer export
  await pick(app, zip); await p.click('#chooseFile'); await p.waitForSelector('#preview');
  st = await stats(); ok(st['already imported'] === 42 && st['new messages'] === 4 && /Read _chat.txt from the zip/.test(await p.innerText('#preview')), 'iPhone .zip read: 42 already imported, 4 new ' + JSON.stringify(st));
  await importIt(); ok(await wa() === 19, 'one new task from the updated export');
  await p.screenshot({ path: S + '/e-board.png' });

  // re-import button reads the same file again (now the zip)
  await p.click('#importCard button:has-text("again")'); await p.waitForSelector('#preview');
  ok((await stats())['new messages'] === 0, 'import again: nothing new'); await p.click('#preview button:has-text("Cancel")');

  // files on disk
  await sleep(500);
  const disk = fs.readFileSync(S + '/ud3/whiskers.json', 'utf8') + fs.readFileSync(S + '/ud3/tasks.json', 'utf8');
  ok(!/Standup moved|send your hours/.test(disk), 'nothing from the refused group chat is on disk');
  ok(JSON.parse(fs.readFileSync(S + '/ud3/whiskers.json', 'utf8')).settings.demoMode === false, 'real-mode setting saved');
  await app.close();

  // restart: same data, still no duplicates
  app = await launch(); p = await app.firstWindow(); p.on('pageerror', e => errs.push(e.message)); await p.waitForSelector('#office'); await p.click('#tabWhiskers');
  ok(await wa() === 19 && /Real export/.test(await p.innerText('.w-hero')), 'after restart: 19 tasks, still real mode');
  ok(/Import WhatsApp Chat - Nienke Budde.zip again/.test(await p.innerText('#importCard')), 'after restart: last file is remembered');
  await pick(app, txt); await p.click('#chooseFile'); await p.waitForSelector('#preview');
  st = await stats(); ok(st['new messages'] === 0 && st['already imported'] === 42, 'after restart: the older export adds nothing');
  await p.click('#preview button:has-text("Cancel")');
  await p.click('#tabBoard'); ok(/Needs review/.test(await p.innerText('#reviews')) && (await p.innerText('#tabBoard')).includes('('), 'reviews survive restart');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  console.log(`\n${pass} passed, ${fail} failed`);
  await app.close();
})().catch(e => { console.log('CRASH', e.message.slice(0, 900)); process.exit(1); });
