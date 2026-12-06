// Block Bloom — full-screen effects layer (particles, beams, rings, gem rewards, praise text).
// Drawn on its own fixed canvas above the game so effects can fly anywhere (e.g. to the HUD).
import { roundRect } from './palette.js';

const MAX = 900;
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeIn = (t) => t * t * t;
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

// confetti palette: [front, back] so pieces darken as they flip
const CONFETTI = [
  ['#FF2D55', '#B3123A'], ['#FFC800', '#C78A00'], ['#19D46A', '#0C8F44'],
  ['#1FB6FF', '#0A72B8'], ['#9B4DFF', '#6420C4'], ['#FF7A00', '#B85400'], ['#FFFFFF', '#BFC6E8'],
];

export function starPath(g, x, y, r, inner = 0.45, points = 5, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const rr = i % 2 ? r * inner : r;
    const a = rot + (i * Math.PI) / points;
    g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  g.closePath();
}

// Gem sprite, cached per pixel size
const gemCache = new Map();
function gemSprite(px) {
  px = Math.max(6, Math.round(px));
  let c = gemCache.get(px); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d'), s = px * 0.92, x = px / 2, y = px / 2;
  const h = s * 0.86, top = y - h / 2, mid = top + h * 0.34, bot = y + h / 2;
  const outline = () => { g.beginPath(); g.moveTo(x - s / 2, mid); g.lineTo(x - s * 0.27, top); g.lineTo(x + s * 0.27, top); g.lineTo(x + s / 2, mid); g.lineTo(x, bot); g.closePath(); };
  outline(); g.fillStyle = '#0A3A8C'; g.fill();
  // facets
  const facet = (pts, col) => { g.beginPath(); pts.forEach(([a, b], i) => (i ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); g.fillStyle = col; g.fill(); };
  const k = s * 0.06;
  facet([[x - s / 2 + k, mid], [x - s * 0.27 + k * 0.5, top + k], [x - s * 0.1, top + k], [x - s * 0.18, mid]], '#7FE9FF');
  facet([[x - s * 0.1, top + k], [x + s * 0.1, top + k], [x + s * 0.18, mid], [x - s * 0.18, mid]], '#C8F7FF');
  facet([[x + s * 0.1, top + k], [x + s * 0.27 - k * 0.5, top + k], [x + s / 2 - k, mid], [x + s * 0.18, mid]], '#4FD2FF');
  facet([[x - s / 2 + k, mid], [x - s * 0.18, mid], [x, bot - k * 1.4]], '#1FA8F5');
  facet([[x - s * 0.18, mid], [x + s * 0.18, mid], [x, bot - k * 1.4]], '#38C2FF');
  facet([[x + s * 0.18, mid], [x + s / 2 - k, mid], [x, bot - k * 1.4]], '#1478D6');
  g.fillStyle = 'rgba(255,255,255,0.95)';
  g.beginPath(); g.ellipse(x - s * 0.17, top + h * 0.16, s * 0.07, s * 0.04, -0.5, 0, Math.PI * 2); g.fill();
  gemCache.set(px, c);
  return c;
}
export function drawGem(g, x, y, s, rot = 0) {
  if (s <= 1) return;
  const spr = gemSprite(s * (devicePixelRatio || 1));
  if (rot) { g.save(); g.translate(x, y); g.rotate(rot); g.drawImage(spr, -s / 2, -s / 2, s, s); g.restore(); }
  else g.drawImage(spr, x - s / 2, y - s / 2, s, s);
}

// Gold coin sprite (embossed star), cached per pixel size
const coinCache = new Map();
function coinSprite(px) {
  px = Math.max(6, Math.round(px));
  let c = coinCache.get(px); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = px;
  const g = c.getContext('2d'), r = px * 0.46, x = px / 2, y = px / 2;
  g.beginPath(); g.arc(x, y + r * 0.08, r, 0, Math.PI * 2); g.fillStyle = '#7A4200'; g.fill();
  const gr = g.createLinearGradient(0, y - r, 0, y + r);
  gr.addColorStop(0, '#FFF27A'); gr.addColorStop(0.55, '#FFC400'); gr.addColorStop(1, '#E08A00');
  g.beginPath(); g.arc(x, y, r * 0.94, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
  g.lineWidth = Math.max(1, r * 0.1); g.strokeStyle = '#8A4B00'; g.stroke();
  const ig = g.createLinearGradient(0, y - r, 0, y + r); ig.addColorStop(0, '#E89A00'); ig.addColorStop(1, '#FFD93D');
  g.beginPath(); g.arc(x, y, r * 0.66, 0, Math.PI * 2); g.fillStyle = ig; g.fill();
  g.lineWidth = Math.max(1, r * 0.07); g.strokeStyle = '#B86E00'; g.stroke();
  starPath(g, x, y + r * 0.02, r * 0.42, 0.45); g.fillStyle = '#FFF6B8'; g.fill();
  g.lineWidth = Math.max(0.8, r * 0.05); g.strokeStyle = '#B86E00'; g.stroke();
  g.beginPath(); g.arc(x, y, r * 0.8, Math.PI * 1.1, Math.PI * 1.45); g.lineWidth = r * 0.12; g.lineCap = 'round'; g.strokeStyle = 'rgba(255,255,255,0.85)'; g.stroke();
  coinCache.set(px, c);
  return c;
}
// spin: 0..1 horizontal squash for a flipping coin
export function drawCoin(g, x, y, s, spin = 1) {
  if (s <= 1) return;
  const spr = coinSprite(s * (devicePixelRatio || 1));
  const w = s * Math.max(0.12, Math.abs(spin));
  g.drawImage(spr, x - w / 2, y - s / 2, w, s);
}

// soft round glow behind a flying coin/gem, drawn once and reused (a radial gradient per frame is costly on phones)
const glowCache = new Map();
function glowSprite(rgb) {
  let c = glowCache.get(rgb); if (c) return c;
  c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},0.8)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64); glowCache.set(rgb, c); return c;
}
const easeInOut = (t) => (1 - Math.cos(Math.PI * t)) / 2;
const FLY = 0.62; // seconds for a coin/gem to travel to the counter

