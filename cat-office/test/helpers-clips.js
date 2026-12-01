// Makes short made-up test recordings with a speech synthesiser (espeak-ng) and ffmpeg. Returns null if either tool is missing.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const has = cmd => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0 || spawnSync(cmd, ['-version'], { stdio: 'ignore' }).status === 0;

function makeClips(dir) {
  if (!has('espeak-ng') || !has('ffmpeg')) return null;
  fs.mkdirSync(dir, { recursive: true });
  const f = n => path.join(dir, n);
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { stdio: 'ignore' }); if (r.status !== 0) throw new Error(cmd + ' failed'); };
  run('espeak-ng', ['-v', 'en-us', '-s', '140', '-w', f('en.wav'), 'Hello. This is a short test of the transcriber cat. Please send the report by Friday.']);
  run('espeak-ng', ['-v', 'nl', '-s', '140', '-w', f('nl.wav'), 'Hallo. Dit is een korte test van de transcriptiekat. Stuur het rapport vrijdag op.']);
  run('ffmpeg', ['-loglevel', 'error', '-y', '-i', f('en.wav'), f('en.mp3')]);
  run('ffmpeg', ['-loglevel', 'error', '-y', '-i', f('en.wav'), '-c:a', 'aac', f('en.m4a')]);
  run('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=purple:s=320x240:d=8', '-i', f('nl.wav'), '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', f('nl.mp4')]);
  run('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=3', '-an', f('silent.mp4')]);
  fs.writeFileSync(f('broken.mp3'), 'this is not audio at all');
  return { dir, en: { wav: f('en.wav'), mp3: f('en.mp3'), m4a: f('en.m4a') }, nl: { wav: f('nl.wav'), mp4: f('nl.mp4') }, silentVideo: f('silent.mp4'), broken: f('broken.mp3') };
}
module.exports = { makeClips };
