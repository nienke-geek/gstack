// Milestone 1 end to end, in the real Electron app, with made-up demo data and the demo cat engine:
// Whiskers intake (chat export you choose) -> Michael reviews and proposes -> you confirm -> the cat prepares a draft on the board
// -> you review the complete draft -> two separate approvals -> editing cancels the approval -> everything survives a restart.
// Nothing is ever sent: external execution does not exist in this version.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { _electron: electron } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const UD = S + '/ud-ms', FILES = S + '/ms-files';
rmrf(UD); rmrf(FILES); fs.mkdirSync(UD, { recursive: true }); fs.mkdirSync(FILES, { recursive: true });

// A made-up chat export. Dates are relative to today so the test never goes stale.
const day = n => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
const line = (n, hm, text) => `${day(n)}, ${hm} - Nienke Budde: ${text}`;
const CHAT = [
  line(3, '09:00', 'Could you send a follow-up email to Sunrise Travel about the quote?'),
  line(3, '09:10', 'Please draft a LinkedIn post about the webinar by Friday'),
  line(3, '09:20', 'Can you write a tender proposal for Acme Corp?'),
  line(3, '09:30', 'Please fix the printer in the office'),
  line(3, '09:40', "Let's discuss the budget next week"),
].join('\n');
const chatFile = path.join(FILES, 'WhatsApp Chat with Nienke Budde.txt');
fs.writeFileSync(chatFile, CHAT);
const priorFile = JSON.stringify({ priorMarker: true });

