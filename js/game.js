// Block Bloom — main game
import { BLOCK_COLORS, UI, THEMES, blockSprite, roundRect, setTheme, themeColors } from './palette.js';
import { SHAPES, randomPiece, difficulty } from './pieces.js';
import { sfx, unlockAudio, setSoundEnabled, setMusicEnabled, setHaptics, buzz, duck, say } from './audio.js';
import { FX, drawGem, starPath } from './fx.js';
import * as store from './storage.js';
import * as rw from './rewards.js';
import { showRewardedAd, adsAvailable } from './ads.js';
import { initShop, openShop, openWheel, refreshShop, refreshBadges, ITEMS, ITEM_ORDER } from './shop.js';

let N = 8; // grid size, set from settings (6..15)
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const g = canvas.getContext('2d');
const FONT = (getComputedStyle(document.documentElement).getPropertyValue('--font-display') || 'system-ui').trim();
const fx = new FX($('fx'), FONT);
const handImg = new Image(); handImg.src = 'assets/ui/hand.svg';

// ---------- state ----------
let board, tray, score, combo, sinceClear, over, coinsThisGame = 0;
let best = 0, bestAtStart = 0, newRecordShown = false;
// revive: once per game, when no piece fits, the player can pay gems or watch an ad to clear room
const REVIVE_COSTS = [25, 50, 100], REVIVE_SECONDS = 8, REVIVES_PER_GAME = REVIVE_COSTS.length; // each revive costs more
const reviveCost = () => REVIVE_COSTS[Math.min(revivesUsed, REVIVE_COSTS.length - 1)];
let stuck = false, revivesUsed = 0, reviveTimer = 0, reviveEnd = 0;
// gems are rare: some dealt pieces carry a gem on one block; clear that block to collect it.
// coins are the everyday currency, earned from every line you clear.
const GEM_CHANCE = 0.12, GEM_VALUE = 2, LINE_COINS = 5;
let gemCells = [];
// power-ups
let armed = null, aim = null, hover = null, pwBusy = false, pfx = [], trayOut = 0, rescue = false;
const pwImg = {};
for (const id of ['hammer', 'bomb', 'rocket', 'shuffle', 'coin']) { pwImg[id] = new Image(); pwImg[id].src = `assets/ui/${id}.svg`; }
let settings = store.loadSettings();
N = Math.min(15, Math.max(6, settings.gridSize | 0 || 8));
let stats = store.loadStats();
let tutorial = 0;        // 0 off, 1 drag hint, 2 clear tip, 3 combo tip
let tutMoves = 0;
let testHint = null;     // test scenarios: { r, c } where tray[0] should go (hand + glowing ghost)

// ---------- view / animation ----------
let W = 0, H = 0, dpr = 1, L = {};
let drag = null, returning = null;
// touch drags move the piece further than the finger, so short swipes reach the whole board
const DRAG_GAIN = 1.5;
// lighter rendering for slow phones (switched on automatically when frames run long)
let lite = (navigator.deviceMemory || 8) <= 2 || new URLSearchParams(location.search).has('lite'), slowFrames = 0, fastFrames = 0, boardCache = null;
if (lite) fx.setLite(true);
let clearing = [], pops = [];
let overT0 = 0, dealT0 = 0;
let dispScore = 0, dispGems = 0, pendingGems = 0; // pendingGems: earned but still flying
let pendingCoins = 0, shownCoins = -1;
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

// ---------- scoring ----------
const PTS_CELL = 10;      // each block placed
const PTS_PERFECT = 3000; // whole board cleared
const PTS_BLAST = 50;     // each block a level blast destroys
// lines cleared at once -> points (before the combo multiplier); big multi-line clears pay much more
const LINE_PTS = [0, 100, 400, 1200, 2500, 4500, 7000];
const linePts = (n) => n < LINE_PTS.length ? LINE_PTS[n] : LINE_PTS[LINE_PTS.length - 1] + (n - LINE_PTS.length + 1) * 3000;

// ---------- score levels (background color) + level-up blasts ----------
const LEVELS = [0, 2000, 5000, 10000, 20000, 35000, 55000, 80000, 110000];
const BLAST_EVERY = 15000; // after the last level, a blast every 15,000 points
let level = 0, milestone = 0;
const levelFor = (s) => LEVELS.reduce((l, t, i) => (s >= t ? i : l), 0);
const milestoneFor = (s) => { const top = LEVELS[LEVELS.length - 1]; return s < top ? levelFor(s) : LEVELS.length - 1 + Math.floor((s - top) / BLAST_EVERY); };
function applyLevel(announce) {
  const m = milestoneFor(score);
  if (m > milestone && announce && !over && !stuck) { milestone = m; setTimeout(levelBlast, 700); }
  else if (!announce) milestone = m;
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
    sfx.levelUp(l); buzz([20, 30, 40]); say('level_up', 0.2, 7);
  }
}
// Level-up reward: comets burst out of the board's centre, each smashes a random block (worth points), freeing space
function levelBlast() {
  if (over || stuck) return;
  const filled = [];
  for (let i = 0; i < N * N; i++) if (board[i]) filled.push(i);
  if (!filled.length) return;
  filled.sort(() => Math.random() - 0.5);
  const n = Math.min(filled.length, 6 + Math.min(4, milestone));
  const { ix, iy, cell, bx, by, size } = L;
  const c = view(bx + size / 2, by + size / 2);
  // charge-up: a bright core swells in the middle, then shoots
  fx.glow(c.x, c.y, size * 0.75, 'rgba(255,240,170,0.8)', 1.1);
  fx.ring(c.x, c.y, size * 0.8, 'rgba(255,255,255,0.95)', 14, 0.7);
  fx.ring(c.x, c.y, size * 0.55, 'rgba(255,205,80,0.9)', 9, 0.55);
  fx.sparkle(c.x, c.y, 18, cell * 0.7, '#FFF3B0', 520);
  fx.text(c.x, c.y - size * 0.05, { text: '+' + (n * PTS_BLAST).toLocaleString(), sub: 'LEVEL BLAST!', size: L.size * 0.11, level: 3, dur: 1.6 });
  flash(); shake = 10; sfx.whoosh(); buzz([30, 40, 60]); duck(1400);
  say(milestone % 2 ? 'stunning' : 'dazzling', 0.35, 8);
  const tints = ['255,225,120', '140,230,255', '255,150,220'];
  let landed = 0;
  filled.slice(0, n).forEach((i, k) => {
    const r = Math.floor(i / N), col = i % N, q = view(ix + (col + 0.5) * cell, iy + (r + 0.5) * cell);
    fx.comet(c.x, c.y, q.x, q.y, { delay: 0.25 + k * 0.09, dur: 0.5, color: tints[k % 3], size: cell * 0.26, onArrive: () => {
      const color = BLOCK_COLORS[board[idx(r, col)]];
      const got = clearCells([{ r, c: col, delay: 0 }], now());
      if (got && color) {
        score += got * PTS_BLAST;
        fx.burst(q.x, q.y, color.base, 12, cell * 0.42, 600);
        fx.ring(q.x, q.y, cell * 1.4, 'rgba(255,255,255,0.95)', 6, 0.35);
        fx.sparkle(q.x, q.y, 6, cell * 0.45, '#FFFFFF', 300);
        shake = Math.max(shake, 5); sfx.smash(); buzz(14);
      }
      if (++landed === n) { updateHud(); persist(); setTimeout(() => { if (!over) checkStuck(); }, 350); }
      else updateHud();
    } });
  });
}
function deal(t) {
  tray = t.map((p) => (p && p.gem == null && !tutorial && Math.random() < GEM_CHANCE ? { ...p, gem: Math.floor(Math.random() * shapeOf(p).cells.length) } : p));
  dealT0 = now();
  [0, 1, 2].forEach((i) => sfx.deal(i));
}

