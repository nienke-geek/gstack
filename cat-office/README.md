# Cat Office

Cartoon cat office where each cat is an AI agent.

- `npm install`
- `npm start` (real agents, needs Claude Code installed)
- `npm run start:demo` (simulated agents, no CLI needed)
- `npm test` (Whiskers detection tests, no browser needed)

## Task board
All tasks live in one place: pending, in progress, awaiting approval, completed.
Work that would leave the office (send, pay, share) cannot be completed without your approval.

## Whiskers (WhatsApp Task Monitor, demo mode)
- Reads only Nienke's own 1:1 chat. Every other chat, group or sender is dropped before it is read or stored.
- Cannot reply or send anything. There is no send code in the app.
- Turns clear requests into tasks labelled "WhatsApp – Nienke", with the original message attached.
- Unclear messages go to "Needs review" and never become tasks on their own.
- Duplicates are merged into the existing task. Messages it has already seen are ignored.
- Demo mode uses a fake message feed (`renderer/demo-whatsapp.js`). No WhatsApp account is connected.
