# Live WhatsApp intake through an official WhatsApp Business number (explanation only, not built)

Cat Office does not connect to WhatsApp today. Whiskers reads chat exports you choose, or files in a folder you choose. This page explains what live intake would take. Meta changes these rules, so check the official WhatsApp Business Platform documentation before starting.

## The most important limit
- The official WhatsApp Business Platform only delivers messages that people send **to the business number**.
- It cannot see Nienke's messages to your personal WhatsApp or your existing one-to-one chat.
- So Nienke would have to send her requests to a **new, separate business number**. Her current chat with you stays as it is, and stays invisible to the API.

## What you would need
1. A Meta Business account, and your business verified with Meta (this can take days).
2. A phone number for the Business Platform. It cannot also be in use in a normal WhatsApp account (unless Meta's coexistence option applies to you).
3. An app in the Meta developer console with the WhatsApp product, a WhatsApp Business Account, and a permanent access token from a system user.
4. A **webhook**: a public HTTPS address that Meta calls whenever someone messages that number. A desktop app that is sometimes closed cannot do this.
5. Nienke's own number, saved in a setting, so only messages from her are accepted. Messages from any other number are dropped.

## How it would fit with Cat Office
- A small always-on relay service (a few dozen lines, on a cloud host) receives the webhook, checks Meta's signature, keeps only messages from Nienke's number, and holds them briefly.
- Cat Office asks the relay for new messages over secure HTTPS (outbound only, so no open ports on your computer). It turns them into the same message format the export import uses.
- From there nothing changes: the same Whiskers rules, the same duplicate checks (the WhatsApp message ID makes this exact), unclear requests in Needs review, tasks on the Task Board, Auto-work, and approval.
- Whiskers stays read-only. No sending code is added. We would not use the sending side of the API at all.

## Costs and obligations
- Receiving messages is generally free. Sending is charged, and we would not send. Check Meta's current pricing.
- Messages would pass through Meta and through your relay service. Under GDPR you would need to tell Nienke, set a short retention time, encrypt what is stored, and have a data processing agreement with the host.
- Voice notes, images and files would be ignored, like in exports today.

## What not to do
- Do not use unofficial tools that automate WhatsApp Web or a personal account. They break WhatsApp's terms and can get the number banned.

## Effort
- Your side: business verification, a number, the developer app, and a relay host (about an afternoon, plus waiting for verification).
- Our side: one milestone. The relay, a "Live intake" adapter that reuses the export pipeline, a sender check against Nienke's number, a pause and off switch, and tests with a simulated webhook. No real WhatsApp account is needed for those tests.
