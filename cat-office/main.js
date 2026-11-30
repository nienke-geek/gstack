const { app, BrowserWindow, ipcMain } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const DEMO = process.env.CAT_DEMO === '1';
let win;
const running = new Map(); // agentId -> child process

const DEFAULT_AGENTS = [
  { id: 'a1', name: 'Mochi', role: 'Email follow-up writer', color: '#f4a259',
    prompt: 'You write short, warm, professional follow-up emails. Keep them under 120 words.' },
  { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer', color: '#8ecae6',
    prompt: 'You write engaging LinkedIn posts with a strong first line, short paragraphs, and one clear takeaway.' },
  { id: 'a3', name: 'Biscuit', role: 'Proposal and tender helper', color: '#cdb4db',
    prompt: 'You draft clear proposal sections and tender answers. Use bullets and concrete evidence.' },
];

const storeFile = () => path.join(app.getPath('userData'), 'agents.json');
function loadAgents() {
  try { return JSON.parse(fs.readFileSync(storeFile(), 'utf8')); }
  catch { return DEFAULT_AGENTS; }
}
function saveAgents(list) {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function runDemo(agent, task) {
  const lines = [`[demo] ${agent.name} is thinking about: ${task}`, '...purring...', 'Here is a draft:', `Hi there, following up on "${task}". Happy to help with next steps.`];
  let i = 0;
  const t = setInterval(() => {
    if (i < lines.length) send('agent:output', { id: agent.id, text: lines[i++] + '\n' });
    else { clearInterval(t); running.delete(agent.id); send('agent:done', { id: agent.id, code: 0 }); }
  }, 700);
  running.set(agent.id, { kill: () => clearInterval(t) });
}

function runAgent(agent, task) {
  if (running.has(agent.id)) return { ok: false, error: 'Already working' };
  if (DEMO) { runDemo(agent, task); return { ok: true }; }
  const cwd = path.join(app.getPath('userData'), 'workspaces', agent.id);
  fs.mkdirSync(cwd, { recursive: true });
  const child = spawn('claude', ['-p', task, '--append-system-prompt', `You are ${agent.name}, a cat who works as: ${agent.role}. ${agent.prompt}`], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  running.set(agent.id, child);
  child.stdout.on('data', d => send('agent:output', { id: agent.id, text: d.toString() }));
  child.stderr.on('data', d => send('agent:output', { id: agent.id, text: d.toString() }));
  child.on('error', e => {
    running.delete(agent.id);
    send('agent:output', { id: agent.id, text: `Could not start the claude CLI (${e.code}). Install Claude Code or run with CAT_DEMO=1.\n` });
    send('agent:done', { id: agent.id, code: -1 });
  });
  child.on('close', code => { running.delete(agent.id); send('agent:done', { id: agent.id, code }); });
  return { ok: true };
}

ipcMain.handle('agents:list', () => loadAgents());
ipcMain.handle('agents:save', (_e, list) => { saveAgents(list); return true; });
ipcMain.handle('agent:run', (_e, { agent, task }) => runAgent(agent, task));
ipcMain.handle('agent:stop', (_e, id) => { const c = running.get(id); if (c) c.kill(); running.delete(id); return true; });

app.whenReady().then(() => {
  win = new BrowserWindow({
    width: 1200, height: 760, backgroundColor: '#2b2140', title: 'Cat Office',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
});
app.on('window-all-closed', () => { running.forEach(c => c.kill()); app.quit(); });