export class FX {
  constructor(canvas, font) {
    this.c = canvas; this.g = canvas.getContext('2d'); this.font = font;
    this.parts = []; this.rings = []; this.beams = []; this.gems = []; this.texts = []; this.glows = []; this.comets = [];
    this.time = 0; this.lite = false; this.idle = false;
    this.resize();
    addEventListener('resize', () => this.resize());
  }
  resize() {
    this.dpr = Math.min(devicePixelRatio || 1, this.lite ? 1.25 : 2);
    this.w = innerWidth; this.h = innerHeight;
    this.c.width = Math.round(this.w * this.dpr); this.c.height = Math.round(this.h * this.dpr);
  }
  get flying() { return this.gems.length > 0; }
  // lighter effects for slow phones: fewer particles, lower resolution
  setLite(on) { if (this.lite === on) return; this.lite = on; this.resize(); }
  n(k) { return this.lite ? Math.ceil(k / 2) : k; }

  // ---- emitters ----
  // block shards when a line breaks
  burst(x, y, color, n = 6, size = 10, speed = 300) {
    n = this.n(n);
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(speed * 0.35, speed);
      this.parts.push({ kind: 'shard', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.45, g: 1500, life: 1, decay: rand(1.4, 2.2), size: size * rand(0.45, 1), color, rot: rand(0, 6), vr: rand(-10, 10) });
    }
  }
  sparkle(x, y, n = 3, size = 12, color = '#FFFFFF', speed = 160) {
    n = this.n(n);
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(speed * 0.2, speed);
      this.parts.push({ kind: 'star', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0, drag: 3, life: 1, decay: rand(1.4, 2.2), size: size * rand(0.5, 1.1), color, rot: rand(0, 6), vr: rand(-4, 4) });
    }
  }
  // flame + smoke puffs (rocket exhaust, bomb blast)
  fire(x, y, n = 3, size = 10, vx = 0, vy = 0, spread = 80) {
    n = this.n(n);
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const hot = Math.random() < 0.6;
      this.parts.push({ kind: 'dust', x: x + rand(-3, 3), y: y + rand(-3, 3), vx: vx + rand(-spread, spread), vy: vy + rand(-spread, spread) - (hot ? 0 : 40), g: 0, drag: 4,
        life: hot ? 0.55 : 0.8, decay: rand(1.6, 2.6), size: size * rand(0.5, 1), color: hot ? pick(['rgba(255,236,120,0.95)', 'rgba(255,170,40,0.9)', 'rgba(255,90,20,0.85)']) : 'rgba(120,120,150,0.45)', rot: 0 });
    }
  }
  dust(x, y, n = 3, size = 6) {
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const dir = i % 2 ? 1 : -1, sp = rand(40, 110);
      this.parts.push({ kind: 'dust', x, y, vx: dir * sp, vy: rand(-30, -5), g: 0, drag: 5, life: 0.7, decay: rand(2, 3), size: size * rand(0.6, 1.1), color: 'rgba(220,230,255,0.55)', rot: 0 });
    }
  }
  _confettiPiece(x, y, vx, vy) {
    const [front, back] = pick(CONFETTI);
    const round = Math.random() < 0.25;
    return { kind: 'confetti', x, y, vx, vy, g: 900, drag: 1.6, term: rand(110, 190), life: 1, decay: rand(0.22, 0.34),
      w: round ? rand(6, 8) : rand(7, 11), h: round ? 0 : rand(11, 16), round, front, back,
      rot: rand(0, 6), vr: rand(-5, 5), flip: rand(0, 6), vf: rand(6, 14), sway: rand(0, 6), swayAmp: rand(18, 46), swayF: rand(2, 4) };
  }
  // cannon burst from a point
  confetti(x, y, n = 80, power = 900) {
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const a = rand(-Math.PI * 0.92, -Math.PI * 0.08), sp = rand(power * 0.35, power);
      this.parts.push(this._confettiPiece(x, y, Math.cos(a) * sp, Math.sin(a) * sp));
    }
  }
  // two side cannons, like a celebration
  cannons(n = 70) {
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const left = i % 2 === 0, a = left ? rand(-1.35, -0.75) : rand(-Math.PI + 0.75, -Math.PI + 1.35), sp = rand(700, 1250);
      this.parts.push(this._confettiPiece(left ? -10 : this.w + 10, this.h * 0.75, Math.cos(a) * sp, Math.sin(a) * sp));
    }
  }
  // gentle shower from above: spawns spread out in height so it never falls as a flat band
  rain(n = 100) {
    for (let i = 0; i < n && this.parts.length < MAX; i++) {
      const p = this._confettiPiece(rand(-20, this.w + 20), rand(-this.h * 0.7, -10), rand(-40, 40), rand(40, 160));
      p.life = 3; this.parts.push(p);
    }
  }
  ring(x, y, r1, color = '#FFFFFF', width = 6, dur = 0.5) { this.rings.push({ x, y, r1, color, width, t: 0, dur }); }
  glow(x, y, r, color = 'rgba(255,220,120,0.6)', dur = 0.6) { this.glows.push({ x, y, r, color, t: 0, dur }); }
  beam(x, y, w, h, color = '#FFFFFF', delay = 0) { this.beams.push({ x, y, w, h, color, t: -delay, dur: 0.42 }); }

  // Reward gem: pops out of (x0,y0), hovers, then zips into (x1,y1)
  gem(x0, y0, x1, y1, { delay = 0, size = 26, onArrive, kind = 'gem' } = {}) {
    const a = rand(-Math.PI, 0), sp = rand(120, 260);
    this.gems.push({ x: x0, y: y0, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, x1, y1, t: -delay, size, rot: rand(-0.6, 0.6), onArrive, phase: 0, trail: [], kind });
  }

  // glowing comet that arcs from (x0,y0) to (x1,y1), leaving a sparkling tail; onArrive fires on impact
  comet(x0, y0, x1, y1, { delay = 0, dur = 0.5, color = '255,225,120', size = 16, onArrive } = {}) {
    const side = Math.random() < 0.5 ? -1 : 1;
    this.comets.push({ x0, y0, x1, y1, t: -delay, dur, color, size, onArrive, bend: side * rand(0.25, 0.45), sp: 0 });
  }

  // praise text. level 0..3 controls size + glow
  text(x, y, { text, sub = '', color = '#FFFFFF', size = 40, level = 0, combo = 0, delay = 0, dur = 1.2 }) {
    this.texts.push({ x, y, text, sub, color, size, level, combo, t: -delay, dur });
  }

  // ---- frame ----
  frame(dt) {
    const g = this.g;
    this.time += dt;
    // nothing on screen: skip clearing the full-screen canvas every frame
    const empty = !(this.comets.length || this.parts.length || this.rings.length || this.beams.length || this.gems.length || this.texts.length || this.glows.length);
    if (empty && this.idle) return;
    this.idle = empty;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);

    // soft glows
    this.glows = this.glows.filter((o) => {
      o.t += dt; const k = o.t / o.dur; if (k >= 1) return false;
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = (1 - k) * (k < 0.15 ? k / 0.15 : 1);
      const r = o.r * (0.6 + easeOut(k) * 0.5);
      const gr = g.createRadialGradient(o.x, o.y, 0, o.x, o.y, r); gr.addColorStop(0, o.color); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(o.x - r, o.y - r, r * 2, r * 2); g.restore();
      return true;
    });

    // beams (line clear flashes)
    this.beams = this.beams.filter((b) => {
      b.t += dt; if (b.t < 0) return true;
      const k = b.t / b.dur; if (k >= 1) return false;
      const horiz = b.w > b.h;
      const thick = (horiz ? b.h : b.w) * (1 - easeOut(k) * 0.7);
      const len = (horiz ? b.w : b.h) * (0.4 + easeOut(Math.min(1, k * 3)) * 0.6);
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 1 - k;
      const w = horiz ? len : thick, h = horiz ? thick : len;
      const gr = horiz ? g.createLinearGradient(0, b.y - h / 2, 0, b.y + h / 2) : g.createLinearGradient(b.x - w / 2, 0, b.x + w / 2, 0);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, b.color); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(b.x - w / 2, b.y - h / 2, w, h);
      g.restore();
      return true;
    });

    // rings
    this.rings = this.rings.filter((r) => {
      r.t += dt; const k = r.t / r.dur; if (k >= 1) return false;
      g.save(); g.globalAlpha = 1 - k; g.strokeStyle = r.color; g.lineWidth = r.width * (1 - k) + 1;
      g.beginPath(); g.arc(r.x, r.y, r.r1 * easeOut(k), 0, Math.PI * 2); g.stroke(); g.restore();
      return true;
    });

    // particles
    this.parts = this.parts.filter((p) => {
      p.life -= p.decay * dt; if (p.life <= 0) return false;
      if (p.drag) { const f = Math.exp(-p.drag * dt); p.vx *= f; if (p.kind !== 'confetti') p.vy *= f; }
      p.vy += (p.g || 0) * dt;
      if (p.kind === 'confetti') {
        if (p.vy > p.term) p.vy += (p.term - p.vy) * Math.min(1, dt * 6); // air resistance
        p.sway += p.swayF * dt; p.flip += p.vf * dt;
        p.x += (p.vx + Math.sin(p.sway) * p.swayAmp) * dt;
      } else p.x += p.vx * dt;
      p.y += p.vy * dt; p.rot += (p.vr || 0) * dt;
      if (p.y > this.h + 40 || p.x < -60 || p.x > this.w + 60) return p.y < -10 || false;
      const alpha = Math.min(1, p.life * 2);
      g.save(); g.globalAlpha = alpha; g.translate(p.x, p.y); g.rotate(p.rot);
      if (p.kind === 'confetti') {
        const c = Math.cos(p.flip), sy = Math.max(0.18, Math.abs(c));
        g.fillStyle = c > 0 ? p.front : p.back;
        if (p.round) { g.beginPath(); g.ellipse(0, 0, p.w / 2, (p.w / 2) * sy, 0, 0, Math.PI * 2); g.fill(); }
        else { g.scale(1, sy); g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); }
      } else if (p.kind === 'star') {
        const s = p.size * Math.sin(Math.min(1, p.life) * Math.PI);
        g.globalCompositeOperation = 'lighter'; g.fillStyle = p.color;
        starPath(g, 0, 0, s, 0.3, 4, 0); g.fill();
      } else if (p.kind === 'dust') {
        const s = p.size * (1 + (0.7 - p.life) * 1.5); g.fillStyle = p.color; g.beginPath(); g.arc(0, 0, s, 0, Math.PI * 2); g.fill();
      } else { // shard
        g.fillStyle = p.color; roundRect(g, -p.size / 2, -p.size / 2, p.size, p.size, p.size * 0.2); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(-p.size / 2 + p.size * 0.15, -p.size / 2 + p.size * 0.15, p.size * 0.4, p.size * 0.18);
      }
      g.restore();
      return true;
    });

    // comets (level blast)
    this.comets = this.comets.filter((m) => {
      m.t += dt; if (m.t < 0) return true;
      const k = Math.min(1, m.t / m.dur);
      const dx = m.x1 - m.x0, dy = m.y1 - m.y0, nx = -dy, ny = dx; // bend sideways for a curved flight
      const at = (kk) => { const e = easeInOut(Math.max(0, kk)), b = Math.sin(Math.PI * e) * m.bend; return [m.x0 + dx * e + nx * b, m.y0 + dy * e + ny * b]; };
      const [x, y] = at(k);
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      const segs = this.lite ? 4 : 8; let prev = [x, y];
      for (let i = 1; i <= segs; i++) {
        const pt = at(k - i * 0.03), q = 1 - i / (segs + 1);
        g.strokeStyle = `rgba(${m.color},${q * 0.85})`; g.lineWidth = m.size * 0.9 * q;
        g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(pt[0], pt[1]); g.stroke(); prev = pt;
      }
      const s = m.size * (1.6 + 0.25 * Math.sin(m.t * 40));
      g.drawImage(glowSprite(m.color), x - s * 1.6, y - s * 1.6, s * 3.2, s * 3.2);
      g.fillStyle = '#FFFFFF'; starPath(g, x, y, m.size * 0.75, 0.4, 4, m.t * 8); g.fill();
      g.restore();
      // sparkles shed along the way
      m.sp += dt; if (m.sp > (this.lite ? 0.06 : 0.03)) { m.sp = 0; this.parts.push({ kind: 'star', x, y, vx: rand(-40, 40), vy: rand(-40, 40), g: 0, drag: 3, life: 0.7, decay: rand(1.8, 2.6), size: m.size * rand(0.35, 0.6), color: `rgb(${m.color})`, rot: rand(0, 6), vr: rand(-4, 4) }); }
      if (k >= 1) { m.onArrive && m.onArrive(x, y); return false; }
      return true;
    });

    // reward gems
    this.gems = this.gems.filter((m) => {
      m.t += dt; if (m.t < 0) return true;
      if (m.phase === 0) { // pop out & float
        const f = Math.exp(-4 * dt); m.vx *= f; m.vy = m.vy * f + 260 * dt;
        m.x += m.vx * dt; m.y += m.vy * dt;
        const s = m.size * easeOutBack(Math.min(1, m.t / 0.25));
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.5;
        g.drawImage(glowSprite(m.kind === 'coin' ? '255,210,60' : '120,230,255'), m.x - s, m.y - s, s * 2, s * 2); g.restore();
        if (m.kind === 'coin') drawCoin(g, m.x, m.y, s, Math.cos(m.t * 9 + m.rot * 5));
        else drawGem(g, m.x, m.y, s, Math.sin(m.t * 6 + m.rot) * 0.25);
        if (m.t > 0.5) { m.phase = 1; m.t0 = m.t; m.sx = m.x; m.sy = m.y; }
        return true;
      }
      // smooth curved path (eases in and out, so no big jumps between frames even at low frame rates)
      const k = Math.min(1, (m.t - m.t0) / FLY);
      const cx = m.sx + (m.x1 - m.sx) * 0.2, cy = Math.min(m.sy, m.y1) - 60;
      const at = (kk) => { const e = easeInOut(Math.max(0, kk)), u = 1 - e; return [u * u * m.sx + 2 * u * e * cx + e * e * m.x1, u * u * m.sy + 2 * u * e * cy + e * e * m.y1]; };
      const [x, y] = at(k), e = easeInOut(k);
      // the trail follows the same curve a little behind (computed, not frame history, so it never turns into long straight streaks)
      const segs = this.lite ? 3 : 6;
      g.save(); g.globalCompositeOperation = 'lighter'; g.lineCap = 'round';
      let prev = [x, y];
      for (let i = 1; i <= segs; i++) {
        const pt = at(k - i * 0.035), q = 1 - i / (segs + 1);
        g.strokeStyle = m.kind === 'coin' ? `rgba(255,200,60,${q * 0.6})` : `rgba(140,235,255,${q * 0.6})`; g.lineWidth = m.size * 0.42 * q;
        g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(pt[0], pt[1]); g.stroke(); prev = pt;
      }
      g.restore();
      if (m.kind === 'coin') drawCoin(g, x, y, m.size * (1 - 0.35 * e), Math.cos(m.t * 12));
      else drawGem(g, x, y, m.size * (1 - 0.35 * e), 0);
      if (k >= 1) {
        m.onArrive && m.onArrive();
        this.ring(m.x1, m.y1, 26, m.kind === 'coin' ? 'rgba(255,214,90,0.95)' : 'rgba(140,235,255,0.9)', 4, 0.35);
        this.sparkle(m.x1, m.y1, 2, 9, m.kind === 'coin' ? '#FFF3B0' : '#CFF8FF', 120);
        return false;
      }
      return true;
    });

    // praise texts
    this.texts = this.texts.filter((tx) => {
      tx.t += dt; if (tx.t < 0) return true;
      const k = tx.t / tx.dur; if (k >= 1) return false;
      const a = k > 0.78 ? (1 - k) / 0.22 : 1;
      const sc = k < 0.18 ? easeOutBack(k / 0.18) : 1;
      const lift = k > 0.78 ? (k - 0.78) / 0.22 * tx.size * 0.8 : 0;
      g.save(); g.globalAlpha = Math.max(0, a); g.translate(tx.x, tx.y - lift);
      g.scale(sc, sc);
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      let yy = 0;
      if (tx.sub) {
        const big = tx.size * (1 + tx.level * 0.14);
        const tilt = -0.05;
        g.save(); g.rotate(tilt);
        g.font = `${big}px ${this.font}`;
        g.lineWidth = big * 0.26; g.strokeStyle = '#3A0E6B'; g.strokeText(tx.sub, 0, -big * 0.5 + big * 0.07);
        g.lineWidth = big * 0.26; g.strokeStyle = '#5B1AA8'; g.strokeText(tx.sub, 0, -big * 0.5);
        const gr = g.createLinearGradient(0, -big, 0, 0); gr.addColorStop(0, '#FFFBD1'); gr.addColorStop(0.45, '#FFD400'); gr.addColorStop(1, '#FF8A00');
        g.fillStyle = gr; g.fillText(tx.sub, 0, -big * 0.5);
        g.restore();
        yy = big * 0.42;
      }
      const sm = tx.size * (tx.sub ? 0.6 : 0.85);
      g.font = `${sm}px ${this.font}`;
      g.lineWidth = sm * 0.24; g.strokeStyle = '#14215E'; g.strokeText(tx.text, 0, yy);
      g.fillStyle = tx.color; g.fillText(tx.text, 0, yy);
      if (tx.combo) {
        const cs = sm * 0.78; g.font = `${cs}px ${this.font}`;
        const label = `COMBO ×${tx.combo}`;
        g.lineWidth = cs * 0.26; g.strokeStyle = '#6B0F1A'; g.strokeText(label, 0, yy + sm * 1.0);
        const gc = g.createLinearGradient(0, yy + sm * 0.6, 0, yy + sm * 1.4); gc.addColorStop(0, '#FFE066'); gc.addColorStop(1, '#FF3B30');
        g.fillStyle = gc; g.fillText(label, 0, yy + sm * 1.0);
      }
      g.restore();
      return true;
    });
  }
}