// ---------- lifecycle ----------
function newGame() {
  board = new Array(N * N).fill(0); gemCells = new Array(N * N).fill(0);
  disarm();
  score = 0; combo = 0; sinceClear = 0; over = false; coinsThisGame = 0;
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
  board = new Array(N * N).fill(0); gemCells = new Array(N * N).fill(0);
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
  store.saveState({ v: 2, n: N, board, tray, score, combo, sinceClear, bestAtStart, coinsThisGame, revivesUsed, gemCells: gemCells.reduce((a, v, i) => (v ? a.concat(i) : a), []) });
}
function restore() {
  const s = store.loadState();
  if (!s || (s.v !== 1 && s.v !== 2) || (s.n || 8) !== N || !Array.isArray(s.board) || s.board.length !== N * N) return false;
  board = s.board; tray = s.tray;
  gemCells = new Array(N * N).fill(0); (s.gemCells || []).forEach((i) => { if (board[i]) gemCells[i] = 1; }); score = (s.score | 0) * (s.v === 1 ? 10 : 1); combo = s.combo | 0; sinceClear = s.sinceClear | 0;
  coinsThisGame = s.coinsThisGame | 0; revivesUsed = s.revivesUsed | 0;
  bestAtStart = (s.bestAtStart ?? best) * (s.v === 1 && s.bestAtStart != null ? 10 : 1); over = false; dispScore = score;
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
  shape.cells.forEach(([r, c], k) => { if (piece.gem === k) gemCells[idx(r0 + r, c0 + c)] = 1; });
  for (const [r, c] of shape.cells) {
    board[idx(r0 + r, c0 + c)] = piece.color;
    pops.push({ r: r0 + r, c: c0 + c, t0: t, color: piece.color });
  }
  tray[slot] = null;
  testHint = null;
  { const pc = view(ix + (c0 + shape.cols / 2) * cell, iy + (r0 + shape.rows / 2) * cell);
    fx.sparkle(pc.x, pc.y, 4, cell * 0.35, BLOCK_COLORS[piece.color].light, 140); }
  score += shape.cells.length * PTS_CELL;
  sfx.place(shape.cells.length); buzz(12);

  const { rows, cols } = fullLines(board);
  const lines = rows.length + cols.length;
  if (lines > 0) {
    combo++; sinceClear = 0;
    clearLines(rows, cols, r0 + shape.rows / 2, c0 + shape.cols / 2, t);
    let pts = linePts(lines) * Math.max(1, combo);
    const perfect = board.every((v) => !v);
    if (perfect) pts += PTS_PERFECT;
    score += pts;
    stats.lines += lines; store.saveStats(stats);

    // rewards: 5 coins per line, +5 per combo step beyond the first, +50 for perfect
    const coins = (lines + Math.max(0, combo - 1)) * LINE_COINS + (perfect ? 50 : 0);
    coinsThisGame += coins; rw.addCoins(coins);
    flyLineCoins(coins, rows, cols);

    // feedback
    // praise text and voice line match; the stronger of the line count and the combo streak wins
    const byLines = lines >= 6 ? 5 : lines === 5 ? 4 : lines === 4 ? 3 : lines === 3 ? 2 : lines === 2 ? 1 : 0;
    const byCombo = combo >= 10 ? 5 : combo >= 7 ? 4 : combo >= 5 ? 3 : combo >= 3 ? 2 : combo === 2 ? 1 : 0;
    const tier = perfect ? 6 : Math.max(byLines, byCombo);
    const { word: call, speak } = byCombo > byLines && byCombo === 1 ? { word: '' } : pickCall(tier);
    const level = tier >= 3 ? 3 : tier;
    const praise = perfect ? 'PERFECT!' : byCombo > byLines && byCombo === 1 ? 'Good!' : call ? call[0].toUpperCase() + call.slice(1) + '!' : '';
    const c = view(L.bx + L.size / 2, L.by + L.size * 0.42);
    fx.text(c.x, c.y, { text: '+' + pts, sub: praise, combo: combo >= 2 ? combo : 0, size: L.size * 0.1, level });
    if (praise) {
      fx.glow(c.x, c.y - L.size * 0.05, L.size * (0.35 + level * 0.08), level >= 2 ? 'rgba(255,200,40,0.55)' : 'rgba(150,200,255,0.4)', 0.9);
      const R = L.size * 0.34;
      for (let i = 0; i < 6 + level * 3; i++) { const a = (i / (6 + level * 3)) * Math.PI * 2; fx.sparkle(c.x + Math.cos(a) * R, c.y - L.size * 0.05 + Math.sin(a) * R * 0.5, 1, L.cell * 0.4, '#FFF3B0', 60); }
    }
    sfx.clear(lines, combo);
    if (level >= 1) { setTimeout(() => sfx.praise(level), 140); duck(900); }
    if (call && speak) say(call, 0.22, tier);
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

  [[5000, 's500'], [10000, 's1000'], [25000, 's2500'], [50000, 's5000'], [100000, 's10000']].forEach(([s, id]) => { if (score >= s) rw.unlock(id); });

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
const ownsPower = () => ITEM_ORDER.some((k) => rw.rewards().items[k] > 0);
function outOfMoves() {
  if (over || stuck || pwBusy) return;
  rescue = false; $('powerbar').classList.remove('rescue');
  const canRevive = revivesUsed < REVIVES_PER_GAME && score > 0 && !tutorial;
  const hasPw = !tutorial && ownsPower();
  if (canRevive || hasPw) offerRevive(canRevive, hasPw);
  else triggerGameOver();
}
function offerRevive(canRevive = true, hasPw = false) {
  stuck = true; disarm(); setTip(''); updateHud();
  sfx.invalid(); buzz([30, 50, 30]); shake = 8;
  setTimeout(() => {
    if (!stuck) return;
    $('revive-score').textContent = score.toLocaleString();
    $('revive-cost').textContent = reviveCost();
    $('revive-left').innerHTML = canRevive
      ? `<span>Revives left</span>${REVIVE_COSTS.map((_, i) => `<i class="${i < REVIVES_PER_GAME - revivesUsed ? 'on' : ''}"></i>`).join('')}`
      : '<span>No revives left</span>';
    refreshReviveGems();
    $('btn-revive-ad').disabled = !adsAvailable();
    $('btn-revive-gems').classList.toggle('hidden', !canRevive);
    $('btn-revive-ad').classList.toggle('hidden', !canRevive);
    $('btn-revive-pw').classList.toggle('hidden', !hasPw);
    $('revive-pw-have').innerHTML = ITEM_ORDER.filter((k) => rw.rewards().items[k] > 0)
      .map((k) => `<img src="${ITEMS[k].icon}" alt="">`).join('');
    $('revive-sub-txt').textContent = canRevive ? 'Revive to clear room on the board' : 'Use a power-up to clear room on the board';
    show('revive');
    startReviveClock(REVIVE_SECONDS * 1000);
  }, 650);
}
function refreshReviveGems() {
  const poor = rw.rewards().gems < reviveCost();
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
  if (!rw.spendGems(reviveCost())) { sfx.invalid(); return; }
  sfx.buy(); doRevive('gems');
});
$('btn-revive-ad').addEventListener('click', async () => {
  unlockAudio();
  if (!stuck) return;
  sfx.click();
  const left = pauseReviveClock();
  hide('revive');
  const ok = await showRewardedAd('Claim Revive');
  if (!stuck) return;
  if (ok) doRevive('ad');
  else { show('revive'); startReviveClock(Math.max(left, 3000)); }
});
$('btn-revive-skip').addEventListener('click', () => { sfx.click(); declineRevive(); });
$('btn-revive-pw').addEventListener('click', () => {
  unlockAudio();
  if (!stuck) return;
  sfx.click(); closeRevive();
  rescue = true; $('powerbar').classList.add('rescue');
  setTip('Pick a power-up to make room!');
});

// ---------- power-ups ----------
const PW_TIP = { hammer: 'Tap a block to smash it', bomb: 'Tap where to drop the bomb', rocket: 'Tap a row to launch the rocket' };
function buildPowerbar() {
  const bar = $('powerbar');
  bar.innerHTML = ITEM_ORDER.map((id) => `<button class="pw" data-pw="${id}" aria-label="${ITEMS[id].name}"><span class="pw-ico"><img src="${ITEMS[id].icon}" alt=""></span><i class="n"></i></button>`).join('');
  bar.addEventListener('click', (e) => { const b = e.target.closest('.pw'); if (b) tapPower(b.dataset.pw); });
  refreshItems();
}
function refreshItems() {
  const R = rw.rewards();
  document.querySelectorAll('.pw').forEach((b) => {
    const n = R.items[b.dataset.pw] || 0;
    b.querySelector('.n').textContent = n > 99 ? '99+' : n || '+';
    b.classList.toggle('empty', !n);
    b.classList.toggle('armed', armed === b.dataset.pw);
  });
  $('powerbar').classList.toggle('aiming', !!armed);
}
function tapPower(id) {
  unlockAudio();
  if (over || stuck || pwBusy || drag) return;
  if (tutorial) { setTip('Finish the tutorial first!'); return; }
  if (!(rw.rewards().items[id] > 0)) { sfx.click(); disarm(); openShop('items', id); return; }
  if (armed === id) { sfx.click(); disarm(); return; }
  if (id === 'shuffle') { armed = null; usePower('shuffle'); return; }
  armed = id; aim = null; hover = null; sfx.arm(); buzz(10);
  setTip(PW_TIP[id]); refreshItems();
}
function disarm() {
  if (!armed) return;
  armed = null; aim = null; hover = null; setTip(rescue ? 'Pick a power-up to make room!' : ''); refreshItems();
}
function pwCells(id, r, c) {
  const out = [];
  if (id === 'hammer') out.push([r, c]);
  else if (id === 'bomb') { for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const rr = r + dr, cc = c + dc; if (rr >= 0 && cc >= 0 && rr < N && cc < N) out.push([rr, cc]); } }
  else if (id === 'rocket') for (let cc = 0; cc < N; cc++) out.push([r, cc]);
  return out;
}
const pwValid = (id, r, c) => pwCells(id, r, c).some(([rr, cc]) => board[idx(rr, cc)]);
function cellAt(x, y) {
  const c = Math.floor((x - L.ix) / L.cell), r = Math.floor((y - L.iy) / L.cell);
  return r >= 0 && c >= 0 && r < N && c < N ? { r, c } : null;
}
function usePower(id, r, c) {
  if (!rw.useItem(id)) return;
  armed = null; aim = null; hover = null; setTip(''); refreshItems(); refreshShop();
  pwBusy = true; updateHud();
  const t = now();
  const btn = document.querySelector(`.pw[data-pw="${id}"]`);
  if (btn) { btn.classList.remove('fire'); void btn.offsetWidth; btn.classList.add('fire'); }
  const finish = (ms) => setTimeout(() => {
    pwBusy = false; rescue = false; $('powerbar').classList.remove('rescue');
    updateHud(); persist(); checkStuck();
  }, ms);
  if (id === 'shuffle') {
    trayOut = t; sfx.shuffle(); buzz([10, 20, 10]);
    for (let i = 0; i < 3; i++) {
      const p = view(W * (i + 0.5) / 3, L.trayY + L.trayH / 2);
      fx.sparkle(p.x, p.y, 10, L.tCell * 0.9, '#E6D2FF', 280);
      fx.ring(p.x, p.y, L.tCell * 2.6, 'rgba(200,160,255,0.9)', 6, 0.45);
    }
    setTimeout(() => { trayOut = 0; deal(newTray()); persist(); }, 300);
    finish(480);
    return;
  }
  pfx.push({ id, r, c, t0: t, hit: false, next: 0 });
  if (id === 'hammer') { sfx.arm(); finish(800); }
  else if (id === 'bomb') { sfx.fuse(); finish(1300); }
  else if (id === 'rocket') { finish(1200); }
}
// power-up animations, drawn on top of the board; the actual clears happen on impact frames
function runPowerFx(t) {
  const { ix, iy, cell } = L;
  pfx = pfx.filter((p) => {
    const ms = t - p.t0;
    const cx = ix + (p.c + 0.5) * cell, cy = iy + (p.r + 0.5) * cell;
    if (p.id === 'hammer') {
      const S = cell * 2.2, px = cx + 0.456 * S, py = cy + 0.54 * S;
      let a, alpha = 1;
      if (ms < 180) { a = 0.25 + 0.7 * easeOut(ms / 180); alpha = Math.min(1, ms / 80); }
      else if (ms < 290) a = 0.95 * (1 - Math.pow((ms - 180) / 110, 2));
      else if (ms < 460) a = 0.25 * Math.sin(Math.PI * (ms - 290) / 170);
      else { a = 0; alpha = Math.max(0, 1 - (ms - 460) / 300); }
      if (!p.hit && ms >= 290) {
        p.hit = true;
        const k = idx(p.r, p.c), col = BLOCK_COLORS[board[k]] || BLOCK_COLORS[1];
        score += clearCells([{ r: p.r, c: p.c, delay: 0 }], t) * PTS_CELL;
        const q = view(cx, cy);
        fx.burst(q.x, q.y, col.base, 14, cell * 0.45, 560);
        fx.ring(q.x, q.y, cell * 1.8, 'rgba(255,255,255,0.95)', 7, 0.4);
        fx.dust(q.x, q.y + cell * 0.4, 8, cell * 0.28);
        fx.sparkle(q.x, q.y, 6, cell * 0.5, '#FFF3B0', 240);
        shake = 11; sfx.smash(); buzz([35, 20, 45]);
      }
      if (p.hit && ms < 420) { // impact flash
        const k = (ms - 290) / 130;
        g.save(); g.globalCompositeOperation = 'lighter';
        const gr = g.createRadialGradient(cx, cy, 0, cx, cy, cell * 1.3);
        gr.addColorStop(0, `rgba(255,255,255,${0.9 * (1 - k)})`); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(cx - cell * 1.3, cy - cell * 1.3, cell * 2.6, cell * 2.6); g.restore();
      }
      g.save(); g.globalAlpha = alpha; g.translate(px, py); g.rotate(a);
      g.shadowColor = 'rgba(0,0,0,0.4)'; g.shadowBlur = 12; g.shadowOffsetY = 6;
      if (pwImg.hammer.complete) g.drawImage(pwImg.hammer, -0.78 * S, -0.83 * S, S, S);
      g.restore();
      return ms < 780;
    }
    if (p.id === 'bomb') {
      const S = cell * 2, ox = 0.4375 * S, oy = 0.594 * S; // bomb body center inside the sprite
      const FUSE = 1080;
      if (ms < FUSE) {
        // danger zone
        const pulse = 0.5 + 0.5 * Math.sin(ms / (ms > 700 ? 45 : 90));
        g.save(); g.globalCompositeOperation = 'lighter';
        for (const [rr, cc] of pwCells('bomb', p.r, p.c)) {
          g.fillStyle = `rgba(255,${90 - pulse * 60},40,${0.12 + pulse * 0.22 * Math.min(1, ms / 400)})`;
          roundRect(g, ix + cc * cell + 2, iy + rr * cell + 2, cell - 4, cell - 4, cell * 0.16); g.fill();
        }
        g.restore();
        let y = cy, sx = 1, sy = 1;
        if (ms < 340) { const k = ms / 340; y = cy - L.size * 0.55 * (1 - k * k); }
        else if (ms < 460) { const k = (ms - 340) / 120; sx = 1.18 - 0.18 * easeOutBack(k); sy = 0.78 + 0.22 * easeOutBack(k); }
        else { const k = (ms - 460) / (FUSE - 460); sx = sy = 1 + 0.12 * k * (0.5 + 0.5 * Math.sin(ms / 35)); }
        if (ms >= 340 && !p.landed) { p.landed = true; shake = 5; sfx.place(9); buzz(20); const q = view(cx, cy + cell * 0.5); fx.dust(q.x, q.y, 8, cell * 0.3); }
        // shadow
        const sh = Math.min(1, ms / 340);
        g.save(); g.fillStyle = `rgba(0,0,0,${0.35 * sh})`; g.beginPath(); g.ellipse(cx, cy + cell * 0.55, cell * 0.6 * sh, cell * 0.18 * sh, 0, 0, Math.PI * 2); g.fill(); g.restore();
        g.save(); g.translate(cx, y + cell * 0.3); g.scale(sx, sy);
        if (pwImg.bomb.complete) g.drawImage(pwImg.bomb, -ox, -oy - cell * 0.3, S, S);
        if (ms > 460) { // heating up
          const heat = (ms - 460) / (FUSE - 460);
          g.globalCompositeOperation = 'lighter';
          const gr = g.createRadialGradient(0, -cell * 0.3, 0, 0, -cell * 0.3, S * 0.4);
          gr.addColorStop(0, `rgba(255,60,30,${heat * 0.8})`); gr.addColorStop(1, 'rgba(255,0,0,0)');
          g.fillStyle = gr; g.fillRect(-S / 2, -S / 2 - cell * 0.3, S, S);
        }
        g.restore();
        // fuse sparks
        const fp = view(cx - ox * sx + 0.8125 * S * sx, y + cell * 0.3 - (oy + cell * 0.3) * sy + 0.11 * S * sy);
        fx.fire(fp.x, fp.y, 1, cell * 0.22, 0, -40, 50);
        if (Math.random() < 0.5) fx.sparkle(fp.x, fp.y, 1, cell * 0.25, '#FFE15A', 140);
        return true;
      }
      if (!p.hit) {
        p.hit = true;
        const list = pwCells('bomb', p.r, p.c).map(([rr, cc]) => ({ r: rr, c: cc, delay: Math.hypot(rr - p.r, cc - p.c) * 45 }));
        score += clearCells(list, t) * PTS_CELL * 2;
        const q = view(cx, cy);
        fx.glow(q.x, q.y, cell * 4.5, 'rgba(255,170,40,0.9)', 0.75);
        fx.ring(q.x, q.y, cell * 3.2, 'rgba(255,245,190,0.95)', 14, 0.45);
        fx.ring(q.x, q.y, cell * 5.5, 'rgba(255,120,40,0.75)', 9, 0.8);
        fx.fire(q.x, q.y, 46, cell * 0.95, 0, 0, cell * 10);
        fx.burst(q.x, q.y, '#2A2F55', 10, cell * 0.3, 800);
        fx.sparkle(q.x, q.y, 10, cell * 0.6, '#FFE15A', 420);
        flash(); shake = 22; sfx.boom(); duck(900); buzz([70, 30, 90]);
      }
      return ms < FUSE + 300;
    }
    if (p.id === 'rocket') {
      const S = cell * 2.3, WIND = 260, FLY = 620;
      const x0 = ix - cell * 0.6, x1 = ix + N * cell + cell * 2;
      let x = x0, jit = 0;
      if (ms < WIND) jit = (Math.random() - 0.5) * cell * 0.08 * (ms / WIND);
      else {
        const k = Math.min(1, (ms - WIND) / FLY);
        x = x0 + (x1 - x0) * Math.pow(k, 1.5);
        if (!p.launched) {
          p.launched = true; sfx.whoosh(); shake = 7; buzz([20, 20, 30]);
          const q = view(ix + cell * N / 2, cy); fx.beam(q.x, q.y, cell * N + cell, cell * 1.1, 'rgba(160,230,255,0.9)');
        }
        // clear each block as the nose passes it
        while (p.next < N && x + S * 0.3 >= ix + (p.next + 0.5) * cell) {
          const c = p.next++, k2 = idx(p.r, c), col = BLOCK_COLORS[board[k2]];
          if (board[k2]) {
            score += clearCells([{ r: p.r, c, delay: 0 }], t) * PTS_CELL * 2;
            const q = view(ix + (c + 0.5) * cell, cy);
            fx.burst(q.x, q.y, col.base, 7, cell * 0.35, 520); sfx.spinTick(0.6);
          }
        }
      }
      const tail = view(x - S * 0.4, cy + jit);
      fx.fire(tail.x, tail.y, ms < WIND ? 1 : 3, cell * (ms < WIND ? 0.3 : 0.5), ms < WIND ? -60 : -420, 0, 45);
      g.save(); g.translate(x, cy + jit); g.rotate(Math.PI / 4);
      g.shadowColor = 'rgba(80,200,255,0.6)'; g.shadowBlur = 16;
      if (pwImg.rocket.complete) g.drawImage(pwImg.rocket, -S / 2, -S / 2, S, S);
      g.restore();
      return ms < WIND + FLY + 60;
    }
    return false;
  });
}

