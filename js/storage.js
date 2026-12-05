// Block Bloom — local-only persistence. No login, no server.
// The best score is written to BOTH localStorage and IndexedDB and we always
// keep the max of the two, so it is never lost or lowered. We also ask the
// browser to mark storage as persistent so it isn't evicted under pressure.

const LS_BEST = 'blockbloom.best';
const LS_STATE = 'blockbloom.state';
const LS_SETTINGS = 'blockbloom.settings';
const LS_STATS = 'blockbloom.stats';
const DB_NAME = 'blockbloom';
const STORE = 'kv';

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch {} }
function lsDel(k) { try { localStorage.removeItem(k); } catch {} }

let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch { resolve(null); }
  });
  return dbp;
}
async function idbGet(key) {
  const d = await db(); if (!d) return undefined;
  return new Promise((res) => {
    try {
      const r = d.transaction(STORE).objectStore(STORE).get(key);
      r.onsuccess = () => res(r.result); r.onerror = () => res(undefined);
    } catch { res(undefined); }
  });
}
async function idbSet(key, val) {
  const d = await db(); if (!d) return;
  try { d.transaction(STORE, 'readwrite').objectStore(STORE).put(val, key); } catch {}
}

export async function requestPersistence() {
  try { if (navigator.storage && navigator.storage.persist) await navigator.storage.persist(); } catch {}
}

export async function loadBest() {
  const a = parseInt(lsGet(LS_BEST) || '0', 10) || 0;
  const b = (await idbGet('best')) || 0;
  const best = Math.max(a, b);
  if (best !== a) lsSet(LS_BEST, String(best));
  if (best !== b) idbSet('best', best);
  return best;
}

// Only ever raises the stored value.
export function saveBest(score) {
  const cur = parseInt(lsGet(LS_BEST) || '0', 10) || 0;
  if (score <= cur) return;
  lsSet(LS_BEST, String(score));
  idbSet('best', score);
}

export function loadState() { try { return JSON.parse(lsGet(LS_STATE)); } catch { return null; } }
export function saveState(s) { lsSet(LS_STATE, JSON.stringify(s)); }
export function clearState() { lsDel(LS_STATE); }

export function loadSettings() {
  const def = { sound: true, music: true, haptics: true, tutorialDone: false };
  try { return { ...def, ...(JSON.parse(lsGet(LS_SETTINGS)) || {}) }; } catch { return def; }
}
export function saveSettings(s) { lsSet(LS_SETTINGS, JSON.stringify(s)); }

// Rewards: localStorage first, IndexedDB copy as backup if localStorage was wiped.
const LS_REWARDS = 'blockbloom.rewards';
export async function loadRewards() {
  try { const v = JSON.parse(lsGet(LS_REWARDS)); if (v) return v; } catch {}
  const v = await idbGet('rewards');
  if (v) lsSet(LS_REWARDS, JSON.stringify(v));
  return v || null;
}
export function saveRewards(r) { lsSet(LS_REWARDS, JSON.stringify(r)); idbSet('rewards', JSON.parse(JSON.stringify(r))); }

export function loadStats() {
  const def = { games: 0, lines: 0 };
  try { return { ...def, ...(JSON.parse(lsGet(LS_STATS)) || {}) }; } catch { return def; }
}
export function saveStats(s) { lsSet(LS_STATS, JSON.stringify(s)); idbSet('stats', s); }
