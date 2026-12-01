// Auto-work in the real Electron app, with made-up data and the demo cat engine (placeholder drafts, nothing is ever sent).
// A: an approved chat export is imported, and tasks reach "Awaiting approval" without anyone assigning or starting them.
// B: a cat that cannot run shows the task as "needs your input" and is not retried by itself.
// C: closing the app mid-work never starts the same task twice.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { _electron: electron } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UDA = S + '/ud-aw-a', UDB = S + '/ud-aw-b', UDC = S + '/ud-aw-c', FILES = S + '/aw-files';
for (const d of [UDA, UDB, UDC, FILES]) { rmrf(d); fs.mkdirSync(d, { recursive: true }); }

const day = n => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
const NI = 'Nienke Budde';
const LINES = ['Could you send a follow-up email to Harbour Hotel about the booking?', 'Please draft a LinkedIn post about our new podcast by Friday', 'Can you write a tender proposal for Acme Corp?',
  'Please fix the printer in the office', 'Could you check my inbox for the invoice from Maria and reply?', 'John, please send the Q3 report to Sam', "Don't forget to call the bank", "Let's discuss the budget next week"];
const CHAT = LINES.map((t, i) => `${day(2)}, 09:${10 + i} - ${NI}: ${t}`).concat(`${day(2)}, 10:00 - Alex: ok`).join('\n');
const chatFile = path.join(FILES, 'WhatsApp Chat with Nienke Budde.txt'); fs.writeFileSync(chatFile, CHAT);

