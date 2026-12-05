// Block Bloom — main game
import { BLOCK_COLORS, UI, THEMES, blockSprite, roundRect, setTheme, themeColors } from './palette.js';
import { SHAPES, randomPiece, difficulty } from './pieces.js';
import { sfx, unlockAudio, setSoundEnabled, setMusicEnabled, setHaptics, buzz, duck } from './audio.js';
import { FX } from './fx.js';
import * as store from './storage.js';
import * as rw from './rewards.js';
import { showRewardedAd, adsAvailable } from './ads.js';

let N = 8; // grid size, set from settings (6..15)
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const g = canvas.getContext('2d');
const FONT = (getComputedStyle(document.documentElement).getPropertyValue('--font-display') || 'system-ui').trim();
const fx = new FX($('fx'), FONT);
const handImg = new Image(); handImg.src = 'assets/ui/hand.svg';

// ---------- state ----------
let board, tray, score, combo, sinceClear, over, gemsThisGame = 0;
let best = 0, bestAtStart = 0, newRecordShown = false;
// revive: once per game, when no piece fits, the player can pay gems or watch an ad to clear room
const REVIVE_COST = 50, REVIVE_SECONDS = 8, REVIVES_PER_GAME = 1;
let stuck = false, revivesUsed = 0, reviveTimer = 0, reviveEnd = 0;
let settings = store.loadSettings();
N = Math.min(15, Math.max(6, settings.gridSize | 0 || 8));
let stats = store.loadStats();
let tutorial = 0;        // 0 off, 1 drag hint, 2 clear tip, 3 combo tip
let tutMoves = 0;

// ---------- view / animation ----------
let W = 0, H = 0, dpr = 1, L = {};
let drag = null, returning = null;
let clearing = [], pops = [];
let overT0 = 0, dealT0 = 0;
let dispScore = 0, dispGems = 0, pendingGems = 0; // pendingGems: earned but still flying
let shake = 0, lastSnapKey = '', lastShownScore = -1;

