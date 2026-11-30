// Demo data only. Nothing here is real: names and addresses are made up.
function makeDemoTasks(now) {
  const H = 3600e3, D = 24 * H;
  const pad = x => String(x).padStart(2, '0');
  const day = n => { const d = new Date(now + n * D); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const ev = (ago, text) => ({ t: now - ago, text });
  const base = {
    description: '', notes: '', assignee: '', priority: 'Normal', due: '',
    external: true, output: '', proposedAction: '', feedback: '', history: [],
  };
  return [
    { ...base, id: 'd1', title: 'Follow up with Sunrise Travel about the quote', category: 'Follow-ups',
      assignee: 'a1', status: 'pending', priority: 'High', due: day(1),
      description: 'They promised a quote last Tuesday. Friendly nudge, ask for a date.',
      history: [ev(2 * D, 'Task created')] },
    { ...base, id: 'd2', title: 'Sort March receipts into folders', category: 'Invoices & receipts',
      assignee: 'a3', status: 'pending', external: false, due: day(3),
      description: 'Group by supplier, rename as YYYY-MM-DD supplier amount.',
      history: [ev(1 * D, 'Task created')] },
    { ...base, id: 'd3', title: 'Rename and file signed contracts', category: 'Documents',
      assignee: 'a3', status: 'pending', external: false,
      notes: 'Folder: Contracts / 2026. Keep the original file name in brackets.',
      history: [ev(3 * H, 'Task created')] },
    { ...base, id: 'd4', title: 'Compare 5 tender portals for corporate training', category: 'Research',
      assignee: 'a2', status: 'pending', external: false, due: day(5),
      history: [ev(5 * H, 'Task created')] },
    { ...base, id: 'd5', title: 'Draft LinkedIn post from last week\'s webinar notes', category: 'Content',
      assignee: 'a2', status: 'in_progress', priority: 'Normal', due: day(2), external: true,
      description: 'Strong first line, three short paragraphs, one takeaway.',
      output: 'Draft in progress...\n\nFirst line idea: "Most meetings fail before they start."',
      history: [ev(2 * D, 'Task created'), ev(2 * H, 'Pixel started working')] },
    { ...base, id: 'd6', title: 'Payment reminder for invoice #1042 (Acme BV)', category: 'Invoices & receipts',
      assignee: 'a1', status: 'awaiting_approval', priority: 'High', due: day(0),
      description: 'Invoice is 14 days overdue. Polite but clear.',
      output: 'Subject: Friendly reminder, invoice #1042\n\nHi team at Acme,\n\nA quick note that invoice #1042 (EUR 1,850) was due on the 16th and we have not seen the payment yet. Could you let me know when to expect it?\n\nThank you, and have a great week.\n\nBest,\nNienke',
      proposedAction: 'Send this email to accounts@acme.example',
      history: [ev(3 * D, 'Task created'), ev(1 * D, 'Mochi started working'), ev(20 * H, 'Work ready for your review')] },
    { ...base, id: 'd7', title: 'Reply to conference organiser about the speaker slot', category: 'Follow-ups',
      assignee: 'a1', status: 'awaiting_approval', due: day(1),
      output: 'Hi Sam,\n\nThank you for the invitation. I would be glad to speak. The 14:00 slot works for me. Could you send the room, the tech check time and the speaker brief?\n\nBest,\nNienke',
      proposedAction: 'Send this reply to sam@conference.example',
      history: [ev(2 * D, 'Task created'), ev(4 * H, 'Work ready for your review')] },
    { ...base, id: 'd8', title: 'Summarize 3 articles on board governance', category: 'Research',
      assignee: 'a2', status: 'completed', external: false,
      output: '1. Boards that review risk quarterly catch issues 2x earlier.\n2. Independent directors add most value when they own one clear topic.\n3. Short, written board packs beat long slide decks.',
      history: [ev(4 * D, 'Task created'), ev(3 * D, 'Pixel started working'), ev(3 * D - H, 'Work ready for your review'), ev(2 * D, 'Approved by you.')] },
    { ...base, id: 'd9', title: 'Content calendar for next week', category: 'Content',
      assignee: 'a2', status: 'completed',
      output: 'Mon: carousel on meeting hygiene\nWed: webinar recap post\nFri: personal story post',
      proposedAction: 'Save the calendar to your Drive folder',
      history: [ev(5 * D, 'Task created'), ev(4 * D, 'Approved by you. Demo mode: nothing was actually sent or changed.')] },
  ];
}
if (typeof module !== 'undefined') module.exports = { makeDemoTasks };
