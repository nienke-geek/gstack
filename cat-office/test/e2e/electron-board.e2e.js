// End-to-end test (needs Playwright, see test/e2e/README.md). Uses made-up demo data only.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const PAGE = 'file://' + path.join(ROOT, 'renderer', 'index.html');
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { _electron: electron } = require('playwright');
let pass = 0, fail = 0;
rmrf(S + '/ud');
fs.mkdirSync(S + '/ud3', { recursive: true }); fs.mkdirSync(S + '/exports', { recursive: true });
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const launch = () => electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${S}/ud`], env: { ...process.env, NODE_OPTIONS: '', CAT_DEMO: '1' } });
(async () => {
  let app = await launch(); let p = await app.firstWindow();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office');
  await p.click('#tabBoard');
  const counts = () => p.$$eval('.col', cs => cs.map(c => +c.querySelector('.col-count').textContent));
  ok(JSON.stringify(await counts()) === '[4,1,2,2]', 'electron: demo tasks load from main process');
  ok(fs.existsSync(S + '/ud/tasks.json'), 'tasks.json created on disk');

  // real IPC run through main.js demo agent
  await p.click('.card:has-text("Rename and file signed")');
  await p.click('#drawer button:has-text("Start work")');
  ok((await p.textContent('#drawer .pill')) === 'In progress', 'status in progress while demo cat works');
  await p.waitForSelector('.review', { timeout: 10000 });
  const out = await p.textContent('#out');
  ok(out.includes('Rename and file signed') && !out.includes('PROPOSED ACTION'), 'demo output streamed, proposed line parsed out');
  ok((await p.textContent('.review .action')).includes('Move and rename the files'), 'category-specific proposed action: ' + (await p.textContent('.review .action')));
  await p.screenshot({ path: S + '/electron-review.png' });
  await p.click('.review button.go');
  ok((await p.textContent('#drawer .pill')) === 'Awaiting approval', 'step 1 approves the draft only');
  await p.click('.review button.go');
  ok((await p.textContent('#drawer .pill')) === 'Completed', 'approved in electron');

  // office view shows cat state change
  await p.click('#tabOffice'); await p.waitForTimeout(400);
  await p.screenshot({ path: S + '/electron-office.png' });

  // stop mid-run via IPC
  await p.click('#tabBoard');
  await p.click('.card:has-text("Follow up with Sunrise")');
  await p.click('#drawer button:has-text("Start work")');
  await p.waitForTimeout(300);
  await p.click('#drawer button:has-text("Stop")');
  await p.waitForTimeout(500);
  ok((await p.textContent('#drawer .pill')) === 'Pending', 'stop kills demo run, task returns to pending');
  await p.waitForTimeout(3500);
  ok((await p.textContent('#drawer .pill')) === 'Pending', 'no stray completion after stop');

  // persistence across restart
  await p.waitForTimeout(400);
  await app.close();
  app = await launch(); p = await app.firstWindow();
  await p.waitForSelector('#office'); await p.click('#tabBoard');
  ok(JSON.stringify(await counts()) === '[3,1,2,3]', 'state persisted after restart: ' + JSON.stringify(await counts()));
  await p.click('.card:has-text("Rename and file signed")');
  ok((await p.textContent('.hist')).includes('You approved'), 'activity history persisted');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  console.log(`\n${pass} passed, ${fail} failed`);
  await app.close();
})().catch(e => { console.log('CRASH', e.message.slice(0,1500)); process.exit(1); });