// ---------- test tools: only on localhost or with ?dev=1 in the address ----------
if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || new URLSearchParams(location.search).has('dev')) {
  const bar = document.createElement('div');
  bar.className = 'devbar';
  bar.innerHTML = '<span>TEST</span><button data-dev="gems">+100 Gems</button><button data-dev="coins">+1000 Coins</button><button data-dev="fill">Fill Board</button><button data-dev="daily">Reset Daily</button><button data-dev="nextday">Next Day</button><button data-dev="voices">Voices ▴</button>';
  const menu = document.createElement('div');
  menu.className = 'devmenu hidden';
  // each scenario sets up the board so dropping the first tray piece on the hinted spot triggers that voice
  const SCEN = [
    ['great', '2 lines', 'Great · Superb'], ['excellent', '3 lines', 'Excellent · Wow · Great'], ['amazing', '4 lines', 'Amazing · Stunning · Dazzling'],
    ['outstanding', '5 lines', 'Outstanding · Insane · Amazing'], ['phenomenal', '6 lines', 'Phenomenal · Legendary · Insane'],
    ['wow', 'Combo ×3', 'Excellent · Wow · Great'], ['superb', 'Combo ×5', 'Amazing · Stunning · Dazzling'], ['insane', 'Combo ×7', 'Outstanding · Insane · Amazing'], ['legendary', 'Combo ×10', 'Phenomenal · Legendary · Insane'],
    ['unreal', 'Perfect clear', 'Unreal · Legendary · Phenomenal'], ['levelup', 'Level up', 'Level up + Stunning'], ['dazzling', 'Level blast', 'Level up + Dazzling'],
    ['highscore', 'New best', 'New highscore'],
  ];
  menu.innerHTML = '<b>Voice test: pick one, then drop the piece on the glowing spot (words are picked at random)</b>' +
    SCEN.map(([k, w, m]) => `<button data-scen="${k}">${w}<small>${m}</small></button>`).join('');
  document.body.appendChild(menu);
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    menu.classList.add('hidden');
    voiceScenario(b.dataset.scen, b.firstChild.textContent);
  });
  function voiceScenario(k, label) {
    document.querySelectorAll('.overlay:not(.hidden) [data-close]').forEach((x) => x.click());
    if (over || stuck) newGame();
    if (tutorial) finishTutorial('');
    disarm();
    board = new Array(N * N).fill(0); gemCells = new Array(N * N).fill(0);
    clearing = []; pops = [];
    lastCallT = 0;                     // test drops always speak
    const fill = (r, c) => { board[idx(r, c)] = 1 + ((r * 3 + c) % 7); };
    const rowsBut = (from, to, skip) => { for (let r = from; r <= to; r++) for (let c = 0; c < N; c++) if (!skip(c)) fill(r, c); };
    let piece = 0, hint = { r: N - 1, c: N - 1 }, sc = 1000, cb = 0, leftover = true;
    const vertical = { 2: 2, 3: 4, 4: 6, 5: 8 };
    const lines = { great: 2, excellent: 3, amazing: 4, outstanding: 5 }[k];
    const combos = { wow: 2, superb: 4, insane: 6, legendary: 9 }[k];
    if (lines) {                       // k full rows waiting on the last column, filled by a k-tall bar
      rowsBut(N - lines, N - 1, (c) => c === N - 1);
      piece = vertical[lines]; hint = { r: N - lines, c: N - 1 };
    } else if (k === 'phenomenal') {   // 3 rows + 3 columns all waiting on the bottom-right 3×3 corner
      rowsBut(N - 3, N - 1, (c) => c >= N - 3);
      for (let r = 0; r < N - 3; r++) for (let c = N - 3; c < N; c++) fill(r, c);
      piece = 10; hint = { r: N - 3, c: N - 3 };
    } else {                           // one row waiting on a single block
      rowsBut(N - 1, N - 1, (c) => c === N - 1);
      if (combos) cb = combos;         // the clear bumps the streak to 3 / 5 / 7 / 10
      if (k === 'unreal') leftover = false;
      if (k === 'levelup') { sc = LEVELS[1] - 10; hint = { r: 3, c: 3 }; board[idx(N - 1, 0)] = 0; }
      if (k === 'dazzling') { sc = LEVELS[2] - 10; hint = { r: 3, c: 3 }; board[idx(N - 1, 0)] = 0; }
      if (k === 'highscore') { if (best < 100) { best = 5000; store.saveBest(best); } sc = best - 5; hint = { r: 3, c: 3 }; board[idx(N - 1, 0)] = 0; }
    }
    if (leftover) fill(0, 0);          // keeps it from turning into a perfect clear
    score = sc; dispScore = sc; combo = cb; sinceClear = 0;
    bestAtStart = Math.max(best, 1); newRecordShown = false;
    if (k === 'highscore') bestAtStart = best;
    else newRecordShown = true;      // so a big test score doesn't cut the voice off with "New highscore"
    applyLevel(false);
    tray = null;
    deal([{ shape: piece, color: 5 }, { shape: 0, color: 2 }, { shape: 0, color: 3 }]);
    tray[0] = { shape: piece, color: 5 };   // no gem on the test piece
    testHint = hint;
    boardCache = null; updateHud(); persist();
    setTip(`Drop it on the glow → ${label}`); setTimeout(() => setTip(''), 4000);
  }
  document.body.appendChild(bar);
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.dev === 'gems') {
      rw.addGems(100); dispGems = rw.rewards().gems; $('gems').textContent = dispGems.toLocaleString(); bumpGems(); sfx.coin();
      renderThemes(); updateGemLine(); if (stuck) refreshReviveGems();
    } else if (b.dataset.dev === 'coins') {
      rw.addCoins(1000); bumpWallet('coins'); sfx.coin(); refreshShop();
    } else if (b.dataset.dev === 'daily') {
      rw.resetDailyForTest(); refreshShop(); refreshBadges(); sfx.click(); setTip('Daily reward, spins and ads reset'); setTimeout(() => setTip(''), 1500);
    } else if (b.dataset.dev === 'nextday') {
      const day = rw.nextDayForTest(); refreshShop(); refreshBadges(); sfx.click();
      setTip(`Next day: Day ${day} reward ready, spins and ads refilled`); setTimeout(() => setTip(''), 1800);
    } else if (b.dataset.dev === 'voices') {
      menu.classList.toggle('hidden');
    } else if (b.dataset.dev === 'fill') {
      if (over || stuck) return;
      if (tutorial) finishTutorial('');
      // fill everything except isolated single holes, and deal pieces too big for them -> stuck
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { board[idx(r, c)] = (2 * r + c) % 5 === 0 ? 0 : 1 + ((r + c) % 7); gemCells[idx(r, c)] = board[idx(r, c)] && (r * 3 + c) % 11 === 0 ? 1 : 0; }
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
  clearCells([...set.values()].map(([r, c]) => ({ r, c, delay: Math.hypot(r - cr, c - cc) * 30 })), t);
  // light beams along cleared lines + shockwave
  rows.forEach((r) => { const p = view(ix + cell * N / 2, iy + (r + 0.5) * cell); fx.beam(p.x, p.y, cell * N + cell, cell, 'rgba(255,255,255,0.9)'); });
  cols.forEach((c) => { const p = view(ix + (c + 0.5) * cell, iy + cell * N / 2); fx.beam(p.x, p.y, cell, cell * N + cell, 'rgba(255,255,255,0.9)'); });
  const p = view(ix + cc * cell, iy + cr * cell);
  fx.ring(p.x, p.y, cell * 4, 'rgba(255,255,255,0.8)', 8, 0.55);
  if (rows.length + cols.length >= 2) fx.ring(p.x, p.y, cell * 7, 'rgba(255,214,90,0.7)', 10, 0.75);
}

