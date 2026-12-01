// Procedural cartoon cat + office drawing. Thick outlines, flat bright colors.
const INK = '#3a2a4d';

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function outline(ctx, fill) { ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = INK; ctx.lineJoin = 'round'; ctx.stroke(); }

function drawFloor(ctx, W, H) {
  for (let y = 0; y < H; y += 40) for (let x = 0; x < W; x += 40) {
    ctx.fillStyle = ((x + y) / 40) % 2 ? '#f2d9a8' : '#ecce98';
    ctx.fillRect(x, y, 40, 40);
  }
  ctx.fillStyle = '#9d7fd6'; ctx.fillRect(0, 0, W, 70);
  ctx.fillStyle = INK; ctx.fillRect(0, 66, W, 6);
  for (let x = 60; x < W; x += 200) { rr(ctx, x, 12, 90, 44, 8); outline(ctx, '#bfe3ff'); }
}

function drawPlant(ctx, x, y) {
  rr(ctx, x - 16, y, 32, 28, 6); outline(ctx, '#d9703c');
  for (const a of [-0.6, 0, 0.6]) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.beginPath(); ctx.ellipse(0, -22, 9, 24, 0, 0, Math.PI * 2); outline(ctx, '#5bbf6a'); ctx.restore();
  }
}

function drawDesk(ctx, x, y, working, t, kind) {
  rr(ctx, x - 70, y, 140, 50, 10); outline(ctx, '#c98b5b');
  rr(ctx, x - 26, y - 46, 52, 40, 6); outline(ctx, working ? '#8affc1' : '#5a5a7a');
  if (kind === 'manager') {
    // a checklist: the office manager keeps track of everything
    ctx.fillStyle = INK;
    for (let i = 0; i < 3; i++) { ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.strokeRect(x - 20, y - 38 + i * 11, 7, 7); ctx.fillRect(x - 8, y - 36 + i * 11, 22 - i * 4, 3); }
    ctx.strokeStyle = '#2d7a46'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x - 19, y - 34); ctx.lineTo(x - 17, y - 31); ctx.lineTo(x - 13, y - 38); ctx.stroke();
  } else if (kind === 'transcriber') {
    // a little sound wave: it dances while the cat is listening, and rests flat otherwise
    ctx.fillStyle = INK;
    for (let i = 0; i < 7; i++) { const hgt = working ? 6 + Math.abs(Math.sin(t / 130 + i * 1.3)) * 22 : 4; ctx.fillRect(x - 21 + i * 6.5, y - 26 - hgt / 2, 4, hgt); }
  } else if (working) {
    ctx.fillStyle = INK;
    for (let i = 0; i < 3; i++) ctx.fillRect(x - 18, y - 38 + i * 10, 14 + ((t / 150 + i * 5) % 20), 4);
  }
  rr(ctx, x - 10, y - 8, 20, 8, 3); outline(ctx, '#aaa');
}

