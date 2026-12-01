// Stand-in for the Whisper engine. Used by demo mode (CAT_DEMO=1) and by the tests. It speaks the same
// line protocol as transcribe.py, but only prints placeholder text and never reads the file.
// Test switches (environment): FAKE_MODE = ok | slow | error-<code> | crash | silent-exit | check-nomodel | check-nopackage
const args = process.argv.slice(2);
const get = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };
const mode = process.env.FAKE_MODE || 'ok';
const out = o => process.stdout.write(JSON.stringify(o) + '\n');

if (args.includes('--check')) {
  out({ type: 'check', python: 'demo', faster_whisper: mode === 'check-nopackage' ? null : 'demo', model: get('--model'), model_ok: mode !== 'check-nomodel' });
  process.exit(0);
}
const lang = get('--language');
const detected = lang === 'auto' || !lang ? (process.env.FAKE_LANG || 'en') : lang;
const TEXT = {
  en: ['Hello, this is a demo transcript.', 'It is placeholder text, not your recording.', 'After a long pause a new paragraph starts.', 'The end.'],
  nl: ['Hallo, dit is een demo transcript.', 'Het is tekst als voorbeeld, niet uw opname.', 'Na een lange pauze begint een nieuwe alinea.', 'Het einde.'],
};
const lines = TEXT[detected] || TEXT.en;
const starts = [0, 3, 9, 12], ends = [2.5, 6, 11, 13];
const gap = Number(process.env.FAKE_DELAY_MS || 120);
let i = 0;
out({ type: 'stage', stage: 'loading' });
if (mode.startsWith('error-')) { out({ type: 'error', code: mode.slice(6), message: 'x' }); process.exit(2); }
if (mode === 'crash') { process.stderr.write('Traceback: something broke\n'); process.exit(1); }
if (mode === 'silent-exit') process.exit(0);
setTimeout(() => {
  out({ type: 'info', language: detected, probability: Number(process.env.FAKE_PROB || 0.97), duration: 13 });
  out({ type: 'stage', stage: 'transcribing' });
  const tick = () => {
    if (i < lines.length) { out({ type: 'segment', start: starts[i], end: ends[i], text: ' ' + lines[i] + ' ' }); i++; setTimeout(tick, mode === 'slow' ? 1500 : gap); }
    else { out({ type: 'done', segments: lines.length }); process.exit(0); }
  };
  tick();
}, gap);
