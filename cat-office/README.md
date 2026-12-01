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
- Tells apart tasks for you, for a co-worker (for example John), for both of you, shared ("we", "let's"), Nienke's own to-dos, and general discussion. Only real requests become tasks. Her own plans and general talk are logged and can be corrected with one click.
- Long exports: by default only recent messages are imported (the shortest of 30, 90 or 180 days that has at least 100 messages). Older messages are ignored, not read and not stored. You can choose "everything".
- Status from your replies is applied only when the reply names the task, or is a very short "Done" right after a single request. Anything less certain is ignored or asked.
- Reminders ("don't forget", "remember to") get a light Reminder tag. It is not a priority and changes nothing else.
- Older tasks: open tasks with no news for a number of days (you choose: 3 to 90, or off) are flagged "Needs follow-up". This is only a flag.
  Nothing is completed or archived automatically. For each one you choose: keep waiting, mark completed, or archive (archived is not completed, and can be restored).
- Daily summary of open tasks from Nienke, with co-workers' tasks listed separately.
- You can correct it ("Not a task", "It is a task", "Not a duplicate", "Undo status"). It remembers, and you can see and forget what it learned.

Privacy
- Only the exported 1:1 chat. Group chats are refused before anything is read or stored.
- Nienke's messages can create tasks. Your messages are only used for context and status.
- Data stays on this computer (`whiskers.json` in the app data folder). "Start over" deletes it.

Demo mode (default) uses made-up sample exports. Switch to your real export from the Whiskers tab.

## Echo (Transcriber)

Echo is a worker cat that turns speech in an audio or video file (MP3, M4A, WAV, MP4 and more) into text, in English or Dutch.
It uses local Whisper, so recordings and transcripts stay on your computer. The text becomes the task's output, with options to copy it or save it as a `.txt` file.
One-time setup (Windows, Mac, Linux) and the privacy details are in [transcribe/README.md](transcribe/README.md).

## One office, one board: intake to approval (milestone 1)

Cat Office works as one virtual office with one shared Task Board. The first complete workflow:

1. **Collect.** Whiskers reads the WhatsApp chat export you choose and turns requests into tasks. Unclear messages stay in **Needs review** until you decide.
2. **Assign.** Open the **Michael** tab (or click Michael in the office) and press **Review pending work**.
   Michael summarises open tasks, deadlines and follow-ups, and proposes a specialist for each task, with the reason.
   You **confirm**, **change** or **keep it unassigned**. Michael never assigns anything himself.
3. **Prepare.** Open the task on the Task Board and press Start work. The assigned cat puts its draft on the board.
   The task shows its source, assignee, deadline, status and full activity history.
4. **Review and approve.** You see the complete draft, the recipient, the destination and the proposed external action.
   - **Step 1: Approve draft.** You reviewed this exact version.
   - **Step 2: Approve sending.** A separate click, only for tasks with an external action. It needs a recipient or destination.
   - If anything in the approved package changes (draft, recipient, destination or proposed action), the approval is cancelled and you review the complete revised version again. Running the task again or sending it back also cancels it.
   - **External execution is disabled in this milestone.** Approving only records your decision on the board. Nothing is ever sent.

### Try it (demo)
Windows (Command Prompt, in the cat-office folder). Demo mode makes the cats write placeholder drafts, so the claude CLI is not needed:
```
set CAT_DEMO=1
npm start
```
Mac or Linux: `npm run start:demo`.

1. Whiskers tab: stay in demo mode to import the made-up chat, or switch to your real export and choose a chat export (preview first, then import).
2. Michael tab: **Review pending work**, then confirm or change the proposals.
3. Task board: open a task, **Start work** (demo cats write placeholder drafts with a recipient and destination).
4. Review the complete draft. Try **Edit draft** after step 1 and watch the approval get cancelled.
5. Approve in two steps. The card then shows "Send approved, not sent".