const launch = () => electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${UD}`],
  env: { ...process.env, NODE_OPTIONS: '', CAT_DEMO: '1' } });
const tasks = p => p.evaluate(() => JSON.parse(JSON.stringify(Board.getTasks())));
const by = (ts, re) => ts.find(t => re.test(t.title));
const status = p => p.textContent('#drawer .pill');

(async () => {
  // an office from before this milestone: three cats and Whiskers, with some existing work saved
  fs.writeFileSync(UD + '/agents.json', JSON.stringify([
    { id: 'a1', name: 'Mochi', role: 'Email follow-up writer', color: '#f4a259', prompt: 'x' },
    { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer', color: '#8ecae6', prompt: 'x' },
    { id: 'a3', name: 'Biscuit', role: 'Proposal and tender helper', color: '#cdb4db', prompt: 'x' },
    { id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', color: '#b9fbc0', kind: 'monitor', prompt: 'x' }]));
  const existing = [{ id: 'old1', title: 'My old task from before', category: 'Admin', description: 'keep me', notes: 'my note', assignee: 'a3', status: 'pending', priority: 'High', due: '2026-12-24', external: false, output: '', proposedAction: '', feedback: '', history: [{ t: 1, text: 'Task created' }] }];
  fs.writeFileSync(UD + '/tasks.json', JSON.stringify(existing));

  let app = await electron.launch({ executablePath: require(path.join(ROOT, 'node_modules', 'electron')), args: [ROOT, '--no-sandbox', `--user-data-dir=${UD}`], env: { ...process.env, NODE_OPTIONS: '', CAT_DEMO: '1' } });
  let p = await app.firstWindow(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office'); await sleep(300);
  const agents = await p.evaluate(() => window.cats.list());
  ok(agents.map(a => a.name).join() === 'Mochi,Pixel,Biscuit,Whiskers,Echo,Michael', 'Michael joins the existing cats: ' + agents.map(a => a.name));
  const mi = agents.find(a => a.id === 'michael'); ok(mi && mi.role === 'Office Manager' && mi.kind === 'manager', 'Michael is the Office Manager');
  ok((await tasks(p)).some(t => t.id === 'old1' && t.notes === 'my note'), 'the existing task is still there');

  // ---------- Mochi starts disconnected ----------
  const b = await p.locator('#office').boundingBox();
  const clickCat = i => p.mouse.click(b.x + (140 + (i % 4) * 175) * b.width / 800, b.y + (160 + Math.floor(i / 4) * 200) * b.height / 560);
  await clickCat(0); await sleep(200);
  ok(/Email: not connected/.test(await p.innerText('#dConn')) && /cannot read any mailbox/.test(await p.innerText('#dConn')), 'Mochi: email is not connected, and she cannot read any mailbox');
  ok(await p.locator('#panel button:has-text("Connect")').count() === 0 && await p.locator('#panel button:has-text("Sign in")').count() === 0, 'there is no connect or sign-in button yet');
  await p.screenshot({ path: S + '/ms-mochi.png' });
  await clickCat(5); await sleep(200);
  ok(/Office Manager/.test(await p.innerText('#dRole')) && await p.isVisible('#mGo') && await p.isHidden('#taskControls'), 'Michael in the office has a Review pending work action and no free-text run box');
  await p.screenshot({ path: S + '/ms-office.png' });

  // ---------- 1. Collect: Whiskers imports the chat export you choose ----------
  await p.click('#tabWhiskers');
  await p.click('#importCard button:has-text("Switch to my real export")'); await p.click('#importCard button:has-text("Click again")'); await sleep(400);
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }); }, chatFile);
  await p.click('#chooseFile'); await p.waitForSelector('#preview');
  await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 8000 }); await sleep(300);
  let ts = await tasks(p); const wa = ts.filter(t => t.source);
  ok(wa.length >= 4 && wa.every(t => t.assignee === '' && t.status === 'pending'), `Whiskers created ${wa.length} unassigned pending tasks from the chat: ` + wa.map(t => t.title).join(' | '));
  ok(!wa.some(t => /budget/i.test(t.title)), 'the unclear message did not become a task');
  const openReviews = await p.evaluate(() => Whiskers.openReviews().filter(r => r.kind === 'task').map(r => r.messages[0].text));
  ok(openReviews.some(x => /budget/.test(x)), 'it waits in Needs review instead');
  ok(ts.find(t => t.id === 'old1').notes === 'my note', 'the existing task is untouched by the import');

  // ---------- 2. Assign: Michael reviews and proposes ----------
  await p.click('#tabMichael'); await p.waitForSelector('#mReview');
  await p.click('#mReview'); await p.waitForSelector('#mSummary');
  const sum = await p.innerText('#mSummary');
  ok(/open tasks/.test(sum) && /overdue|due/i.test(sum) && /Needs follow-up/.test(sum) && /Needs review/.test(sum), 'the summary covers open tasks, deadlines, follow-ups and what waits in Needs review');
  ok(/1 item from Whiskers/.test(sum), 'it counts the unclear message still in Needs review');
  const rowOf = re => p.locator('.mrow', { hasText: re });
  const mochiRow = rowOf(/follow-up email to Sunrise/i);
  ok(/Michael suggests Mochi/.test(await mochiRow.innerText()) && /"email"|"follow-up"|"follow up"/.test(await mochiRow.innerText()), 'the email follow-up is proposed to Mochi, with the reason shown');
  const liRow = rowOf(/LinkedIn post/i); ok(/Michael suggests Pixel/.test(await liRow.innerText()), 'the LinkedIn post is proposed to Pixel');
  const tenderRow = rowOf(/tender proposal/i); ok(/Michael suggests Biscuit/.test(await tenderRow.innerText()), 'the tender proposal is proposed to Biscuit');
  const printerRow = rowOf(/fix the printer/i); ok(/no suggestion/.test(await printerRow.innerText()) && /No specialist/.test(await printerRow.innerText()), 'no clear fit: Michael says so instead of guessing');
  ts = await tasks(p);
  ok(ts.filter(t => t.source).every(t => t.assignee === ''), 'proposing assigned nothing');
  ok(by(ts, /follow-up email/i).history.some(h => /Michael suggests Mochi/.test(h.text) && /Waiting for your confirmation/.test(h.text)), 'the proposal is in the task activity');
  await p.screenshot({ path: S + '/ms-michael.png', fullPage: true });

  // confirm one, change one, keep one
  await mochiRow.locator('.mconfirm').click(); await sleep(200);
  ok(/You confirmed Mochi/.test(await rowOf(/follow-up email to Sunrise/i).innerText()), 'confirming records your decision');
  await liRow.locator('.mselect').selectOption('a3'); await sleep(100);
  ok(/Assign Biscuit instead/.test(await liRow.locator('.mconfirm').innerText()), 'changing the choice relabels the button');
  await liRow.locator('.mconfirm').click(); await sleep(200);
  await printerRow.locator('.mconfirm').click(); await sleep(200);
  await tenderRow.locator('.mconfirm').click(); await sleep(200);
  ts = await tasks(p);
  ok(by(ts, /follow-up email/i).assignee === 'a1' && by(ts, /LinkedIn/i).assignee === 'a3' && by(ts, /printer/i).assignee === '' && by(ts, /tender/i).assignee === 'a3', 'assignments: confirmed Mochi, changed to Biscuit, kept unassigned, confirmed Biscuit');
  ok(by(ts, /LinkedIn/i).history.some(h => /chose Biscuit instead of Michael's suggestion \(Pixel\)/.test(h.text)), 'the change is in the activity history, with the original suggestion');
  ok(/chose Biscuit|instead/.test(await rowOf(/LinkedIn post/i).innerText()), 'the row shows what you chose');

  // ---------- 3. Prepare: the assigned cat puts a draft on the board ----------
  await p.click('#tabBoard'); await p.click('.card:has-text("follow-up email")');
  ok(/Mochi/.test(await p.innerText('#drawer')) && /WhatsApp/.test(await p.innerText('#drawer')) && (await status(p)) === 'Pending', 'the task shows its source, assignee and status');
  await p.click('#drawer button:has-text("Start work")');
  await p.waitForSelector('.review', { timeout: 10000 });
  let t = by(await tasks(p), /follow-up email/i);
  ok(t.status === 'awaiting_approval' && t.recipient === 'Sunrise Travel' && t.destination === 'Email' && t.proposedAction, `the draft is ready: recipient "${t.recipient}", destination "${t.destination}", action "${t.proposedAction}"`);
  ok(!/RECIPIENT:|DESTINATION:|PROPOSED ACTION:/.test(t.output) && /Mochi is on it/.test(t.output), 'the draft text itself is clean');

  // ---------- 4. Review and approve ----------
  const review = await p.innerText('.review');
  ok(/Source: WhatsApp/.test(review) && /Assigned to: Mochi/.test(review) && /Deadline:/.test(review) && /Status: Awaiting approval/.test(review), 'the review shows source, assignee, deadline and status');
  ok(/Complete draft/i.test(review) && review.includes(t.output.split('\n')[0]) && await p.locator('[data-pkg="recipient"]').inputValue() === 'Sunrise Travel' && await p.locator('[data-pkg="destination"]').inputValue() === 'Email', 'the complete draft, recipient and destination are shown');
  ok(/If approved: /.test(review) && /disabled in this milestone/.test(review), 'the proposed external action is shown, with a note that sending is disabled');
  ok((await p.textContent('#drawer .hist')).includes('Michael suggests Mochi') && (await p.textContent('#drawer .hist')).includes('You confirmed Michael'), 'the activity history tells the whole story so far');
  await p.screenshot({ path: S + '/ms-review.png' });

  // sending cannot be approved first
  ok(await p.locator('.review button:has-text("Step 2")').count() === 0, 'there is no "approve sending" button before the draft is approved');
  await p.click('.review button:has-text("Step 1: Approve draft")'); await sleep(200);
  t = by(await tasks(p), /follow-up email/i);
  ok(t.status === 'awaiting_approval' && t.approval.state === 'draft_approved', 'step 1 approves the draft only: it is still waiting');
  ok(/Draft approved/.test(await p.innerText('.apstat')) && /Step 2: Approve sending to Sunrise Travel/.test(await p.innerText('.review')), 'step 2 is a separate button that names the recipient');

  // editing the draft invalidates the approval
  await p.click('#drawer button:has-text("Edit draft")');
  const edited = t.output + '\n\nP.S. Could you also confirm the date?';
  await p.fill('#draftEdit', edited); await p.click('#drawer button:has-text("Save changes")'); await sleep(250);
  t = by(await tasks(p), /follow-up email/i);
  ok(t.output === edited && t.approval.state === 'invalidated' && t.status === 'awaiting_approval', 'editing the draft cancelled the approval');
  ok(/Approval cancelled/.test(await p.innerText('.apstat')) && /draft changed/.test(await p.innerText('.apstat')), 'the review says the approval was cancelled and why');
  ok(await p.locator('.review button:has-text("Step 2")').count() === 0 && await p.locator('.review button:has-text("Step 1")').count() === 1, 'you must approve the complete revised version again, from step 1');
  ok(await p.locator('#out').innerText().then(x => x.includes('P.S. Could you also confirm')), 'the complete revised draft is shown');
  ok(t.history.some(h => /Approval cancelled because the draft changed/.test(h.text) && /Nothing was sent/.test(h.text)), 'the cancellation is in the activity history');
  await p.screenshot({ path: S + '/ms-cancelled.png' });

  // approve again; then change the recipient: that cancels the approval too
  await p.click('.review button:has-text("Step 1: Approve draft")'); await sleep(150);
  const rcp = p.locator('[data-pkg="recipient"]'); await rcp.fill('Sunrise Travel Sales'); await rcp.blur(); await sleep(250);
  t = by(await tasks(p), /follow-up email/i);
  ok(t.approval.state === 'invalidated' && t.approval.invalidatedFields.join() === 'recipient', 'changing the recipient cancelled the approval');
  await p.click('.review button:has-text("Step 1: Approve draft")'); await sleep(150);

  // step 2 is its own click; nothing is sent
  await p.click('.review button:has-text("Step 2: Approve sending to Sunrise Travel Sales")'); await sleep(250);
  t = by(await tasks(p), /follow-up email/i);
  ok(t.status === 'completed' && t.approval.state === 'send_approved' && t.approval.sendApprovedAt, 'step 2 records the approval and completes the task on the board');
  ok(/Sending approved and recorded/.test(await p.innerText('#drawer')) && /Not sent/.test(await p.innerText('#drawer')), 'the board says it was not sent');
  ok(t.history.some(h => /approved sending to Sunrise Travel Sales/.test(h.text) && /nothing was sent/.test(h.text)), 'activity: approval recorded, nothing was sent');
  ok(await p.locator('.card:has-text("Send approved")').count() === 1, 'the card shows a "Send approved, not sent" tag');
  const apis = await p.evaluate(() => Object.keys(window.cats));
  ok(!apis.some(k => /send|mail|email|post|publish|execute/i.test(k)), 'the app has no way to send anything: ' + apis.join(','));
  await p.screenshot({ path: S + '/ms-approved.png' });

  // an approved task whose recipient changes later goes back to review
  const rcp2 = p.locator('[data-pkg="recipient"]'); await rcp2.fill('Someone Else'); await rcp2.blur(); await sleep(250);
  t = by(await tasks(p), /follow-up email/i);
  ok(t.status === 'awaiting_approval' && t.approval.state === 'invalidated', 'changing the recipient of an approved task takes it back to review');
  await p.click('.review button:has-text("Step 1: Approve draft")'); await sleep(150);
  await p.click('.review button:has-text("Step 2: Approve sending to Someone Else")'); await sleep(250);
  ok(by(await tasks(p), /follow-up email/i).status === 'completed', 'approving the complete revised version again works');

  // a second task through the same flow, Biscuit, with a draft but no destination: step 2 refuses
  await p.click('.card:has-text("tender proposal")'); await p.click('#drawer button:has-text("Start work")'); await p.waitForSelector('.review', { timeout: 10000 });
  await p.locator('[data-pkg="recipient"]').fill(''); await p.locator('[data-pkg="recipient"]').blur(); await sleep(150);
  await p.locator('[data-pkg="destination"]').fill(''); await p.locator('[data-pkg="destination"]').blur(); await sleep(150);
  await p.click('.review button:has-text("Step 1: Approve draft")'); await sleep(150);
  await p.click('.review button:has-text("Step 2")'); await sleep(150);
  ok(/recipient or destination/.test(await p.textContent('#toast')) && (await status(p)) === 'Awaiting approval', 'sending cannot be approved without a recipient or destination');

  // ---------- restart: everything survives ----------
  const before = await tasks(p);
  await sleep(400); await app.close();
  app = await launch(); p = await app.firstWindow(); p.on('pageerror', e => errs.push(e.message));
  await p.waitForSelector('#office'); await sleep(500);
  const after = await tasks(p);
  ok(after.length === before.length, `after a restart all ${after.length} tasks are still there`);
  ok(after.find(t => t.id === 'old1').notes === 'my note' && after.find(t => t.id === 'old1').priority === 'High', 'the task from before this milestone is intact');
  const t2 = by(after, /follow-up email/i);
  ok(t2.status === 'completed' && t2.approval.state === 'send_approved' && t2.recipient === 'Someone Else' && t2.approval.snapshot.recipient === 'Someone Else' && t2.history.length === by(before, /follow-up email/i).history.length, 'the approval record, recipient and activity history survived');
  const t3 = by(after, /tender/i);
  ok(t3.approval.state === 'draft_approved' && t3.status === 'awaiting_approval' && t3.suggestion.state === 'confirmed', 'the half-approved task and the confirmed suggestion survived');
  ok((await p.evaluate(() => window.cats.list())).map(a => a.name).join() === 'Mochi,Pixel,Biscuit,Whiskers,Echo,Michael', 'the cats are all still there, none added twice');
  ok(await p.evaluate(() => Whiskers.openReviews().filter(r => /budget/.test(r.messages[0].text)).length) === 1, 'the unclear message is still in Needs review');
  // edit after the restart still cancels the approval
  await p.click('#tabBoard'); await p.click('.card:has-text("tender proposal")');
  await p.click('#drawer button:has-text("Edit draft")'); await p.fill('#draftEdit', 'A completely new draft.'); await p.click('#drawer button:has-text("Save changes")'); await sleep(250);
  ok(by(await tasks(p), /tender/i).approval.state === 'invalidated', 'after a restart, editing a draft still cancels its approval');
  // importing the same chat again changes nothing
  await p.click('#tabWhiskers'); await p.click('#importCard button:has-text("again")'); await p.waitForSelector('#preview');
  const st = Object.fromEntries(await p.$$eval('.preview .stat', els => els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])));
  ok(st['new messages'] === 0 && st['new tasks'] === 0, 're-importing the same export adds nothing: ' + JSON.stringify(st));
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  await app.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', String(e.stack || e.message).slice(0, 1500)); process.exit(1); });
