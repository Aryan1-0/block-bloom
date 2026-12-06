// Block Bloom — punchy synthesized SFX + upbeat generated music (Web Audio, no files, works offline)
let ctx = null, master, sfxBus, musicBus, verb, noiseBuf;
let sfxOn = true, musicOn = true, musicTimer = null, step = 0, nextT = 0;

function ac() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 6; comp.attack.value = 0.002; comp.release.value = 0.12;
    master = ctx.createGain(); master.gain.value = 1.0;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = 1.0; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
    verb = ctx.createConvolver(); verb.buffer = impulse(0.7, 3.5); // short room, not a cathedral
    const vg = ctx.createGain(); vg.gain.value = 0.18; verb.connect(vg).connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
function impulse(sec, decay) {
  const len = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const data = b.getChannelData(ch); for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
  return b;
}

// one oscillator note with a punchy envelope
function osc({ f = 440, to = null, type = 'square', dur = 0.1, vol = 0.2, at = 0, attack = 0.002, rev = 0, lp = 0, bus = null, t0 = null, slide = 'exp', force = false }) {
  if (!force && !sfxOn) return;
  const a = ac(); if (!a) return;
  const t = (t0 ?? a.currentTime) + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (to) (slide === 'lin' ? o.frequency.linearRampToValueAtTime(to, t + dur) : o.frequency.exponentialRampToValueAtTime(to, t + dur));
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(vol, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let out = g;
  if (lp) { const fl = a.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; g.connect(fl); out = fl; }
  o.connect(g); out.connect(bus || sfxBus);
  if (rev) { const s = a.createGain(); s.gain.value = rev; out.connect(s).connect(verb); }
  o.start(t); o.stop(t + dur + 0.03);
}
function nz({ dur = 0.08, vol = 0.2, at = 0, type = 'highpass', f = 2000, to = null, q = 0.8, bus = null, t0 = null, force = false }) {
  if (!force && !sfxOn) return;
  const a = ac(); if (!a) return;
  const t = (t0 ?? a.currentTime) + at;
  const s = a.createBufferSource(); s.buffer = noiseBuf;
  const fl = a.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
  if (to) fl.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(fl).connect(g).connect(bus || sfxBus);
  s.start(t, Math.random() * 0.8); s.stop(t + dur + 0.02);
}
// bright "pop" note: square + sine sub, with a quick pitch blip at the start
function pop(f, at = 0, vol = 0.16, dur = 0.14) {
  osc({ f: f * 1.5, to: f, type: 'square', dur: 0.025, vol: vol * 0.8, at, lp: 6000 });
  osc({ f, type: 'square', dur, vol, at: at + 0.02, lp: 5000, rev: 0.12 });
  osc({ f: f * 2, type: 'triangle', dur: dur * 0.8, vol: vol * 0.5, at: at + 0.02 });
}

// major scale for rising combos
// clear-run shapes (scale steps) and small key shifts, picked at random so clears don't sound copy-pasted
const RUNS = [[0, 1, 2, 3, 4, 5, 6], [0, 2, 4, 2, 4, 6, 7], [0, 2, 1, 3, 2, 4, 5], [4, 2, 0, 2, 4, 5, 7], [0, 4, 2, 5, 3, 6, 7]];
const KEYS = [1, 1.0595, 1.1225, 0.9439];
let lastRun = -1;
const SCALE = [523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77, 1046.5, 1174.66, 1318.51, 1396.91, 1567.98, 1760.0];

// ---------- voice callouts (recorded clips in assets/voice, decoded once, played through the sfx chain) ----------
const VOICES = ['great', 'excellent', 'amazing', 'outstanding', 'phenomenal', 'superb', 'wow', 'insane', 'legendary', 'unreal', 'stunning', 'dazzling', 'level_up', 'new_highscore'];
const voiceBuf = {};
export const VOICE_STYLE = 'hype'; // processed announcer set in assets/voice/hype (also: 'sweet', '' = plain)
let voiceLoading = false, voiceSrc = null, voicePri = -1, voiceEnd = 0;
function loadVoices() {
  if (voiceLoading || !ctx) return;
  voiceLoading = true;
  VOICES.forEach((n) => fetch(`assets/voice/${VOICE_STYLE ? VOICE_STYLE + '/' : ''}${n}.mp3`).then((r) => r.arrayBuffer())
    .then((b) => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then((buf) => { voiceBuf[n] = buf; }).catch(() => {}));
}
// say(name, delay, priority): a bigger moment cuts off a smaller one; equal/smaller ones wait their turn or are skipped
export function say(name, delay = 0, pri = 1) {
  if (!sfxOn) return;
  const a = ac(); if (!a) return;
  loadVoices();
  const buf = voiceBuf[name]; if (!buf) return;
  const t = a.currentTime + delay;
  if (voiceSrc && t < voiceEnd) {
    if (pri <= voicePri) return;
    try { voiceSrc.stop(t); } catch {}
  }
  const s = a.createBufferSource(); s.buffer = buf;
  const g = a.createGain(); g.gain.value = 0.95;
  const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110; // keep the low end for the impacts
  s.connect(hp).connect(g).connect(master);
  const sv = a.createGain(); sv.gain.value = 0.12; g.connect(sv).connect(verb); // a touch of room so it sits in the mix
  s.start(t);
  voiceSrc = s; voicePri = pri; voiceEnd = t + buf.duration;
  s.onended = () => { if (voiceSrc === s) { voiceSrc = null; voicePri = -1; } };
  duck((delay + buf.duration) * 1000 + 250);
}

export function unlockAudio() { ac(); loadVoices(); if (musicOn) startMusic(); }
export function setSoundEnabled(v) { sfxOn = v; }
export function setMusicEnabled(v) { musicOn = v; if (v) { if (ctx) startMusic(); } else stopMusic(); }

export const sfx = {
  pick()  { osc({ f: 600, to: 1200, type: 'square', dur: 0.06, vol: 0.12, lp: 4000 }); },
  hover() { osc({ f: 2200, type: 'square', dur: 0.018, vol: 0.035, lp: 6000 }); },
  place(cells = 4) {
    const v = 0.93 + Math.random() * 0.14;                                         // slight random pitch per drop
    osc({ f: 260 * v, to: 55, type: 'sine', dur: 0.12, vol: 0.7 });               // thump
    osc({ f: 180 * v, to: 90, type: 'square', dur: 0.05, vol: 0.18, lp: 1500 });   // body
    nz({ dur: 0.04, vol: 0.35, type: 'bandpass', f: 3000 + Math.random() * 1200, q: 1.2 }); // click
    osc({ f: (700 + cells * 40) * v, type: 'square', dur: 0.05, vol: 0.06, at: 0.01, lp: 5000 });
  },
  invalid() {
    osc({ f: 160, type: 'sawtooth', dur: 0.09, vol: 0.14, lp: 1200 });
    osc({ f: 120, type: 'sawtooth', dur: 0.14, vol: 0.14, at: 0.09, lp: 1200 });
  },
  clear(lines, combo) {
    // a melodic run that changes every time: random pattern + key, never the same pattern twice in a row;
    // each combo step still starts the run higher
    const start = Math.min((Math.max(1, combo) - 1) * 2, 6);
    const n = Math.min(3 + lines, 7);
    let pi; do pi = Math.floor(Math.random() * RUNS.length); while (pi === lastRun && RUNS.length > 1);
    lastRun = pi;
    const key = KEYS[Math.floor(Math.random() * KEYS.length)], gap = 0.038 + Math.random() * 0.016;
    for (let i = 0; i < n; i++) {
      const step = RUNS[pi][i % RUNS[pi].length] + Math.floor(i / RUNS[pi].length) * 2;
      pop(SCALE[Math.min(start + step, SCALE.length - 1)] * key, i * gap, 0.14, 0.12);
    }
    if (lines >= 2) [0, 4].forEach((s2, j) => osc({ f: SCALE[Math.min(start + n + s2, SCALE.length - 1)] * key, type: 'triangle', dur: 0.35, vol: 0.07, at: n * gap + j * 0.02, rev: 0.3 })); // shimmer on top
    nz({ dur: 0.25, vol: 0.18, type: 'highpass', f: 2500, to: 9000, at: 0.02 });   // sweep
    osc({ f: 150, to: 40, type: 'sine', dur: 0.25, vol: 0.6 });                     // impact
    if (lines >= 2) { nz({ dur: 0.35, vol: 0.3, type: 'lowpass', f: 1200, to: 200 }); osc({ f: 90, to: 30, type: 'sine', dur: 0.4, vol: 0.7, at: 0.02 }); }
  },
  praise(level = 1) {
    const roots = [523.25, 587.33, 659.25, 783.99];
    const r = roots[Math.min(level, 3)];
    [[1, 0], [1.25, 0.07], [1.5, 0.14], [2, 0.21]].forEach(([m, at]) => {
      osc({ f: r * m, type: 'sawtooth', dur: 0.18, vol: 0.09, at, lp: 4500, rev: 0.15 });
      osc({ f: r * m * 1.005, type: 'square', dur: 0.18, vol: 0.06, at, lp: 4000 });
    });
    osc({ f: r * 2, type: 'square', dur: 0.45, vol: 0.09, at: 0.28, lp: 4500, rev: 0.25 });
    osc({ f: r * 2.5, type: 'square', dur: 0.45, vol: 0.06, at: 0.28, lp: 4500 });
  },
  coin() {
    osc({ f: 987.77, type: 'square', dur: 0.06, vol: 0.09, lp: 7000 });
    osc({ f: 1318.51, type: 'square', dur: 0.2, vol: 0.09, at: 0.06, lp: 7000, rev: 0.1 });
  },
  deal(i = 0) { osc({ f: 400 + i * 150, to: 800 + i * 200, type: 'square', dur: 0.05, vol: 0.05, at: i * 0.06, lp: 3000 }); },
  achievement() {
    [783.99, 987.77, 1174.66, 1567.98].forEach((f, i) => pop(f, i * 0.07, 0.13, 0.16));
    osc({ f: 1567.98, type: 'square', dur: 0.5, vol: 0.08, at: 0.3, lp: 6000, rev: 0.2 });
    osc({ f: 1975.53, type: 'square', dur: 0.5, vol: 0.06, at: 0.3, lp: 6000 });
    nz({ dur: 0.4, vol: 0.12, type: 'highpass', f: 6000, at: 0.3 });
  },
  record() {
    const seq = [[523.25, 0], [523.25, 0.1], [523.25, 0.2], [698.46, 0.3], [880, 0.5], [1046.5, 0.62]];
    seq.forEach(([f, at], i) => {
      const d = i === seq.length - 1 ? 0.6 : 0.09;
      osc({ f, type: 'sawtooth', dur: d, vol: 0.1, at, lp: 4000, rev: 0.15 });
      osc({ f: f * 1.26, type: 'square', dur: d, vol: 0.05, at, lp: 4000 });
      osc({ f: f / 2, type: 'triangle', dur: d, vol: 0.18, at });
    });
    nz({ dur: 0.6, vol: 0.12, type: 'highpass', f: 5000, at: 0.62 });
  },
  star(i) { pop([1046.5, 1318.51, 1567.98][i] || 1567.98, 0, 0.18, 0.25); osc({ f: 120, to: 40, type: 'sine', dur: 0.2, vol: 0.5 }); },
  tick()  { osc({ f: 1500, type: 'square', dur: 0.02, vol: 0.04, lp: 6000 }); },
  gameOver() { [[392, 0], [369.99, 0.16], [349.23, 0.32], [329.63, 0.48]].forEach(([f, at], i) => osc({ f, to: i === 3 ? 260 : null, type: 'square', dur: i === 3 ? 0.6 : 0.14, vol: 0.1, at, lp: 2500 })); },
  buy()   { sfx.coin(); [659.25, 830.61, 987.77, 1318.51].forEach((f, i) => pop(f, 0.1 + i * 0.06, 0.12)); },
  // level up: rising sweep + chord; higher levels get darker, more urgent
  levelUp(l = 1) {
    nz({ dur: 0.5, vol: 0.2, type: 'bandpass', f: 300, to: 4000, q: 1.5 });
    const root = l >= 5 ? 220 : 261.63;
    const chord = l >= 5 ? [1, 1.189, 1.498, 2] : [1, 1.26, 1.498, 2]; // minor once it gets hard
    chord.forEach((m, i) => {
      osc({ f: root * m, type: 'sawtooth', dur: 0.5, vol: 0.08, at: 0.25 + i * 0.05, lp: 3000, rev: 0.2 });
      osc({ f: root * m / 2, type: 'square', dur: 0.5, vol: 0.05, at: 0.25 + i * 0.05, lp: 1500 });
    });
    osc({ f: 110, to: 40, type: 'sine', dur: 0.4, vol: 0.6, at: 0.25 });
  },
  click() { osc({ f: 800, to: 1400, type: 'square', dur: 0.035, vol: 0.08, lp: 5000 }); },
  // power-ups
  arm()   { osc({ f: 500, to: 1000, type: 'triangle', dur: 0.12, vol: 0.12 }); osc({ f: 1000, to: 1500, type: 'square', dur: 0.08, vol: 0.05, at: 0.08, lp: 5000 }); },
  fuse()  { nz({ dur: 0.7, vol: 0.08, type: 'bandpass', f: 5000, to: 7000, q: 3 }); },
  boom() {
    osc({ f: 140, to: 28, type: 'sine', dur: 0.9, vol: 0.9 });
    osc({ f: 90, to: 30, type: 'square', dur: 0.35, vol: 0.18, lp: 600 });
    nz({ dur: 1.1, vol: 0.55, type: 'lowpass', f: 3000, to: 120, q: 0.7 });
    nz({ dur: 0.25, vol: 0.35, type: 'highpass', f: 2500 });
  },
  whoosh() {
    nz({ dur: 0.75, vol: 0.35, type: 'bandpass', f: 400, to: 3500, q: 1.2 });
    osc({ f: 200, to: 900, type: 'sawtooth', dur: 0.6, vol: 0.06, lp: 2000 });
  },
  smash() {
    osc({ f: 180, to: 50, type: 'sine', dur: 0.3, vol: 0.7 });
    nz({ dur: 0.35, vol: 0.4, type: 'lowpass', f: 4000, to: 300 });
    [2400, 3100, 3900].forEach((f, i) => osc({ f, type: 'triangle', dur: 0.12, vol: 0.05, at: 0.02 + i * 0.03 }));
  },
  shuffle() { [0, 0.06, 0.12, 0.18, 0.24].forEach((at, i) => osc({ f: 500 + i * 140, to: 900 + i * 160, type: 'square', dur: 0.05, vol: 0.06, at, lp: 4000 })); nz({ dur: 0.35, vol: 0.12, type: 'bandpass', f: 1500, to: 5000, q: 1 }); },
  // wheel + rewards
  spinTick(p = 1) { osc({ f: 1700 + p * 400, type: 'square', dur: 0.018, vol: 0.07, lp: 7000 }); osc({ f: 240, to: 120, type: 'sine', dur: 0.04, vol: 0.18 }); },
  win() {
    [523.25, 659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => pop(f, i * 0.08, 0.14, 0.2));
    [1046.5, 1318.51, 1567.98].forEach((f) => osc({ f, type: 'square', dur: 0.8, vol: 0.05, at: 0.42, lp: 5000, rev: 0.3 }));
    nz({ dur: 0.8, vol: 0.14, type: 'highpass', f: 6000, at: 0.42 });
  },
  reveal(i = 0) { pop(SCALE[Math.min(SCALE.length - 1, 4 + i * 2)], 0, 0.15, 0.18); osc({ f: 160, to: 60, type: 'sine', dur: 0.15, vol: 0.4 }); },
  purchase() {
    nz({ dur: 0.6, vol: 0.2, type: 'bandpass', f: 600, to: 6000, q: 1.2 });
    [783.99, 987.77, 1174.66, 1567.98, 1975.53].forEach((f, i) => pop(f, 0.15 + i * 0.07, 0.14, 0.2));
    osc({ f: 110, to: 40, type: 'sine', dur: 0.5, vol: 0.6, at: 0.15 });
  },
};

// ---------- upbeat background loop (drums + bass + plucky lead), scheduled ahead for tight timing ----------
const BPM = 124, S16 = 60 / BPM / 4;
// I–V–vi–IV in C: root notes for bass, chord tones for arps
const PROG = [
  { bass: 65.41, arp: [261.63, 329.63, 392.0, 523.25] },
  { bass: 98.0,  arp: [246.94, 293.66, 392.0, 493.88] },
  { bass: 110.0, arp: [261.63, 329.63, 440.0, 523.25] },
  { bass: 87.31, arp: [261.63, 349.23, 440.0, 523.25] },
];
const LEAD = [0, -1, 2, -1, 1, -1, 3, 2, 0, -1, 2, -1, 3, -1, 1, -1]; // index into arp, -1 = rest
const BASS = [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0];
function schedule() {
  if (!ctx || !musicOn) return;
  while (nextT < ctx.currentTime + 0.25) {
    const s = step % 16, bar = Math.floor(step / 16) % PROG.length, ch = PROG[bar];
    const t = nextT, M = { bus: musicBus, t0: t, force: true };
    if (s % 4 === 0) osc({ ...M, f: 150, to: 45, type: 'sine', dur: 0.16, vol: 0.55 });                 // kick
    if (s === 4 || s === 12) nz({ ...M, dur: 0.12, vol: 0.22, type: 'bandpass', f: 1800, q: 0.7 });       // snare
    if (s % 2 === 1) nz({ ...M, dur: 0.03, vol: 0.08, type: 'highpass', f: 8000 });                       // hat
    if (BASS[s]) osc({ ...M, f: ch.bass * (s === 11 ? 2 : 1), type: 'square', dur: S16 * 1.6, vol: 0.12, lp: 700 });
    const li = LEAD[s];
    if (li >= 0 && Math.floor(step / 64) % 2 === 1) osc({ ...M, f: ch.arp[li] * 2, type: 'square', dur: S16 * 1.4, vol: 0.045, lp: 3500 });
    else if (li >= 0) osc({ ...M, f: ch.arp[li] * 2, type: 'triangle', dur: S16 * 1.4, vol: 0.07 });
    step++; nextT += S16;
  }
}
function startMusic() {
  if (!ctx || musicTimer) return;
  nextT = ctx.currentTime + 0.1;
  musicBus.gain.cancelScheduledValues(ctx.currentTime);
  musicBus.gain.setTargetAtTime(0.32, ctx.currentTime, 0.5);
  musicTimer = setInterval(schedule, 60);
}
function stopMusic() {
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
  if (ctx) musicBus.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
}
// duck the music briefly so big moments punch through
export function duck(ms = 600) {
  if (!ctx || !musicTimer) return;
  const t = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(t);
  musicBus.gain.setTargetAtTime(0.1, t, 0.03);
  musicBus.gain.setTargetAtTime(0.32, t + ms / 1000, 0.3);
}
document.addEventListener('visibilitychange', () => {
  if (!ctx) return;
  if (document.hidden) ctx.suspend(); else { ctx.resume(); nextT = ctx.currentTime + 0.1; }
});

let hapticsOn = true;
export function setHaptics(v) { hapticsOn = v; }
export function buzz(p) { if (hapticsOn && navigator.vibrate) try { navigator.vibrate(p); } catch {} }
