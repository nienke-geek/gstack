const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { makeDemoTasks } = require('./renderer/demo-tasks.js');
const { readExportFile } = require('./zip-read.js');
const TR = require('./transcribe.js');
const { FolderWatcher } = require('./folder-watch.js');

const DEMO = process.env.CAT_DEMO === '1';
let win;
const running = new Map(); // agentId -> child process

const DEFAULT_AGENTS = [
  { id: 'a1', name: 'Mochi', role: 'Email follow-up writer', color: '#f4a259', connections: { email: 'disconnected' },
    prompt: 'You write short, warm, professional follow-up emails. Keep them under 120 words.' },
  { id: 'a2', name: 'Pixel', role: 'LinkedIn post writer', color: '#8ecae6',
    prompt: 'You write engaging LinkedIn posts with a strong first line, short paragraphs, and one clear takeaway.' },
  { id: 'a3', name: 'Biscuit', role: 'Proposal and tender helper', color: '#cdb4db',
    prompt: 'You draft clear proposal sections and tender answers. Use bullets and concrete evidence.' },
];
// Whiskers is a monitor, not a worker: it never runs the claude CLI and cannot be assigned tasks.
const WHISKERS = { id: 'whiskers', name: 'Whiskers', role: 'WhatsApp Task Monitor', color: '#b9fbc0', kind: 'monitor',
  prompt: 'Read-only monitor for task requests from Nienke. Never replies or sends messages.' };

// The Transcriber turns speech in an audio or video file into text with local Whisper. Nothing leaves this computer.
const TRANSCRIBER = { id: 'transcriber', name: 'Echo', role: 'Audio and video transcriber', color: '#ffd166', kind: 'transcriber',
  prompt: 'Transcribes speech from audio and video files on this computer with local Whisper. English and Dutch. Nothing leaves the computer.' };

// Michael coordinates the office: he reviews open tasks and proposes a specialist for each. He only proposes. You confirm.
const MICHAEL = { id: 'michael', name: 'Michael', role: 'Office Manager', color: '#ff9f9f', kind: 'manager',
  prompt: 'Reviews open tasks and proposes a specialist for each, with a reason. Never assigns, sends or approves anything on his own.' };