function drawCat(ctx, x, y, color, state, t, selected, kind) {
  const bob = state === 'working' ? Math.sin(t / 90) * 3 : state === 'idle' ? Math.sin(t / 600) * 1.5 : Math.sin(t / 200) * 5;
  ctx.save(); ctx.translate(x, y + bob);
  if (selected) { ctx.beginPath(); ctx.ellipse(0, 48, 56, 12, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,209,102,.8)'; ctx.fill(); }
  // tail
  ctx.beginPath(); ctx.moveTo(30, 30); ctx.quadraticCurveTo(66, 20 + Math.sin(t / 300) * 10, 52, -6); ctx.lineWidth = 12; ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.stroke();
  ctx.lineWidth = 6; ctx.strokeStyle = color; ctx.stroke();
  // body
  ctx.beginPath(); ctx.ellipse(0, 28, 34, 28, 0, 0, Math.PI * 2); outline(ctx, color);
  // belly
  ctx.beginPath(); ctx.ellipse(0, 36, 18, 16, 0, 0, Math.PI * 2); ctx.fillStyle = '#fff6e5'; ctx.fill();
  // headphone band (behind the ears and head, peeking out between the ears)
  if (kind === 'transcriber') { ctx.beginPath(); ctx.arc(0, -6, 44, Math.PI * 1.08, Math.PI * 1.92); ctx.lineWidth = 9; ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.stroke(); ctx.lineWidth = 4; ctx.strokeStyle = '#2a9d8f'; ctx.stroke(); }
  // ears
  for (const s of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(s * 34, -14); ctx.lineTo(s * 30, -48); ctx.lineTo(s * 8, -26); ctx.closePath(); outline(ctx, color);
    ctx.beginPath(); ctx.moveTo(s * 28, -22); ctx.lineTo(s * 27, -38); ctx.lineTo(s * 15, -26); ctx.closePath(); ctx.fillStyle = '#ffb3c6'; ctx.fill();
  }
  // head
  ctx.beginPath(); ctx.ellipse(0, -6, 38, 32, 0, 0, Math.PI * 2); outline(ctx, color);
  // eyes
  const blink = state === 'idle' && (t % 4000) < 120;
  for (const s of [-1, 1]) {
    if (state === 'idle' || blink) { ctx.beginPath(); ctx.arc(s * 14, -6, 7, 0.1 * Math.PI, 0.9 * Math.PI); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke(); }
    else { ctx.beginPath(); ctx.ellipse(s * 14, -6, 7, 9, 0, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
      ctx.beginPath(); ctx.arc(s * 14 + 1, -5, 4, 0, Math.PI * 2); ctx.fillStyle = INK; ctx.fill(); }
  }
  // round glasses for the office manager
  if (kind === 'manager') {
    ctx.lineWidth = 3; ctx.strokeStyle = INK;
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 14, -6, 11, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fill(); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-3, -7); ctx.lineTo(3, -7); ctx.stroke();
  }
  // nose + mouth + whiskers
  ctx.beginPath(); ctx.moveTo(-4, 6); ctx.lineTo(4, 6); ctx.lineTo(0, 11); ctx.closePath(); ctx.fillStyle = '#ff6b8b'; ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, 11); ctx.quadraticCurveTo(-5, 18, -10, 14); ctx.moveTo(0, 11); ctx.quadraticCurveTo(5, 18, 10, 14); ctx.lineWidth = 2.5; ctx.strokeStyle = INK; ctx.stroke();
  for (const s of [-1, 1]) for (const dy of [0, 7]) { ctx.beginPath(); ctx.moveTo(s * 22, 6 + dy); ctx.lineTo(s * 44, 2 + dy * 1.4); ctx.lineWidth = 2; ctx.stroke(); }
  // bow tie for the office manager
  if (kind === 'manager') {
    for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(0, 27); ctx.lineTo(s * 15, 20); ctx.lineTo(s * 15, 34); ctx.closePath(); outline(ctx, '#c1121f'); }
    ctx.beginPath(); ctx.arc(0, 27, 4.5, 0, Math.PI * 2); outline(ctx, '#e5383b');
  }
  // headphone cups and a tiny microphone
  if (kind === 'transcriber') {
    for (const s of [-1, 1]) { rr(ctx, s * 39 - 8, -18, 16, 30, 7); outline(ctx, '#2a9d8f'); ctx.beginPath(); ctx.arc(s * 39, -3, 3, 0, Math.PI * 2); ctx.fillStyle = '#e9fff9'; ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(-39, 10); ctx.quadraticCurveTo(-36, 26, -16, 22); ctx.lineWidth = 3; ctx.strokeStyle = INK; ctx.stroke();
    ctx.beginPath(); ctx.arc(-14, 22, 5, 0, Math.PI * 2); outline(ctx, '#ff6b8b');
  }
  // paws on keyboard
  if (state === 'working') for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * 18, 52 + Math.sin(t / 70 + s) * 3, 11, 8, 0, 0, Math.PI * 2); outline(ctx, color); }
  // status bubbles
  ctx.font = 'bold 20px sans-serif'; ctx.fillStyle = INK;
  if (state === 'idle') ctx.fillText('z', 36, -40 - ((t / 40) % 14));
  if (state === 'alert') {
    ctx.beginPath(); ctx.arc(40, -54, 15, 0, Math.PI * 2); outline(ctx, '#ff6b8b');
    ctx.font = 'bold 20px sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText('!', 40, -47); ctx.textAlign = 'start';
  }
  if (state === 'done') { ctx.fillStyle = '#ff6b8b'; ctx.fillText('♥', -8, -62 - ((t / 30) % 10)); }
  if (kind === 'transcriber' && state === 'working') { ctx.fillStyle = INK; ctx.fillText('♪', 46, -50 - ((t / 50) % 16)); ctx.fillText('♫', -58, -44 - (((t + 400) / 60) % 14)); }
  ctx.restore();
}