// ---------- helpers ----------
const idx = (r, c) => r * N + c;
const now = () => performance.now();
const shapeOf = (p) => SHAPES[p.shape];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOutBack = (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const view = (x, y) => ({ x: x + L.sx, y: y + L.sy }); // stage coords -> viewport coords

function canPlace(shape, r0, c0, b = board) {
  for (const [r, c] of shape.cells) {
    const rr = r0 + r, cc = c0 + c;
    if (rr < 0 || cc < 0 || rr >= N || cc >= N || b[idx(rr, cc)]) return false;
  }
  return true;
}
function fitsAnywhere(shape, b = board) {
  for (let r = 0; r <= N - shape.rows; r++)
    for (let c = 0; c <= N - shape.cols; c++)
      if (canPlace(shape, r, c, b)) return true;
  return false;
}
function fullLines(b) {
  const rows = [], cols = [];
  for (let r = 0; r < N; r++) { let f = true; for (let c = 0; c < N; c++) if (!b[idx(r, c)]) { f = false; break; } if (f) rows.push(r); }
  for (let c = 0; c < N; c++) { let f = true; for (let r = 0; r < N; r++) if (!b[idx(r, c)]) { f = false; break; } if (f) cols.push(c); }
  return { rows, cols };
}
// ---------- dealing ----------
// A tray is only fair if all 3 pieces can actually be played, one after another,
// counting the lines that clear in between. Difficulty comes from WHICH pieces are
// dealt (bigger / awkward ones as the score climbs), never from impossible trays.
function clearFullCopy(b) {
  const { rows, cols } = fullLines(b);
  if (!rows.length && !cols.length) return b;
  const nb = b.slice();
  rows.forEach((r) => { for (let c = 0; c < N; c++) nb[idx(r, c)] = 0; });
  cols.forEach((c) => { for (let r = 0; r < N; r++) nb[idx(r, c)] = 0; });
  return nb;
}
// most pieces of `pieces` that can be placed in sequence (any order); stops early when all fit
function playable(b, pieces, budget = { n: 25000 }) {
  if (!pieces.length) return 0;
  if (pieces.length === 1) return fitsAnywhere(shapeOf(pieces[0]), b) ? 1 : 0;
  let best = 0;
  const tried = new Set();
  for (let i = 0; i < pieces.length; i++) {
    const sh = shapeOf(pieces[i]);
    if (tried.has(sh.id)) continue; tried.add(sh.id);
    const rest = pieces.filter((_, j) => j !== i);
    for (let r = 0; r <= N - sh.rows; r++) for (let c = 0; c <= N - sh.cols; c++) {
      if (!canPlace(sh, r, c, b)) continue;
      if (--budget.n < 0) return best;
      const nb = b.slice();
      for (const [dr, dc] of sh.cells) nb[idx(r + dr, c + dc)] = 1;
      const got = 1 + playable(clearFullCopy(nb), rest, budget);
      if (got > best) best = got;
      if (best === pieces.length) return best;
    }
  }
  return best;
}
function newTray() {
  const d = difficulty(score);
  let bestT = null, bestN = -1;
  for (let i = 0; i < 60; i++) {
    const t = [randomPiece(d), randomPiece(d), randomPiece(d)];
    const n = playable(board, t);
    if (n === 3) return t;
    if (n > bestN) { bestN = n; bestT = t; }
  }
  // board is genuinely tight: fall back to smaller pieces before giving up
  for (let i = 0; i < 60; i++) {
    const t = [randomPiece(0), randomPiece(0), randomPiece(0)];
    const n = playable(board, t);
    if (n === 3) return t;
    if (n > bestN) { bestN = n; bestT = t; }
  }
  return bestT;
}

// ---------- score levels (background color) ----------
const LEVELS = [0, 100, 200, 300, 500, 700, 1000, 1500, 2000];
let level = 0;
const levelFor = (s) => LEVELS.reduce((l, t, i) => (s >= t ? i : l), 0);
function applyLevel(announce) {
  const l = levelFor(score);
  if (l === level && document.body.dataset.level === String(l)) return;
  const up = l > level;
  level = l;
  document.body.dataset.level = l;
  if (announce && up) {
    const b = document.createElement('div');
    b.className = 'levelup'; b.textContent = 'LEVEL ' + (l + 1);
    $('subhud').appendChild(b);
    setTimeout(() => b.remove(), 2300);
    sfx.levelUp(l); buzz([20, 30, 40]);
  }
}
function deal(t) {
  tray = t; dealT0 = now();
  [0, 1, 2].forEach((i) => sfx.deal(i));
}

// ---------- lifecycle ----------
function newGame() {
  board = new Array(N * N).fill(0);
  score = 0; combo = 0; sinceClear = 0; over = false; gemsThisGame = 0;
  closeRevive(); revivesUsed = 0;
  dispScore = 0; bestAtStart = best; newRecordShown = false;
  clearing = []; pops = [];
  applyLevel(false);
  hide('over');
  if (!settings.tutorialDone) startTutorial();
  else { tutorial = 0; deal(newTray()); }
  persist();
  updateHud();
}

function startTutorial() {
  // A nearly-finished bottom row and a 2-block piece that completes it: instant first win.
  board = new Array(N * N).fill(0);
  for (let c = 0; c < N - 2; c++) board[idx(N - 1, c)] = 1 + (c % 7);
  board[idx(N - 2, 0)] = 6; board[idx(N - 2, 1)] = 6; board[idx(N - 3, 0)] = 6; // leftovers, so the first clear isn't a "perfect"
  tray = null;
  deal([{ shape: 1, color: 4 }, randomPiece(), randomPiece()]);
  tutorial = 1; tutMoves = 0;
  setTip('Drag the block into the gap');
}
function advanceTutorial(cleared) {
  if (!tutorial) return;
  tutMoves++;
  if (tutorial === 1) {
    tutorial = 2; tutMoves = 0;
    setTip(cleared ? 'Nice! Full rows and columns clear away' : 'Fill a whole row or column to clear it');
    if (cleared) setTimeout(() => { if (tutorial === 2) { tutorial = 3; tutMoves = 0; setTip('Clear again within 3 moves for a COMBO'); } }, 2600);
  } else if (tutorial === 2 && (cleared || tutMoves >= 4)) {
    tutorial = 3; tutMoves = 0; setTip('Clear again within 3 moves for a COMBO');
  } else if (tutorial === 3 && (combo >= 2 || tutMoves >= 5)) {
    finishTutorial(combo >= 2 ? 'Combo! You got it. Have fun!' : 'You got it. Have fun!');
  }
}
function finishTutorial(msg) {
  tutorial = 0; settings.tutorialDone = true; store.saveSettings(settings);
  setTip(msg); setTimeout(() => setTip(''), 2500);
}

function persist() {
  if (over) { store.clearState(); return; }
  store.saveState({ v: 1, n: N, board, tray, score, combo, sinceClear, bestAtStart, gemsThisGame, revivesUsed });
}
function restore() {
  const s = store.loadState();
  if (!s || s.v !== 1 || (s.n || 8) !== N || !Array.isArray(s.board) || s.board.length !== N * N) return false;
  board = s.board; tray = s.tray; score = s.score | 0; combo = s.combo | 0; sinceClear = s.sinceClear | 0;
  gemsThisGame = s.gemsThisGame | 0; revivesUsed = s.revivesUsed | 0;
  bestAtStart = s.bestAtStart ?? best; over = false; dispScore = score;
  if (score > best) { best = score; store.saveBest(best); }
  applyLevel(false);
  if (!tray.some(Boolean)) deal(newTray());
  updateHud();
  if (!tray.some((p) => p && fitsAnywhere(shapeOf(p)))) outOfMoves();
  return true;
}

function place(slot, r0, c0) {
  const piece = tray[slot];
  const shape = shapeOf(piece);
  const t = now();
  const { ix, iy, cell } = L;
  for (const [r, c] of shape.cells) {
    board[idx(r0 + r, c0 + c)] = piece.color;
    pops.push({ r: r0 + r, c: c0 + c, t0: t, color: piece.color });
  }
  tray[slot] = null;
  { const pc = view(ix + (c0 + shape.cols / 2) * cell, iy + (r0 + shape.rows / 2) * cell);
    fx.sparkle(pc.x, pc.y, 4, cell * 0.35, BLOCK_COLORS[piece.color].light, 140); }
  score += shape.cells.length;
  sfx.place(shape.cells.length); buzz(12);

  const { rows, cols } = fullLines(board);
  const lines = rows.length + cols.length;
  if (lines > 0) {
    combo++; sinceClear = 0;
    clearLines(rows, cols, r0 + shape.rows / 2, c0 + shape.cols / 2, t);
    let pts = lines * lines * 10 * Math.max(1, combo);
    const perfect = board.every((v) => !v);
    if (perfect) pts += 300;
    score += pts;
    stats.lines += lines; store.saveStats(stats);

    // rewards: 1 gem per line, +1 per combo step beyond the first, +5 for perfect
    const gems = lines + Math.max(0, combo - 1) + (perfect ? 5 : 0);
    gemsThisGame += gems; rw.addGems(gems);
    flyGems(gems, rows, cols);

    // feedback
    const level = perfect ? 3 : lines >= 4 ? 3 : lines === 3 ? 2 : lines === 2 ? 1 : combo >= 3 ? 1 : 0;
    const praise = perfect ? 'PERFECT!' : lines >= 4 ? 'Unbelievable!' : lines === 3 ? 'Amazing!' : lines === 2 ? 'Great!' : combo >= 3 ? 'Excellent!' : combo === 2 ? 'Good!' : '';
    const c = view(L.bx + L.size / 2, L.by + L.size * 0.42);
    fx.text(c.x, c.y, { text: '+' + pts, sub: praise, combo: combo >= 2 ? combo : 0, size: L.size * 0.1, level });
    if (praise) {
      fx.glow(c.x, c.y - L.size * 0.05, L.size * (0.35 + level * 0.08), level >= 2 ? 'rgba(255,200,40,0.55)' : 'rgba(150,200,255,0.4)', 0.9);
      const R = L.size * 0.34;
      for (let i = 0; i < 6 + level * 3; i++) { const a = (i / (6 + level * 3)) * Math.PI * 2; fx.sparkle(c.x + Math.cos(a) * R, c.y - L.size * 0.05 + Math.sin(a) * R * 0.5, 1, L.cell * 0.4, '#FFF3B0', 60); }
    }
    sfx.clear(lines, combo);
    if (level >= 1) { setTimeout(() => sfx.praise(level), 140); duck(900); }
    buzz(lines > 1 ? [25, 40, 35] : 30);
    shake = Math.min(16, 5 + lines * 3 + combo);
    if (level >= 2) flash();
    if (perfect) fx.cannons(90);

    rw.unlock('first_clear');
    if (lines >= 2) rw.unlock('double');
    if (lines >= 3) rw.unlock('triple');
    if (lines >= 4) rw.unlock('quad');
    if (combo >= 3) rw.unlock('combo3');
    if (combo >= 5) rw.unlock('combo5');
    if (combo >= 8) rw.unlock('combo8');
    if (perfect) rw.unlock('perfect');
    if (stats.lines >= 100) rw.unlock('lines100');
    if (stats.lines >= 500) rw.unlock('lines500');
  } else {
    sinceClear++;
    if (sinceClear >= 3 && combo > 0) { combo = 0; }
  }

  [[500, 's500'], [1000, 's1000'], [2500, 's2500'], [5000, 's5000'], [10000, 's10000']].forEach(([s, id]) => { if (score >= s) rw.unlock(id); });

  if (score > best) {
    best = score; store.saveBest(best);
    if (!newRecordShown && bestAtStart > 0) { newRecordShown = true; setTimeout(newBest, lines ? 700 : 100); }
  }

  setTimeout(() => { if (!over) applyLevel(true); }, lines ? 1300 : 200); // after the praise text clears
  advanceTutorial(lines > 0);
  if (!tray.some(Boolean)) setTimeout(() => { if (!over) { deal(newTray()); checkStuck(); persist(); } }, lines ? 250 : 120);
  else checkStuck();
  updateHud();
  persist();
}

function checkStuck() {
  if (!over && tray.some(Boolean) && !tray.some((p) => p && fitsAnywhere(shapeOf(p)))) outOfMoves();
}

// ---------- revive ----------
function outOfMoves() {
  if (over || stuck) return;
  if (revivesUsed < REVIVES_PER_GAME && score > 0 && !tutorial) offerRevive();
  else triggerGameOver();
}
function offerRevive() {
  stuck = true; setTip(''); combo = 0; updateHud();
  sfx.invalid(); buzz([30, 50, 30]); shake = 8;
  setTimeout(() => {
    if (!stuck) return;
    $('revive-score').textContent = score.toLocaleString();
    $('revive-cost').textContent = REVIVE_COST;
    refreshReviveGems();
    $('btn-revive-ad').disabled = !adsAvailable();
    show('revive');
    startReviveClock(REVIVE_SECONDS * 1000);
  }, 650);
}
function refreshReviveGems() {
  const poor = rw.rewards().gems < REVIVE_COST;
  $('btn-revive-gems').disabled = poor;
  $('btn-revive-gems').querySelector('.rl').textContent = poor ? 'Need gems' : 'Revive';
}
function startReviveClock(ms) {
  clearInterval(reviveTimer);
  reviveEnd = now() + ms;
  const ring = $('revive-ring'), num = $('revive-count'), C = 276.5;
  let shown = -1;
  const tick = () => {
    const left = Math.max(0, reviveEnd - now());
    ring.style.strokeDashoffset = (C * (1 - left / (REVIVE_SECONDS * 1000))).toFixed(1);
    const sec = Math.ceil(left / 1000);
    if (sec !== shown) { shown = sec; num.textContent = sec; num.classList.remove('tick'); void num.offsetWidth; num.classList.add('tick'); if (sec > 0 && sec <= 3) sfx.tick(); }
    if (left <= 0) declineRevive();
  };
  tick(); reviveTimer = setInterval(tick, 50);
}
function pauseReviveClock() { clearInterval(reviveTimer); return Math.max(0, reviveEnd - now()); }
function closeRevive() { clearInterval(reviveTimer); stuck = false; hide('revive'); hide('adbreak'); }
function declineRevive() {
  if (!stuck) return;
  closeRevive();
  triggerGameOver();
}
function doRevive(how) {
  if (!stuck) return;
  closeRevive();
  revivesUsed++;
  // clear the two fullest rows and two fullest columns
  const rowFill = [], colFill = [];
  for (let i = 0; i < N; i++) {
    let r = 0, c = 0;
    for (let j = 0; j < N; j++) { if (board[idx(i, j)]) r++; if (board[idx(j, i)]) c++; }
    rowFill.push([r, i]); colFill.push([c, i]);
  }
  const pick = (a) => a.filter(([n]) => n > 0).sort((x, y) => y[0] - x[0]).slice(0, 2).map(([, i]) => i);
  const rows = pick(rowFill), cols = pick(colFill);
  const t = now();
  clearLines(rows, cols, (N - 1) / 2, (N - 1) / 2, t);
  // a fresh, friendly tray where every piece fits
  let fresh = null;
  for (let i = 0; i < 120 && !fresh; i++) {
    const tr = [randomPiece(0), randomPiece(0), randomPiece(0)];
    if (playable(board, tr) === 3) fresh = tr;
  }
  deal(fresh || [{ shape: 0, color: 1 }, { shape: 0, color: 4 }, { shape: 0, color: 6 }]);
  const c = view(L.bx + L.size / 2, L.by + L.size * 0.42);
  fx.text(c.x, c.y, { text: 'REVIVED!', sub: '', combo: 0, size: L.size * 0.1, level: 2 });
  fx.glow(c.x, c.y, L.size * 0.5, 'rgba(80,255,170,0.5)', 0.9);
  fx.ring(c.x, c.y, L.size * 0.6, 'rgba(120,255,190,0.85)', 10, 0.7);
  sfx.levelUp(2); buzz([20, 40, 60]); flash();
  rw.unlock('revive');
  updateHud(); persist();
  if (how === 'gems') { dispGems = rw.rewards().gems; $('gems').textContent = dispGems.toLocaleString(); }
}
$('btn-revive-gems').addEventListener('click', () => {
  unlockAudio();
  if (!stuck) return;
  if (!rw.spendGems(REVIVE_COST)) { sfx.invalid(); return; }
  sfx.buy(); doRevive('gems');
});
$('btn-revive-ad').addEventListener('click', async () => {
  unlockAudio();
  if (!stuck) return;
  sfx.click();
  const left = pauseReviveClock();
  hide('revive');
  const ok = await showRewardedAd();
  if (!stuck) return;
  if (ok) doRevive('ad');
  else { show('revive'); startReviveClock(Math.max(left, 3000)); }
});
$('btn-revive-skip').addEventListener('click', () => { sfx.click(); declineRevive(); });

// ---------- test tools: only on localhost or with ?dev=1 in the address ----------
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || new URLSearchParams(location.search).has('dev')) {
  const bar = document.createElement('div');
  bar.className = 'devbar';
  bar.innerHTML = '<span>TEST</span><button data-dev="gems">+100 Gems</button><button data-dev="fill">Fill Board</button>';
  document.body.appendChild(bar);
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dev === 'gems') {
      rw.addGems(100); dispGems = rw.rewards().gems; $('gems').textContent = dispGems.toLocaleString(); bumpGems(); sfx.coin();
      renderThemes(); updateGemLine(); if (stuck) refreshReviveGems();
    } else if (b.dataset.dev === 'fill') {
      if (over || stuck) return;
      if (tutorial) finishTutorial('');
      // fill everything except isolated single holes, and deal pieces too big for them -> stuck
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) board[idx(r, c)] = (2 * r + c) % 5 === 0 ? 0 : 1 + ((r + c) % 7);
      if (score === 0) score = 50; // revive is only offered once you have a score
      deal([{ shape: 9, color: 2 }, { shape: 1, color: 5 }, { shape: 3, color: 7 }]);
      updateHud(); persist(); checkStuck();
    }
  });
}