### Mochi and email
Mochi starts **not connected** to any email. This version has no email or sign-in code at all.
When email is built (a separate milestone), it will use the provider's secure sign-in, show you the verified address before reading any mail,
let you disconnect or switch accounts, read only the account you personally connect, start read-only, and save drafts inside Cat Office.

## Watch an export folder (optional)

Instead of choosing every export by hand, you can let Whiskers watch one folder. It is off until you turn it on.

1. Whiskers tab: switch to your real export (folder watching is not available in demo mode).
2. **Your name in WhatsApp exports:** type your name the way it appears in your export files, then Add. This is a setting on your computer. It is not stored in the code.
3. **Choose folder...** and pick the Windows folder where you save your exports (for example `C:\Users\you\Documents\WhatsApp exports`).
4. Save a new WhatsApp export (.zip or .txt) in that folder while Cat Office is open. Within a few seconds Whiskers shows it under **Found in your folder**.
5. **Preview and import** opens the usual preview with the task suggestions. Nothing is imported until you press Import. Unclear requests stay in **Needs review**.

What is accepted:
- **Accepted:** exactly two people, Nienke and one of your names (the one-to-one chat).
- **Asked first:** the participants cannot be verified (for example your name is not set, or you appear under a different name). Nothing is processed until you confirm. You can also tell Whiskers to remember that name.
- **Ignored:** group chats, chats without Nienke, and files that are not WhatsApp exports. Nothing from them is read, kept or turned into tasks. Only the fact that they were ignored is remembered (by a fingerprint of the file, not its name or text).

Same export twice: a file with the same content is recognised and not offered again. If a different file contains messages you already imported, the usual duplicate checks apply, so the preview shows only what is new.

Control:
- **Pause / Resume**, **Turn off / Turn on**, **Check folder now**, **Change folder**, **Forget folder**.
- Files that were already in the folder before you turned watching on are not opened by themselves. **Check folder now** looks at them.
- Whiskers stays read-only. It only reads files in that one folder (no sub-folders, no links). It never changes, moves, renames or deletes anything there, and it cannot send or reply to anything.
- It only works while Cat Office is open.

## Auto-work (Michael starts the work)

Auto-work is off until you turn it on in the **Michael** tab. While Cat Office is open, Michael checks the Task Board every few seconds.
For each **new, clear, eligible** task he assigns the right cat (with the reason in the activity history) and starts the work. The cat prepares a draft, research or a document.

- **Where results go:** every result stops in **Awaiting approval**, with the full result and the proposed action, and an alert in the Alerts bell. You review and approve in the usual two steps. Changing the draft, recipient or action clears the approval. Auto-work never approves, completes or sends anything. External actions are disabled in this version.
- **You are in control:** Turn on, Pause, Resume, Turn off. Choose which task categories it may handle (Admin, Invoices & receipts, Follow-ups, Documents, Research, Content).
- **Only new tasks:** tasks that were already on the board when you turned it on are left alone (the card tells you how many). **Also handle them** lets you include them on purpose.
- **Needs your input:** a task is not started and is shown as "Needs your input" (Michael tab, board filter, alert) when it is ambiguous (inferred from indirect wording), needs access (a login, inbox, attachment or private file), has no clear specialist, needs a recording only you can choose, or when the work fails or is cut off. Choose **Try again** (up to 3 attempts) or **I will handle it**.
- **Not started twice:** the claim is saved on the task before the work starts. If Cat Office is closed mid-work, the task comes back as "Needs your input: interrupted" and is not started again by itself. A finished task is never run again.
- **Left alone:** tasks for a co-worker, personal reminders, tasks in categories you switched off.
- **Separate from WhatsApp:** Auto-work only works on Board tasks. Whiskers (export import and folder watching) is unchanged. Unclear chat messages still wait in Needs review. For live WhatsApp see [docs/live-whatsapp-intake.md](docs/live-whatsapp-intake.md).

To try it with the demo cats (Windows): `set CAT_DEMO=1` then `npm start`. Turn on Auto-work in the Michael tab, then import a chat export in the Whiskers tab, and watch the tasks reach Awaiting approval.

