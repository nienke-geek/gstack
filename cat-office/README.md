# Cat Office

Cartoon cat office where each cat is an AI agent.

- `npm install`
- `npm start` (real agents, needs Claude Code installed)
- `npm run start:demo` (simulated agents, no CLI needed)
- `npm test` (Whiskers logic: languages, context, import, learning; no browser needed)

## Task board
All tasks live in one place: pending, in progress, awaiting approval, completed.
Work that would leave the office (send, pay, share) cannot be completed without your approval.

## Whiskers (WhatsApp Task Monitor)
Whiskers reads a **chat export** of your one-to-one chat with Nienke and turns requests into tasks.
It is read only: there is no code that sends or replies, and it has no connection to WhatsApp.

How to use it
1. In WhatsApp open the chat with Nienke, choose Export chat, then Without media (`.txt`, or the `.zip` an iPhone makes).
2. Whiskers tab, choose the file. You get a **preview** of what would happen before anything changes.
3. Export again later and import the new file. Messages imported before are skipped, so nothing is duplicated.

What it does
- English and Dutch.
- Tasks, deadlines, priority and category, with the original message and its date and time attached.
- Uses earlier messages for context ("can you look at it?" after "I finished the Q3 report"), follow-ups and short continuations.
- Reads your own replies in the chat to see what is done or in progress ("Sent it", "ik ben ermee bezig").
- Unclear messages go to Needs review. Nothing unclear becomes a task on its own.
- Daily summary of open tasks from Nienke.
- You can correct it ("Not a task", "It is a task", "Not a duplicate", "Undo status"). It remembers, and you can see and forget what it learned.

Privacy
- Only the exported 1:1 chat. Group chats are refused before anything is read or stored.
- Nienke's messages can create tasks. Your messages are only used for context and status.
- Data stays on this computer (`whiskers.json` in the app data folder). "Start over" deletes it.

Demo mode (default) uses made-up sample exports. Switch to your real export from the Whiskers tab.