function clearLines(rows, cols, cr, cc, t) {
  const { ix, iy, cell } = L;
  const set = new Map();
  rows.forEach((r) => { for (let c = 0; c < N; c++) set.set(idx(r, c), [r, c]); });
  cols.forEach((c) => { for (let r = 0; r < N; r++) set.set(idx(r, c), [r, c]); });
  for (const [k, [r, c]] of set) {
    if (!board[k]) continue; // revive clears partly empty lines
    const d = Math.hypot(r - cr, c - cc);
    clearing.push({ r, c, color: BLOCK_COLORS[board[k]], t0: t, delay: d * 30 });
    board[k] = 0;
  }
  // light beams along cleared lines + shockwave
  rows.forEach((r) => { const p = view(ix + cell * N / 2, iy + (r + 0.5) * cell); fx.beam(p.x, p.y, cell * N + cell, cell, 'rgba(255,255,255,0.9)'); });
  cols.forEach((c) => { const p = view(ix + (c + 0.5) * cell, iy + cell * N / 2); fx.beam(p.x, p.y, cell, cell * N + cell, 'rgba(255,255,255,0.9)'); });
  const p = view(ix + cc * cell, iy + cr * cell);
  fx.ring(p.x, p.y, cell * 4, 'rgba(255,255,255,0.8)', 8, 0.55);
  if (rows.length + cols.length >= 2) fx.ring(p.x, p.y, cell * 7, 'rgba(255,214,90,0.7)', 10, 0.75);
}

