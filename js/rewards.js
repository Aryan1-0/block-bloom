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
  { id: 's500',        title: 'Warming Up',      desc: 'Score 500 in one game',            gems: 10 },
  { id: 's1000',       title: 'Getting Good',    desc: 'Score 1,000 in one game',          gems: 20 },
  { id: 's2500',       title: 'Block Master',    desc: 'Score 2,500 in one game',          gems: 40 },
  { id: 's5000',       title: 'Grandmaster',     desc: 'Score 5,000 in one game',          gems: 80 },
  { id: 's10000',      title: 'Bloom Legend',    desc: 'Score 10,000 in one game',         gems: 150 },
  { id: 'games10',     title: 'Regular',         desc: 'Play 10 games',                    gems: 20 },
  { id: 'games50',     title: 'Devoted',         desc: 'Play 50 games',                    gems: 60 },
  { id: 'lines100',    title: 'Line Cleaner',    desc: 'Clear 100 lines in total',         gems: 30 },
  { id: 'lines500',    title: 'Line Machine',    desc: 'Clear 500 lines in total',         gems: 80 },
];

let R = { gems: 0, ach: {}, themes: { classic: true }, theme: 'classic' };
let onUnlock = () => {};

export async function initRewards(cb) {
  onUnlock = cb || onUnlock;
  const saved = await store.loadRewards();
  if (saved) R = { ...R, ...saved, themes: { classic: true, ...(saved.themes || {}) } };
  return R;
}
export const rewards = () => R;
const save = () => store.saveRewards(R);

export function addGems(n) { if (n > 0) { R.gems += n; save(); } }
export function spendGems(n) { if (n <= 0 || R.gems < n) return false; R.gems -= n; save(); return true; }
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