const launch = (ud, env = {}) => electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${ud}`],
  env: { ...process.env, NODE_OPTIONS: '', CAT_DEMO: '1', CAT_DEMO_DELAY_MS: '250', ...env } });
const tasks = p => p.evaluate(() => JSON.parse(JSON.stringify(Board.getTasks())));
const by = (ts, re) => ts.find(t => re.test(t.title));
const waitTasks = (p, fn, ms = 60000) => p.waitForFunction(new Function('return (' + fn + ')(Board.getTasks())'), null, { timeout: ms });
const count = (t, re) => (t.history || []).filter(h => re.test(h.text)).length;
const open = async (app, errs) => { const p = await app.firstWindow(); p.on('pageerror', e => errs.push(e.message)); await p.waitForSelector('#office'); await p.waitForFunction(() => typeof Autowork !== 'undefined' && Board.getTasks().length >= 0); await sleep(500); return p; };
const addTask = (p, o) => p.evaluate(o => { const t = { id: o.id, title: o.title, category: o.category || 'Follow-ups', description: '', notes: '', assignee: o.assignee || '', status: 'pending', priority: 'Normal', due: '', external: true, output: '', proposedAction: '', feedback: '', history: [{ t: Date.now(), text: 'Task created' }] }; Board.getTasks().unshift(t); Board.commitTask(); }, o);

(async () => {
  const errs = [];
  // =========================== A ===========================
  let app = await launch(UDA); let p = await open(app, errs);
  const demoBefore = await tasks(p);
  await p.click('#tabMichael'); await p.waitForSelector('#autoCard');
  ok(/Off/.test(await p.innerText('#autoState')) && /Nothing is started automatically/.test(await p.innerText('#autoStatus')), 'Auto-work starts switched off');
  ok(await p.$$eval('#autoCats input', els => els.length === 6 && els.every(e => e.checked)), 'all six categories are listed, and allowed by default');
  ok(/External actions are disabled: nothing is ever sent/.test(await p.innerText('#autoCard')) && /stops at Awaiting approval/.test(await p.innerText('#autoCard')), 'the card says every result stops at Awaiting approval and nothing is sent');
  await p.waitForTimeout(5500);
  ok(JSON.stringify((await tasks(p)).map(t => [t.id, t.status, t.assignee])) === JSON.stringify(demoBefore.map(t => [t.id, t.status, t.assignee])), 'while Auto-work is off nothing is started');
  await p.click('#autoOn'); await p.waitForFunction(() => /On/.test(document.getElementById('autoState').textContent));
  ok(/Only tasks created after you turned Auto-work on/.test(await p.innerText('#autoCard')) && /pending tasks? already on the board will not be touched/.test(await p.innerText('#autoCard')), 'turned on: only new tasks are handled, and it says the existing ones are left alone');

  // the approved export (you choose the file and press Import)
  await p.click('#tabWhiskers'); await p.click('#importCard button:has-text("Switch to my real export")'); await p.click('#importCard button:has-text("Click again")'); await sleep(500);
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, chatFile);
  await p.click('#chooseFile'); await p.waitForSelector('#preview');
  ok(Object.fromEntries(await p.$$eval('.preview .stat', els => els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])))['new tasks'] >= 6, 'the preview shows the new tasks first');
  await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 8000 });
  const t0 = (await tasks(p)).filter(t => t.source);
  ok(t0.length >= 6, 'the export created tasks: ' + t0.map(t => t.title).join(' | '));

  // without anyone assigning or starting them, the clear ones reach Awaiting approval
  await waitTasks(p, `ts => ['follow-up email', 'LinkedIn', 'tender'].every(k => ts.some(t => t.title.includes(k) && t.status === 'awaiting_approval'))`);
  let ts = await tasks(p);
  const mail = by(ts, /follow-up email/i), li = by(ts, /LinkedIn/i), tender = by(ts, /tender/i);
  ok(mail.assignee === 'a1' && li.assignee === 'a2' && tender.assignee === 'a3', 'Michael assigned the right cats: Mochi, Pixel, Biscuit');
  ok([mail, li, tender].every(t => t.status === 'awaiting_approval' && t.output.trim().length > 20 && t.autowork.by === 'auto' && t.autowork.state === 'done'), 'all three are in Awaiting approval with a result, and marked as done by Auto-work');
  ok([mail, li, tender].every(t => count(t, /Auto-work: Michael assigned/) === 1 && count(t, /Auto-work started/) === 1 && count(t, /started working/) === 1), 'each was assigned once and started exactly once, and the activity says so');
  ok(/Michael assigned Mochi\. Mochi/.test(mail.history.map(h => h.text).join('\n')), 'the activity shows why Michael chose Mochi');
  ok(mail.recipient === 'Harbour Hotel' && mail.destination === 'Email' && mail.proposedAction, `the proposed action is there: ${mail.recipient} / ${mail.destination} / ${mail.proposedAction}`);
  ok([mail, li, tender].every(t => !t.approval), 'nothing was approved, and nothing was completed or sent');
  ok(ts.filter(t => t.status === 'completed').length === demoBefore.filter(t => t.status === 'completed').length, 'no task was completed');

  // what it did NOT do
  const printer = by(ts, /printer/i), inbox = by(ts, /inbox/i), john = by(ts, /Q3 report/i), bank = by(ts, /call the bank/i);
  ok(printer.needsInput && printer.needsInput.code === 'no-specialist' && printer.status === 'pending' && !printer.assignee, 'the printer task needs your input: no cat is a clear fit');
  ok(inbox.needsInput && inbox.needsInput.code === 'access' && /access/.test(inbox.needsInput.reason) && inbox.status === 'pending', 'the inbox task needs your input: it needs access');
  ok(!john.needsInput && !john.assignee && john.status === 'pending' && !bank.needsInput && !bank.assignee && bank.status === 'pending', 'a task for a co-worker and a personal reminder were left alone');
  ok(await p.evaluate(() => Whiskers.openReviews().some(r => /budget/.test(r.messages[0].text))), 'the unclear message is still in Needs review (WhatsApp intake is separate)');
  ok(JSON.stringify(ts.filter(t => !t.source).map(t => [t.id, t.status, t.assignee])) === JSON.stringify(demoBefore.map(t => [t.id, t.status, t.assignee])), 'the tasks that were already on the board were not touched');

  // notifications
  await p.click('#bell'); const bell = await p.innerText('#bellPanel');
  ok(/Ready for approval/.test(bell) && /Ready for your approval: "[^"]*follow-up email/.test(bell) && /Needs your input: "[^"]*printer/i.test(bell) && /Needs your input: "[^"]*inbox/i.test(bell), 'the Alerts bell lists the finished drafts and the tasks that need your input');
  const unreadBefore = +(await p.innerText('#bellCount'));
  ok(unreadBefore >= 5, 'unread count: ' + unreadBefore);
  await p.click('#bellPanel .bell-item:has-text("follow-up email") >> nth=0'); await p.waitForSelector('#drawer .review');
  ok(/Harbour|follow-up email/i.test(await p.inputValue('#drawer .title-in')), 'clicking an alert opens that task');
  // the full result and the proposed action, then the normal approval steps (unchanged)
  const review = await p.innerText('#drawer .review');
  ok(/Source: WhatsApp/.test(review) && /Assigned to: Mochi/.test(review) && /Status: Awaiting approval/.test(review) && /Complete draft/i.test(review) && /If approved: /.test(review), 'the review shows source, assignee, status, the complete draft and the proposed action');
  ok(await p.locator('[data-pkg="recipient"]').inputValue() === 'Harbour Hotel' && await p.locator('[data-pkg="destination"]').inputValue() === 'Email', 'recipient and destination are shown');
  await p.click('.review button:has-text("Step 1: Approve draft")'); await sleep(200);
  ok((await tasks(p)).find(t => t.id === mail.id).approval.state === 'draft_approved', 'you approve in the usual two steps. Step 1 recorded');
  await p.click('#drawer button:has-text("Edit draft")'); await p.fill('#draftEdit', mail.output + '\n\nP.S. Thank you!'); await p.click('#drawer button:has-text("Save changes")'); await sleep(250);
  ok((await tasks(p)).find(t => t.id === mail.id).approval.state === 'invalidated', 'changing the draft clears the approval');
  ok(await p.locator('.review button:has-text("Step 2")').count() === 0, 'and there is no way to approve sending until you review again');

  // Michael's tab and the board show what needs you
  await p.click('#tabMichael'); await p.waitForSelector('#autoInput');
  ok(/Needs your input \(2\)/.test(await p.innerText('#autoInput')) && /no specialist is a clear fit/i.test(await p.innerText('#autoInput')) && /needs access/i.test(await p.innerText('#autoInput')), 'Michael\'s tab lists the 2 tasks that need your input, with the reasons');
  await p.click('#tabBoard');
  ok(/Needs your input \(2\)/.test(await p.innerText('#catChips')), 'the board has a "Needs your input" filter');
  await p.click('#catChips .chip:has-text("Needs your input")');
  ok((await p.$$('.card')).length === 2 && await p.locator('.card:has-text("printer") .tag:has-text("Needs your input")').count() === 1, 'it shows just those tasks, tagged');
  await p.click('#catChips .chip.all');

  // "I will handle it" and nothing starts twice, however long we wait
  await p.click('#tabMichael'); await p.waitForSelector('#autoInput');
  await p.click('#autoInput .mrow:has-text("printer") .ainput-mine'); await sleep(300);
  ts = await tasks(p); ok(!by(ts, /printer/i).needsInput && by(ts, /printer/i).autowork.state === 'skipped', '"I will handle it" takes it off the list for good');
  await sleep(9000);
  ts = await tasks(p);
  ok([mail, li, tender].every(m => { const t = ts.find(x => x.id === m.id); return count(t, /started working/) === 1 && count(t, /Auto-work started/) === 1; }), 'after waiting through several checks, no task was started a second time');
  ok(by(ts, /printer/i).status === 'pending' && !by(ts, /printer/i).assignee, 'the task you took stays yours');

  // pause and resume
  await p.click('#autoPause'); await p.waitForFunction(() => /Paused/.test(document.getElementById('autoState').textContent));
  await addTask(p, { id: 'px1', title: 'Send a follow-up email to Pat Corp about the invoice' }); await sleep(6500);
  ok((await tasks(p)).find(t => t.id === 'px1').status === 'pending' && !(await tasks(p)).find(t => t.id === 'px1').assignee, 'paused: a new task is not started');
  await p.click('#autoResume'); await waitTasks(p, `ts => ts.some(t => t.id === 'px1' && t.status === 'awaiting_approval')`);
  ok((await tasks(p)).find(t => t.id === 'px1').assignee === 'a1', 'resumed: it was assigned and prepared');

  // categories
  await p.click('#autoCats input[data-cat="Content"]'); await sleep(200);
  await addTask(p, { id: 'px2', title: 'Draft a LinkedIn post about the open day', category: 'Content' }); await sleep(6500);
  ok((await tasks(p)).find(t => t.id === 'px2').status === 'pending', 'a category you switched off is not handled');
  await p.click('#autoCats input[data-cat="Content"]'); await waitTasks(p, `ts => ts.some(t => t.id === 'px2' && t.status === 'awaiting_approval')`);
  ok((await tasks(p)).find(t => t.id === 'px2').assignee === 'a2', 'switched on again: it is handled');
  // turning it off
  await p.click('#autoOff'); await p.waitForFunction(() => /Off/.test(document.getElementById('autoState').textContent));
  await addTask(p, { id: 'px3', title: 'Send a follow-up email to Lee Corp about the quote' }); await sleep(6500);
  ok((await tasks(p)).find(t => t.id === 'px3').status === 'pending', 'turned off: nothing is started');
  const apis = await p.evaluate(() => Object.keys(window.cats)); ok(!apis.some(k => /send|mail|email|post|publish|execute/i.test(k)), 'the app has no way to send anything');
  await p.screenshot({ path: S + '/aw-michael.png', fullPage: true });
  await sleep(500); await app.close();

  // =========================== B: a cat that cannot run ===========================
  app = await launch(UDB, { CAT_DEMO: '', PATH: '/nonexistent' }); p = await open(app, errs);
  await p.click('#tabMichael'); await p.click('#autoOn'); await sleep(300);
  await addTask(p, { id: 'fb1', title: 'Send a follow-up email to Sunrise Travel about the quote' });
  await waitTasks(p, `ts => ts.some(t => t.id === 'fb1' && t.needsInput)`, 30000);
  let f = (await tasks(p)).find(t => t.id === 'fb1');
  ok(f.status === 'pending' && f.needsInput.code === 'failed' && /could not finish/i.test(f.needsInput.reason) && /Claude Code/.test(f.needsInput.reason) && f.autowork.state === 'failed' && f.autowork.attempts === 1, 'a failed run shows as needing your input, with the reason: ' + f.needsInput.reason.slice(0, 120));
  ok(!f.output.trim() || /Could not start/.test(f.output), 'no fake result was produced');
  await sleep(9000);
  f = (await tasks(p)).find(t => t.id === 'fb1'); ok(f.autowork.attempts === 1 && count(f, /Auto-work started/) === 1, 'it was not retried by itself');
  await p.click('#tabMichael'); await p.waitForSelector('#autoInput'); await p.click('#autoInput .ainput-retry');
  await waitTasks(p, `ts => ts.some(t => t.id === 'fb1' && t.autowork.attempts === 2 && t.needsInput)`, 30000);
  f = (await tasks(p)).find(t => t.id === 'fb1'); ok(f.autowork.attempts === 2, '"Try again" made exactly one more attempt');
  await sleep(500); await app.close();

  // =========================== C: closing the app mid-work ===========================
  app = await launch(UDC, { CAT_DEMO_DELAY_MS: '6000' }); p = await open(app, errs);
  await p.click('#tabMichael'); await p.click('#autoOn'); await sleep(300);
  await addTask(p, { id: 'rc1', title: 'Send a follow-up email to Sunrise Travel about the quote' });
  await waitTasks(p, `ts => ts.some(t => t.id === 'rc1' && t.status === 'in_progress')`, 20000);
  ok((await tasks(p)).find(t => t.id === 'rc1').autowork.state === 'running', 'the work started by itself');
  await sleep(600); await app.close();                                 // closed mid-work
  app = await launch(UDC, { CAT_DEMO_DELAY_MS: '250' }); p = await open(app, errs);
  let r = (await tasks(p)).find(t => t.id === 'rc1');
  ok(r.status === 'pending' && r.needsInput && r.needsInput.code === 'interrupted' && r.autowork.state === 'interrupted', 'after a restart the cut-off task needs your input: ' + (r.needsInput && r.needsInput.reason.slice(0, 80)));
  await sleep(9000);
  r = (await tasks(p)).find(t => t.id === 'rc1');
  ok(r.status === 'pending' && count(r, /started working/) === 1 && count(r, /Auto-work started/) === 1, 'it was NOT started again by itself (one start in the history)');
  ok(/On\b/.test(await (async () => { await p.click('#tabMichael'); return p.innerText('#autoState'); })()), 'Auto-work is still on after the restart (the setting was saved)');
  await p.click('#autoInput .ainput-retry');
  await waitTasks(p, `ts => ts.some(t => t.id === 'rc1' && t.status === 'awaiting_approval')`, 30000);
  r = (await tasks(p)).find(t => t.id === 'rc1'); ok(count(r, /Auto-work started/) === 2 && r.autowork.attempts === 2 && r.output.trim(), 'only after you chose "Try again" it ran again, and reached Awaiting approval');
  await sleep(500); await app.close();
  app = await launch(UDC, { CAT_DEMO_DELAY_MS: '250' }); p = await open(app, errs); await sleep(9000);
  r = (await tasks(p)).find(t => t.id === 'rc1'); ok(r.status === 'awaiting_approval' && count(r, /Auto-work started/) === 2, 'a finished task is not run again after another restart');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  await app.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', String(e.stack || e.message).slice(0, 1800)); process.exit(1); });