// Gems pop out of the cleared lines, hang for a beat, then zip into the gem counter.
function flyGems(n, rows, cols) {
  const { ix, iy, cell } = L;
  const srcs = [];
  rows.forEach((r) => { for (let c = 1; c < N; c += 2) srcs.push(view(ix + (c + 0.5) * cell, iy + (r + 0.5) * cell)); });
  cols.forEach((c) => { for (let r = 1; r < N; r += 2) srcs.push(view(ix + (c + 0.5) * cell, iy + (r + 0.5) * cell)); });
  srcs.sort(() => Math.random() - 0.5);
  pendingGems += n;
  gemsTo(srcs, n, 0.25, cell * 0.62);
}
function gemsTo(srcs, amount, delay = 0, size = 26) {
  const target = $('gem-icon').getBoundingClientRect();
  const tx = target.left + target.width / 2, ty = target.top + target.height / 2;
  const count = Math.min(amount, 12);
  const share = Math.floor(amount / count);
  let left = amount;
  for (let i = 0; i < count; i++) {
    const add = i === count - 1 ? left : share; left -= add;
    const s = srcs[i % srcs.length];
    fx.gem(s.x, s.y, tx, ty, {
      delay: delay + i * 0.06, size,
      onArrive: () => {
        pendingGems = Math.max(0, pendingGems - add);
        dispGems = Math.min(rw.rewards().gems, dispGems + add); bumpGems(); sfx.coin();
        if (i === 0) gemPlus(amount);
      },
    });
  }
}
function gemPlus(n) {
  const el = document.createElement('span');
  el.className = 'gem-plus'; el.textContent = '+' + n;
  $('gem-pill').appendChild(el);
  setTimeout(() => el.remove(), 950);
}

function triggerGameOver() {
  over = true; overT0 = now();
  store.clearState();
  stats.games++; store.saveStats(stats);
  store.saveBest(score);
  if (stats.games >= 10) rw.unlock('games10');
  if (stats.games >= 50) rw.unlock('games50');
  if (tutorial) finishTutorial('');
  setTip('');
  setTimeout(() => sfx.gameOver(), 250);
  setTimeout(showGameOver, 1700);
}

function showGameOver() {
  const record = score > bestAtStart && score > 0;
  const starsN = record ? 3 : score >= best * 0.6 ? 2 : 1;
  $('over-title').textContent = record ? 'New Record!' : 'No More Space';
  $('over-best').textContent = best.toLocaleString();
  $('over-gems').textContent = '+0';
  $('over').classList.toggle('record', record);
  const stars = [...document.querySelectorAll('#over .stars img')];
  stars.forEach((s) => s.classList.remove('on'));
  show('over');
  // count-up score with ticks, then stars drop in
  const el = $('over-score'), dur = Math.min(1400, 400 + score * 2), t0 = now();
  let lastTick = 0;
  (function step() {
    const k = clamp01((now() - t0) / dur);
    el.textContent = Math.round(score * easeOut(k)).toLocaleString();
    if (now() - lastTick > 60 && k < 1) { sfx.tick(); lastTick = now(); }
    if (k < 1) requestAnimationFrame(step);
    else {
      stars.slice(0, starsN).forEach((s, i) => setTimeout(() => {
        s.classList.add('on'); sfx.star(i); buzz(20);
        const r = s.getBoundingClientRect(); fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, 6, 14, '#FFF3B0', 220);
      }, 150 + i * 280));
      const after = 150 + starsN * 280;
      if (record) setTimeout(() => { sfx.record(); duck(1500); fx.cannons(110); }, after);
      // gems earned this game tick up
      if (gemsThisGame > 0) setTimeout(() => {
        const ge = $('over-gems'), chip = $('over-gem-chip'), t1 = now(), d = Math.min(900, 200 + gemsThisGame * 40);
        let shown = 0;
        (function tick() {
          const v = Math.round(gemsThisGame * clamp01((now() - t1) / d));
          if (v !== shown) { shown = v; ge.textContent = '+' + v; sfx.coin(); chip.classList.remove('counting'); void chip.offsetWidth; chip.classList.add('counting'); }
          if (v < gemsThisGame) setTimeout(tick, 70);
        })();
      }, after + (record ? 400 : 100));
    }
  })();
}