const storeFile = () => path.join(app.getPath('userData'), 'agents.json');
const seededFile = () => path.join(app.getPath('userData'), 'agents-seeded.json');
function loadAgents() {
  let list;
  try { list = JSON.parse(fs.readFileSync(storeFile(), 'utf8')); }
  catch { list = [...DEFAULT_AGENTS]; }
  if (!list.some(a => a.id === WHISKERS.id)) list.push({ ...WHISKERS });
  // Add the Transcriber once to an existing office. If you fire it later, it stays gone.
  let seeded = {}; try { seeded = JSON.parse(fs.readFileSync(seededFile(), 'utf8')); } catch { /* first run */ }
  // Mochi's email is not connected. It starts that way, and nothing in this version can read any mailbox.
  for (const a of list) if (/e-?mail/i.test(a.role || '') && a.kind == null && !a.connections) a.connections = { email: 'disconnected' };
  const wantsEcho = !seeded.transcriber, wantsMichael = !seeded.michael;
  if (wantsEcho || wantsMichael) {
    if (wantsEcho && !list.some(a => a.id === TRANSCRIBER.id)) list.push({ ...TRANSCRIBER });
    if (wantsMichael && !list.some(a => a.id === MICHAEL.id)) list.push({ ...MICHAEL });
    try {
      saveAgents(list);
      fs.mkdirSync(path.dirname(seededFile()), { recursive: true }); fs.writeFileSync(seededFile(), JSON.stringify({ ...seeded, transcriber: true, michael: true }));
    } catch { /* nothing is marked as done, so the new cats are offered again next launch */ }
  }
  return list;
}
function saveAgents(list) {
  fs.mkdirSync(path.dirname(storeFile()), { recursive: true });
  fs.writeFileSync(storeFile(), JSON.stringify(list, null, 2));
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function runDemo(agent, task) {
  const pick = re => (task.match(re) || [])[1] || '';
  const title = pick(/^Task: (.*)$/m) || task.slice(0, 60);
  const category = pick(/^Category: (.*)$/m);
  const recipient = (title.match(/\b(?:with|to|for|about)\s+([A-Z][\w&.-]*(?:\s+[A-Z][\w&.-]*)*)/) || [])[1] || 'Demo recipient';
  const destinations = { 'Follow-ups': 'Email', 'Invoices & receipts': 'Email', 'Documents': 'Google Drive', 'Research': 'Email to you', 'Content': 'LinkedIn' };
  const actions = {
    'Follow-ups': 'Send this message to the contact',
    'Invoices & receipts': 'File the documents and send the message to the client',
    'Documents': 'Move and rename the files in your Drive',
    'Research': 'Email you the summary',
    'Content': 'Schedule the post on LinkedIn',
  };
  const lines = [
    `${agent.name} is on it: ${title}\n\n`,
    'Reading the details and notes...\n',
    `Here is my draft for "${title}". This is demo output, so the text is a placeholder.\n\n`,
    '1. Step one done\n2. Step two done\n3. Ready for your review\n\n',
    `RECIPIENT: ${recipient}\n`,
    `DESTINATION: ${destinations[category] || 'Email'}\n`,
    `PROPOSED ACTION: ${actions[category] || 'Share the result with the recipient'}\n`,
  ];
  let i = 0;
  const t = setInterval(() => {
    if (i < lines.length) send('agent:output', { id: agent.id, text: lines[i++] });
    else { clearInterval(t); running.delete(agent.id); send('agent:done', { id: agent.id, code: 0 }); }
  }, +process.env.CAT_DEMO_DELAY_MS || 600);
  running.set(agent.id, { kill: () => { clearInterval(t); running.delete(agent.id); send('agent:done', { id: agent.id, code: null }); } });
}

function runAgent(agent, task) {
  if (agent.kind === 'monitor') return { ok: false, error: `${agent.name} is a monitor and does not run tasks.` };
  if (agent.kind === 'manager') return { ok: false, error: `${agent.name} reviews and proposes. Open his tab and press Review pending work.` };
  if (agent.kind === 'transcriber') return { ok: false, error: `${agent.name} transcribes recordings. Open a task on the Task board, choose a file and press Start transcribing.` };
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

const tasksFile = () => path.join(app.getPath('userData'), 'tasks.json');
function saveTasks(list) {
  fs.mkdirSync(path.dirname(tasksFile()), { recursive: true });
  fs.writeFileSync(tasksFile(), JSON.stringify(list, null, 2));
}
ipcMain.handle('tasks:list', () => {
  try { return JSON.parse(fs.readFileSync(tasksFile(), 'utf8')); }
  catch { const t = makeDemoTasks(Date.now()); saveTasks(t); return t; }
});
ipcMain.handle('tasks:save', (_e, list) => { saveTasks(list); return true; });
ipcMain.handle('tasks:reset', () => { const t = makeDemoTasks(Date.now()); saveTasks(t); return t; });

const whiskersFile = () => path.join(app.getPath('userData'), 'whiskers.json');

// Chat export import. The window never gives us a path: the user picks the file in a native dialog, and we only
// remember that one path so "import again" can re-read the same file. We read it once, in memory, and hand back text.
const importPathFile = () => path.join(app.getPath('userData'), 'whiskers-import-path.json');
let lastImportPath = '';
try { lastImportPath = JSON.parse(fs.readFileSync(importPathFile(), 'utf8')).path || ''; } catch { /* first run */ }
function readExport(file) {
  if (!/\.(txt|zip)$/i.test(file)) return { error: 'Please choose the .txt or .zip file WhatsApp made with "Export chat".' };
  try {
    const { text, note } = readExportFile(fs.readFileSync(file));
    return { name: path.basename(file), text, note };
  } catch (e) { return { error: e.message }; }
}
ipcMain.handle('import:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose your WhatsApp chat export with Nienke', properties: ['openFile'], filters: [{ name: 'WhatsApp chat export', extensions: ['txt', 'zip'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const out = readExport(r.filePaths[0]);
  if (!out.error) { lastImportPath = r.filePaths[0]; fs.mkdirSync(path.dirname(importPathFile()), { recursive: true }); fs.writeFileSync(importPathFile(), JSON.stringify({ path: lastImportPath })); }
  return out;
});
ipcMain.handle('import:reimport', () => (lastImportPath && fs.existsSync(lastImportPath) ? readExport(lastImportPath) : { error: 'The last file is no longer there. Choose the export file again.' }));
ipcMain.handle('import:last', () => (lastImportPath ? path.basename(lastImportPath) : ''));
// ---- Optional export-folder watching (read-only). The window never gives us a path: you pick the folder in a native dialog, and
// only this process remembers it. Files are only read. Nothing in that folder is ever written, moved or deleted.
// Nothing is imported by the watcher: it hands a found export to the Whiskers tab, where you see a preview first.
const watchFile = () => path.join(app.getPath('userData'), 'watch-folder.json');
let watchCfg = { path: '', enabled: false, paused: false, since: 0, handled: {} };
try { Object.assign(watchCfg, JSON.parse(fs.readFileSync(watchFile(), 'utf8'))); } catch { /* first run */ }
let watcher = null;
const watchPending = new Map();   // found, waiting for your decision (kept in memory only)
function saveWatch() {
  const keys = Object.keys(watchCfg.handled);
  if (keys.length > 500) keys.sort((a, b) => watchCfg.handled[a].at - watchCfg.handled[b].at).slice(0, keys.length - 500).forEach(k => delete watchCfg.handled[k]);
  try { fs.mkdirSync(path.dirname(watchFile()), { recursive: true }); fs.writeFileSync(watchFile(), JSON.stringify(watchCfg)); } catch { /* the choice is only lost after a restart */ }
}
function watchStatus() {
  const w = watcher ? watcher.status() : {};
  return { path: watchCfg.path, enabled: watchCfg.enabled, paused: watchCfg.paused, running: !!w.running, error: w.error || '', lastCheck: w.lastCheck || 0, older: w.older || 0, pending: [...watchPending.values()] };
}
const pushWatch = () => send('watch:state', watchStatus());
async function onWatchFound(c) {
  const item = { hash: c.hash, name: c.name, size: c.size, at: c.mtimeMs };
  try { const r = readExportFile(c.buffer); item.text = r.text; item.note = r.note; } catch (e) { item.error = e.message; }
  watchPending.set(c.hash, item); send('watch:found', item); pushWatch();
}
function stopWatch() { if (watcher) watcher.stop(); watcher = null; }
function startWatch() {
  stopWatch();
  if (!watchCfg.enabled || !watchCfg.path) return;
  watcher = new FolderWatcher({ dir: watchCfg.path, since: watchCfg.since, isHandled: h => !!watchCfg.handled[h], isPending: h => watchPending.has(h), onFound: onWatchFound,
    onEvent: e => { send('watch:event', e); pushWatch(); }, pollMs: +process.env.CAT_WATCH_POLL_MS || undefined, stableMs: process.env.CAT_WATCH_STABLE_MS ? +process.env.CAT_WATCH_STABLE_MS : undefined });
  watcher.start(watchCfg.paused);
}
// Auto-work settings and its alerts (small). The claims that stop a task from being started twice live on the tasks themselves.
const autoworkFile = () => path.join(app.getPath('userData'), 'autowork.json');
ipcMain.handle('autowork:load', () => { try { return JSON.parse(fs.readFileSync(autoworkFile(), 'utf8')); } catch { return null; } });
ipcMain.handle('autowork:save', (_e, state) => { fs.mkdirSync(path.dirname(autoworkFile()), { recursive: true }); fs.writeFileSync(autoworkFile(), JSON.stringify(state)); return true; });
ipcMain.handle('watch:status', () => watchStatus());
ipcMain.handle('watch:choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose the folder where you save your WhatsApp exports', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try { fs.readdirSync(r.filePaths[0]); } catch { return { error: 'That folder cannot be read. Choose another one.' }; }
  Object.assign(watchCfg, { path: r.filePaths[0], enabled: true, paused: false, since: Date.now() });
  watchPending.clear(); saveWatch(); startWatch(); pushWatch();
  return watchStatus();
});
ipcMain.handle('watch:set', async (_e, { action }) => {
  if (action === 'pause') { watchCfg.paused = true; if (watcher) watcher.pause(); }
  else if (action === 'resume') { watchCfg.paused = false; if (watcher) watcher.resume(); }
  else if (action === 'off') { watchCfg.enabled = false; stopWatch(); watchPending.clear(); }
  else if (action === 'on') { if (!watchCfg.path) return { error: 'Choose a folder first.' }; Object.assign(watchCfg, { enabled: true, paused: false, since: Date.now() }); startWatch(); }
  else if (action === 'forget') { Object.assign(watchCfg, { path: '', enabled: false, paused: false }); stopWatch(); watchPending.clear(); }
  else if (action === 'reset') { watchCfg.handled = {}; watchPending.clear(); if (watcher) watcher.seen.clear(); }
  else if (action === 'scan') { if (!watcher) return { error: 'Folder watching is off.' }; await watcher.scan(true); }
  else return { error: 'Unknown action.' };
  saveWatch(); pushWatch();
  return watchStatus();
});
ipcMain.handle('watch:resolve', (_e, { hash, outcome }) => {
  if (!['imported', 'dismissed', 'rejected'].includes(outcome) || typeof hash !== 'string') return false;
  watchCfg.handled[hash] = { outcome, at: Date.now() }; watchPending.delete(hash); saveWatch(); pushWatch();
  return true;
});

ipcMain.handle('whiskers:load', () => { try { return JSON.parse(fs.readFileSync(whiskersFile(), 'utf8')); } catch { return null; } });
ipcMain.handle('whiskers:save', (_e, state) => {
  fs.mkdirSync(path.dirname(whiskersFile()), { recursive: true });
  fs.writeFileSync(whiskersFile(), JSON.stringify(state, null, 2));
  return true;
});

// ---- Transcriber. The window never gives us a path: the user picks the file in a native dialog, and only the main process
// remembers where it is. The recording is read in place by the local engine. It is never copied, uploaded or stored by Cat Office.
const mediaFile = () => path.join(app.getPath('userData'), 'transcribe-files.json');
let mediaPaths = {};
try { mediaPaths = JSON.parse(fs.readFileSync(mediaFile(), 'utf8')) || {}; } catch { /* first run */ }
function saveMediaPaths() { try { fs.mkdirSync(path.dirname(mediaFile()), { recursive: true }); fs.writeFileSync(mediaFile(), JSON.stringify(mediaPaths)); } catch { /* the choice is only needed again after a restart */ } }
ipcMain.handle('transcribe:choose', async (_e, { taskId }) => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose an audio or video file to transcribe', properties: ['openFile'],
    filters: [{ name: 'Audio and video', extensions: TR.EXTENSIONS }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  const info = TR.checkFile(r.filePaths[0]);
  if (info.error) return info;
  mediaPaths[String(taskId)] = r.filePaths[0]; saveMediaPaths();
  return info;
});
ipcMain.handle('transcribe:check', () => TR.checkSetup({ root: __dirname }));
ipcMain.handle('transcribe:start', (_e, { agentId, taskId, language }) => {
  if (running.has(agentId)) return { ok: false, error: 'Already working' };
  if (!Object.prototype.hasOwnProperty.call(TR.LANGUAGES, language)) return { ok: false, error: TR.friendly('bad_language') };
  const file = mediaPaths[String(taskId)];
  if (!file) return { ok: false, error: 'Choose a recording first.' };
  const info = TR.checkFile(file);
  if (info.error) return { ok: false, error: info.error };
  const handle = TR.runTranscription({ root: __dirname, file, language,
    onText: text => send('agent:output', { id: agentId, text }),
    onEvent: e => send('transcribe:event', { id: agentId, taskId, ...e }),
    onDone: code => { running.delete(agentId); send('agent:done', { id: agentId, code }); } });
  running.set(agentId, handle);
  return { ok: true };
});
ipcMain.handle('transcribe:save', async (_e, { text, name }) => {
  const base = String(name || 'transcript').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) || 'transcript';
  const r = await dialog.showSaveDialog(win, { title: 'Save the transcript', defaultPath: base + '.txt', filters: [{ name: 'Text file', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return { canceled: true };
  const file = /\.txt$/i.test(r.filePath) ? r.filePath : r.filePath + '.txt';
  try { fs.writeFileSync(file, String(text || ''), 'utf8'); return { ok: true, name: path.basename(file) }; }
  catch (e) { return { error: 'Could not save the file: ' + (e.code || e.message) }; }
});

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
  startWatch();
});
app.on('window-all-closed', () => { running.forEach(c => c.kill()); stopWatch(); app.quit(); });
