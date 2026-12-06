// Block Bloom — rewards: gems, achievements, unlockable themes. Stored only on this device.
import * as store from './storage.js';

export const ACHIEVEMENTS = [
  { id: 'first_clear', title: 'First Bloom',     desc: 'Clear your first line',           gems: 5 },
  { id: 'double',      title: 'Double Up',       desc: 'Clear 2 lines with one block',     gems: 10 },
  { id: 'triple',      title: 'Hat Trick',       desc: 'Clear 3 lines with one block',     gems: 20 },
  { id: 'quad',        title: 'Line Storm',      desc: 'Clear 4+ lines with one block',    gems: 40 },
  { id: 'combo3',      title: 'On Fire',         desc: 'Reach a Combo x3',                 gems: 10 },
  { id: 'combo5',      title: 'Unstoppable',     desc: 'Reach a Combo x5',                 gems: 25 },
  { id: 'combo8',      title: 'Legendary Chain', desc: 'Reach a Combo x8',                 gems: 60 },
  { id: 'perfect',     title: 'Spotless',        desc: 'Clear the entire board',           gems: 50 },
  { id: 'revive',      title: 'Second Chance',   desc: 'Revive a game and keep going',     gems: 5 },
  { id: 's500',        title: 'Warming Up',      desc: 'Score 5,000 in one game',            gems: 10 },
  { id: 's1000',       title: 'Getting Good',    desc: 'Score 10,000 in one game',          gems: 20 },
  { id: 's2500',       title: 'Block Master',    desc: 'Score 25,000 in one game',          gems: 40 },
  { id: 's5000',       title: 'Grandmaster',     desc: 'Score 50,000 in one game',          gems: 80 },
  { id: 's10000',      title: 'Bloom Legend',    desc: 'Score 100,000 in one game',         gems: 150 },
  { id: 'games10',     title: 'Regular',         desc: 'Play 10 games',                    gems: 20 },
  { id: 'games50',     title: 'Devoted',         desc: 'Play 50 games',                    gems: 60 },
  { id: 'lines100',    title: 'Line Cleaner',    desc: 'Clear 100 lines in total',         gems: 30 },
  { id: 'lines500',    title: 'Line Machine',    desc: 'Clear 500 lines in total',         gems: 80 },
];

let R = {
  gems: 0, coins: 0, ach: {}, themes: { classic: true }, theme: 'classic',
  items: { hammer: 1, bomb: 1, rocket: 1, shuffle: 1 }, // a starter of each so players discover them
  daily: {},                        // daily reward calendar (see cycle())
  spins: { day: '', used: 0 },      // free wheel spins used today
  adCoins: { day: '', used: 0 },    // free coin ads watched today
};
let onUnlock = () => {};

export async function initRewards(cb) {
  onUnlock = cb || onUnlock;
  const saved = await store.loadRewards();
  if (saved) R = { ...R, ...saved, themes: { classic: true, ...(saved.themes || {}) }, items: { ...R.items, ...(saved.items || {}) } };
  return R;
}
export const rewards = () => R;
const save = () => store.saveRewards(R);

export function addGems(n) { if (n > 0) { R.gems += n; save(); } }
export function spendGems(n) { if (n <= 0 || R.gems < n) return false; R.gems -= n; save(); return true; }
export function addCoins(n) { if (n > 0) { R.coins += n; save(); } }
export function spendCoins(n) { if (n <= 0 || R.coins < n) return false; R.coins -= n; save(); return true; }
export function addItem(id, n = 1) { R.items[id] = (R.items[id] || 0) + n; save(); }
export function useItem(id) { if (!(R.items[id] > 0)) return false; R.items[id]--; save(); return true; }
// grant a bundle: { coins, gems, items: { bomb: 2, ... } }
export function grant(b) {
  if (b.coins) R.coins += b.coins;
  if (b.gems) R.gems += b.gems;
  for (const [k, v] of Object.entries(b.items || {})) R.items[k] = (R.items[k] || 0) + v;
  save();
}

