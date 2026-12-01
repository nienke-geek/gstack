const canvas = document.getElementById('office');
const ctx = canvas.getContext('2d');
const $ = id => document.getElementById(id);
let agents = [];
const state = {};   // id -> 'idle' | 'working' | 'done'
const logs = {};    // id -> string
let selected = null;

const COLORS = ['#f4a259', '#8ecae6', '#cdb4db', '#ffafcc', '#b7e4c7', '#ffd6a5', '#bde0fe'];
const slot = i => ({ x: 140 + (i % 4) * 175, y: 160 + Math.floor(i / 4) * 200 });

async function init() {
  agents = await window.cats.list();
  agents.forEach(a => state[a.id] = 'idle');
  window.cats.onOutput(({ id, text }) => { Board.onOutput(id, text); logs[id] = (logs[id] || '') + text; if (id === selected) renderLog(); });
  window.cats.onTranscribe(e => Board.onTranscribe(e));
  window.cats.onDone(({ id, code }) => { Board.onDone(id, code); if (code !== 0) { state[id] = 'idle'; return; } state[id] = 'done'; setTimeout(() => { if (state[id] === 'done') state[id] = 'idle'; }, 4000); });
  await Board.init();
  await Whiskers.init();
  Michael.init();
  await Autowork.init();
  requestAnimationFrame(loop);
}

function loop(t) {
  const W = canvas.width, H = canvas.height;
  drawFloor(ctx, W, H);
  drawPlant(ctx, 40, 90); drawPlant(ctx, W - 40, 90);
  agents.forEach((a, i) => {
    const p = slot(i);
    drawDesk(ctx, p.x, p.y + 52, state[a.id] === 'working', t, a.kind);
    drawCat(ctx, p.x, p.y, a.color, state[a.id], t, a.id === selected, a.kind);
    ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
    ctx.fillStyle = '#3a2a4d'; ctx.fillText(a.name, p.x, p.y + 126);
  });
  requestAnimationFrame(loop);
}

canvas.addEventListener('click', e => {
  const r = canvas.getBoundingClientRect();
  const mx = (e.clientX - r.left) * canvas.width / r.width, my = (e.clientY - r.top) * canvas.height / r.height;
  const hit = agents.findIndex((a, i) => { const p = slot(i); return Math.abs(mx - p.x) < 70 && my > p.y - 55 && my < p.y + 110; });
  if (hit >= 0) select(agents[hit].id);
});

function select(id) {
  selected = id;
  const a = agents.find(x => x.id === id);
  $('empty').hidden = true; $('detail').hidden = false;
  const monitor = a.kind === 'monitor', transcriber = a.kind === 'transcriber', manager = a.kind === 'manager';
  $('taskControls').hidden = monitor || transcriber || manager; $('wBlock').hidden = !monitor; $('tBlock').hidden = !transcriber; $('mBlock').hidden = !manager;
  const conn = a.connections && a.connections.email;
  $('dConn').hidden = !conn;
  $('dConn').textContent = conn === 'disconnected' ? 'Email: not connected. Mochi cannot read any mailbox. She still writes drafts here on the board. Connecting email is a later step.' : '';
  if (monitor) $('wSummary').textContent = Whiskers.summary();
  $('dName').textContent = a.name; $('dRole').textContent = a.role;
  renderLog();
}
function renderLog() { const el = $('log'); el.textContent = logs[selected] || ''; el.scrollTop = el.scrollHeight; }

$('runBtn').onclick = async () => {
  const task = $('task').value.trim(); if (!task || !selected) return;
  const a = agents.find(x => x.id === selected);
  logs[a.id] = `> ${task}\n\n`; renderLog();
  state[a.id] = 'working';
  const res = await window.cats.run(a, task);
  if (!res.ok) { logs[a.id] += res.error + '\n'; state[a.id] = 'idle'; renderLog(); }
};
$('stopBtn').onclick = async () => { if (selected) { await window.cats.stop(selected); state[selected] = 'idle'; } };
$('fireBtn').onclick = async () => {
  agents = agents.filter(a => a.id !== selected); selected = null;
  $('detail').hidden = true; $('empty').hidden = false;
  await window.cats.save(agents);
};
$('addBtn').onclick = () => $('hire').showModal();
$('hire').addEventListener('close', async () => {
  if ($('hire').returnValue !== 'ok' || !$('hName').value) return;
  const a = { id: 'a' + Date.now(), name: $('hName').value, role: $('hRole').value, prompt: $('hPrompt').value, color: COLORS[agents.length % COLORS.length] };
  agents.push(a); state[a.id] = 'idle';
  await window.cats.save(agents);
  $('hName').value = $('hRole').value = $('hPrompt').value = '';
  select(a.id);
});

$('mGo').onclick = () => Michael.showTab(true);
$('tNew').onclick = () => Board.newTranscription(selected);
$('tBoard').onclick = () => Board.show('board');
$('wOpen').onclick = () => Whiskers.showTab();
$('wCheck').onclick = () => Whiskers.check('manual');

init();