// ---------- HUD / DOM ----------
function updateHud() {
  $('best').textContent = best.toLocaleString();
  const pill = $('combo');
  if (combo >= 2 && !over) {
    pill.classList.remove('hidden');
    $('combo-n').textContent = 'x' + combo;
    pill.dataset.heat = Math.min(combo, 6);
    const left = 3 - sinceClear;
    [...pill.querySelectorAll('.dot')].forEach((d, i) => d.classList.toggle('on', i < left));
  } else pill.classList.add('hidden');
}
function setTip(text) {
  const el = $('tip');
  if (!text) { el.classList.add('hidden'); return; }
  el.textContent = text; el.classList.remove('hidden');
  el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
}
function bumpGems() {
  $('gems').textContent = dispGems.toLocaleString();
  const el = $('gem-pill'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}
function flash() { const f = $('flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
// New best mid-game: badge under the score + confetti popping out of the crown (doesn't block the board)
function newBest() {
  const b = document.createElement('div');
  b.className = 'newbest'; b.textContent = 'NEW BEST!';
  $('subhud').appendChild(b);
  setTimeout(() => b.remove(), 2300);
  sfx.record(); duck(1500); buzz([30, 50, 30, 50, 60]);
  const crown = document.querySelector('.hud .best'); crown.classList.remove('glow'); void crown.offsetWidth; crown.classList.add('glow');
  const r = crown.getBoundingClientRect();
  fx.confetti(r.left + 20, r.top + r.height / 2, 60, 650);
  fx.sparkle(r.left + 20, r.top + r.height / 2, 8, 14, '#FFF3B0', 200);
}
// achievement toasts: one at a time so they never pile up over the HUD
const toastQ = [];
let toastBusy = false;
function toast(a) { pendingGems += a.gems; toastQ.push(a); if (!toastBusy) nextToast(); }
function nextToast() {
  const a = toastQ.shift();
  if (!a) { toastBusy = false; return; }
  toastBusy = true;
  showToast(a);
  setTimeout(nextToast, 2900);
}
function showToast(a) {
  const el = document.createElement('div');
  el.className = 'reward';
  el.innerHTML = `<span class="badge"><img src="assets/ui/trophy.svg" alt=""></span><div class="txt"><small>Trophy unlocked</small><b class="ttl"></b><span class="dsc"></span></div><em><img src="assets/ui/gem.svg" alt="">+${a.gems}</em>`;
  el.querySelector('.ttl').textContent = a.title;
  el.querySelector('.dsc').textContent = a.desc;
  $('toasts').appendChild(el);
  setTimeout(() => {
    sfx.achievement(); buzz([20, 40, 20]);
    const r = el.querySelector('.badge').getBoundingClientRect();
    fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, 10, 16, '#FFF3B0', 220);
  }, 80);
  // the trophy's gem prize flies from the card into the counter
  setTimeout(() => {
    const e = el.querySelector('em').getBoundingClientRect();
    gemsTo([{ x: e.left + 16, y: e.top + e.height / 2 }], a.gems, 0, 24);
  }, 900);
  setTimeout(() => el.classList.add('out'), 2500);
  setTimeout(() => el.remove(), 2850);
}
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }

// ---------- layout ----------
function layout() {
  const rect = canvas.parentElement.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, 3);
  W = rect.width; H = rect.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const pad = 12;
  const size = Math.max(120, Math.min(W - pad * 2, (H - pad * 2) / 1.42, 560));
  const bp = size * 0.022;
  const cell = (size - bp * 2) / N;
  const bx = (W - size) / 2, by = pad;
  const trayY = by + size + 8;
  const trayH = H - trayY - pad;
  const ref = (size - bp * 2) / 8; // tray pieces keep a comfortable size whatever the grid
  const tCell = Math.max(8, Math.min(ref * 0.56, cell * 1.1, (W / 3 - 14) / 5, (trayH - 10) / 5));
  L = { size, bp, cell, bx, by, ix: bx + bp, iy: by + bp, trayY, trayH, tCell, sx: rect.left, sy: rect.top };
}
function trayOrigin(slot, piece) {
  const s = shapeOf(piece);
  const cx = W * (slot + 0.5) / 3, cy = L.trayY + L.trayH / 2;
  return { x: cx - s.cols * L.tCell / 2, y: cy - s.rows * L.tCell / 2 };
}

