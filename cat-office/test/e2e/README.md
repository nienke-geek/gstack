# End-to-end tests

These drive the real screens (browser) and the real Electron app with made-up demo data. They never touch WhatsApp or the network.

- Install Playwright once: `npm i -D playwright`
- Run everything: `npm run test:e2e`
- On Linux without a display, Electron tests run under `xvfb-run` (install `xvfb`).

Screenshots and scratch data go to your temp folder (`cat-office-e2e`).
