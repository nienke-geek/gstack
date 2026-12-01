// End-to-end test (needs Playwright, see test/e2e/README.md). Uses made-up demo data only.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const PAGE = 'file://' + path.join(ROOT, 'renderer', 'index.html');
const rmrf = p => fs.rmSync(p, { recursive: true, force: true });
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const STUB = () => {
  let tasks = null, wstate = null, last = '';
  window.__ws = () => wstate; window.__file = null; window.__copied = '';
  navigator.clipboard.writeText = async t => { window.__copied = t; };
  window.cats = {
    list: async () => [
      { id: 'a1', name: 'Mochi', role: 'Email follow-up writer', color: '#f4a259', prompt: '' },
      { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer', color: '#8ecae6', prompt: '' },
      { id: 'a3', name: 'Biscuit', role: 'Proposal helper', color: '#cdb4db', prompt: '' },
      { id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', color: '#b9fbc0', kind: 'monitor', prompt: '' }],
    save: async () => true, run: async () => ({ ok: true }), stop: async () => true,
    tasksList: async () => (tasks = tasks || makeDemoTasks(Date.now())),
    tasksSave: async l => { tasks = JSON.parse(JSON.stringify(l)); return true; },
    tasksReset: async () => (tasks = makeDemoTasks(Date.now())),
    whiskersLoad: async () => wstate, whiskersSave: async s => { wstate = JSON.parse(JSON.stringify(s)); return true; },
    importChoose: async () => { if (!window.__file) return { canceled: true }; last = window.__file.name; return { ...window.__file }; },
    importReimport: async () => (window.__file ? { ...window.__file } : { error: 'The last file is no longer there. Choose the export file again.' }),
    importLast: async () => last,
    onOutput() {}, onDone() {}, onTranscribe() {}, watchStatus: async () => ({ path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0, pending: [] }), watchSet: async () => ({ path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0, pending: [] }), watchChoose: async () => ({ canceled: true }), watchResolve: async () => true, onWatchFound() {}, autoworkLoad: async () => null, autoworkSave: async () => true, onWatchState() {}, transcribeCheck: async () => ({ ok: true, engine: "script", model: "demo" }),
  };
};
(async () => {
  const b = await chromium.launch(); const errs = [];
  const mk = async (clock) => {
    const p = await b.newPage({ viewport: { width: 1280, height: 900 } });
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.addInitScript(STUB);
    if (clock) await p.clock.install({ time: new Date().setHours(8, 0, 0, 0) });
    await p.goto(PAGE); await p.waitForSelector('#office');
    return p;
  };
  const p = await mk(false);
  const waTasks = () => p.evaluate(() => Board.getTasks().filter(t => t.source).map(t => ({ id: t.id, title: t.title, status: t.status, n: t.sourceMessages.length })));
  const stats = async () => Object.fromEntries(await p.$$eval('.preview .stat', els => els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])));
  const counts = () => p.$$eval('.col', cs => cs.map(c => +c.querySelector('.col-count').textContent));
  const preview = async label => { await p.click(`#importCard button:has-text("${label}")`); await p.waitForSelector('#preview'); };
  const doImport = async () => { await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 5000 }); await p.waitForTimeout(150); };

  // office panel
  await p.mouse.click(140 + 3 * 175, 200);
  ok(await p.isVisible('#wBlock') && /chat export/.test(await p.innerText('#wBlock')) && await p.isVisible('#wCheck'), 'office: Whiskers panel talks about chat export, has Import chat');

  // tab, safety
  await p.click('#tabWhiskers');
  const t0 = await p.innerText('#viewWhiskers');
  ok(/Demo mode/.test(t0) && /Not connected to WhatsApp/.test(t0) && /never replies/i.test(t0), 'states demo mode, not connected, read only');
  ok(!/Check now/.test(t0), 'old "Check now" is gone: imports are manual');
  ok(await p.isDisabled('#importCard button:has-text("Choose export file")'), 'real file chooser is disabled in demo mode');
  ok(/Group chats are refused/.test(t0) && /Your own messages are only used to see what is done/.test(t0), 'privacy rules stated, including how your own messages are used');
  ok(!/(^|\n)null(\n|$)/.test(await p.innerText('#viewWhiskers')), 'no stray "null" text when no preview is open');
  await p.screenshot({ path: S + '/i1-tab.png' });

  // preview
  await preview('Demo export 1');
  let st = await stats();
  ok(await p.evaluate(() => window.__ws() === null || Object.keys(window.__ws().processed || {}).length === 0), 'preview changed nothing: Whiskers memory is empty');
  ok((await waTasks()).length === 0, 'preview changed nothing: no tasks on the board');
  ok(st['new messages'] === 42 && st['new tasks'] === 18 && st['status updates'] === 6 && st['to review'] === 4 && st['already imported'] === 0 && st['skipped: her own / general talk'] === 2, 'preview numbers: ' + JSON.stringify(st));
  const pv = await p.innerText('#preview');
  ok(/Android export, 42 messages in the file/.test(pv) && /Nienke is:/.test(pv) && /You are Alex/.test(pv) && /1 attachment \(never read\)/.test(pv), 'preview shows format, who is who, attachments never read');
  ok((await p.$$eval('#preview .wl', els => els.length)) > 10 && /NL/.test(pv) && /EN/.test(pv), 'preview lists what would happen, with language tags and message times');
  ok(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d/.test(pv), 'original date and time of each message is shown');
  await p.screenshot({ path: S + '/i2-preview.png', fullPage: true });

  // import
  await doImport();
  ok((await waTasks()).length === 18, '18 tasks created on the board');
  const wa = await waTasks(); const byTitle = re => wa.find(t => re.test(t.title));
  ok(byTitle(/Send Sam the signed contract/).status === 'completed' && byTitle(/LinkedIn carousel/).status === 'in_progress' && byTitle(/Domeinnaam/).status === 'pending', 'statuses come from the chat: completed / in progress / pending');
  ok((await p.innerText('#tabBoard')).includes('(4)'), 'tab shows 4 items to review');
  ok(await p.evaluate(() => state.whiskers) === 'alert', 'Whiskers cat is alerting');

  // board
  await p.click('#tabBoard');
  ok(await p.isVisible('#reviews') && /Needs review \(4\)/.test(await p.innerText('#reviews')), 'Needs review shows 4');
  const card = await p.innerText('.card:has-text("Domeinnaam verlengen")');
  ok(/WhatsApp \u2013 Nienke \u00b7 \d+ \w+, \d\d:\d\d/.test(card), 'card shows source and the original message time: ' + card.split('\n').find(l => /WhatsApp/.test(l)));
  await p.click('.card:has-text("Send Sam the signed contract")');
  const dr = await p.innerText('#drawer');
  ok(/Can you also send Sam the signed contract\?/.test(dr) && /Conversation updates/.test(dr) && /You: .Sent it just now!. \u2192 Completed/.test(dr), 'task shows original message, its time, and the chat update that completed it');
  ok(/(Mon|Tue|Wed|Thu|Fri|Sat|Sun)|\d{1,2} \w{3}, \d\d:\d\d/.test(dr), 'drawer shows message date and time');
  await p.screenshot({ path: S + '/i3-drawer.png' });
  await p.keyboard.press('Escape');
  const statusCard = p.locator('.rev-card.status');
  ok(await statusCard.count() === 1 && /no longer needed/.test(await statusCard.innerText()), 'cancel message waits as a status question');
  await statusCard.locator('button:has-text("Mark completed")').click();
  ok((await waTasks()).find(t => /offerte van Acme/.test(t.title)).status === 'completed', 'confirming the question completes the task');
  ok(/Needs review \(3\)/.test(await p.innerText('#reviews')), 'down to 3 items');
  await p.screenshot({ path: S + '/i4-board.png', fullPage: true });

  // again
  await p.click('#tabWhiskers'); await p.click('#again'); await p.waitForSelector('#preview');
  st = await stats();
  ok(st['new messages'] === 0 && st['already imported'] === 42 && st['new tasks'] === 0, 'same file again: 0 new, 42 already imported');
  ok(await p.isDisabled('#doImport') && /Nothing would change/.test(await p.innerText('#preview')), 'import button disabled, says nothing would change');
  await p.click('#preview button:has-text("Cancel")');

  // updated export
  const before = (await waTasks()).length;
  await preview('Demo export 2');
  st = await stats();
  ok(st['already imported'] === 42 && st['new messages'] === 4 && st['new tasks'] === 1, 'updated iPhone export: 42 already imported, 4 new: ' + JSON.stringify(st));
  ok(/iPhone export, 46 messages/.test(await p.innerText('#preview')), 'format switch (Android to iPhone) detected');
  await doImport();
  ok((await waTasks()).length === before + 1, 'exactly one new task from the updated export');
  ok((await waTasks()).find(t => /Send the report to the board/.test(t.title)).status === 'completed', 'later chat message completed an older task');
  await p.click('#tabBoard');
  ok(await p.locator('.rev-card.status button:has-text("Reopen")').count() === 1, 'follow-up on a completed task asks to reopen');
  await p.click('#tabWhiskers'); await p.click('#again'); await p.waitForSelector('#preview');
  ok((await stats())['new messages'] === 0, 'after the update, importing it again adds nothing');
  await p.click('#preview button:has-text("Cancel")');

  // privacy refusals
  const snap = JSON.stringify(await p.evaluate(() => [Board.getTasks().length, Object.keys(window.__ws().processed).length]));
  await preview('Demo: a group chat');
  ok(/group chat/.test(await p.innerText('#preview')) && /Nothing was read, stored or imported/.test(await p.innerText('#preview')) && await p.locator('#doImport').count() === 0, 'group chat refused, no import button');
  await p.screenshot({ path: S + '/i5-group.png' });
  await p.click('#preview button:has-text("Close")');
  await preview('Demo: someone else');
  ok(/choose which person is Nienke/i.test(await p.innerText('#preview')) && await p.locator('#doImport').count() === 0, 'a chat not with Nienke asks who is who, no import yet');
  await p.selectOption('#pickNienke', 'Mum');
  ok(await p.locator('#doImport').count() === 1, 'after choosing, a preview is offered');
  await p.click('#preview button:has-text("Cancel")');
  ok(snap === JSON.stringify(await p.evaluate(() => [Board.getTasks().length, Object.keys(window.__ws().processed).length])), 'refused and cancelled previews changed nothing');


  // who is it for
  await p.click('#tabBoard');
  const john = p.locator('.card:has-text("Take the LinkedIn post")');
  ok(/For John/.test(await john.innerText()), 'a task for John says "For John" on the card');
  ok(!/For John/.test(await p.innerText('.card:has-text("Ask John to update the website photos")')), 'asking you to tell John something stays your task');
  await p.click('.chip:has-text("For John")');
  ok((await p.$$('.card')).length === 1, 'the "For John" filter shows only his tasks');
  await p.click('.chip:has-text("All cats")');
  await p.click('.card:has-text("Take the LinkedIn post")');
  const forSel = p.locator('#drawer div:has(> label:has-text("This task is for")) select');
  ok(await forSel.count() === 1, 'the task panel has a "This task is for" field');
  await forSel.selectOption('me');
  ok(/marked/.test(await p.innerText('#drawer .hist')), 'changing it is logged');
  ok(!/For John/.test(await p.innerText('.card:has-text("Take the LinkedIn post")')), 'after the change it is no longer labelled for John');
  await p.locator('#drawer div:has(> label:has-text("This task is for")) select').selectOption('other:John');
  await p.keyboard.press('Escape');
  ok(/For John/.test(await p.innerText('.card:has-text("Take the LinkedIn post")')), 'and back to John');
  await p.click('#tabWhiskers');
  const logText = await p.innerText('.wlog');
  ok(/Nienke's own to-do/.test(logText) && /General discussion/.test(logText), 'the log shows her own to-do and general discussion, separately from tasks');
  ok(await p.locator('.wl:has-text("pay the VAT myself") button:has-text("It is a task for me")').count() === 1, 'and offers a way to correct it');
  ok(/Task for John/.test(logText), 'the log labels the task for John');
  ok(/for co-workers/.test(await p.innerText('#summary')) && /For John/.test(await p.innerText('#summary')), 'daily summary keeps John\'s task apart');
  ok(/Co-workers/.test(await p.innerText('#viewWhiskers')) && await p.locator('.chip.cw:has-text("John")').count() === 1, 'John is listed as a co-worker');
  await p.fill('#cwInput', 'Sam'); await p.click('#cwAdd');
  ok(await p.locator('.chip.cw:has-text("Sam")').count() === 1, 'a co-worker can be added');
  await p.click('.chip.cw:has-text("Sam") button');
  ok(await p.locator('.chip.cw:has-text("Sam")').count() === 0, 'and removed');
  await p.screenshot({ path: S + '/i8-who.png', fullPage: true });

  // corrections
  const entry = (txt) => p.locator('.wl', { hasText: txt });
  await entry('Remind me to call the accountant').locator('button:has-text("Not a task")').click();
  await p.waitForSelector('dialog.teach');
  await p.fill('dialog.teach input:not([type=radio])', 'accountant');
  await p.click('dialog.teach button:has-text("Teach Whiskers")');
  await p.waitForTimeout(200);
  ok(!(await waTasks()).some(t => /accountant/.test(t.title)), 'not-a-task correction removes the task');
  ok(/Ignore when a message contains "accountant"/.test(await p.innerText('#learned')) && /Not a task \(similar\)/.test(await p.innerText('#learned')), 'the lesson is listed');
  await entry('Remind me to call the accountant').locator('button:has-text("Undo, it was a task")').click();
  ok((await waTasks()).some(t => /accountant/.test(t.title)) && !/accountant/.test(await p.innerText('#learned')), 'undo restores the task and forgets the lesson');
  await entry('Haha ok').locator('button:has-text("It is a task")').click();
  await p.waitForSelector('dialog.teach'); await p.click('dialog.teach button:has-text("Teach Whiskers")'); await p.waitForTimeout(200);
  ok((await waTasks()).some(t => /Haha ok/.test(t.title)), 'a chat message can be turned into a task, and is remembered');
  const dup = entry('Another one: could you send me the travel expenses overview');
  await dup.locator('button:has-text("Not a duplicate")').click();
  ok((await waTasks()).filter(t => /travel expense/i.test(t.title)).length === 2, 'not-a-duplicate splits it into its own task');
  await entry('Sent it just now').locator('button:has-text("Undo status")').click();
  ok((await waTasks()).find(t => /Send Sam the signed contract/.test(t.title)).status === 'pending', 'a status Whiskers set can be undone');
  await p.screenshot({ path: S + '/i6-learned.png', fullPage: true });

  // try a message
  const stateBefore = JSON.stringify(await p.evaluate(() => [Board.getTasks().length, window.__ws().log.length]));
  await p.fill('#tryInput', 'Kun je de kaartjes boeken voor vrijdag? Het is dringend'); await p.click('#tryBtn');
  const tr = await p.innerText('#tryOut');
  ok(/Task: Kaartjes boeken/.test(tr) && /Dutch/.test(tr) && /High priority/.test(tr) && /due \d{4}-\d\d-\d\d/.test(tr), 'try a message: Dutch request is read correctly: ' + tr.replace(/\n/g, ' | '));
  await p.fill('#tryInput', 'Haha that was fun, see you tomorrow!'); await p.click('#tryBtn');
  ok(/Ordinary chat/.test(await p.innerText('#tryOut')), 'try a message: chat is ignored');
  await p.fill('#tryInput', 'Can you look at it?'); await p.click('#tryBtn');
  ok(/Needs review/.test(await p.innerText('#tryOut')), 'try a message: unclear goes to review');
  ok(stateBefore === JSON.stringify(await p.evaluate(() => [Board.getTasks().length, window.__ws().log.length])), 'trying messages changes nothing');

  // summary
  const sm = await p.innerText('#summary');
  ok(/open/.test(sm) && /overdue/.test(sm) && /due today/.test(sm) && /Domeinnaam verlengen/.test(sm), 'daily summary lists the open tasks');
  await p.click('#summary button:has-text("Copy as text")');
  ok(/^Tasks from Nienke,/.test(await p.evaluate(() => window.__copied)) && /OVERDUE|DUE|NO DEADLINE|LATER/.test(await p.evaluate(() => window.__copied)), 'summary can be copied as plain text');
  await p.click('#summary .sum-item >> nth=0'); ok(await p.isVisible('#drawer'), 'a summary item opens its task');
  await p.keyboard.press('Escape'); await p.click('#tabWhiskers');
  await p.screenshot({ path: S + '/i7-summary.png', fullPage: true });

  // bell has summary alert kind etc
  await p.click('#bell'); ok((await p.$$('.bell-item')).length >= 5, 'alerts panel lists alerts'); await p.click('#bell');

  // real mode with a real file (stubbed picker)
  await p.click('#importCard button:has-text("Switch to my real export")'); await p.click('#importCard button:has-text("Click again")');
  await p.waitForTimeout(300);
  ok((await waTasks()).length === 0 && /Real export/.test(await p.innerText('.w-hero')), 'switching to real mode clears the demo tasks and says "Real export"');
  ok((await p.innerText('#viewWhiskers')).includes('Everything stays on this computer'), 'real mode says everything stays on this computer');
  await p.evaluate(() => { window.__file = { name: 'WhatsApp Chat with Nienke Budde.txt', text: '27/11/2026, 09:14 - Nienke Budde: Please send me the <img src=x onerror="window.__xss=1"> report by Friday\n27/11/2026, 09:20 - Alex: Done, sent!\n27/11/2026, 10:00 - Nienke Budde: ok thanks' }; });
  await p.click('#chooseFile'); await p.waitForSelector('#preview');
  ok(!(await p.evaluate(() => window.__xss)), 'message text cannot inject markup');
  st = await stats(); ok(st['new tasks'] === 1 && st['status updates'] === 1, 'real file preview: ' + JSON.stringify(st));
  await doImport();
  ok((await waTasks()).length === 1 && (await waTasks())[0].status === 'completed', 'real file imported');
  ok(await p.isEnabled('#importCard button:has-text("again")'), 'import the same file again is offered');
  await p.click('#importCard button:has-text("again")'); await p.waitForSelector('#preview');
  ok((await stats())['new messages'] === 0, 'importing the same real file again adds nothing');
  await p.click('#preview button:has-text("Cancel")');


  // import window: a long export defaults to the last 30 days
  await p.evaluate(() => {
    const lines = []; const d = n => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getMonth() + 1).padStart(2, '0')}/${String(x.getDate()).padStart(2, '0')}/${String(x.getFullYear()).slice(2)}`; };
    for (let n = 119; n >= 0; n--) for (let k = 1; k <= 3; k++) { lines.push(`${d(n)}, ${8 + k}:14:00 AM - Nienke Budde: Could you check item ${n}x${k}?`); lines.push(`${d(n)}, ${8 + k}:20:00 AM - You: ok`); }
    window.__file = { name: 'WhatsApp Chat with Nienke Budde.txt', text: lines.join('\n') };
  });
  await p.click('#chooseFile'); await p.waitForSelector('#preview');
  ok(await p.inputValue('#windowSel') === '30' && /older messages? ignored/.test(await p.innerText('#preview')), 'a long export defaults to the last 30 days and says how many older messages are ignored');
  const st30 = await stats();
  await p.selectOption('#windowSel', '0');
  const stAll = await stats();
  ok(st30['new messages'] < stAll['new messages'] && stAll['new messages'] === 720, 'choosing "everything" brings all 720 messages back: ' + st30['new messages'] + ' vs ' + stAll['new messages']);
  await p.selectOption('#windowSel', '30');
  const before30 = (await waTasks()).length;
  await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 5000 }); await p.waitForTimeout(150);
  ok((await waTasks()).length - before30 === st30['new tasks'] && st30['new tasks'] < stAll['new tasks'] && st30['new tasks'] > 50, 'only the recent messages became tasks: ' + st30['new tasks'] + ' of ' + stAll['new tasks']);
  ok(!(await p.evaluate(() => JSON.stringify(window.__ws()))).includes('item 100x1'), 'old messages outside the window were never stored');


  // daily summary on a new day (fake clock)
  const q = await mk(true);
  await q.click('#tabWhiskers'); await q.click('#importCard button:has-text("Demo export 1")'); await q.waitForSelector('#preview');
  await q.click('#doImport'); await q.clock.runFor(1500); await q.waitForTimeout(200);
  const s1 = await q.evaluate(() => Object.keys(window.__ws().summaries).length);
  ok(s1 === 1 && await q.evaluate(() => window.__ws().notifications.filter(n => n.kind === 'summary').length) === 1, 'first import: one daily summary alert');

  // ---- older tasks: flag, keep waiting, archive, restore, confirm completion ----
  const qTasks = () => q.evaluate(() => Board.getTasks().filter(t => t.source).map(t => ({ id: t.id, title: t.title, status: t.status, fu: !!t.needsFollowUp, arch: !!t.archived, rem: !!t.reminder })));
  const statusMap = a => JSON.stringify(a.map(t => [t.id, t.status]).sort());
  const fuBefore = await qTasks();
  ok(fuBefore.every(t => !t.fu), 'with the 14 day default, fresh demo tasks are not flagged');
  await q.selectOption('#fuSel', '3');
  await q.waitForTimeout(200);
  let after = await qTasks();
  const nFlag = after.filter(t => t.fu).length;
  ok(nFlag > 0 && nFlag < after.length, `a 3 day threshold flags only the older tasks: ${nFlag} of ${after.length}`);
  ok(statusMap(fuBefore) === statusMap(after) && after.every(t => !t.arch), 'flagging changed no status and archived nothing');
  ok(/flagged as Needs follow-up/.test(await q.innerText('#toast')) && /Nothing was completed/.test(await q.innerText('#toast')), 'the toast says nothing was completed');
  ok(/need follow-up/.test(await q.innerText('#summary')), 'the daily summary counts them');
  await q.click('#tabBoard');
  ok(/Reminder/.test(await q.innerText('.card:has-text("signed form")')), 'a "don\'t forget" request carries a light Reminder tag');
  ok(await q.evaluate(() => Board.getTasks().find(t => /signed form/.test(t.title)).priority) === 'Normal', 'and its priority is untouched');
  ok(await q.locator(`.chip.fu:has-text("Needs follow-up (${nFlag})")`).count() === 1, 'board chip shows the count');
  await q.click('.chip.fu');
  ok((await q.$$('.card')).length === nFlag && /Needs follow-up · \d+ days/.test(await q.innerText('.card')), 'the filter shows only flagged tasks, each with its age');
  ok(await q.isVisible('#bulk') && /Nothing has been completed or archived/.test(await q.innerText('#bulk')), 'a bulk bar explains that nothing was completed or archived');
  await q.screenshot({ path: S + '/i9-followup.png', fullPage: true });

  // keep waiting
  await q.locator('.card').first().click();
  ok(await q.locator('#drawer .fubox button').count() === 3 && /Nothing was changed/.test(await q.innerText('#drawer .fubox')), 'the task panel offers: still waiting, mark completed, archive');
  const firstTitle = await q.innerText('#drawer .title-in').catch(async () => q.inputValue('#drawer .title-in'));
  await q.click('#drawer .fubox button:has-text("Still waiting")');
  after = await qTasks();
  ok(after.filter(t => t.fu).length === nFlag - 1 && statusMap(fuBefore) === statusMap(after), 'keep waiting clears that flag only, status unchanged');
  await q.keyboard.press('Escape');

  // archive one: not completed
  await q.locator('.card').first().click();
  const archId = await q.evaluate(() => document.querySelector('.card.open').dataset.id);
  await q.click('#drawer .fubox button:has-text("Archive")');
  after = await qTasks();
  const archived = after.find(t => t.id === archId);
  ok(archived.arch && archived.status === fuBefore.find(t => t.id === archId).status && archived.status !== 'completed', 'archive hides the task but does not complete it');
  ok(!(await q.$$eval('.card', els => els.map(e => e.dataset.id))).includes(archId), 'it leaves the board');
  await q.keyboard.press('Escape');
  await q.click('.chip.ar');
  ok((await q.$$('.card')).length === 1 && /Archived/.test(await q.innerText('.card .fubadge')), 'the Archived filter shows it');
  await q.locator('.card').first().click();
  await q.click('#drawer .fubox button:has-text("Restore")');
  after = await qTasks();
  ok(!after.find(t => t.id === archId).arch, 'restore brings it back');
  await q.keyboard.press('Escape');

  // mark completed only on an explicit click
  await q.click('.chip.fu');
  const nowFlagged = (await qTasks()).filter(t => t.fu);
  await q.locator('.card').first().click();
  const doneId = await q.evaluate(() => document.querySelector('.card.open').dataset.id);
  ok((await qTasks()).find(t => t.id === doneId).status !== 'completed', 'before the click it is not completed');
  await q.click('#drawer .fubox button:has-text("Mark completed")');
  ok((await qTasks()).find(t => t.id === doneId).status === 'completed', 'the explicit click completes it');
  await q.keyboard.press('Escape');

  // bulk archive is two-step and still not completion
  await q.click('.chip.fu');
  const left = (await qTasks()).filter(t => t.fu);
  const statusesBefore = statusMap(await qTasks());
  if (left.length) {
    await q.click('#bulk button:has-text("Archive all")');
    ok(await q.locator('#bulk button:has-text("Click again")').count() === 1 && (await qTasks()).every(t => !t.arch || t.id === archId && false), 'the first click only asks for confirmation');
    await q.click('#bulk button:has-text("Click again")');
    after = await qTasks();
    ok(left.every(l => after.find(t => t.id === l.id).arch) && statusMap(after) === statusesBefore, `bulk archive moved ${left.length} tasks to Archived without completing any`);
  } else ok(true, 'no flagged tasks left for the bulk step (all were handled above)');

  // Off removes every flag
  await q.click('#tabWhiskers');
  await q.selectOption('#fuSel', '0'); await q.waitForTimeout(150);
  ok((await qTasks()).every(t => !t.fu), 'choosing Never clears every flag');
  ok(await q.evaluate(() => window.__ws().settings.followUp.enabled === false), 'and the setting is saved');
  await q.selectOption('#fuSel', '14');

  await q.clock.fastForward(10 * 3600e3); await q.clock.runFor(61000);
  ok(await q.evaluate(() => window.__ws().notifications.filter(n => n.kind === 'summary').length) === 1, 'same day: no second alert');
  await q.clock.fastForward(26 * 3600e3); await q.clock.runFor(61000); await q.waitForTimeout(200);
  ok(await q.evaluate(() => window.__ws().notifications.filter(n => n.kind === 'summary').length) === 2 && /Daily summary ready/.test(await q.innerText('#toast')), 'next day: a new daily summary alert');
  ok(/Earlier:/.test(await q.innerText('#summary')), 'summary keeps a short history');

  await q.click('#importCard button:has-text("Switch to my real export")'); await q.click('#importCard button:has-text("Click again")'); await q.waitForTimeout(300);
  // a long export whose recent weeks are quiet widens the window by itself
  await q.evaluate(() => { const lines = []; const d = n => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getMonth() + 1).padStart(2, '0')}/${String(x.getDate()).padStart(2, '0')}/${String(x.getFullYear()).slice(2)}`; }; for (let n = 150; n >= 0; n -= 1) { const per = n > 60 ? 3 : 0; for (let k = 1; k <= per; k++) lines.push(`${d(n)}, ${8 + k}:14:00 AM - Nienke Budde: Please look at report ${n}y${k}`); } lines.push(`${d(0)}, 9:00:00 AM - Nienke Budde: ok`); window.__file = { name: 'WhatsApp Chat with Nienke Budde.txt', text: lines.join('\n') }; });
  await q.click('#chooseFile'); await q.waitForSelector('#preview');
  ok(await q.inputValue('#windowSel') !== '30', 'a quiet last month widens the default window (it keeps at least 100 messages in view): ' + await q.inputValue('#windowSel'));
  await q.click('#preview button:has-text("Cancel")');
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
})().catch(e => { console.log('CRASH', e.message.slice(0, 1200)); process.exit(1); });