// ---------- input ----------
canvas.addEventListener('pointerdown', (e) => {
  unlockAudio();
  if (over || stuck || drag) return;
  const { x, y } = pt(e);
  if (y < L.trayY - 10) return;
  const slot = Math.max(0, Math.min(2, Math.floor(x / (W / 3))));
  const piece = tray[slot];
  if (!piece) return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  drag = { slot, piece, px: x, py: y, touch: e.pointerType !== 'mouse', t0: now(), id: e.pointerId };
  returning = null; lastSnapKey = '';
  sfx.pick(); buzz(6);
  computeSnap();
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const { x, y } = pt(e);
  drag.px = x; drag.py = y;
  computeSnap();
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null;
  if (d.valid && e.type === 'pointerup') place(d.slot, d.gr, d.gc);
  else {
    const o = dragOrigin(d);
    returning = { slot: d.slot, piece: d.piece, x0: o.x, y0: o.y, c0: L.cell, t0: now() };
    if (o.y < L.trayY - L.cell) { sfx.invalid(); buzz([10, 30, 10]); }
  }
};
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
function pt(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
function dragOrigin(d) {
  const s = shapeOf(d.piece), c = L.cell;
  return { x: d.px - s.cols * c / 2, y: d.touch ? d.py - s.rows * c - c * 1.1 : d.py - s.rows * c / 2 };
}
function computeSnap() {
  const s = shapeOf(drag.piece);
  const o = dragOrigin(drag);
  const gc = Math.round((o.x - L.ix) / L.cell), gr = Math.round((o.y - L.iy) / L.cell);
  drag.gr = gr; drag.gc = gc;
  drag.valid = canPlace(s, gr, gc);
  drag.clearRows = []; drag.clearCols = [];
  if (drag.valid) {
    const b = board.slice();
    for (const [r, c] of s.cells) b[idx(gr + r, gc + c)] = drag.piece.color;
    const f = fullLines(b);
    drag.clearRows = f.rows; drag.clearCols = f.cols;
  }
  const key = drag.valid ? gr + ',' + gc : '';
  if (key && key !== lastSnapKey) { sfx.hover(); if (drag.clearRows.length + drag.clearCols.length) buzz(4); }
  lastSnapKey = key;
}

// ---------- rendering ----------
function drawBlock(x, y, s, color, alpha = 1, nb = 0) {
  if (s <= 0) return;
  if (alpha !== 1) g.globalAlpha = alpha;
  if (nb && color.style === 'bricks') { // joined brick: stretch over the gap so the piece reads as one
    const e = s * 0.025;
    g.drawImage(blockSprite(color, s, dpr, nb), x - (nb & 8 ? e : 0), y - (nb & 1 ? e : 0), s + (nb & 8 ? e : 0) + (nb & 2 ? e : 0), s + (nb & 1 ? e : 0) + (nb & 4 ? e : 0));
  } else g.drawImage(blockSprite(color, s, dpr), x, y, s, s);
  if (alpha !== 1) g.globalAlpha = 1;
}
function drawPiece(piece, x, y, cell, alpha = 1, colorOverride, scale = 1) {
  const s = shapeOf(piece);
  const col = colorOverride || BLOCK_COLORS[piece.color];
  const gap = cell * 0.04;
  const cx = x + s.cols * cell / 2, cy = y + s.rows * cell / 2;
  const has = col.style === 'bricks' ? new Set(s.cells.map(([r, c]) => r * 16 + c)) : null;
  for (const [r, c] of s.cells) {
    const bx = x + c * cell + gap / 2, by = y + r * cell + gap / 2, sz = cell - gap;
    const nb = has ? (has.has((r - 1) * 16 + c) ? 1 : 0) | (has.has(r * 16 + c + 1) ? 2 : 0) | (has.has((r + 1) * 16 + c) ? 4 : 0) | (has.has(r * 16 + c - 1) ? 8 : 0) : 0;
    drawBlock(cx + (bx - cx) * scale, cy + (by - cy) * scale, sz * scale, col, alpha, nb);
  }
}

let last = now();
function frame() {
  const t = now();
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  render(t, dt);
  fx.frame(dt);
  // score counter rolls up toward the real score
  if (dispScore !== score) {
    dispScore += (score - dispScore) * Math.min(1, dt * 10);
    if (Math.abs(score - dispScore) < 0.5) dispScore = score;
  }
  const shown = Math.round(dispScore);
  if (shown !== lastShownScore) {
    const el = $('score');
    el.textContent = shown.toLocaleString();
    if (shown > lastShownScore && lastShownScore >= 0) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    lastShownScore = shown;
    $('best').textContent = best.toLocaleString();
  }
  if (!fx.flying && pendingGems === 0 && dispGems !== rw.rewards().gems) { dispGems = rw.rewards().gems; $('gems').textContent = dispGems.toLocaleString(); }
  requestAnimationFrame(frame);
}

function render(t, dt) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (shake > 0.2) { g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= Math.pow(0.0005, dt); } else shake = 0;

  const { bx, by, size, ix, iy, cell } = L;
  // board: chunky rim (light top, dark bottom) around a deep navy well; glows hot during combos
  const heat = combo >= 2 ? Math.min(combo - 1, 5) / 5 : 0;
  const rim = Math.max(4, size * 0.016), rr = size * 0.035;
  g.shadowColor = heat > 0 ? `rgba(255,${170 - heat * 110},40,${0.45 + heat * 0.4})` : 'rgba(5,10,50,0.55)';
  g.shadowBlur = heat > 0 ? 22 + heat * 18 + Math.sin(t / 140) * 6 * heat : 18; g.shadowOffsetY = heat > 0 ? 0 : 10;
  roundRect(g, bx - rim, by - rim, size + rim * 2, size + rim * 2, rr + rim);
  const rg = g.createLinearGradient(0, by - rim, 0, by + size + rim);
  rg.addColorStop(0, heat > 0 ? '#FFB347' : '#5B7BFF'); rg.addColorStop(1, heat > 0 ? '#C2185B' : UI.boardRim);
  g.fillStyle = rg; g.fill();
  g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
  drawRimGlow(t, bx - rim / 2, by - rim / 2, size + rim, size + rim, rr + rim / 2, rim, heat);
  roundRect(g, bx, by, size, size, rr); g.fillStyle = UI.boardRimDark; g.fill();
  roundRect(g, bx + 2, by + 3, size - 4, size - 5, rr * 0.9); g.fillStyle = UI.board; g.fill();

  const hiRows = new Set(drag?.clearRows || []), hiCols = new Set(drag?.clearCols || []);
  const dragColor = drag ? BLOCK_COLORS[drag.piece.color] : null;
  const gap = cell * 0.04;
  const overP = over ? clamp01((t - overT0) / 1100) : 0;
  const pulse = 0.5 + 0.5 * Math.sin(t / 90);

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const x = ix + c * cell, y = iy + r * cell;
      const v = board[idx(r, c)];
      if (!v) {
        // recessed slot: dark top lip, lighter floor
        const cg = cell * 0.05, cs = cell - cg * 2, cr = cell * 0.14;
        roundRect(g, x + cg, y + cg, cs, cs, cr); g.fillStyle = UI.cellShade; g.fill();
        roundRect(g, x + cg, y + cg + cs * 0.08, cs, cs * 0.92, cr); g.fillStyle = UI.cellEmpty; g.fill();
        continue;
      }
      let col = BLOCK_COLORS[v];
      const hi = hiRows.has(r) || hiCols.has(c);
      if (hi) col = dragColor;
      if (over && (N - 1 - r) / N < overP) col = UI.dead;
      let s = cell - gap, ox = 0;
      const pop = pops.find((p) => p.r === r && p.c === c);
      if (pop) { // lands slightly big, squashes, settles
        const k = clamp01((t - pop.t0) / 300);
        const sc = k < 0.3 ? 1.16 - 0.24 * (k / 0.3) : 0.92 + 0.08 * easeOutBack((k - 0.3) / 0.7);
        ox = (s - s * sc) / 2; s *= sc;
      }
      if (hi) { const sc = 1 + pulse * 0.05; ox -= (s * sc - s) / 2; s *= sc; }
      let nb = 0;
      if (col.style === 'bricks' && !pop && !hi) {
        const same = (rr, cc) => rr >= 0 && rr < N && cc >= 0 && cc < N && board[idx(rr, cc)] === v && !(hiRows.has(rr) || hiCols.has(cc));
        nb = (same(r - 1, c) ? 1 : 0) | (same(r, c + 1) ? 2 : 0) | (same(r + 1, c) ? 4 : 0) | (same(r, c - 1) ? 8 : 0);
      }
      drawBlock(x + gap / 2 + ox, y + gap / 2 + ox, s, col, 1, nb);
    }
  }
  // landing flash + light outline that expands out of each placed cell
  if (pops.length) {
    g.save();
    for (const p of pops) {
      const k = clamp01((t - p.t0) / 420), e = easeOut(k);
      const x = ix + p.c * cell + gap / 2, y = iy + p.r * cell + gap / 2, s = cell - gap;
      const col = BLOCK_COLORS[p.color] || BLOCK_COLORS[1];
      if (k < 0.45) {
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = `rgba(255,255,255,${0.55 * (1 - k / 0.45)})`;
        roundRect(g, x, y, s, s, s * 0.16); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      const grow = s * 0.28 * e;
      g.globalAlpha = 1 - e; g.strokeStyle = col.light; g.lineWidth = Math.max(1.5, cell * 0.07 * (1 - e));
      roundRect(g, x - grow, y - grow, s + grow * 2, s + grow * 2, s * 0.2); g.stroke();
      g.globalAlpha = 1;
    }
    g.restore();
  }
  pops = pops.filter((p) => t - p.t0 < 420);

  // ghost preview + glow on lines about to clear
  if (drag && drag.valid) {
    const s = shapeOf(drag.piece);
    for (const [r, c] of s.cells) drawBlock(ix + (drag.gc + c) * cell + gap / 2, iy + (drag.gr + r) * cell + gap / 2, cell - gap, dragColor, hiRows.size + hiCols.size ? 0.85 : 0.4);
    if (hiRows.size + hiCols.size) {
      g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,255,255,${0.06 + pulse * 0.08})`;
      hiRows.forEach((r) => g.fillRect(ix, iy + r * cell, cell * N, cell));
      hiCols.forEach((c) => g.fillRect(ix + c * cell, iy, cell, cell * N));
      g.restore();
    }
  }

  // clearing cells: flash white, then pop & shatter
  clearing = clearing.filter((cl) => {
    const k = (t - cl.t0 - cl.delay) / 280;
    const x = ix + cl.c * cell + gap / 2, y = iy + cl.r * cell + gap / 2, s = cell - gap;
    if (k < 0) { drawBlock(x, y, s, cl.color); return true; }
    if (!cl.burst) {
      cl.burst = true;
      const p = view(x + s / 2, y + s / 2);
      fx.burst(p.x, p.y, cl.color.base, 5, cell * 0.28, 320);
      fx.sparkle(p.x, p.y, 1, cell * 0.35);
    }
    if (k >= 1) return false;
    const sc = k < 0.25 ? 1 + k * 0.6 : (1 - easeOut((k - 0.25) / 0.75)) * 1.15;
    drawBlock(x + (s - s * sc) / 2, y + (s - s * sc) / 2, s * sc, cl.color);
    g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,255,255,${0.7 * (1 - k)})`;
    roundRect(g, x + (s - s * sc) / 2, y + (s - s * sc) / 2, s * sc, s * sc, s * 0.14); g.fill(); g.restore();
    return true;
  });

  // tray (pops in when dealt)
  for (let i = 0; i < 3; i++) {
    const p = tray[i];
    if (!p || (drag && drag.slot === i) || (returning && returning.slot === i)) continue;
    const o = trayOrigin(i, p);
    const fits = !over && fitsAnywhere(shapeOf(p));
    const k = clamp01((t - dealT0 - i * 90) / 320);
    const bob = tutorial === 1 && i === 0 ? Math.sin(t / 250) * 3 : 0;
    drawPiece(p, o.x, o.y + bob, L.tCell, fits ? 1 : 0.35, over ? UI.dead : null, easeOutBack(k));
  }

  if (returning) {
    const k = clamp01((t - returning.t0) / 170), e = easeOut(k);
    const o = trayOrigin(returning.slot, returning.piece);
    const c = returning.c0 + (L.tCell - returning.c0) * e;
    drawPiece(returning.piece, returning.x0 + (o.x - returning.x0) * e, returning.y0 + (o.y - returning.y0) * e, c);
    if (k >= 1) returning = null;
  }

  if (drag) {
    const k = clamp01((t - drag.t0) / 110);
    const c = L.tCell + (cell - L.tCell) * easeOut(k);
    const s = shapeOf(drag.piece), o = dragOrigin(drag);
    const cx = o.x + s.cols * cell / 2, cy = o.y + s.rows * cell / 2;
    g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 18; g.shadowOffsetY = 10;
    drawPiece(drag.piece, cx - s.cols * c / 2, cy - s.rows * c / 2, c);
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
  }

  if (tutorial === 1 && !drag && tray[0]) drawHand(t);
}