// ---- once-a-day things (local calendar day) ----
export const today = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
// Daily calendar: a 7-day cycle that follows the real calendar. Each day you can claim that day's reward.
// A day you skipped stays on the calendar as "missed": its reward can still be unlocked by paying coins,
// 50 for yesterday, 100 for the day before, and so on. After day 7 the cycle starts over at Day 1.
export const MISSED_COST = 50;
const dayNum = (d = new Date()) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
function cycle() {
  const t = dayNum(), D = R.daily;
  if (typeof D.start !== 'number') {
    // move older saves ({ last, streak }) onto the cycle, keeping the days already claimed
    if (D.last) {
      const [y, m, d] = D.last.split('-').map(Number), last = dayNum(new Date(y, m - 1, d)), k = Math.max(0, (D.streak - 1) % 7);
      R.daily = { start: last - k, got: Array.from({ length: 7 }, (_, i) => i <= k) };
    } else R.daily = { start: t, got: new Array(7).fill(false) };
    save();
  }
  if (t - R.daily.start >= 7 || t < R.daily.start) { R.daily = { start: t, got: new Array(7).fill(false) }; save(); }
  return t - R.daily.start;
}
export const dailyIndex = () => cycle();
export const dailyReady = () => { const t = cycle(); return !R.daily.got[t]; };
export const dailyGot = (i) => { cycle(); return !!R.daily.got[i]; };
// coins it costs to unlock a missed day's reward (0 if that day isn't missed)
export function missedCost(i) { const t = cycle(); return i < t && !R.daily.got[i] ? MISSED_COST * (t - i) : 0; }
export const missedDays = () => { const t = cycle(); return [...Array(t).keys()].filter((i) => !R.daily.got[i]); };
export function claimDaily() {
  const t = cycle(); if (R.daily.got[t]) return -1;
  R.daily.got[t] = true; save(); return t;
}
// pay coins for missed days; returns the days unlocked, or { short } when there aren't enough coins
export function buyMissed(days) {
  const list = days.filter((i) => missedCost(i) > 0), cost = list.reduce((a, i) => a + missedCost(i), 0);
  if (!list.length) return { days: [] };
  if (R.coins < cost) return { days: [], short: cost - R.coins };
  R.coins -= cost; list.forEach((i) => { R.daily.got[i] = true; }); save();
  return { days: list, cost };
}
function perDay(key, limit) {
  if (R[key].day !== today()) R[key] = { day: today(), used: 0 };
  return Math.max(0, limit - R[key].used);
}
export const freeSpinsLeft = (limit) => perDay('spins', limit);
export function useFreeSpin(limit) { if (perDay('spins', limit) <= 0) return false; R.spins.used++; save(); return true; }
export const adCoinsLeft = (limit) => perDay('adCoins', limit);
export function useAdCoins(limit) { if (perDay('adCoins', limit) <= 0) return false; R.adCoins.used++; save(); return true; }
// test only: pretend a day has passed (today's reward, if not claimed, becomes a missed day)
export function nextDayForTest() {
  cycle(); R.daily.start -= 1;
  R.spins = { day: '', used: 0 }; R.adCoins = { day: '', used: 0 }; save();
  return cycle() + 1;
}
export function resetDailyForTest() { R.daily = { start: dayNum(), got: new Array(7).fill(false) }; R.spins = { day: '', used: 0 }; R.adCoins = { day: '', used: 0 }; save(); }

export function unlock(id) {
  if (R.ach[id]) return false;
  const a = ACHIEVEMENTS.find((x) => x.id === id);
  if (!a) return false;
  R.ach[id] = Date.now();
  R.gems += a.gems;
  save();
  onUnlock(a);
  return true;
}
export function owns(themeId) { return !!R.themes[themeId]; }
export function buy(themeId, cost) {
  if (owns(themeId)) return true;
  if (R.gems < cost) return false;
  R.gems -= cost; R.themes[themeId] = true; save();
  return true;
}
export function chooseTheme(id) { R.theme = id; save(); }
export const unlockedCount = () => Object.keys(R.ach).length;
