// Michael's tab: "Review pending work". He summarises open tasks and proposes a specialist for each, with a reason.
// He only proposes. Every assignment happens when you press a button here. Uses globals from app.js (agents) and board.js (Board).
const Michael = (() => {
  const $ = id => document.getElementById(id);
  const MC = MichaelCore;
  let last = null;

  const nameOf = id => { const a = agents.find(x => x.id === id); return a ? a.name : 'Unassigned'; };
  const workers = () => agents.filter(MC.isWorker);
  const agentOf = id => agents.find(x => x.id === id);
  const taskOf = id => Board.getTasks().find(t => t.id === id);

  function run() {
    const tasks = Board.getTasks();
    const reviews = typeof Whiskers !== 'undefined' && Whiskers.openReviews ? Whiskers.openReviews().length : 0;
    const res = MC.review({ tasks, agents, now: Date.now(), whiskersReviews: reviews });
    let changed = false;
    for (const it of res.items) if (it.suggestion) { const t = taskOf(it.taskId); if (t && MC.recordProposal(t, it.suggestion, agents, res.at)) changed = true; }
    last = res;
    if (changed) Board.commitTask();
    render();
  }

  function decide(taskId, agentId) {
    const t = taskOf(taskId); if (!t) return;
    const how = MC.confirm(t, agentId, agents, Date.now());
    Board.commitTask();
    Board.toast(how === 'confirmed' ? `Assigned to ${nameOf(agentId)}.` : how === 'changed' ? `Assigned to ${nameOf(agentId)} instead of Michael's suggestion.` : 'Kept unassigned.');
    render();
  }

  function row(it) {
    const t = taskOf(it.taskId); if (!t) return null;
    const sug = it.suggestion, sg = t.suggestion;
    const cur = agentOf(it.assignee);
    const tags = h('div', { class: 'mtags' },
      it.source ? h('span', { class: 'tag wa', text: it.source }) : h('span', { class: 'tag', text: 'Board task' }),
      h('span', { class: 'tag', text: it.status === 'pending' ? 'Pending' : it.status === 'in_progress' ? 'In progress' : 'Awaiting approval' }),
      it.dueText ? h('span', { class: it.dueDays < 0 ? 'over' : '', text: it.dueText }) : h('span', { text: 'No deadline' }),
      it.followUp ? h('span', { class: 'tag rem', text: 'Needs follow-up' }) : null,
      it.reminder ? h('span', { class: 'tag rem', text: 'Reminder' }) : null,
      h('span', { class: 'who' }, Board.avatar(cur), cur ? cur.name : 'Unassigned'));
    const head = h('div', {}, h('span', { class: 'mt', text: it.title, onclick: () => Board.go(it.taskId) }), tags);
    if (it.locked) {
      return h('div', { class: 'mrow', 'data-task': it.taskId }, head,
        h('div', { class: 'mwhy', text: `Already with ${cur ? cur.name : 'a cat'}${it.status === 'awaiting_approval' ? ', waiting for your approval' : ', being worked on'}. No change proposed.` }));
    }
    const decided = sg && ['confirmed', 'changed', 'assigned', 'kept'].includes(sg.state);
    if (decided) {
      return h('div', { class: 'mrow', 'data-task': it.taskId }, head,
        h('div', { class: 'done', text: sg.state === 'confirmed' ? `You confirmed ${nameOf(sg.chosen)}.` : sg.state === 'changed' ? `You chose ${nameOf(sg.chosen)} instead of Michael's suggestion.` : sg.state === 'assigned' ? `You assigned it to ${nameOf(sg.chosen)}.` : 'You kept it unassigned.' }),
        sg.reason ? h('div', { class: 'mwhy', text: 'Michael\'s reason: ' + sg.reason }) : null);
    }
    const sugAgent = sug && agentOf(sug.agentId);
    const sel = h('select', { class: 'mselect' }, h('option', { value: '', text: 'Unassigned' }), workers().map(a => h('option', { value: a.id, selected: sugAgent ? a.id === sugAgent.id : a.id === it.assignee, text: a.name })));
    const btn = h('button', { class: 'btn small go mconfirm', onclick: () => decide(it.taskId, sel.value), text: '' });
    const keep = h('button', { class: 'btn small ghost mkeep', onclick: () => decide(it.taskId, ''), text: 'Keep unassigned' });
    const label = () => {
      const v = sel.value;
      btn.textContent = !v ? 'Keep unassigned' : sugAgent && v === sugAgent.id ? `Confirm ${nameOf(v)}` : v === it.assignee ? `Keep ${nameOf(v)}` : sugAgent ? `Assign ${nameOf(v)} instead` : `Assign ${nameOf(v)}`;
      keep.hidden = !v;
    };
    sel.onchange = label; label();
    return h('div', { class: 'mrow', 'data-task': it.taskId }, head,
      h('div', { class: 'mwhy' }, h('b', { text: sugAgent ? `Michael suggests ${sugAgent.name}${sug.confidence === 'clear' ? '' : ' (check this one)'}. ` : 'Michael has no suggestion. ' }), sug ? sug.reason : ''),
      h('div', { class: 'mctl' }, sel, btn, keep));
  }

  function render() {
    const root = $('viewMichael'); if (!root) return;
    const kids = [
      h('div', { class: 'mhead' }, h('h2', { text: 'Michael, Office Manager' }),
        h('button', { id: 'mReview', class: 'btn go', onclick: run, text: 'Review pending work' })),
      h('p', { class: 'mhint', text: 'Michael looks at your open tasks, deadlines and follow-ups, and proposes a specialist for each task. He only proposes. Nothing is assigned until you confirm or change it.' }),
    ];
    kids.push(h('div', { id: 'autoSlot' }));
    if (!last) kids.push(h('div', { class: 'mcard' }, h('p', { style: { margin: 0 }, text: 'Press "Review pending work" to see where things stand.' })));
    else {
      kids.push(h('div', { class: 'mcard', id: 'mSummary' }, h('h3', { text: 'Where things stand' }), h('ul', {}, MC.lines(last.summary).map(l => h('li', { text: l })))));
      const rows = last.items.map(row).filter(Boolean);
      kids.push(h('h3', { style: { margin: '0 0 8px' }, text: `Proposals (${last.items.filter(i => !i.locked).length} to decide)` }));
      kids.push(...(rows.length ? rows : [h('div', { class: 'mcard', text: 'No open tasks.' })]));
    }
    root.replaceChildren(...kids);
    if (typeof Autowork !== 'undefined') Autowork.renderCard();
  }

  function showTab(andRun) {
    ['viewOffice', 'viewBoard', 'viewWhiskers'].forEach(id => { const el = $(id); if (el) el.hidden = true; });
    $('viewMichael').hidden = false; $('addBtn').style.display = 'none';
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.id === 'tabMichael'));
    Board.closeDrawer();
    if (andRun || !last) run(); else render();
  }

  function init() { $('tabMichael').onclick = () => showTab(false); render(); }
  return { init, showTab, run, render, last: () => last, refreshCounts: () => {} };
})();
