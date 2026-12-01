// Runs every end-to-end test. Needs Playwright (npm i -D playwright) and, for Electron on Linux without a display, xvfb.
const { spawnSync } = require('child_process');
const path = require('path');
const tests = [['board.e2e.js', false], ['whiskers-ui.e2e.js', false], ['deadline.e2e.js', false], ['electron-board.e2e.js', true], ['electron-whiskers.e2e.js', true], ['electron-milestone.e2e.js', true], ['electron-autowork.e2e.js', true], ['electron-folder-watch.e2e.js', true], ['electron-transcriber.e2e.js', true], ['electron-transcriber-real.e2e.js', true]];
let failed = 0;
for (const [file, electron] of tests) {
  const needXvfb = electron && process.platform === 'linux' && !process.env.DISPLAY;
  const cmd = needXvfb ? 'xvfb-run' : process.execPath;
  const args = needXvfb ? ['-a', process.execPath, path.join(__dirname, file)] : [path.join(__dirname, file)];
  console.log('\n== ' + file);
  const r = spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, NODE_OPTIONS: '' }, timeout: 600000 });
  if (r.status !== 0) { failed++; console.log('FAILED: ' + file); }
}
process.exit(failed ? 1 : 0);