// ---------- revolving light around the board ----------
// level glow colors (mirror body[data-level] in style.css)
const LEVEL_GLOW = ['#4FE3FF', '#5CF2FF', '#3DFFD0', '#C69CFF', '#F58CFF', '#FF77C0', '#FFA24C', '#FF5A6E', '#FF7A2A'];
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}
// One smooth stroke along the rim, lit by a rotating conic gradient: two light
// trails with a bright head and a long soft tail. No segments, so no beading.
function drawRimGlow(t, x, y, w, h, r, rim, heat) {
  const color = heat > 0 ? '#FFB347' : LEVEL_GLOW[level] || LEVEL_GLOW[0];
  const lap = 6 - heat * 3;                   // seconds per lap; faster during combos
  const ang = ((t / 1000) / lap) * Math.PI * 2;
  const cx = x + w / 2, cy = y + h / 2;
  g.save();
  // soft, even base light so the frame never looks dead between the trails
  roundRect(g, x, y, w, h, r);
  g.strokeStyle = rgba(color, 0.22); g.lineWidth = rim * 0.6; g.stroke();
  if (!g.createConicGradient) { g.restore(); return; }
  const grad = g.createConicGradient(ang, cx, cy);
  for (const o of [0, 0.5]) {                  // tail fades in, head is crisp
    grad.addColorStop(o, rgba(color, 0));
    grad.addColorStop(o + 0.16, rgba(color, 0.35));
    grad.addColorStop(o + 0.3, rgba(color, 1));
    grad.addColorStop(o + 0.335, '#FFFFFF');
    grad.addColorStop(o + 0.345, rgba(color, 0));
    grad.addColorStop(o + 0.5 - 1e-4, rgba(color, 0));
  }
  // outer bloom: the shadow takes the gradient's alpha, so it glows only where the light is
  g.shadowColor = color; g.shadowBlur = rim * 4;
  roundRect(g, x, y, w, h, r);
  g.strokeStyle = grad; g.lineWidth = rim * 1.1; g.stroke();
  g.globalCompositeOperation = 'lighter';       // brighter inner core
  g.shadowBlur = rim * 1.5;
  g.lineWidth = rim * 0.35; g.stroke();
  g.restore();
}

// tutorial hand: grabs the first piece and drags it to the gap
function drawHand(t) {
  const cyc = ((t - dealT0 - 600) % 2200) / 2200;
  if (t - dealT0 < 600) return;
  const piece = tray[0], s = shapeOf(piece);
  const o = trayOrigin(0, piece);
  const from = { x: o.x + s.cols * L.tCell / 2, y: o.y + s.rows * L.tCell / 2 };
  const to = { x: L.ix + (N - 1) * L.cell, y: L.iy + (N - 0.5) * L.cell };
  let x = from.x, y = from.y, a = 1, press = 0, ghost = 0;
  if (cyc < 0.12) { a = cyc / 0.12; }
  else if (cyc < 0.22) { press = (cyc - 0.12) / 0.1; }
  else if (cyc < 0.72) { const e = easeOut((cyc - 0.22) / 0.5); x += (to.x - from.x) * e; y += (to.y - from.y) * e; press = 1; ghost = 1; }
  else if (cyc < 0.85) { x = to.x; y = to.y; press = 1 - (cyc - 0.72) / 0.13; ghost = 1 - (cyc - 0.72) / 0.13; }
  else { x = to.x; y = to.y; a = 1 - (cyc - 0.85) / 0.15; }
  if (ghost > 0) {
    const c = L.cell;
    drawPiece(piece, x - s.cols * c / 2, y - s.rows * c / 2, c, 0.5 * ghost);
  }
  const hs = L.cell * 1.25 * (1 - press * 0.1);
  g.save(); g.globalAlpha = a;
  if (handImg.complete) g.drawImage(handImg, x - hs * 0.33, y - hs * 0.08, hs, hs * 1.25);
  g.restore();
}

