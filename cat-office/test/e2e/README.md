# End-to-end tests

These drive the real screens (browser) and the real Electron app with made-up demo data. They never touch WhatsApp or the network. The Transcriber tests use a stand-in engine; `electron-transcriber-real.e2e.js` uses real local Whisper and skips itself unless `transcribe/setup.py tiny` was run (it also needs espeak-ng and ffmpeg to make the made-up clips).

- Install Playwright once: `npm i -D playwright`
- Run everything: `npm run test:e2e`
- On Linux without a display, Electron tests run under `xvfb-run` (install `xvfb`).

Screenshots and scratch data go to your temp folder (`cat-office-e2e`).
