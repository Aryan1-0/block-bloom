// Block Bloom — block colors + block sprite renderer (mirrors css/palette.css)
// Colors are saturated "candy jewel" tones: bright face, deep shadow side, dark outline.
export const BLOCK_COLORS = [
  null, // 0 = empty
  { base: '#FF2D55', light: '#FF8FA6', dark: '#B0002C', edge: '#5C0018' }, // red
  { base: '#FF7A00', light: '#FFBE6B', dark: '#C24A00', edge: '#5E2400' }, // orange
  { base: '#FFC800', light: '#FFF07A', dark: '#D18A00', edge: '#5E3B00' }, // yellow
  { base: '#14D35E', light: '#8CFFB4', dark: '#008F3A', edge: '#00431B' }, // green
  { base: '#00B4FF', light: '#8CE4FF', dark: '#0070C9', edge: '#00335E' }, // sky
  { base: '#2F5BFF', light: '#9DB2FF', dark: '#1430C4', edge: '#0A165E' }, // blue
  { base: '#A63BFF', light: '#D9A6FF', dark: '#6A12C9', edge: '#31085E' }, // purple
];

export const UI = {
  board: '#0B1550',
  boardRim: '#2A4BD6',
  boardRimDark: '#081040',
  cellEmpty: '#14216B',
  cellEmptyHi: '#1A2A80',
  cellShade: '#0D185A',
  cellOutline: false, // neon: empty slots are thin outlines instead of filled wells
  gold: '#FFC800',
  text: '#FFFFFF',
  dead: { base: '#6B739E', light: '#9AA1C7', dark: '#454C78', edge: '#22264A' },
};

const UI_BASE = { ...UI };

// ---------- themes (bought with gems) ----------
function mix(hex, amt) { // amt > 0 lighten toward white, < 0 darken toward black
  const n = parseInt(hex.slice(1), 16);
  const ch = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(amt > 0 ? v + (255 - v) * amt : v * (1 + amt)));
  return '#' + ch.map((v) => v.toString(16).padStart(2, '0')).join('');
}
const CLASSIC = BLOCK_COLORS.slice(1).map((c) => ({ ...c }));
export const THEMES = {
  classic: { name: 'Jewel',    cost: 0 },
  candy:   { name: 'Candy',    cost: 60,  colors: ['#FF3D9A', '#FF6A3D', '#FFD23F', '#3DF5A0', '#3DD6FF', '#7A5CFF', '#E040FB'] },
  neon:    { name: 'Neon',     cost: 150, style: 'neon', colors: ['#FF2E6A', '#FF8A1F', '#FFE53B', '#2BFF88', '#2EE6FF', '#5A7BFF', '#C25BFF'],
             ui: { board: '#05060F', boardRimDark: '#020308', cellEmpty: '#0E1126', cellShade: '#0E1126', cellOutline: true } },
  fire:    { name: 'Lava',     cost: 250, colors: ['#FF1744', '#FF3D00', '#FF6D00', '#FF9100', '#FFC400', '#D50000', '#FF5252'] },
  ocean:   { name: 'Deep Sea', cost: 400, colors: ['#00E5FF', '#00B8D4', '#18FFFF', '#1DE9B6', '#2979FF', '#3D5AFE', '#00BFA5'] },
  gold:    { name: 'Royal',    cost: 800, colors: ['#FFD600', '#FFAB00', '#FFC400', '#FFE57F', '#FF8F00', '#FFD740', '#F9A825'] },
  // painted themes: blocks are images in assets/themes/<img>/1..7.png; colors drive particles & glows
  jelly:     { name: 'Jelly',     cost: 300, img: 'jelly',     colors: ['#FF2F4E', '#FF8A1F', '#FFC928', '#2ED66B', '#2EC7FF', '#2F5BFF', '#A63BFF'] },
  fruit:     { name: 'Fruit',     cost: 350, img: 'fruit',     colors: ['#FF3B3B', '#FF9A1F', '#FFD43B', '#7ED321', '#3FB6FF', '#3F4FD9', '#8E44D9'] },
  bricks:    { name: 'Bricks',    cost: 500, style: 'bricks',  colors: ['#E3000B', '#FF8200', '#FFCD03', '#00A83E', '#00A3DA', '#0057A8', '#8F3FB3'] },
  chocolate: { name: 'Chocolate', cost: 600, img: 'chocolate', colors: ['#FF3B5C', '#FF9A2E', '#FFD93B', '#8BC34A', '#4FD6E0', '#4A55E0', '#B05BE8'] },
};
const imgCache = new Map();
function themeImage(dir, i) {
  const src = `assets/themes/${dir}/${i}.png`;
  let im = imgCache.get(src);
  if (!im) { im = new Image(); im.decoding = 'async'; im.src = src; imgCache.set(src, im); }
  return im;
}
export function themeColors(id) {
  const t = THEMES[id];
  if (!t || !t.colors) return CLASSIC;
  return t.colors.map((b, i) => ({
    base: b, light: mix(b, 0.5), dark: mix(b, -0.35), edge: mix(b, -0.72),
    img: t.img ? themeImage(t.img, i + 1) : null, style: t.style || null,
  }));
}
export function setTheme(id) {
  Object.assign(UI, UI_BASE, (THEMES[id] && THEMES[id].ui) || {});
  themeColors(id).forEach((c, i) => { BLOCK_COLORS[i + 1] = c; });
}