// ---------- settings, themes, achievements ----------
function applySettings() {
  setSoundEnabled(settings.sound); setMusicEnabled(settings.music); setHaptics(settings.haptics);
  $('opt-sound').checked = settings.sound;
  $('opt-music').checked = settings.music;
  $('opt-haptics').checked = settings.haptics;
}
function renderThemes() {
  const R = rw.rewards();
  const wrap = $('themes'); wrap.innerHTML = '';
  Object.entries(THEMES).forEach(([id, th]) => {
    const owned = rw.owns(id), active = R.theme === id;
    const b = document.createElement('button');
    b.className = 'theme' + (active ? ' active' : '') + (owned ? '' : ' locked');
    const sw = themeColors(id).map((c) => c.img || c.style
      ? `<i class="pic" style="background-image:url(${c.img ? c.img.src : blockSprite(c, 20, 2).toDataURL()})"></i>`
      : `<i style="background:${c.base};box-shadow:inset 0 -3px 0 ${c.dark},inset 0 3px 0 ${c.light}"></i>`).join('');
    b.innerHTML = `<span class="sw">${sw}</span><span class="nm"></span><span class="st">${active ? 'In use' : owned ? 'Use' : `<img src="assets/ui/gem.svg" alt="">${th.cost}`}</span>`;
    b.querySelector('.nm').textContent = th.name;
    b.addEventListener('click', () => {
      if (owned) { rw.chooseTheme(id); setTheme(id); sfx.click(); renderThemes(); return; }
      if (rw.buy(id, th.cost)) {
        rw.chooseTheme(id); setTheme(id); sfx.buy(); buzz([20, 40, 20]);
        const r = b.getBoundingClientRect(); fx.confetti(r.left + r.width / 2, r.top + 10, 50, 550);
        dispGems = rw.rewards().gems; $('gems').textContent = dispGems.toLocaleString();
        renderThemes(); updateGemLine();
      } else {
        sfx.invalid(); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
        $('theme-note').textContent = `You need ${th.cost - R.gems} more gems. Clear lines to earn them!`;
      }
    });
    wrap.appendChild(b);
  });
}
function updateGemLine() { $('theme-note').textContent = `You have ${rw.rewards().gems} gems. Clear lines to earn more.`; }
function renderAchievements() {
  const R = rw.rewards();
  $('ach-count').textContent = `${rw.unlockedCount()} / ${rw.ACHIEVEMENTS.length}`;
  const list = $('ach-list'); list.innerHTML = '';
  rw.ACHIEVEMENTS.forEach((a) => {
    const got = !!R.ach[a.id];
    const li = document.createElement('li');
    li.className = got ? 'got' : '';
    li.innerHTML = `<img src="assets/ui/${got ? 'trophy' : 'lock'}.svg" alt=""><div><b></b><span></span></div><em><img src="assets/ui/gem.svg" alt="">${a.gems}</em>`;
    li.querySelector('b').textContent = a.title;
    li.querySelector('span').textContent = a.desc;
    list.appendChild(li);
  });
}

$('btn-settings').addEventListener('click', () => {
  sfx.click();
  $('stat-best').textContent = best.toLocaleString();
  $('stat-games').textContent = stats.games.toLocaleString();
  $('stat-lines').textContent = stats.lines.toLocaleString();
  renderGrid();
  show('settings');
});
$('gem-pill').addEventListener('click', () => { sfx.click(); renderThemes(); updateGemLine(); show('shop'); });
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { sfx.click(); hide(b.dataset.close); }));
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
  sfx.click(); hide('settings');
  if (b.dataset.open === 'shop') { renderThemes(); updateGemLine(); }
  if (b.dataset.open === 'trophies') renderAchievements();
  show(b.dataset.open);
}));
function renderGrid() { $('grid-val').textContent = `${N} \u00d7 ${N}`; $('grid-minus').disabled = N <= 6; $('grid-plus').disabled = N >= 15; }
function setGrid(n) {
  n = Math.min(15, Math.max(6, n));
  if (n === N) return;
  sfx.click();
  if (!over && score > 0) { stats.games++; store.saveStats(stats); }
  N = n; settings.gridSize = n; store.saveSettings(settings);
  renderGrid(); layout(); newGame();
}
$('grid-minus').addEventListener('click', () => setGrid(N - 1));
$('grid-plus').addEventListener('click', () => setGrid(N + 1));

$('opt-sound').addEventListener('change', (e) => { settings.sound = e.target.checked; store.saveSettings(settings); applySettings(); sfx.click(); });
$('opt-music').addEventListener('change', (e) => { settings.music = e.target.checked; store.saveSettings(settings); unlockAudio(); applySettings(); });
$('opt-haptics').addEventListener('change', (e) => { settings.haptics = e.target.checked; store.saveSettings(settings); applySettings(); buzz(20); });
$('btn-restart').addEventListener('click', () => {
  sfx.click(); hide('settings');
  if (!over && score > 0) { stats.games++; store.saveStats(stats); }
  newGame();
});
$('btn-tutorial').addEventListener('click', () => {
  sfx.click(); hide('settings');
  settings.tutorialDone = false; store.saveSettings(settings);
  if (!over && score > 0) { stats.games++; store.saveStats(stats); }
  newGame();
});
$('btn-again').addEventListener('click', () => { sfx.click(); unlockAudio(); newGame(); });

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; $('btn-install').classList.remove('hidden'); });
$('btn-install').addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice.catch(() => {});
  deferredInstall = null; $('btn-install').classList.add('hidden');
});
window.addEventListener('appinstalled', () => $('btn-install').classList.add('hidden'));
// first tap anywhere starts audio (browsers require a gesture)
window.addEventListener('pointerdown', () => unlockAudio(), { once: true });

// ---------- boot ----------
(async function boot() {
  applySettings();
  best = await store.loadBest();
  const R = await rw.initRewards((a) => toast(a));
  setTheme(R.theme);
  dispGems = R.gems; $('gems').textContent = dispGems.toLocaleString();
  store.requestPersistence();
  layout();
  new ResizeObserver(() => layout()).observe(canvas.parentElement);
  addEventListener('scroll', layout, { passive: true });
  if (!restore()) newGame();
  updateHud();
  document.fonts?.ready.then(() => layout());
  requestAnimationFrame(frame);
})();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