// Removes blocks with the pop animation; gems on them fly to the gem counter. Returns blocks removed.
function clearCells(list, t) {
  const got = [];
  let n = 0;
  for (const { r, c, delay } of list) {
    const k = idx(r, c);
    if (!board[k]) continue; // revive and power-ups can hit empty cells
    clearing.push({ r, c, color: BLOCK_COLORS[board[k]], t0: t, delay, gem: gemCells[k] });
    if (gemCells[k]) { gemCells[k] = 0; got.push({ r, c, delay }); }
    board[k] = 0; n++;
  }
  if (got.length) {
    const amount = got.length * GEM_VALUE;
    rw.addGems(amount); pendingGems += amount;
    got.forEach(({ r, c, delay }) => walletFly('gems', [view(L.ix + (c + 0.5) * L.cell, L.iy + (r + 0.5) * L.cell)], GEM_VALUE, (delay + 200) / 1000, L.cell * 0.75));
  }
  return n;
}

// Coins pop out of the cleared lines, hang for a beat, then zip into the coin counter.
function flyLineCoins(n, rows, cols) {
  const { ix, iy, cell } = L;
  const srcs = [];
  rows.forEach((r) => { for (let c = 1; c < N; c += 2) srcs.push(view(ix + (c + 0.5) * cell, iy + (r + 0.5) * cell)); });
  cols.forEach((c) => { for (let r = 1; r < N; r += 2) srcs.push(view(ix + (c + 0.5) * cell, iy + (r + 0.5) * cell)); });
  srcs.sort(() => Math.random() - 0.5);
  pendingCoins += n;
  walletFly('coins', srcs, n, 0.25, cell * 0.62);
}
const shopOpen = () => !$('shop').classList.contains('hidden');
function walletIcon(kind) { return $(shopOpen() ? (kind === 'coins' ? 'shop-coin-icon' : 'shop-gem-icon') : (kind === 'coins' ? 'coin-icon' : 'gem-icon')); }
// Currency already added to the wallet (and to pendingX) flies from srcs into its counter.
function walletFly(kind, srcs, amount, delay = 0, size = 26) {
  const target = walletIcon(kind).getBoundingClientRect();
  const tx = target.left + target.width / 2, ty = target.top + target.height / 2;
  const count = Math.max(1, Math.min(amount, lite ? 5 : kind === 'coins' ? 8 : 10));
  const share = Math.floor(amount / count);
  let left = amount;
  for (let i = 0; i < count; i++) {
    const add = i === count - 1 ? left : share; left -= add;
    const s = srcs[i % srcs.length];
    fx.gem(s.x, s.y, tx, ty, {
      delay: delay + i * 0.06, size, kind: kind === 'coins' ? 'coin' : 'gem',
      onArrive: () => {
        if (kind === 'coins') pendingCoins = Math.max(0, pendingCoins - add); else pendingGems = Math.max(0, pendingGems - add);
        bumpSoon(kind); sfx.coin();
        if (i === 0) walletPlus(kind, amount);
      },
    });
  }
}
function walletPlus(kind, n) {
  const el = document.createElement('span');
  el.className = 'gem-plus' + (kind === 'coins' ? ' coin' : ''); el.textContent = '+' + n.toLocaleString();
  (shopOpen() ? walletIcon(kind).parentElement : $(kind === 'coins' ? 'coin-pill' : 'gem-pill')).appendChild(el);
  setTimeout(() => el.remove(), 950);
}
// many coins land within a few frames: bounce the counter at most every 120ms (each bounce forces a layout)
const lastBump = {};
function bumpSoon(kind) { const t = now(); if (t - (lastBump[kind] || 0) < 120) return; lastBump[kind] = t; bumpWallet(kind); }
function bumpWallet(kind) {
  const el = shopOpen() ? walletIcon(kind).parentElement : $(kind === 'coins' ? 'coin-pill' : 'gem-pill');
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}
// item icons fly from a reward card to their power-up button (or the shop's Power-ups tab)
function flyItem(id, from, n, delay = 0) {
  const target = shopOpen() ? document.querySelector('#shop-tabs [data-tab="items"]') : document.querySelector(`.pw[data-pw="${id}"]`);
  if (!target) { refreshItems(); return; }
  const tr = target.getBoundingClientRect();
  const dx = tr.left + tr.width / 2 - from.x, dy = tr.top + tr.height / 2 - from.y;
  const el = document.createElement('img');
  el.src = ITEMS[id].icon; el.className = 'fly-item'; el.alt = '';
  el.style.left = from.x + 'px'; el.style.top = from.y + 'px';
  document.body.appendChild(el);
  el.animate([
    { transform: 'translate(0,0) scale(1) rotate(0)' },
    { transform: `translate(${dx * 0.1}px, ${dy * 0.1 - 90}px) scale(1.35) rotate(-18deg)`, offset: 0.35 },
    { transform: `translate(${dx}px, ${dy}px) scale(.45) rotate(25deg)` },
  ], { duration: 800, delay: delay * 1000, easing: 'cubic-bezier(.45,0,.7,.2)', fill: 'both' }).onfinish = () => {
    el.remove(); refreshItems(); sfx.coin(); buzz(8);
    target.classList.remove('bump'); void target.offsetWidth; target.classList.add('bump');
    const cx = tr.left + tr.width / 2, cy = tr.top + tr.height / 2;
    fx.ring(cx, cy, 34, 'rgba(255,230,120,0.95)', 5, 0.4); fx.sparkle(cx, cy, 6, 12, '#FFF3B0', 160);
  };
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
  $('over-coins').textContent = '+0';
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
      if (record) setTimeout(() => { sfx.record(); duck(1500); fx.cannons(110); say('new_highscore', 0.3, 9); }, after);
      // gems earned this game tick up
      if (coinsThisGame > 0) setTimeout(() => {
        const ge = $('over-coins'), chip = $('over-coin-chip'), t1 = now(), d = Math.min(900, 200 + coinsThisGame * 40);
        let shown = 0;
        (function tick() {
          const v = Math.round(coinsThisGame * clamp01((now() - t1) / d));
          if (v !== shown) { shown = v; ge.textContent = '+' + v; sfx.coin(); chip.classList.remove('counting'); void chip.offsetWidth; chip.classList.add('counting'); }
          if (v < coinsThisGame) setTimeout(tick, 70);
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
// voice words per tier: picked at random, never the same word twice in a row, and small ones
// stay quiet if a voice just played, so it never feels like the game repeats itself
const CALLS = [[], ['great', 'superb'], ['excellent', 'wow', 'great'], ['amazing', 'stunning', 'dazzling'],
  ['outstanding', 'insane', 'amazing'], ['phenomenal', 'legendary', 'insane'], ['unreal', 'legendary', 'phenomenal']];
let lastCall = '', lastCallT = 0;
function pickCall(tier) {
  const pool = CALLS[Math.min(tier, CALLS.length - 1)].filter((w) => w !== lastCall);
  if (!pool.length) return { word: '', speak: false };
  const speak = tier > 2 || now() - lastCallT > 2500;
  const word = pool[Math.floor(Math.random() * pool.length)];
  lastCall = word; if (speak) lastCallT = now();
  return { word, speak };
}
function bumpGems() { bumpWallet('gems'); }
function flash() { const f = $('flash'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
// New best mid-game: badge under the score + confetti popping out of the crown (doesn't block the board)
function newBest() {
  const b = document.createElement('div');
  b.className = 'newbest'; b.textContent = 'NEW BEST!';
  $('subhud').appendChild(b);
  setTimeout(() => b.remove(), 2300);
  sfx.record(); duck(1500); buzz([30, 50, 30, 50, 60]); say('new_highscore', 0.3, 9);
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
    walletFly('gems', [{ x: e.left + 16, y: e.top + e.height / 2 }], a.gems, 0, 24);
  }, 900);
  setTimeout(() => el.classList.add('out'), 2500);
  setTimeout(() => el.remove(), 2850);
}
function show(id) { $(id).classList.remove('hidden'); }
function hide(id) { $(id).classList.add('hidden'); }

// ---------- layout ----------
function layout() {
  const rect = canvas.parentElement.getBoundingClientRect();
  dpr = Math.min(window.devicePixelRatio || 1, lite ? 1.5 : 2);
  boardCache = null;
  W = rect.width; H = rect.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  const pad = 10;
  const pw = Math.round(Math.max(42, Math.min(58, W * 0.125))), side = pw + 10; // power-up column on the left
  const size = Math.max(120, Math.min(W - pad * 2 - side, (H - pad * 2) / 1.42, 560));
  const bp = size * 0.022;
  const cell = (size - bp * 2) / N;
  const bx = Math.max(pad + side, (W - size) / 2), by = pad;
  const bar = $('powerbar');
  bar.style.left = (bx - side) + 'px'; bar.style.top = by + 'px'; bar.style.width = pw + 'px'; bar.style.height = size + 'px';
  bar.style.setProperty('--pw', Math.min(pw, (size - 30) / 4) + 'px');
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
  if (over || stuck || drag || pwBusy) return;
  const { x, y } = pt(e);
  if (armed) { // aiming a power-up: press shows the target, release fires
    const cl = cellAt(x, y);
    if (!cl) { if (y > L.trayY - 10) { sfx.click(); disarm(); } return; }
    aim = { ...cl, id: e.pointerId };
    try { canvas.setPointerCapture(e.pointerId); } catch {}
    sfx.hover(); e.preventDefault();
    return;
  }
  if (y < L.trayY - 10) return;
  if (rescue && !tray.some((p) => p && fitsAnywhere(shapeOf(p)))) { setTip('Tap a power-up on the left!'); return; }
  const slot = Math.max(0, Math.min(2, Math.floor(x / (W / 3))));
  const piece = tray[slot];
  if (!piece) return;
  try { canvas.setPointerCapture(e.pointerId); } catch {}
  drag = { slot, piece, px: x, py: y, sx: x, sy: y, touch: e.pointerType !== 'mouse', t0: now(), id: e.pointerId };
  returning = null; lastSnapKey = '';
  sfx.pick(); buzz(6);
  computeSnap();
  e.preventDefault();
});
canvas.addEventListener('pointermove', (e) => {
  if (armed) {
    const { x, y } = pt(e), cl = cellAt(x, y);
    if (aim && e.pointerId === aim.id) {
      if (!cl) aim.off = true;
      else if (cl.r !== aim.r || cl.c !== aim.c || aim.off) { aim = { ...cl, id: aim.id }; sfx.hover(); }
    } else if (e.pointerType === 'mouse') hover = cl;
    return;
  }
  if (!drag || e.pointerId !== drag.id) return;
  const { x, y } = pt(e);
  if (drag.touch) { // amplify finger travel, keep the piece on screen
    drag.px = Math.max(0, Math.min(W, drag.sx + (x - drag.sx) * DRAG_GAIN));
    drag.py = Math.max(0, Math.min(H, drag.sy + (y - drag.sy) * DRAG_GAIN));
  } else { drag.px = x; drag.py = y; }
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
const endAim = (e) => {
  if (!aim || e.pointerId !== aim.id) return;
  const a = aim; aim = null;
  if (a.off || !armed || e.type !== 'pointerup') return;
  if (pwValid(armed, a.r, a.c)) usePower(armed, a.r, a.c);
  else { sfx.invalid(); shake = 4; setTip(armed === 'rocket' ? 'Pick a row that has blocks' : 'Pick a spot with blocks'); }
};
canvas.addEventListener('pointerup', (e) => { endAim(e); endDrag(e); });
canvas.addEventListener('pointercancel', (e) => { endAim(e); endDrag(e); });
canvas.addEventListener('pointerleave', () => { hover = null; });
function pt(e) { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
// touch: the piece floats well above the finger so it stays visible (lift eases in when picked up)
const LIFT = 2.3;
function dragOrigin(d, k = 1) {
  const s = shapeOf(d.piece), c = L.cell;
  return { x: d.px - s.cols * c / 2, y: d.touch ? d.py - s.rows * c - c * LIFT * k : d.py - s.rows * c / 2 };
}
function computeSnap() {
  const s = shapeOf(drag.piece);
  const o = dragOrigin(drag);
  const fx0 = (o.x - L.ix) / L.cell, fy0 = (o.y - L.iy) / L.cell;
  let gc = Math.round(fx0), gr = Math.round(fy0);
  if (!canPlace(s, gr, gc)) {
    let best = null, bd = 0.85 * 0.85;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      const r2 = gr + dr, c2 = gc + dc, d = (r2 - fy0) ** 2 + (c2 - fx0) ** 2;
      if ((dr || dc) && d < bd && canPlace(s, r2, c2)) { bd = d; best = [r2, c2]; }
    }
    if (best) [gr, gc] = best;
  }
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
  } else {
    const spr = blockSprite(color, s, dpr);
    if (spr.pad) { const m = s * spr.pad; g.drawImage(spr, x - m, y - m, s + m * 2, s + m * 2); } // neon glow margin
    else g.drawImage(spr, x, y, s, s);
  }
  if (alpha !== 1) g.globalAlpha = 1;
}
function drawPiece(piece, x, y, cell, alpha = 1, colorOverride, scale = 1) {
  const s = shapeOf(piece);
  const col = colorOverride || BLOCK_COLORS[piece.color];
  const gap = cell * 0.04;
  const cx = x + s.cols * cell / 2, cy = y + s.rows * cell / 2;
  const has = col.style === 'bricks' ? new Set(s.cells.map(([r, c]) => r * 16 + c)) : null;
  s.cells.forEach(([r, c], k) => {
    const bx = x + c * cell + gap / 2, by = y + r * cell + gap / 2, sz = cell - gap;
    const nb = has ? (has.has((r - 1) * 16 + c) ? 1 : 0) | (has.has(r * 16 + c + 1) ? 2 : 0) | (has.has((r + 1) * 16 + c) ? 4 : 0) | (has.has(r * 16 + c - 1) ? 8 : 0) : 0;
    const px = cx + (bx - cx) * scale, py = cy + (by - cy) * scale, ps = sz * scale;
    drawBlock(px, py, ps, col, alpha, nb);
    if (piece.gem === k && !colorOverride) gemOn(px, py, ps, alpha);
  });
}

// sparkling gem sitting on a block
function gemOn(x, y, s, alpha = 1, ph = 0) {
  const t = now();
  if (alpha !== 1) g.globalAlpha = alpha;
  const cx = x + s / 2, cy = y + s / 2 + Math.sin(t / 380 + ph) * s * 0.04;
  g.save(); g.globalCompositeOperation = 'lighter';
  const gl = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.5);
  gl.addColorStop(0, `rgba(150,235,255,${0.35 + 0.2 * Math.sin(t / 250 + ph)})`); gl.addColorStop(1, 'rgba(150,235,255,0)');
  g.fillStyle = gl; g.fillRect(x, y, s, s); g.restore();
  drawGem(g, cx, cy, s * 0.66, Math.sin(t / 600 + ph) * 0.12);
  const tw = (((t / 900 + ph) % 1) + 1) % 1; // little twinkle
  if (tw < 0.25) { const k = Math.sin((tw / 0.25) * Math.PI); g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = `rgba(255,255,255,${k})`; starPath(g, cx - s * 0.16, cy - s * 0.18, s * 0.13 * k + 0.01, 0.25, 4, 0); g.fill(); g.restore(); }
  if (alpha !== 1) g.globalAlpha = 1;
}

let last = now();
function frame() {
  const t = now();
  const raw = t - last;
  const dt = Math.min(0.05, raw / 1000); last = t;
  watchSpeed(raw);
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
  const R = rw.rewards();
  const gShow = Math.max(0, R.gems - pendingGems), cShow = Math.max(0, R.coins - pendingCoins);
  if (gShow !== dispGems) { dispGems = gShow; $('gems').textContent = $('shop-gems').textContent = gShow.toLocaleString(); }
  if (cShow !== shownCoins) { shownCoins = cShow; $('coins').textContent = $('shop-coins').textContent = cShow.toLocaleString(); }
  requestAnimationFrame(frame);
}

// switch to lighter rendering if the phone keeps missing frames (and back if it has headroom)
function watchSpeed(ms) {
  if (document.hidden || ms > 250) return;          // tab in background or a hiccup
  if (ms > 20) { slowFrames++; fastFrames = 0; } else if (ms < 14) { fastFrames++; slowFrames = Math.max(0, slowFrames - 1); }
  if (!lite && slowFrames > 40) { lite = true; slowFrames = 0; fx.setLite(true); layout(); }
}
// the board frame, wells and empty slots never change between frames: draw them once
function boardLayer(heat) {
  const key = W + 'x' + H + '@' + dpr + '|' + heat + '|' + UI.board + UI.boardRim + UI.cellEmpty + UI.cellShade + UI.boardRimDark + UI.cellOutline + lite + winterOn();
  if (boardCache && boardCache.key === key) return boardCache;
  const { bx, by, size, ix, iy, cell } = L, m = 60;
  const cv = document.createElement('canvas');
  cv.width = Math.ceil((size + m * 2) * dpr); cv.height = Math.ceil((size + m * 2) * dpr);
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, (m - bx) * dpr, (m - by) * dpr);
  const rim = Math.max(4, size * 0.016), rr = size * 0.035;
  c.shadowColor = heat > 0 ? `rgba(255,${170 - heat * 110},40,${0.45 + heat * 0.4})` : 'rgba(5,10,50,0.55)';
  c.shadowBlur = heat > 0 ? 22 + heat * 18 : 18; c.shadowOffsetY = heat > 0 ? 0 : 10;
  roundRect(c, bx - rim, by - rim, size + rim * 2, size + rim * 2, rr + rim);
  const rg = c.createLinearGradient(0, by - rim, 0, by + size + rim);
  rg.addColorStop(0, heat > 0 ? '#FFB347' : '#5B7BFF'); rg.addColorStop(1, heat > 0 ? '#C2185B' : UI.boardRim);
  c.fillStyle = rg; c.fill();
  c.shadowColor = 'transparent'; c.shadowBlur = 0; c.shadowOffsetY = 0;
  boardCache = { key, cv, m, rim, rr };
  // wells go on a second pass so the rim glow (drawn live) sits between rim and wells
  const cv2 = document.createElement('canvas'); cv2.width = cv.width; cv2.height = cv.height;
  const c2 = cv2.getContext('2d'); c2.setTransform(dpr, 0, 0, dpr, (m - bx) * dpr, (m - by) * dpr);
  roundRect(c2, bx, by, size, size, rr); c2.fillStyle = UI.boardRimDark; c2.fill();
  roundRect(c2, bx + 2, by + 3, size - 4, size - 5, rr * 0.9); c2.fillStyle = UI.board; c2.fill();
  const cg = cell * 0.05, cs = cell - cg * 2, cr = cell * 0.14;
  for (let r = 0; r < N; r++) for (let col = 0; col < N; col++) {
    const x = ix + col * cell, y = iy + r * cell;
    if (UI.cellOutline) { roundRect(c2, x + cg, y + cg, cs, cs, cr); c2.strokeStyle = UI.cellEmpty; c2.lineWidth = 1.5; c2.stroke(); continue; }
    roundRect(c2, x + cg, y + cg, cs, cs, cr); c2.fillStyle = UI.cellShade; c2.fill();
    roundRect(c2, x + cg, y + cg + cs * 0.08, cs, cs * 0.92, cr); c2.fillStyle = UI.cellEmpty; c2.fill();
  }
  if (winterOn()) drawSnowCaps(c2, bx, by, size, rim, rr);
  boardCache.wells = cv2;
  return boardCache;
}
// soft snow resting on the top of the board frame, with a few icicles under it
function drawSnowCaps(c, bx, by, size, rim, rr) {
  const top = by - rim, x0 = bx - rim + rr * 0.6, x1 = bx + size + rim - rr * 0.6, w = x1 - x0;
  let seed = 11; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  c.save();
  c.beginPath(); c.moveTo(x0, top + rim * 0.9);
  const bumps = Math.max(6, Math.round(w / (rim * 4)));
  for (let i = 0; i <= bumps; i++) {
    const x = x0 + (w * i) / bumps, h = rim * (1.5 + rnd() * 1.2);
    c.quadraticCurveTo(x - w / bumps / 2, top - h, x, top + rim * 0.15);
  }
  c.lineTo(x1, top + rim * 1.2);
  // drips hanging over the rim edge
  for (let i = bumps; i >= 0; i--) { const x = x0 + (w * i) / bumps; c.quadraticCurveTo(x + w / bumps / 2, top + rim * (1.5 + rnd() * 1.1), x, top + rim * 1.2); }
  c.closePath();
  c.shadowColor = 'rgba(10,30,90,0.45)'; c.shadowBlur = 4; c.shadowOffsetY = 2;
  const sg = c.createLinearGradient(0, top - rim * 2, 0, top + rim * 2); sg.addColorStop(0, '#FFFFFF'); sg.addColorStop(1, '#D6E8FF');
  c.fillStyle = sg; c.fill();
  c.shadowColor = 'transparent';
  // icicles along the bottom edge
  const yb = by + size + rim;
  for (let i = 0; i < 9; i++) {
    const x = bx + size * (0.06 + i * 0.11 + rnd() * 0.04), len = rim * (1.2 + rnd() * 2.2), wd = rim * (0.5 + rnd() * 0.4);
    const ig = c.createLinearGradient(0, yb, 0, yb + len); ig.addColorStop(0, 'rgba(235,248,255,0.95)'); ig.addColorStop(1, 'rgba(170,215,255,0.25)');
    c.beginPath(); c.moveTo(x - wd, yb - 1); c.lineTo(x + wd, yb - 1); c.lineTo(x, yb + len); c.closePath(); c.fillStyle = ig; c.fill();
  }
  c.restore();
}
function render(t, dt) {
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  if (shake > 0.2) { g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= Math.pow(0.0005, dt); } else shake = 0;

  const { bx, by, size, ix, iy, cell } = L;
  // board: chunky rim (light top, dark bottom) around a deep navy well; glows hot during combos
  const heat = combo >= 2 ? Math.min(combo - 1, 5) / 5 : 0;
  const bl = boardLayer(heat), rim = bl.rim, rr = bl.rr, bw = bl.cv.width / dpr, bh = bl.cv.height / dpr;
  g.drawImage(bl.cv, bx - bl.m, by - bl.m, bw, bh);
  drawRimGlow(t, bx - rim / 2, by - rim / 2, size + rim, size + rim, rr + rim / 2, rim, heat);
  g.drawImage(bl.wells, bx - bl.m, by - bl.m, bw, bh);

  const hiRows = new Set(drag?.clearRows || []), hiCols = new Set(drag?.clearCols || []);
  const dragColor = drag ? BLOCK_COLORS[drag.piece.color] : null;
  const gap = cell * 0.04;
  const overP = over ? clamp01((t - overT0) / 1100) : 0;
  const pulse = 0.5 + 0.5 * Math.sin(t / 90);

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const x = ix + c * cell, y = iy + r * cell;
      const v = board[idx(r, c)];
      if (!v) continue; // empty slots are part of the cached board layer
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
      if (gemCells[idx(r, c)] && !(over && (N - 1 - r) / N < overP)) gemOn(x + gap / 2 + ox, y + gap / 2 + ox, s, 1, r * 1.3 + c * 0.7);
    }
  }
  // aiming a power-up: dim the board, light up what it will hit
  if (armed) {
    g.save(); g.fillStyle = 'rgba(4,8,40,0.3)'; roundRect(g, bx, by, size, size, rr); g.fill(); g.restore();
    const a = aim && !aim.off ? aim : hover;
    if (a) {
      const ok = pwValid(armed, a.r, a.c);
      const rgb = !ok ? '255,70,90' : armed === 'bomb' ? '255,150,40' : armed === 'rocket' ? '90,220,255' : '255,255,255';
      g.save(); g.globalCompositeOperation = 'lighter';
      for (const [rr2, cc] of pwCells(armed, a.r, a.c)) {
        g.fillStyle = `rgba(${rgb},${0.2 + pulse * 0.22})`;
        roundRect(g, ix + cc * cell + gap / 2, iy + rr2 * cell + gap / 2, cell - gap, cell - gap, cell * 0.16); g.fill();
      }
      g.restore();
      const S = cell * 1.35, im = pwImg[armed];
      if (im.complete) { g.globalAlpha = 0.95; g.drawImage(im, ix + (a.c + 0.5) * cell - S / 2, iy + (a.r + 0.5) * cell - S * 1.15 + Math.sin(t / 140) * 3, S, S); g.globalAlpha = 1; }
    } else {
      g.save(); g.setLineDash([cell * 0.32, cell * 0.2]); g.lineDashOffset = -t / 25;
      g.strokeStyle = `rgba(255,255,255,${0.45 + pulse * 0.4})`; g.lineWidth = 3;
      roundRect(g, bx + 5, by + 5, size - 10, size - 10, rr); g.stroke(); g.restore();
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
    if (k < 0) { drawBlock(x, y, s, cl.color); if (cl.gem) gemOn(x, y, s); return true; }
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

  runPowerFx(t);

  // tray (pops in when dealt)
  for (let i = 0; i < 3; i++) {
    const p = tray[i];
    if (!p || (drag && drag.slot === i) || (returning && returning.slot === i)) continue;
    const o = trayOrigin(i, p);
    const fits = !over && fitsAnywhere(shapeOf(p));
    const k = clamp01((t - dealT0 - i * 90) / 320);
    const bob = tutorial === 1 && i === 0 ? Math.sin(t / 250) * 3 : 0;
    const out = trayOut ? 1 - easeOut(clamp01((t - trayOut) / 260)) : 1;
    drawPiece(p, o.x, o.y + bob, L.tCell, fits ? 1 : 0.35, over ? UI.dead : null, easeOutBack(k) * out);
  }

  if (returning) {
    const k = clamp01((t - returning.t0) / 170), e = easeOut(k);
    const o = trayOrigin(returning.slot, returning.piece);
    const c = returning.c0 + (L.tCell - returning.c0) * e;
    drawPiece(returning.piece, returning.x0 + (o.x - returning.x0) * e, returning.y0 + (o.y - returning.y0) * e, c);
    if (k >= 1) returning = null;
  }

  if (drag) {
    const k = clamp01((t - drag.t0) / 130);
    const c = L.tCell + (cell - L.tCell) * easeOut(k);
    const s = shapeOf(drag.piece), o = dragOrigin(drag, easeOutBack(k));
    const cx = o.x + s.cols * cell / 2, cy = o.y + s.rows * cell / 2;
    if (lite) drawPiece(drag.piece, cx - s.cols * c / 2, cy - s.rows * c / 2 + 8, c, 0.3, UI.dead);
    else { g.shadowColor = 'rgba(0,0,0,0.45)'; g.shadowBlur = 18; g.shadowOffsetY = 10; }
    drawPiece(drag.piece, cx - s.cols * c / 2, cy - s.rows * c / 2, c);
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
  }

  if (tutorial === 1 && !drag && tray[0]) drawHand(t);
  else if (testHint && !drag && tray[0]) drawHand(t, testHint);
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
  if (!lite) { g.shadowColor = color; g.shadowBlur = rim * 4; }
  roundRect(g, x, y, w, h, r);
  g.strokeStyle = grad; g.lineWidth = rim * (lite ? 1.5 : 1.1); g.stroke();
  g.globalCompositeOperation = 'lighter';       // brighter inner core
  if (!lite) g.shadowBlur = rim * 1.5;
  g.lineWidth = rim * 0.35; g.stroke();
  g.restore();
}

// tutorial hand: grabs the first piece and drags it to the gap
function drawHand(t, target = null) {
  const cyc = ((t - dealT0 - 600) % 2200) / 2200;
  if (t - dealT0 < 600) return;
  const piece = tray[0], s = shapeOf(piece);
  const o = trayOrigin(0, piece);
  const from = { x: o.x + s.cols * L.tCell / 2, y: o.y + s.rows * L.tCell / 2 };
  const to = target ? { x: L.ix + (target.c + s.cols / 2) * L.cell, y: L.iy + (target.r + s.rows / 2) * L.cell }
    : { x: L.ix + (N - 1) * L.cell, y: L.iy + (N - 0.5) * L.cell };
  if (target) { // steady pulsing glow over the exact cells the piece should cover
    const pulse = 0.45 + 0.35 * Math.sin(t / 180);
    g.save(); g.strokeStyle = `rgba(255,225,90,${pulse + 0.2})`; g.fillStyle = `rgba(255,225,90,${pulse * 0.35})`; g.lineWidth = 3;
    for (const [r, c] of s.cells) { roundRect(g, L.ix + (target.c + c) * L.cell + 3, L.iy + (target.r + r) * L.cell + 3, L.cell - 6, L.cell - 6, L.cell * 0.18); g.fill(); g.stroke(); }
    g.restore();
  }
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
  $('opt-winter').checked = winterOn();
  $('snow').classList.toggle('hidden', !winterOn());
  boardCache = null;
}
// winter mode: on by default from December to February, and the player can switch it on or off any time
function winterOn() { if (typeof settings.winter === 'boolean') return settings.winter; const m = new Date().getMonth(); return m === 11 || m <= 1; }
function renderThemes() {
  const R = rw.rewards();
  const wrap = $('themes'); if (!wrap) return;
  wrap.innerHTML = '';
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
        renderThemes(); updateGemLine();
      } else {
        sfx.invalid(); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
        $('theme-note').textContent = `You need ${th.cost - R.gems} more gems. Clear lines to earn them!`;
      }
    });
    wrap.appendChild(b);
  });
}
function updateGemLine() { if ($('theme-note')) $('theme-note').textContent = `You have ${rw.rewards().gems} gems. Clear lines to earn more.`; }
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
$('gem-pill').addEventListener('click', () => { sfx.click(); unlockAudio(); disarm(); openShop('gems'); });
$('coin-pill').addEventListener('click', () => { sfx.click(); unlockAudio(); disarm(); openShop('coins'); });
$('btn-shop').addEventListener('click', () => { sfx.click(); unlockAudio(); disarm(); openShop('free'); });
$('btn-spin').addEventListener('click', () => { sfx.click(); unlockAudio(); disarm(); openWheel(); });
document.querySelector('[data-close="shop"]').addEventListener('click', () => refreshBadges());
document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => { sfx.click(); hide(b.dataset.close); }));
document.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
  sfx.click(); hide('settings');
  if (b.dataset.open === 'shop') { openShop(b.dataset.tab || 'free'); return; }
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
$('opt-winter').addEventListener('change', (e) => { settings.winter = e.target.checked; store.saveSettings(settings); applySettings(); sfx.click(); });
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
  // scores became 10x bigger: scale an old best once so it stays meaningful
  try { if (!localStorage.getItem('blockbloom.score10')) { if (best) { best *= 10; store.saveBest(best); } localStorage.setItem('blockbloom.score10', '1'); } } catch {}
  const R = await rw.initRewards((a) => toast(a));
  setTheme(R.theme);
  initShop({
    sfx, buzz, fx, unlockAudio, refreshItems,
    renderThemes: () => { renderThemes(); updateGemLine(); },
    wallet: () => {},
    hold: (b) => { pendingCoins += b.coins || 0; pendingGems += b.gems || 0; },
    pending: (k) => (k === 'coins' ? pendingCoins : pendingGems),
    flyWallet: (kind, from, n, delay = 0) => walletFly(kind, [from], n, delay, 30),
    flyItem,
  });
  buildPowerbar();
  store.requestPersistence();
  layout();
  new ResizeObserver(() => layout()).observe(canvas.parentElement);
  addEventListener('scroll', layout, { passive: true });
  if (!restore()) newGame();
  updateHud();
  // a new day: show the daily gift
  if (settings.tutorialDone && rw.dailyReady()) setTimeout(() => {
    if (!document.querySelector('.overlay:not(.hidden)') && !over && !stuck) openShop('free');
  }, 900);
  document.fonts?.ready.then(() => layout());
  requestAnimationFrame(frame);
})();

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
}
