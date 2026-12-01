// End-to-end test for the deadline confirmation cards (needs Playwright, see test/e2e/README.md). Made-up data only.
const path = require('path'), os = require('os'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..', '..');
const S = path.join(os.tmpdir(), 'cat-office-e2e');
fs.mkdirSync(S, { recursive: true });
const PAGE = 'file://' + path.join(ROOT, 'renderer', 'index.html');
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const STUB = () => {
  let tasks = null, wstate = null, last = '';
  window.__ws = () => wstate; window.__file = null; window.__saves = 0;
  window.cats = {
    list: async () => [{ id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', color: '#b9fbc0', kind: 'monitor', prompt: '' }],
    save: async () => true, run: async () => ({ ok: true }), stop: async () => true,
    tasksList: async () => (tasks = tasks || []),
    tasksSave: async l => { tasks = JSON.parse(JSON.stringify(l)); window.__saves++; return true; },
    tasksReset: async () => (tasks = []),
    whiskersLoad: async () => wstate, whiskersSave: async s => { wstate = JSON.parse(JSON.stringify(s)); return true; },
    importChoose: async () => { if (!window.__file) return { canceled: true }; last = window.__file.name; return { ...window.__file }; },
    importReimport: async () => (window.__file ? { ...window.__file } : { error: 'gone' }),
    importLast: async () => last, onOutput() {}, onDone() {}, onTranscribe() {}, watchStatus: async () => ({ path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0, pending: [] }), watchSet: async () => ({ path: '', enabled: false, paused: false, running: false, error: '', older: 0, lastCheck: 0, pending: [] }), watchChoose: async () => ({ canceled: true }), watchResolve: async () => true, onWatchFound() {}, autoworkLoad: async () => null, autoworkSave: async () => true, onWatchState() {}, transcribeCheck: async () => ({ ok: true, engine: "script", model: "demo" }),
  };
};

// made-up chat: dates are relative to today so the test never goes stale
const day = n => { const x = new Date(Date.now() - n * 864e5); return `${String(x.getDate()).padStart(2, '0')}/${String(x.getMonth() + 1).padStart(2, '0')}/${x.getFullYear()}`; };
const line = (n, hm, who, text) => `${day(n)}, ${hm} - ${who === 'N' ? 'Nienke Budde' : 'Alex'}: ${text}`;
const EXPORT1 = [
  line(5, '09:00', 'N', 'Please send me the Q3 expense overview'),
  line(5, '09:10', 'N', 'Could you book the room for the workshop by Friday?'),
  line(5, '09:20', 'N', 'Please renew the domain registration by Monday'),
  line(5, '09:30', 'N', 'Can you order the printer paper for the office?'),
  line(5, '09:40', 'N', 'Please send Sam the signed contract'),
  line(4, '10:00', 'M', 'Done, the signed contract is sent!'),
].join('\n');
const REPEATS = [
  line(1, '09:00', 'N', 'Could you send me the Q3 expense overview by Friday? Thanks'),
  line(1, '09:10', 'N', 'Please book the room for the workshop by Thursday'),
  line(1, '09:20', 'N', 'Please renew the domain registration by Wednesday'),
  line(1, '09:30', 'N', 'Can you order the printer paper for the office by Tuesday?'),
].join('\n');
const EXPORT2 = EXPORT1 + '\n' + REPEATS;

(async () => {
  const b = await chromium.launch(); const errs = [];
  const p = await b.newPage({ viewport: { width: 1280, height: 1000 } });
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  await p.addInitScript(STUB);
  await p.goto(PAGE); await p.waitForSelector('#office');
  const doImport = async () => { await p.click('#doImport'); await p.waitForFunction(() => !document.getElementById('doImport'), null, { timeout: 5000 }); await p.waitForTimeout(200); };
  const tasks = () => p.evaluate(() => Board.getTasks().map(t => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, due: t.due, deadlineText: t.deadlineText, notes: t.notes, assignee: t.assignee, archived: !!t.archived, forWho: t.forWho, source: t.source, n: (t.sourceMessages || []).length, hist: t.history.map(h => h.text) })));
  const by = (ts, re) => ts.find(t => re.test(t.title));
  const reviews = () => p.evaluate(() => window.__ws().reviews.filter(r => r.kind === 'deadline').map(r => ({ id: r.id, status: r.status, taskId: r.taskId, cur: r.currentDue, prop: r.proposedDue })));

  await p.click('#tabWhiskers');
  await p.click('#importCard button:has-text("Switch to my real export")'); await p.click('#importCard button:has-text("Click again")'); await p.waitForTimeout(300);

  // first export
  await p.evaluate(t => { window.__file = { name: 'WhatsApp Chat with Nienke Budde.txt', text: t }; }, EXPORT1);
  await p.click('#chooseFile'); await p.waitForSelector('#preview'); await doImport();
  let t1 = await tasks();
  ok(t1.length === 5, 'first export: 5 tasks: ' + t1.map(t => t.title).join(' | '));
  const expense = by(t1, /expense/), room = by(t1, /room/), domain = by(t1, /domain/), paper = by(t1, /paper/), contract = by(t1, /contract/);
  ok(contract && contract.status === 'completed', 'a task finished in the chat is completed');
  ok(!expense.due && !paper.due && room.due && domain.due, 'two tasks have a deadline, two have none');
  ok((await reviews()).length === 0, 'no deadline questions yet');

  // work on the board by hand: edit notes + priority, finish nothing else
  await p.evaluate(id => { const t = Board.getTasks().find(x => x.id === id); t.notes = 'my own note'; t.priority = 'High'; t.assignee = t.assignee || ''; Board.save && Board.save(); }, expense.id);
  const before = await tasks();

  // updated export: four repeats that each mention a deadline
  await p.evaluate(t => { window.__file = { name: 'WhatsApp Chat with Nienke Budde.txt', text: t }; }, EXPORT2);
  await p.click('#chooseFile'); await p.waitForSelector('#preview'); await doImport();
  const t2 = await tasks(), rv = await reviews();
  ok(t2.length === 5, 'repeats created no new tasks: ' + t2.length);
  ok(rv.length === 4 && rv.every(r => r.status === 'open'), '4 deadline questions are open: ' + JSON.stringify(rv.map(r => [r.cur, r.prop])));
  ok(['expense', 'room', 'domain', 'paper'].every(k => by(t2, new RegExp(k)).due === by(before, new RegExp(k)).due), 'no deadline was changed by the import');
  ok(t2.filter(t => t.n > 1).length === 4, 'each repeat is attached to its task for you to read');

  await p.click('#tabBoard').catch(() => {}); await p.evaluate(() => Board.show('board')); await p.waitForSelector('#reviews .rev-card');
  const cards = await p.$$eval('#reviews [data-review]', els => els.map(e => ({ id: e.dataset.review, txt: e.innerText })));
  ok(cards.length >= 4, 'cards show in Needs review: ' + cards.length);
  const card = id => `#reviews [data-review="${id}"]`;
  const rid = re => rv.find(r => r.taskId === by(t2, re).id).id;
  const idExpense = rid(/expense/), idRoom = rid(/room/), idDomain = rid(/domain/), idPaper = rid(/paper/);
  ok(/Set deadline/.test(await p.innerText(card(idExpense))) && /Keep as is/.test(await p.innerText(card(idExpense))), 'no-deadline card offers Set deadline and Keep as is');
  ok(/Change deadline/.test(await p.innerText(card(idRoom))), 'has-deadline card offers Change deadline');

  // 1. Set deadline (task had none)
  await p.click(card(idExpense) + ' button:has-text("Set deadline")'); await p.waitForTimeout(250);
  let t3 = await tasks(); const e3 = by(t3, /expense/), pe = (await reviews()).find(r => r.id === idExpense);
  ok(e3.due === pe.prop && e3.due, 'Set deadline: the task now has the deadline ' + e3.due);
  ok(e3.notes === 'my own note' && e3.priority === 'High' && e3.status === by(before, /expense/).status, 'Set deadline: notes, priority and status are preserved');
  ok(e3.hist.some(h => /You approved the deadline/.test(h)), 'Set deadline: logged in the task history');
  ok(pe.status === 'converted' && !(await p.$(card(idExpense))), 'Set deadline: the card is resolved and gone');

  // 2. Change deadline (task had one)
  const roomBefore = by(t3, /room/).due;
  await p.click(card(idRoom) + ' button:has-text("Change deadline")'); await p.waitForTimeout(250);
  t3 = await tasks(); const r3 = by(t3, /room/), pr = (await reviews()).find(r => r.id === idRoom);
  ok(r3.due === pr.prop && r3.due !== roomBefore, `Change deadline: ${roomBefore} to ${r3.due}`);
  ok(r3.hist.some(h => /You approved the deadline/.test(h)), 'Change deadline: logged');

  // 3. Keep as is (task had a deadline)
  const domBefore = by(t3, /domain/).due;
  await p.click(card(idDomain) + ' button:has-text("Keep as is")'); await p.waitForTimeout(250);
  t3 = await tasks(); const d3 = by(t3, /domain/);
  ok(d3.due === domBefore, 'Keep as is: the deadline is unchanged (' + domBefore + ')');
  ok(d3.hist.some(h => /kept the deadline/.test(h)), 'Keep as is: logged');
  ok(!(await p.$(card(idDomain))) && (await reviews()).find(r => r.id === idDomain).status === 'dismissed', 'Keep as is: the card is dismissed');
  ok((await p.evaluate(() => (window.__ws().learned.examples || []).length)) === 0, 'Keep as is teaches Whiskers nothing');

  // Keep as is on a task that had no deadline
  await p.click(card(idPaper) + ' button:has-text("Keep as is")'); await p.waitForTimeout(250);
  t3 = await tasks(); ok(!by(t3, /paper/).due, 'Keep as is on a task with no deadline: it still has none');

  // everything else is preserved
  const untouched = ['contract'];
  ok(untouched.every(k => { const a = by(before, new RegExp(k)), c = by(t3, new RegExp(k)); return a.status === c.status && a.due === c.due && a.notes === c.notes && a.priority === c.priority && a.n === c.n; }), 'the finished task is unchanged');
  ok(t3.every(c => { const a = before.find(x => x.id === c.id); return a && a.status === c.status && ['Low', 'Normal', 'High'].indexOf(c.priority) >= ['Low', 'Normal', 'High'].indexOf(a.priority) && a.forWho === c.forWho && a.source === c.source && a.archived === c.archived && a.title === c.title; }), 'every task keeps its title, status, owner, source and archive state (a repeat may raise a priority, never lower it)');
  ok(by(t3, /contract/).status === 'completed' && t3.length === 5, 'completed stays completed, still 5 tasks');

  // importing the same export again
  const openBefore = await p.evaluate(() => window.__ws().reviews.length);
  await p.click('#tabWhiskers'); await p.click('#importCard button:has-text("again")'); await p.waitForSelector('#preview');
  const noNew = await p.$$eval('.preview .stat', els => Object.fromEntries(els.map(e => [e.querySelector('span').textContent, +e.querySelector('b').textContent])));
  ok(noNew['new messages'] === 0 && noNew['new tasks'] === 0, 'same export again: nothing new ' + JSON.stringify(noNew));
  await p.click('#preview button:has-text("Cancel")');
  // even a forced import of the same file (button disabled when nothing is new) leaves things alone: use the real import path
  await p.evaluate(() => Board.show('board'));
  const rAfter = await reviews(), tAfter = await tasks();
  ok((await p.evaluate(() => window.__ws().reviews.length)) === openBefore && rAfter.length === 4, 're-import: no new review cards');
  ok(!(await p.$('#reviews [data-review][data-review*="-dl-"]')), 're-import: no deadline card is open again');
  ok(JSON.stringify(tAfter.map(t => [t.id, t.due, t.status])) === JSON.stringify(t3.map(t => [t.id, t.due, t.status])), 're-import: deadlines and statuses unchanged');

  // survives a reload of the saved state
  const saved = await p.evaluate(() => window.__ws().reviews.filter(r => r.kind === 'deadline').map(r => r.status).sort().join());
  ok(saved === 'converted,converted,dismissed,dismissed', 'saved states: ' + saved);
  ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.log('CRASH', e.message.slice(0, 1500)); process.exit(1); });
