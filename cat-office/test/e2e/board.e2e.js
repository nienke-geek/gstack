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
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.addInitScript(() => {
    let store = null, outCb, doneCb;
    window.__saves = 0; window.__runPrompts = [];
    window.cats = {
      list: async () => [{id:'a1',name:'Mochi',role:'Email follow-up writer',color:'#f4a259',prompt:''},{id:'a2',name:'Pixel',role:'LinkedIn post writer',color:'#8ecae6',prompt:''},{id:'a3',name:'Biscuit',role:'Proposal helper',color:'#cdb4db',prompt:''}],
      whiskersLoad: async () => null, whiskersSave: async () => true, importLast: async () => '', save: async () => true, stop: async (id) => { window.__stopped = id; setTimeout(() => doneCb({ id, code: null }), 50); },
      tasksList: async () => (store = store || makeDemoTasks(Date.now())),
      tasksSave: async l => { window.__saves++; window.__lastSaved = JSON.parse(JSON.stringify(l)); return true; },
      tasksReset: async () => (store = makeDemoTasks(Date.now())),
      run: async (agent, prompt) => { window.__runPrompts.push(prompt); const id = agent.id;
        if (window.__hold) return { ok: true };
        setTimeout(() => outCb({ id, text: 'Draft text here\n' }), 100);
        setTimeout(() => outCb({ id, text: 'PROPOSED ACTION: Send it to the client\n' }), 200);
        setTimeout(() => doneCb({ id, code: 0 }), 300); return { ok: true }; },
      onOutput: cb => outCb = cb, onDone: cb => doneCb = cb, onTranscribe() {}, watchStatus: async () => ({ path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0, pending: [] }), watchSet: async () => ({ path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0, pending: [] }), watchChoose: async () => ({ canceled: true }), watchResolve: async () => true, onWatchFound() {}, autoworkLoad: async () => null, autoworkSave: async () => true, onWatchState() {}, transcribeCheck: async () => ({ ok: true, engine: "script", model: "demo" }) };
  });
  await p.goto(PAGE);
  await p.click('#tabBoard');
  const counts = async () => p.$$eval('.col', cs => cs.map(c => +c.querySelector('.col-count').textContent));
  ok(JSON.stringify(await counts()) === '[4,1,2,2]', 'columns show demo counts 4/1/2/2: ' + JSON.stringify(await counts()));
  await p.screenshot({ path: S + '/board1.png' });

  // open awaiting-approval task
  await p.click('.card:has-text("invoice #1042")');
  ok(await p.isVisible('.review'), 'review box visible on awaiting task');
  ok((await p.textContent('.review .action')).includes('accounts@acme.example'), 'proposed action shown');
  ok((await p.textContent('#out')).includes('Friendly reminder'), 'output shown');
  await p.screenshot({ path: S + '/board2-review.png' });

  // send back needs feedback
  await p.click('.review button:has-text("Send back")');
  ok((await p.textContent('#toast')).includes('Write what should change'), 'send back requires feedback');
  await p.fill('.review textarea', 'Make it warmer and mention the late fee');
  await p.click('.review button:has-text("Send back")');
  ok(JSON.stringify(await counts()) === '[5,1,1,2]', 'sent back moves to pending: ' + JSON.stringify(await counts()));
  ok((await p.textContent('.hist')).includes('Sent back for changes'), 'history logs send back');
  ok((await p.inputValue('#drawer textarea >> nth=1')).includes('Feedback: Make it warmer'), 'feedback appended to notes');

  // re-run uses feedback in prompt, ends in awaiting approval
  await p.click('#drawer button:has-text("Run again")');
  ok((await p.textContent('#drawer .pill')) === 'In progress', 'run -> in progress');
  await p.waitForSelector('.review', { timeout: 3000 });
  const prompt = await p.evaluate(() => window.__runPrompts[0]);
  ok(prompt.includes('Make it warmer') && prompt.includes('Do NOT take any external action'), 'prompt has feedback + no-external-action rule');
  ok((await p.textContent('.review .action')).includes('Send it to the client'), 'PROPOSED ACTION parsed from output');
  ok(!(await p.textContent('#out')).includes('PROPOSED ACTION'), 'proposed line stripped from output');

  // approve
  const rcp = p.locator('[data-pkg="recipient"]'); await rcp.fill('Sunrise Travel'); await rcp.blur(); await p.waitForTimeout(150);
  await p.click('.review button.go');
  ok((await p.textContent('#drawer .pill')) === 'Awaiting approval' && /Step 2: Approve sending/.test(await p.textContent('.review')), 'step 1 only approves the draft: sending needs a separate step');
  await p.click('.review button.go');
  ok((await p.textContent('#drawer .pill')) === 'Completed', 'step 2 (approve sending) -> completed');
  ok(/nothing was sent/.test(await p.textContent('.hist')), 'history says nothing was sent');
  ok(JSON.stringify(await counts()) === '[4,1,1,3]', 'counts after approve: ' + JSON.stringify(await counts()));

  // external task cannot be dragged to completed; internal can
  await p.keyboard.press('Escape');
  const dnd = async (title, status) => p.evaluate(([title, status]) => {
    const card = [...document.querySelectorAll('.card')].find(c => c.textContent.includes(title));
    const col = document.querySelector(`.col[data-status="${status}"]`);
    const dt = new DataTransfer(); dt.setData('text/plain', card.dataset.id);
    col.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, [title, status]);
  await dnd('Follow up with Sunrise Travel', 'completed');
  ok(JSON.stringify(await counts()) === '[4,1,1,3]' && (await p.textContent('#toast')).includes('needs your approval'), 'drag external task to Completed is blocked');
  await p.keyboard.press('Escape');
  await dnd('Sort March receipts', 'completed');
  ok(JSON.stringify(await counts()) === '[3,1,1,4]', 'drag internal task to Completed works: ' + JSON.stringify(await counts()));
  await dnd('Compare 5 tender portals', 'in_progress');
  ok(JSON.stringify(await counts()) === '[2,2,1,4]', 'drag to In progress works');

  // new task: create, edit, assign, run
  await p.click('#newTaskBtn');
  await p.fill('.title-in', 'Book flights receipts to expenses'); await p.press('.title-in', 'Tab');
  await p.selectOption('#drawer .grid2 select >> nth=0', 'a3');
  await p.selectOption('#drawer .grid2 select >> nth=1', 'Invoices & receipts');
  await p.selectOption('#drawer .grid2 select >> nth=2', 'High');
  await p.fill('#drawer input[type=date]', '2026-12-05'); await p.press('#drawer input[type=date]', 'Tab');
  await p.fill('#drawer textarea >> nth=0', 'Collect the 4 receipts'); await p.press('#drawer textarea >> nth=0', 'Tab');
  ok(await p.isVisible('.card:has-text("Book flights receipts")'), 'new task appears on board');
  const hist = await p.textContent('.hist');
  console.log('HIST:', hist.replace(/\s+/g,' ').slice(0,300));
  ok(['Assigned to Biscuit', 'Category: Invoices', 'Priority: High', 'Due date: 2026-12-05'].every(x => hist.includes(x)), 'edits logged in activity');
  await p.waitForTimeout(400);
  const saved = await p.evaluate(() => window.__lastSaved.find(t => t.title.startsWith('Book flights')));
  console.log('SAVED:', JSON.stringify(saved && {a:saved.assignee,d:saved.description,due:saved.due}));
  ok(saved && saved.assignee === 'a3' && saved.description === 'Collect the 4 receipts', 'edits persisted via tasksSave');
  await p.click('#drawer button:has-text("Start work")');
  await p.waitForSelector('.review', { timeout: 3000 });
  ok(true, 'new task ran to awaiting approval');

  // busy cat guard
  await p.evaluate(() => window.__hold = true);
  await p.keyboard.press('Escape');
  await p.click('.card:has-text("Rename and file signed")'); // assigned a3
  await p.click('#drawer button:has-text("Start work")');
  await p.keyboard.press('Escape');
  await p.click('.card:has-text("Sort March")'); // completed a3, run again
  await p.click('#drawer button:has-text("Start work")');
  ok((await p.textContent('#toast')).includes('Biscuit is busy'), 'busy cat refuses second task');
  // stop
  await p.keyboard.press('Escape');
  await p.click('.card:has-text("Rename and file signed")');
  await p.click('#drawer >> text=Stop');
  await p.waitForTimeout(300);
  ok((await p.textContent('#drawer .pill')) === 'Pending', 'stop returns task to pending');
  await p.evaluate(() => window.__hold = false);

  // filters
  await p.keyboard.press('Escape');
  await p.click('.chip:has-text("Pixel")');
  const titles = await p.$$eval('.card-title', e => e.map(x => x.textContent));
  ok(titles.length > 0 && titles.every(t => /LinkedIn|tender|articles|calendar/.test(t)), 'cat filter shows only Pixel tasks: ' + titles.length);
  await p.click('.chip:has-text("All cats")');
  await p.fill('#search', 'receipts');
  ok((await p.$$('.card')).length >= 2, 'search filters');
  await p.fill('#search', '');
  await p.selectOption('#catFilter', 'Research');
  ok((await p.$$eval('.card .tag', e => e.every(x => x.textContent === 'Research'))), 'category filter');
  await p.selectOption('#catFilter', 'all');

  // delete (2-step)
  await p.click('.card:has-text("Book flights receipts")');
  await p.click('#drawer button:has-text("Delete task")');
  ok(await p.isVisible('.card:has-text("Book flights receipts")'), 'first click does not delete');
  await p.click('#drawer button:has-text("Click again to delete")');
  ok(!(await p.isVisible('.card:has-text("Book flights receipts")')), 'second click deletes');

  // unassigned run blocked
  await p.click('#newTaskBtn');
  ok(await p.isDisabled('#drawer >> text=Start work'), 'Start work disabled without a cat');
  await p.keyboard.press('Escape');

  // reset
  await p.click('#resetBtn'); await p.click('text=Click again to reset');
  await p.waitForTimeout(200);
  ok(JSON.stringify(await counts()) === '[4,1,2,2]', 'reset restores demo data');

  // tabs round trip + office still renders
  await p.click('#tabOffice');
  ok(await p.isVisible('#office') && !(await p.isVisible('#cols')), 'back to office view');
  await p.waitForTimeout(300);
  await p.screenshot({ path: S + '/office-after.png' });
  ok(errs.length === 0, 'no console/page errors ' + JSON.stringify(errs));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
})().catch(e => { console.log('CRASH', e.message); process.exit(1); });
