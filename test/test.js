// Runs the page's own signal code against simulated fingertips.  node test/test.js
const fs = require('fs'), path = require('path');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const { Engine } = new Function(html.match(/<script id="dsp">([\s\S]*?)<\/script>/)[1] + ';return PulseDSP')();
let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(6.28318 * rnd());
let failed = 0; const check = (name, ok, info = '') => { if (!ok) failed++; console.log((ok ? 'pass' : 'FAIL') + '  ' + name + '  ' + info); };

function sim({ bpm = 72, secs = 40, amp = 0.015, noise = 0.0015, hrv = 0.03, drift = 0.02, fps = 30, jitter = 0.006, drop = 0.03, redClipped = false, event = () => null }) {
  const e = new Engine(), log = []; let phase = 0, prev = 0, next = 0;
  for (let n = 0; n < secs * fps; n++) {
    const t = n / fps + rnd() * jitter; if (rnd() < drop) continue;
    phase += (t - prev) * (typeof bpm === 'function' ? bpm(t) : bpm) / 60 * (1 + hrv * Math.sin(1.57 * t)); prev = t;
    const p = phase % 1, beat = Math.exp(-(((p - 0.2) / 0.09) ** 2)) + 0.4 * Math.exp(-(((p - 0.5) / 0.1) ** 2)); // main wave + echo
    const k = 1 - amp * beat + drift * Math.sin(0.9 * t) + 0;
    const f = { r: redClipped ? 255 : 190 * (1 + (k - 1) * 0.4 + noise * gauss()), g: 40 * (k + noise * gauss()), b: 25, grid: new Float64Array(16).fill(1).map(() => 1 + 0.004 * gauss()) };
    e.push(t, Object.assign(f, event(t, f)));
    if (t >= next) { next = t + 0.1; log.push({ t, ...e.analyze() }); }
  }
  return log;
}
const first = l => l.find(x => x.bpm !== null), end = l => l[l.length - 1];

for (const bpm of [42, 50, 60, 72, 90, 120, 150, 180, 195]) {
  const l = sim({ bpm }), shown = l.filter(x => x.bpm !== null), worst = Math.max(...shown.map(x => Math.abs(x.bpm - bpm)));
  check(`${bpm} BPM`, shown.length > 50 && worst <= 3, `first at ${first(l)?.t.toFixed(1)}s, worst error ${worst}`);
}
{ const l = sim({ bpm: 75, redClipped: true }); check('red maxed out, green used', Math.abs(end(l).bpm - 75) <= 2, `${end(l).bpm}`); }
{ const l = sim({ bpm: 68, amp: 0.004, noise: 0.0008 }); check('faint pulse', Math.abs(end(l).bpm - 68) <= 3, `${end(l).bpm}`); }
{ const l = sim({ bpm: 80, fps: 20, jitter: 0.02, drop: 0.1 }); check('slow uneven frames', Math.abs(end(l).bpm - 80) <= 3, `${end(l).bpm}`); }
{ const l = sim({ bpm: t => 100 - t / 3, secs: 60 }); check('rate slowing 100 to 80', Math.abs(end(l).bpm - 81) <= 4, `${end(l).bpm}`); }
{ let bad = 0; for (let i = 0; i < 300; i++) if (first(sim({ amp: 0, noise: [0.0008, 0.004, 0.02][i % 3] }))) bad++; check('noise never gives a BPM', bad === 0, `${bad}/300`); }
{ const l = sim({ event: () => ({ r: 90, g: 85, b: 80 }) }); check('no finger', l.every(x => x.state === 'missing' && x.bpm === null)); }
{ const l = sim({ event: t => t > 25 && t < 28 ? { r: 90, g: 85, b: 80 } : null, secs: 50 });
  check('finger lifted: BPM hidden, then 10 s again', l.some(x => x.t < 25 && x.bpm) && l.filter(x => x.t > 25.5 && x.t < 39).every(x => x.bpm === null) && end(l).bpm !== null); }
{ const l = sim({ event: (t, f) => t > 25 && t < 27 ? { g: f.g * (1 + 0.3 * Math.sin(12 * t)), r: f.r * (1 + 0.2 * Math.sin(12 * t)) } : null, secs: 50 });
  check('pressure wobble: says moving, BPM hidden', l.filter(x => x.t > 25.5 && x.t < 27).every(x => x.state === 'moving') && l.filter(x => x.t > 25.5 && x.t < 38).every(x => x.bpm === null) && end(l).bpm !== null); }
{ const l = sim({ event: (t, f) => t > 25 && t < 27 ? { grid: f.grid.map((v, i) => v * (1 + 0.3 * Math.sin(9 * t + i))) } : null });
  check('finger sliding: says moving', l.some(x => x.state === 'moving') && !l.some(x => x.t < 25 && x.state === 'moving')); }
{ const l = sim({}), f = first(l), h = l.find(x => x.state === 'holding'); check('10 s of steady signal first', f.t - h.t >= 9.9, `${(f.t - h.t).toFixed(1)}s`); }
process.exit(failed ? 1 : 0);