// ---------- block sprite: outline, 4-sided bevel, glossy face ----------
// nb = same-piece neighbour bits (1 up, 2 right, 4 down, 8 left); only the brick style uses it
const cache = new Map();
export function blockSprite(color, size, dpr, nb = 0) {
  const px = Math.max(3, Math.round(size * dpr));
  const painted = color.img && color.img.complete && color.img.naturalWidth;
  const key = (painted ? color.img.src : color.base + (color.style || '') + (color.style === 'bricks' ? '|' + nb : '')) + '@' + px;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  if (painted) {
    g.imageSmoothingQuality = 'high';
    g.drawImage(color.img, 0, 0, px, px);
    cache.set(key, c);
    return c;
  }
  if (color.style === 'bricks') { drawBrick(g, px, color, nb); cache.set(key, c); return c; }
  if (color.style === 'neon') { // glow spills past the cell, so the sprite carries a margin (c.pad, as a share of the cell)
    const pad = Math.round(px * NEON_PAD);
    c.width = c.height = px + pad * 2; c.pad = NEON_PAD;
    drawNeon(c.getContext('2d'), pad, px, color); cache.set(key, c); return c;
  }
  const s = px, r = s * 0.16, o = Math.max(1, s * 0.045), b = s * 0.15; // radius, outline, bevel
  // outline
  roundRect(g, 0, 0, s, s, r); g.fillStyle = color.edge || color.dark; g.fill();
  g.save(); roundRect(g, o, o, s - 2 * o, s - 2 * o, r * 0.8); g.clip();
  const x0 = o, y0 = o, x1 = s - o, y1 = s - o;
  // bottom + right (shadow)
  g.fillStyle = color.dark; g.fillRect(x0, y0, x1 - x0, y1 - y0);
  // top (highlight)
  g.fillStyle = color.light;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y0); g.lineTo(x1 - b, y0 + b); g.lineTo(x0 + b, y0 + b); g.closePath(); g.fill();
  // left (mid highlight)
  g.fillStyle = color.base;
  g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + b, y0 + b); g.lineTo(x0 + b, y1 - b); g.lineTo(x0, y1); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.28)'; g.fill();
  // right (slightly lighter than bottom)
  g.fillStyle = color.dark;
  g.beginPath(); g.moveTo(x1, y0); g.lineTo(x1, y1); g.lineTo(x1 - b, y1 - b); g.lineTo(x1 - b, y0 + b); g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,0.12)'; g.fill();
  g.restore();
  // face
  const fx = x0 + b, fy = y0 + b, fw = x1 - x0 - 2 * b;
  const grad = g.createLinearGradient(0, fy, 0, fy + fw);
  grad.addColorStop(0, mixRgb(color.base, color.light, 0.35));
  grad.addColorStop(1, color.base);
  g.fillStyle = grad; g.fillRect(fx, fy, fw, fw);
  // diagonal facet sheen: upper-left triangle of the face catches the light
  g.save();
  g.beginPath(); g.rect(fx, fy, fw, fw); g.clip();
  const sheen = g.createLinearGradient(fx, fy, fx + fw * 0.6, fy + fw * 0.6);
  sheen.addColorStop(0, 'rgba(255,255,255,0.38)');
  sheen.addColorStop(1, 'rgba(255,255,255,0.06)');
  g.fillStyle = sheen;
  g.beginPath(); g.moveTo(fx, fy); g.lineTo(fx + fw, fy); g.lineTo(fx, fy + fw); g.closePath(); g.fill();
  // crisp light edge along the top and left of the face
  const e = Math.max(1, fw * 0.06);
  g.fillStyle = 'rgba(255,255,255,0.55)';
  g.fillRect(fx, fy, fw, e);
  g.fillStyle = 'rgba(255,255,255,0.3)';
  g.fillRect(fx, fy + e, e, fw - e);
  g.restore();
  cache.set(key, c);
  return c;
}
// neon: a glowing tube outline with a faint tinted fill and a small inner ring
const NEON_PAD = 0.25;
function rgbaOf(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }
function drawNeon(g, o, s, color) {
  const c = color.base;
  roundRect(g, o + s * 0.12, o + s * 0.12, s * 0.76, s * 0.76, s * 0.18); g.fillStyle = rgbaOf(c, 0.16); g.fill();
  g.save(); g.shadowColor = c; g.shadowBlur = s * 0.35;
  g.strokeStyle = c; g.lineWidth = s * 0.1; g.stroke(); g.stroke(); g.restore();
  g.strokeStyle = mix(c, 0.7); g.lineWidth = s * 0.035; g.stroke();
  roundRect(g, o + s * 0.32, o + s * 0.32, s * 0.36, s * 0.36, s * 0.08); g.strokeStyle = rgbaOf(c, 0.45); g.lineWidth = s * 0.03; g.stroke();
}
// toy building brick: glossy plastic, one big stud, raised edge; joins with same-piece neighbours
function drawBrick(g, s, color, nb) {
  const u = nb & 1, r = nb & 2, d = nb & 4, l = nb & 8;
  const gap = s * 0.03, R = s * 0.12;
  const x0 = l ? 0 : gap, y0 = u ? 0 : gap, x1 = s - (r ? 0 : gap), y1 = s - (d ? 0 : gap);
  const rad = [u || l ? 0 : R, u || r ? 0 : R, d || r ? 0 : R, d || l ? 0 : R];
  const side = s * 0.1, c = color.base;
  g.beginPath(); g.roundRect(x0, y0, x1 - x0, y1 - y0, rad); g.fillStyle = mix(c, -0.38); g.fill();
  g.beginPath(); g.roundRect(x0, y0, x1 - x0, y1 - y0 - (d ? 0 : side), rad);
  const lg = g.createLinearGradient(0, 0, 0, s); lg.addColorStop(0, mix(c, 0.1)); lg.addColorStop(1, mix(c, -0.04));
  g.fillStyle = lg; g.fill();
  if (!u) { g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x0 + (l ? 0 : R * 0.6), y0 + s * 0.012, (x1 - x0) - (l ? 0 : R * 0.6) - (r ? 0 : R * 0.6), s * 0.028); }
  if (!l) { g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x0 + s * 0.012, y0 + (u ? 0 : R * 0.6), s * 0.025, (y1 - y0) - side - (u ? 0 : R * 0.6)); }
  const cx = s / 2, cy = s * 0.45, sr = s * 0.27;
  const [er, eg, eb] = [16, 8, 0].map((sh) => (parseInt(mix(c, -0.55).slice(1), 16) >> sh) & 255);
  g.beginPath(); g.ellipse(cx + s * 0.05, cy + s * 0.08, sr * 1.02, sr * 0.98, 0, 0, Math.PI * 2); g.fillStyle = `rgba(${er},${eg},${eb},.55)`; g.fill();
  g.fillStyle = mix(c, -0.28);
  g.beginPath(); g.arc(cx, cy + s * 0.055, sr, 0, Math.PI * 2); g.fill();
  g.fillRect(cx - sr, cy, sr * 2, s * 0.055);
  const sg = g.createLinearGradient(cx - sr, cy - sr, cx + sr, cy + sr);
  sg.addColorStop(0, mix(c, 0.22)); sg.addColorStop(0.6, c); sg.addColorStop(1, mix(c, -0.08));
  g.beginPath(); g.arc(cx, cy, sr, 0, Math.PI * 2); g.fillStyle = sg; g.fill();
  g.beginPath(); g.arc(cx, cy, sr * 0.8, Math.PI * 1.02, Math.PI * 1.6); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = s * 0.035; g.lineCap = 'round'; g.stroke();
  if (s > 44) { g.beginPath(); g.arc(cx, cy, sr * 0.45, 0, Math.PI * 2); g.strokeStyle = mix(c, -0.12); g.lineWidth = s * 0.015; g.stroke(); }
}
function mixRgb(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = [16, 8, 0].map((sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t));
  return `rgb(${ch.join(',')})`;
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
