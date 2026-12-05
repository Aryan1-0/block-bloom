// Block Bloom — shop, daily reward, lucky wheel and the reward-reveal screen.
// Prices and contents live here. Wallet, item stock and daily counters live in rewards.js.
import * as rw from './rewards.js';
import { showRewardedAd } from './ads.js';
import { purchase } from './billing.js';

export const ITEMS = {
  hammer:  { name: 'Hammer',  desc: 'Smash any single block',          price: 120, icon: 'assets/ui/hammer.svg' },
  rocket:  { name: 'Rocket',  desc: 'Blast away a whole row',           price: 200, icon: 'assets/ui/rocket.svg' },
  bomb:    { name: 'Bomb',    desc: 'Explode everything in a 3×3 area', price: 250, icon: 'assets/ui/bomb.svg' },
  shuffle: { name: 'Shuffle', desc: 'Swap your 3 pieces for new ones',  price: 150, icon: 'assets/ui/shuffle.svg' },
};
export const ITEM_ORDER = ['hammer', 'rocket', 'bomb', 'shuffle'];
const COIN = 'assets/ui/coin.svg', GEM = 'assets/ui/gem.svg';
export const SPIN_FREE = 3, SPIN_COST = 15;
const AD_COINS = 150, AD_COINS_PER_DAY = 3;
// value model used to show how good an offer is
const COINS_PER_GEM = 20, USD_PER_GEM = 0.99 / 100;

const COIN_PACKS = [
  { coins: 500, gems: 25 },
  { coins: 1200, gems: 50, tag: '+20%' },
  { coins: 3000, gems: 100, tag: '+50%', hot: 'BEST VALUE' },
];
const GEM_PACKS = [
  { id: 'gems_100', gems: 100, price: 0.99 },
  { id: 'gems_550', gems: 550, price: 4.99, tag: '+10%' },
  { id: 'gems_1200', gems: 1200, price: 9.99, tag: '+20%', hot: 'POPULAR' },
  { id: 'gems_2600', gems: 2600, price: 19.99, tag: '+30%', hot: 'BEST VALUE' },
];
const PACKS = [
  { id: 'pack_starter', name: 'Starter Pack', price: 0.99, look: 'green', b: { coins: 2000, gems: 150, items: { hammer: 3, rocket: 3, bomb: 3, shuffle: 3 } } },
  { id: 'pack_power', name: 'Power Pack', price: 2.99, look: 'purple', hot: 'POPULAR', b: { coins: 6000, gems: 400, items: { hammer: 5, rocket: 5, bomb: 5, shuffle: 5 } } },
  { id: 'pack_mega', name: 'Mega Chest', price: 6.99, look: 'gold', hot: 'BEST VALUE', b: { coins: 20000, gems: 1200, items: { hammer: 15, rocket: 15, bomb: 15, shuffle: 15 } } },
];
export const DAILY = [
  { coins: 100 },
  { coins: 150, items: { hammer: 1 } },
  { gems: 10 },
  { coins: 300, items: { bomb: 1 } },
  { items: { rocket: 1, shuffle: 1 } },
  { gems: 25 },
  { coins: 1000, gems: 50, items: { bomb: 2, rocket: 2 } },
];
// weights are relative odds
export const WHEEL = [
  { b: { coins: 50 }, w: 22, col: ['#FFE15A', '#F5A400'] },
  { b: { items: { hammer: 1 } }, w: 14, col: ['#FFB067', '#F26A00'] },
  { b: { gems: 5 }, w: 14, col: ['#7FE0FF', '#1597E0'] },
  { b: { coins: 150 }, w: 16, col: ['#7CF2A8', '#10B254'] },
  { b: { items: { bomb: 1 } }, w: 10, col: ['#D59CFF', '#8A2BE2'] },
  { b: { gems: 15 }, w: 7, col: ['#93A9FF', '#2F4FE0'] },
  { b: { items: { rocket: 1 } }, w: 12, col: ['#FF8FA6', '#E0123F'] },
  { b: { coins: 1000 }, w: 3, col: ['#FFF6B8', '#FFB800'], jackpot: true },
];

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString();
const usd = (n) => '$' + n.toFixed(2);
const entries = (b) => [
  ...(b.coins ? [{ kind: 'coins', n: b.coins, icon: COIN }] : []),
  ...(b.gems ? [{ kind: 'gems', n: b.gems, icon: GEM }] : []),
  ...Object.entries(b.items || {}).map(([id, n]) => ({ kind: 'item', id, n, icon: ITEMS[id].icon })),
];
const gemsWorth = (b) => (b.gems || 0) + (b.coins || 0) / COINS_PER_GEM
  + Object.entries(b.items || {}).reduce((s, [id, n]) => s + (ITEMS[id].price * n) / COINS_PER_GEM, 0);
const label = (b) => entries(b).map((e) => (e.kind === 'item' ? `${e.n} ${ITEMS[e.id].name}` : `${fmt(e.n)} ${e.kind}`)).join(', ');

let ctx = null, tab = 'free', focusItem = null, focusSec = null;
const imgs = {};
function img(src) { if (!imgs[src]) { imgs[src] = new Image(); imgs[src].src = src; } return imgs[src]; }

const TABS = [
  ['free', 'Free', 'assets/ui/gift.svg'],
  ['items', 'Power-ups', 'assets/ui/rocket.svg'],
  ['money', 'Coins & Gems', 'assets/ui/treasure.svg'],
  ['packs', 'Packs', 'assets/ui/star.svg'],
  ['themes', 'Themes', 'assets/ui/crown.svg'],
];

export function initShop(c) {
  ctx = c;
  [COIN, GEM, ...ITEM_ORDER.map((k) => ITEMS[k].icon)].forEach(img);
  const nav = $('shop-tabs');
  nav.innerHTML = TABS.map(([id, name, icon]) => `<button data-tab="${id}"><img src="${icon}" alt=""><span>${name}</span><i class="tab-dot hidden"></i></button>`).join('');
  nav.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { ctx.sfx.click(); setTab(b.dataset.tab); } });
  $('shop-body').addEventListener('click', onAction);
  $('btn-spin-go').addEventListener('click', spin);
  $('wheel-hub').addEventListener('click', spin);
  $('reveal-go').addEventListener('click', collect);
  initWheel();
  refreshBadges();
}

// ---------- shop ----------
// 'coins' and 'gems' both live on the Coins & Gems tab; scroll to the right section
export function openShop(which = 'free', item = null) {
  focusItem = item;
  if (which === 'coins' || which === 'gems') { focusSec = which; which = 'money'; }
  $('shop').classList.remove('hidden');
  setTab(which);
}
function setTab(id) {
  if (id === 'coins' || id === 'gems') { focusSec = id; id = 'money'; }
  tab = id;
  [...$('shop-tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === id));
  $('shop-tabs').querySelector('.on')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  renderTab();
}
export function refreshShop() { if (!$('shop').classList.contains('hidden')) renderTab(); refreshBadges(); }
function renderTab() {
  const body = $('shop-body');
  body.className = 'shop-body tab-' + tab;
  body.innerHTML = ({ free: freeTab, items: itemsTab, money: moneyTab, packs: packsTab, themes: themesTab })[tab]();
  body.scrollTop = 0;
  if (focusSec && tab === 'money') { body.querySelector(`[data-sec="${focusSec}"]`)?.scrollIntoView({ block: 'start' }); focusSec = null; }
  if (tab === 'themes') ctx.renderThemes();
  if (focusItem && tab === 'items') {
    const row = body.querySelector(`[data-row="${focusItem}"]`);
    if (row) { row.classList.add('focus'); row.scrollIntoView({ block: 'center' }); }
    focusItem = null;
  }
  refreshBadges();
}
export function refreshBadges() {
  const R = rw.rewards();
  const daily = rw.dailyReady(), spins = rw.freeSpinsLeft(SPIN_FREE);
  $('shop-badge').classList.toggle('hidden', !daily);
  $('btn-shop').classList.toggle('alert', daily);
  $('spin-badge').textContent = spins;
  $('spin-badge').classList.toggle('hidden', !spins);
  $('btn-spin').classList.toggle('alert', spins > 0);
  const dot = $('shop-tabs').querySelector('[data-tab="free"] .tab-dot');
  if (dot) dot.classList.toggle('hidden', !daily && !rw.adCoinsLeft(AD_COINS_PER_DAY));
  $('shop-coins').textContent = fmt(Math.max(0, R.coins - ctx.pending('coins')));
  $('shop-gems').textContent = fmt(Math.max(0, R.gems - ctx.pending('gems')));
}

// Day 7 Mega Chest: inline so the lid, light leak and loot pops can animate separately
const CHEST = `<div class="mc-stage"><i class="mc-rays"></i><i class="mc-glow"></i>
<svg class="mc-svg" viewBox="0 0 100 90" aria-hidden="true"><defs>
<linearGradient id="mcB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A24BFF"/><stop offset="1" stop-color="#4E0FA6"/></linearGradient>
<linearGradient id="mcL" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#E7C2FF"/><stop offset=".5" stop-color="#A855F7"/><stop offset="1" stop-color="#6B1BD1"/></linearGradient>
<linearGradient id="mcG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF6A8"/><stop offset=".45" stop-color="#FFCB1F"/><stop offset="1" stop-color="#C97400"/></linearGradient>
<linearGradient id="mcR" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF9CC8"/><stop offset=".5" stop-color="#FF2E7E"/><stop offset="1" stop-color="#A3004A"/></linearGradient>
<radialGradient id="mcK" gradientUnits="userSpaceOnUse" cx="50" cy="46" r="50"><stop offset="0" stop-color="#FFFDE0"/><stop offset=".45" stop-color="#FFE45C" stop-opacity=".85"/><stop offset="1" stop-color="#FFC400" stop-opacity="0"/></radialGradient>
<radialGradient id="mcM"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#FFF27A"/><stop offset="1" stop-color="#FFB800"/></radialGradient>
<clipPath id="mcLc"><path d="M11 47V35C11 19 27 11 50 11S89 19 89 35V47Z"/></clipPath>
<clipPath id="mcBc"><path d="M14 46H86V76a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5Z"/></clipPath></defs>
<ellipse cx="50" cy="84" rx="40" ry="5" fill="#0B1A6B" opacity=".4"/>
<path d="M14 46H86V76a5 5 0 0 1-5 5H19a5 5 0 0 1-5-5Z" fill="url(#mcB)" stroke="#0B1A6B" stroke-width="3" stroke-linejoin="round"/>
<g clip-path="url(#mcBc)"><rect x="14" y="46" width="72" height="7" fill="#2A0670" opacity=".45"/><path d="M14 59H86M14 70H86" stroke="#2A0670" stroke-opacity=".5" stroke-width="1.6"/><path d="M14 60.5H86M14 71.5H86" stroke="#fff" stroke-opacity=".18" stroke-width="1.2"/></g>
<g fill="url(#mcG)" stroke="#0B1A6B" stroke-width="2.5"><rect x="23" y="46" width="8" height="34"/><rect x="69" y="46" width="8" height="34"/><rect x="11" y="76" width="78" height="6" rx="3"/></g>
<g fill="#FFF6A8" stroke="#0B1A6B" stroke-width="1.2"><circle cx="27" cy="58" r="1.7"/><circle cx="27" cy="70" r="1.7"/><circle cx="73" cy="58" r="1.7"/><circle cx="73" cy="70" r="1.7"/></g>
<path class="leak" d="M20 47L-6 0L30 28L50 -10L70 28L106 0L80 47Z" fill="url(#mcK)"/>
<ellipse class="mouth" cx="50" cy="46.5" rx="35" ry="5" fill="url(#mcM)"/>
<g class="lid"><path d="M11 47V35C11 19 27 11 50 11S89 19 89 35V47Z" fill="url(#mcL)"/>
<g clip-path="url(#mcLc)"><g fill="url(#mcG)" stroke="#0B1A6B" stroke-width="2.5"><rect x="23" y="0" width="8" height="50"/><rect x="69" y="0" width="8" height="50"/></g>
<path d="M11 30Q50 14 89 30" stroke="#5A12B0" stroke-opacity=".35" stroke-width="1.6" fill="none"/>
<path d="M17 33C17 23 27 17 41 16" stroke="#fff" stroke-opacity=".7" stroke-width="3.5" fill="none" stroke-linecap="round"/></g>
<path d="M11 47V35C11 19 27 11 50 11S89 19 89 35V47Z" fill="none" stroke="#0B1A6B" stroke-width="3" stroke-linejoin="round"/>
<rect x="8" y="40" width="84" height="9" rx="3.5" fill="url(#mcG)" stroke="#0B1A6B" stroke-width="3"/>
<g fill="#FFF6A8" stroke="#0B1A6B" stroke-width="1.2"><circle cx="15" cy="44.5" r="1.7"/><circle cx="85" cy="44.5" r="1.7"/></g></g>
<path d="M40 37H60V51C60 58 55 62 50 64C45 62 40 58 40 51Z" fill="url(#mcG)" stroke="#0B1A6B" stroke-width="3" stroke-linejoin="round"/>
<path d="M50 41L57 48.5L50 58L43 48.5Z" fill="url(#mcR)" stroke="#0B1A6B" stroke-width="2" stroke-linejoin="round"/>
<path d="M43 48.5H57M50 41L47 48.5L50 58L53 48.5Z" stroke="#fff" stroke-opacity=".4" stroke-width="1" fill="none"/>
<g stroke="#0B1A6B" stroke-width="1.5"><circle class="pop a" cx="50" cy="44" r="4.5" fill="url(#mcG)"/><path class="pop b" d="M50 38l2.2 4 4.3.6-3.1 3 .8 4.3-4.2-2.1-4.2 2.1.8-4.3-3.1-3 4.3-.6z" fill="#FFF27A"/><path class="pop c" d="M50 40l4 5-4 5-4-5z" fill="#6FE3FF"/></g>
<path class="glint" d="M46.5 45.5L49 43.5L47.8 47.5Z" fill="#fff"/></svg>
<i class="mc-spk s1"></i><i class="mc-spk s2"></i><i class="mc-spk s3"></i></div>`;

const chip = (e, big) => `<span class="pr ${big ? 'big' : ''}"><img src="${e.icon}" alt=""><b>${e.kind === 'item' ? '×' + e.n : fmt(e.n)}</b></span>`;

function freeTab() {
  const ready = rw.dailyReady(), di = rw.dailyIndex(), missed = rw.missedDays();
  const missedTotal = missed.reduce((a, i) => a + rw.missedCost(i), 0);
  const days = DAILY.map((b, i) => {
    const mv = rw.missedCost(i);
    const state = mv ? 'missed' : rw.dailyGot(i) ? 'done' : i === di ? 'today' : 'later';
    const es = entries(b);
    if (i === 6) return `<div class="day big ${state} shine"><div class="mc-txt"><span class="dn">Day 7</span><b>Mega<br>Chest</b>
      <span class="mc-loot">${es.map((e) => `<img src="${e.icon}" alt="">`).join('')}</span></div>${CHEST}
      ${state === 'done' ? '<i class="tick"></i>' : ''}</div>`;
    if (mv) return `<button class="day missed" data-act="missed" data-i="${i}" aria-label="Unlock missed day ${i + 1} for ${mv} coins">
      <span class="dn">Day ${i + 1}</span><div class="dic">${es.slice(0, 2).map((e) => `<img src="${e.icon}" alt="">`).join('')}</div>
      <span class="miss-price"><img src="${COIN}" alt="">${fmt(mv)}</span><i class="miss-tag">MISSED</i></button>`;
    return `<div class="day ${state}"><span class="dn">Day ${i + 1}</span>
      <div class="dic">${es.slice(0, 2).map((e) => `<img src="${e.icon}" alt="">`).join('')}</div>
      <b>${es.length === 1 ? (es[0].kind === 'item' ? '×' + es[0].n : fmt(es[0].n)) : es.length + ' gifts'}</b>
      ${state === 'done' ? '<i class="tick"></i>' : ''}</div>`;
  }).join('');
  const adLeft = rw.adCoinsLeft(AD_COINS_PER_DAY), spins = rw.freeSpinsLeft(SPIN_FREE);
  const sub = ready ? 'Your gift is ready!' : missed.length ? 'Missed a day? Unlock it with coins' : 'Come back tomorrow for more';
  return `<section class="sec daily-sec">
      <div class="sec-title"><img src="assets/ui/gift.svg" alt="">Daily Reward<small>${sub}</small></div>
      <div class="cal">${days}</div>
      ${ready ? `<button class="btn play claim shine" data-act="claim">CLAIM DAY ${di + 1}</button>` : ''}
      ${missed.length ? `<button class="btn missed-all" data-act="missed-all">${missed.length > 1 ? 'Unlock all missed' : `Unlock Day ${missed[0] + 1}`} · <img src="${COIN}" alt="">${fmt(missedTotal)}</button>` : ''}
      ${!ready && !missed.length ? `<div class="claimed">Claimed · next gift in ${untilMidnight()}</div>` : ''}
      <p class="cal-note">Missed a day? Unlock its reward for <img src="${COIN}" alt="">${rw.MISSED_COST} (yesterday), more for older days. After Day 7 a new week starts.</p>
    </section>
    <div class="free-row">
      <button class="free-card ad" data-act="adcoins" ${adLeft ? '' : 'disabled'}>
        <span class="fc-ico"><img src="${COIN}" alt=""><i class="play-dot"></i></span>
        <b>+${AD_COINS} Coins</b><small>${adLeft ? `Watch ad · ${adLeft}/${AD_COINS_PER_DAY} left` : 'Back tomorrow'}</small></button>
      <button class="free-card spin" data-act="spin">
        <span class="fc-ico"><span class="wheel-ico"><img class="disc" src="assets/ui/wheel-disc.svg" alt=""><img class="pin" src="assets/ui/wheel-pin.svg" alt=""></span></span>
        <b>Lucky Spin</b><small>${spins ? `${spins} free spin${spins > 1 ? 's' : ''} today` : `Spin for ${SPIN_COST} gems`}</small></button>
    </div>`;
}
function untilMidnight() {
  const d = new Date(), m = new Date(d); m.setHours(24, 0, 0, 0);
  const mins = Math.ceil((m - d) / 60000);
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}
function itemsTab() {
  const R = rw.rewards();
  return `<p class="tab-note">Tap a power-up on the left of the board to use it. Every line you clear earns <img src="${COIN}" alt=""> coins.</p>` +
    ITEM_ORDER.map((id) => {
      const it = ITEMS[id], five = Math.round(it.price * 5 * 0.8);
      return `<div class="item-row" data-row="${id}">
        <span class="it-ico"><img src="${it.icon}" alt=""><i class="own">${R.items[id] || 0}</i></span>
        <div class="it-txt"><b>${it.name}</b><small>${it.desc}</small></div>
        <div class="it-buy">
          <button class="buy coin" data-act="item" data-id="${id}" data-n="1" data-cost="${it.price}">×1<span><img src="${COIN}" alt="">${fmt(it.price)}</span></button>
          <button class="buy coin" data-act="item" data-id="${id}" data-n="5" data-cost="${five}">×5<span><img src="${COIN}" alt="">${fmt(five)}</span><em>-20%</em></button>
        </div></div>`;
    }).join('');
}
function moneyTab() {
  return `<div class="sec-head" data-sec="gems"><img src="${GEM}" alt="">Gems<small>Revives, spins, themes</small></div>${gemsTab()}
    <div class="sec-head" data-sec="coins"><img src="${COIN}" alt="">Coins<small>Power-ups</small></div>${coinsTab()}`;
}
function coinsTab() {
  const adLeft = rw.adCoinsLeft(AD_COINS_PER_DAY);
  return `<button class="free-card wide ad" data-act="adcoins" ${adLeft ? '' : 'disabled'}>
      <span class="fc-ico"><img src="${COIN}" alt=""><i class="play-dot"></i></span>
      <div><b>Free ${AD_COINS} Coins</b><small>${adLeft ? `Watch a short ad · ${adLeft}/${AD_COINS_PER_DAY} left today` : 'All used today, back tomorrow'}</small></div>
      <span class="free-tag">FREE</span></button>
    <div class="grid2">${COIN_PACKS.map((p, i) => `<button class="pack-card coins ${p.hot ? 'hot' : ''}" data-act="coins" data-i="${i}">
      ${p.hot ? `<span class="ribbon">${p.hot}</span>` : ''}${p.tag ? `<span class="bonus">${p.tag}</span>` : ''}
      <span class="pile p${i}">${('<img src="' + COIN + '" alt="">').repeat(i + 2)}</span>
      <b>${fmt(p.coins)}</b><span class="price gem"><img src="${GEM}" alt="">${p.gems}</span></button>`).join('')}</div>`;
}
function gemsTab() {
  return `<div class="grid2">${GEM_PACKS.map((p, i) => `<button class="pack-card gems ${p.hot ? 'hot' : ''}" data-act="gems" data-i="${i}">
      ${p.hot ? `<span class="ribbon">${p.hot}</span>` : ''}${p.tag ? `<span class="bonus">${p.tag}</span>` : ''}
      <span class="pile p${i}">${('<img src="' + GEM + '" alt="">').repeat(i + 2)}</span>
      <b>${fmt(p.gems)}</b><span class="price cash">${usd(p.price)}</span></button>`).join('')}</div>`;
}
function packsTab() {
  return PACKS.map((p, i) => {
    const worth = gemsWorth(p.b) * USD_PER_GEM, off = Math.round((1 - p.price / worth) * 100), x = (worth / p.price).toFixed(1);
    return `<button class="offer ${p.look}" data-act="pack" data-i="${i}">
      <span class="burst"><b>${off}%</b><small>OFF</small></span>
      ${p.hot ? `<span class="ribbon">${p.hot}</span>` : ''}
      <div class="of-head"><b>${p.name}</b><small>${x}× the value</small></div>
      <div class="of-items">${entries(p.b).map((e) => chip(e, e.kind !== 'item')).join('')}</div>
      <div class="of-foot"><span class="worth">Worth <s>${usd(worth)}</s></span><span class="price cash">${usd(p.price)}</span></div>
    </button>`;
  }).join('') + '<p class="tab-note small">Prices in USD. Packs can be bought any time.</p>';
}
function themesTab() { return `<p id="theme-note" class="note top"></p><div id="themes" class="themes"></div>`; }

async function onAction(e) {
  const b = e.target.closest('[data-act]');
  if (!b || b.disabled) return;
  const act = b.dataset.act, i = +b.dataset.i;
  ctx.unlockAudio();
  if (act === 'claim') {
    const d = rw.claimDaily(); if (d < 0) return;
    give(DAILY[d], { title: `Day ${d + 1} Reward!`, sub: d === 6 ? 'You opened the Mega Chest!' : 'See you tomorrow for the next one' });
  } else if (act === 'missed' || act === 'missed-all') {
    const r = rw.buyMissed(act === 'missed' ? [i] : rw.missedDays());
    if (r.short) return notEnough(b, 'coins', r.short);
    if (!r.days.length) return;
    ctx.sfx.buy();
    const bundle = { coins: 0, gems: 0, items: {} };
    r.days.forEach((d) => { const x = DAILY[d]; bundle.coins += x.coins || 0; bundle.gems += x.gems || 0;
      for (const [k, v] of Object.entries(x.items || {})) bundle.items[k] = (bundle.items[k] || 0) + v; });
    give(bundle, { title: r.days.length > 1 ? 'Missed Days Unlocked!' : `Day ${r.days[0] + 1} Unlocked!`, sub: 'Claim every day to get them free' });
  } else if (act === 'adcoins') {
    if (!rw.adCoinsLeft(AD_COINS_PER_DAY)) return;
    ctx.sfx.click();
    const ok = await showRewardedAd(`Claim ${AD_COINS} Coins`);
    if (ok && rw.useAdCoins(AD_COINS_PER_DAY)) give({ coins: AD_COINS }, { title: 'Free Coins!', sub: 'Thanks for watching' });
  } else if (act === 'spin') {
    ctx.sfx.click(); openWheel();
  } else if (act === 'item') {
    const id = b.dataset.id, n = +b.dataset.n, cost = +b.dataset.cost;
    if (!rw.spendCoins(cost)) return notEnough(b, 'coins', cost - rw.rewards().coins);
    rw.addItem(id, n);
    ctx.sfx.buy(); ctx.buzz([15, 30, 15]);
    const row = b.closest('.item-row'), own = row.querySelector('.own');
    own.textContent = rw.rewards().items[id]; own.classList.remove('pop'); void own.offsetWidth; own.classList.add('pop');
    const r = row.querySelector('.it-ico').getBoundingClientRect();
    ctx.fx.sparkle(r.left + r.width / 2, r.top + r.height / 2, 10, 14, '#FFF3B0', 220);
    ctx.fx.ring(r.left + r.width / 2, r.top + r.height / 2, 44, 'rgba(255,230,120,0.9)', 5, 0.45);
    floatText(row, `+${n} ${ITEMS[id].name}`);
    ctx.refreshItems(); refreshBadges();
  } else if (act === 'coins') {
    const p = COIN_PACKS[i];
    if (!rw.spendGems(p.gems)) return notEnough(b, 'gems', p.gems - rw.rewards().gems);
    rw.addCoins(p.coins);
    ctx.sfx.buy(); ctx.buzz([15, 30, 15]);
    const r = b.getBoundingClientRect();
    ctx.hold({ coins: p.coins });
    ctx.flyWallet('coins', { x: r.left + r.width / 2, y: r.top + r.height * 0.4 }, p.coins);
    refreshBadges();
  } else if (act === 'gems' || act === 'pack') {
    const p = act === 'gems' ? GEM_PACKS[i] : PACKS[i];
    const bundle = act === 'gems' ? { gems: p.gems } : p.b;
    ctx.sfx.click();
    const ok = await purchase({ title: act === 'gems' ? `${fmt(p.gems)} Gems` : `${p.name}: ${label(bundle)}`, price: usd(p.price) });
    if (ok) { ctx.sfx.purchase(); give(bundle, { title: act === 'gems' ? 'Gems Added!' : `${p.name}!`, sub: 'Thank you for your support' }); }
  }
}
function notEnough(btn, kind, short) {
  ctx.sfx.invalid();
  btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake');
  const wrap = btn.closest('.item-row, .pack-card') || btn;
  const tip = document.createElement('div');
  tip.className = 'need';
  tip.innerHTML = `Need ${fmt(short)} more <img src="${kind === 'coins' ? COIN : GEM}" alt=""> <u>Get ${kind}</u>`;
  tip.addEventListener('click', (e) => { e.stopPropagation(); ctx.sfx.click(); setTab(kind); });
  wrap.querySelector('.need')?.remove();
  wrap.appendChild(tip);
  setTimeout(() => tip.remove(), 3200);
}
function floatText(el, text) {
  const f = document.createElement('span'); f.className = 'float-plus'; f.textContent = text;
  el.appendChild(f); setTimeout(() => f.remove(), 1000);
}

// ---------- reward reveal ----------
let revealing = null;
// grant now (so nothing is lost if the app closes), then show it off
function give(bundle, { title, sub }) {
  rw.grant(bundle);
  ctx.hold(bundle);
  refreshBadges();
  if (tab && !$('shop').classList.contains('hidden')) renderTab();
  showReveal(bundle, title, sub);
}
function showReveal(bundle, title, sub = '') {
  const list = entries(bundle);
  revealing = list;
  $('reveal-title').textContent = title;
  $('reveal-sub').textContent = sub;
  const wrap = $('reveal-items');
  wrap.innerHTML = list.map((e) => `<div class="ri ${e.kind}"><span class="ri-ico"><img src="${e.icon}" alt=""></span><b>${e.kind === 'item' ? '×' + e.n : '0'}</b><small>${e.kind === 'item' ? ITEMS[e.id].name : e.kind === 'coins' ? 'Coins' : 'Gems'}</small></div>`).join('');
  wrap.classList.toggle('many', list.length > 3);
  const go = $('reveal-go');
  go.classList.add('hidden');
  $('reveal').classList.remove('hidden');
  ctx.sfx.win(); ctx.buzz([30, 40, 60]);
  setTimeout(() => { const r = $('reveal').querySelector('.reveal-box').getBoundingClientRect(); ctx.fx.confetti(r.left + r.width / 2, r.top + 40, 70, 700); }, 150);
  [...wrap.children].forEach((el, i) => setTimeout(() => {
    el.classList.add('in'); ctx.sfx.reveal(i);
    const r = el.getBoundingClientRect();
    ctx.fx.sparkle(r.left + r.width / 2, r.top + r.height * 0.35, 6, 14, '#FFF3B0', 200);
    const e = list[i];
    if (e.kind !== 'item') countUp(el.querySelector('b'), e.n, 600);
  }, 380 + i * 260));
  setTimeout(() => go.classList.remove('hidden'), 380 + list.length * 260 + 250);
}
function countUp(el, n, dur) {
  const t0 = performance.now();
  (function step() {
    const k = Math.min(1, (performance.now() - t0) / dur);
    el.textContent = fmt(Math.round(n * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(step);
  })();
}
function collect() {
  if (!revealing) return;
  ctx.sfx.click();
  const cards = [...$('reveal-items').children];
  const pts = cards.map((c) => { const r = c.querySelector('.ri-ico').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const list = revealing; revealing = null;
  $('reveal').classList.add('hidden');
  list.forEach((e, i) => {
    if (e.kind === 'item') ctx.flyItem(e.id, pts[i], e.n, i * 0.08);
    else ctx.flyWallet(e.kind, pts[i], e.n, i * 0.08);
  });
  refreshBadges();
}

// ---------- lucky wheel ----------
const SEG = (Math.PI * 2) / WHEEL.length;
let wc, wg, wS = 300, rot = 0, spinning = null, flap = 0, lastSeg = 0, wheelRaf = 0, winSeg = -1, winT = 0;
function initWheel() {
  wc = $('wheel-canvas'); wg = wc.getContext('2d');
  document.querySelector('[data-close="wheel"]').addEventListener('click', () => cancelAnimationFrame(wheelRaf));
}
export function openWheel() {
  $('wheel').classList.remove('hidden');
  const css = Math.min(330, window.innerWidth * 0.84, window.innerHeight * 0.5);
  wS = css; const dpr = Math.min(3, devicePixelRatio || 1);
  wc.width = wc.height = Math.round(css * dpr); wc.style.width = wc.style.height = css + 'px';
  wg.setTransform(dpr, 0, 0, dpr, 0, 0);
  updateSpinBtn();
  cancelAnimationFrame(wheelRaf);
  const loop = (t) => { tickWheel(t); drawWheel(t); wheelRaf = requestAnimationFrame(loop); };
  wheelRaf = requestAnimationFrame(loop);
}
function updateSpinBtn() {
  const free = rw.freeSpinsLeft(SPIN_FREE), b = $('btn-spin-go');
  b.innerHTML = free ? `SPIN <span class="sp-cost free">FREE ×${free}</span>` : `SPIN <span class="sp-cost"><img src="${GEM}" alt="">${SPIN_COST}</span>`;
  b.disabled = !!spinning;
  $('wheel-hub').disabled = !!spinning;
  $('spin-note').textContent = free ? `${SPIN_FREE} free spins every day` : `Free spins are back tomorrow · you have ${fmt(rw.rewards().gems)} gems`;
}
function spin() {
  if (spinning) return;
  ctx.unlockAudio();
  const free = rw.freeSpinsLeft(SPIN_FREE) > 0;
  if (free) rw.useFreeSpin(SPIN_FREE);
  else if (!rw.spendGems(SPIN_COST)) {
    ctx.sfx.invalid();
    const n = $('spin-note');
    n.innerHTML = `Not enough gems. <u class="link">Get gems</u>`;
    n.querySelector('u').onclick = () => { $('wheel').classList.add('hidden'); cancelAnimationFrame(wheelRaf); openShop('gems'); };
    const b = $('btn-spin-go'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake');
    return;
  } else ctx.wallet();
  // pick the prize first, then land on it
  const total = WHEEL.reduce((s, w) => s + w.w, 0);
  let x = Math.random() * total, pick = 0;
  for (; pick < WHEEL.length - 1; pick++) { x -= WHEEL[pick].w; if (x < 0) break; }
  const want = -(pick + 0.5) * SEG + (Math.random() - 0.5) * SEG * 0.7;
  const tau = Math.PI * 2;
  const delta = (((want - rot) % tau) + tau) % tau + tau * 6;
  spinning = { from: rot, to: rot + delta, t0: performance.now(), dur: 5200, pick };
  winSeg = -1;
  rw.grant(WHEEL[pick].b); ctx.hold(WHEEL[pick].b); // decided now, so it can't be lost
  ctx.sfx.whoosh(); ctx.buzz(15);
  updateSpinBtn(); refreshBadges();
}
function tickWheel(t) {
  if (spinning) {
    const k = Math.min(1, (t - spinning.t0) / spinning.dur);
    const e = 1 - Math.pow(1 - k, 4);
    rot = spinning.from + (spinning.to - spinning.from) * e;
    const seg = Math.floor(rot / SEG);
    if (seg !== lastSeg) { lastSeg = seg; flap = 1; ctx.sfx.spinTick(1 - k); if (k > 0.6) ctx.buzz(4); }
    if (k >= 1) {
      const p = spinning.pick; spinning = null; winSeg = p; winT = t;
      rot = ((rot % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const r = wc.getBoundingClientRect();
      ctx.fx.confetti(r.left + r.width / 2, r.top + r.height * 0.3, WHEEL[p].jackpot ? 140 : 70, WHEEL[p].jackpot ? 1100 : 800);
      ctx.fx.ring(r.left + r.width / 2, r.top + r.height / 2, r.width * 0.6, 'rgba(255,230,120,0.9)', 10, 0.7);
      ctx.sfx.win(); ctx.buzz([30, 40, 60]);
      updateSpinBtn();
      setTimeout(() => showReveal(WHEEL[p].b, WHEEL[p].jackpot ? 'JACKPOT!' : 'You Won!', 'Lucky you!'), 900);
    }
  }
  flap *= 0.82;
}
function drawWheel(t) {
  const g = wg, S = wS, c = S / 2, R = S / 2 - 4;
  g.clearRect(0, 0, S, S);
  // outer rim
  g.beginPath(); g.arc(c, c + 4, R, 0, Math.PI * 2); g.fillStyle = '#060E45'; g.fill();
  const rg = g.createLinearGradient(0, 0, 0, S); rg.addColorStop(0, '#FFE76A'); rg.addColorStop(0.5, '#FFB000'); rg.addColorStop(1, '#C26A00');
  g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.fillStyle = rg; g.fill();
  g.lineWidth = 3; g.strokeStyle = '#0B1A6B'; g.stroke();
  // bulbs: chase while spinning, blink while idle, flash on win
  const nb = 18, br = R * 0.92;
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * Math.PI * 2, x = c + Math.cos(a) * br, y = c + Math.sin(a) * br;
    const on = spinning ? ((Math.floor(t / 60) + i) % 3 === 0) : winSeg >= 0 && t - winT < 2500 ? Math.floor(t / 120) % 2 === 0 : (Math.floor(t / 400) + i) % 2 === 0;
    g.beginPath(); g.arc(x, y, R * 0.04, 0, Math.PI * 2);
    g.fillStyle = on ? '#FFFFFF' : '#B36A00'; g.fill();
    if (on) { g.save(); g.globalCompositeOperation = 'lighter'; const gg = g.createRadialGradient(x, y, 0, x, y, R * 0.1); gg.addColorStop(0, 'rgba(255,250,200,0.9)'); gg.addColorStop(1, 'rgba(255,200,0,0)'); g.fillStyle = gg; g.fillRect(x - R * 0.1, y - R * 0.1, R * 0.2, R * 0.2); g.restore(); }
  }
  // segments
  const r2 = R * 0.84;
  g.save(); g.translate(c, c); g.rotate(rot - Math.PI / 2);
  WHEEL.forEach((w, i) => {
    const a0 = i * SEG, a1 = a0 + SEG;
    g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r2, a0, a1); g.closePath();
    const sg = g.createRadialGradient(0, 0, r2 * 0.15, 0, 0, r2); sg.addColorStop(0, w.col[0]); sg.addColorStop(1, w.col[1]);
    g.fillStyle = sg; g.fill();
    if (i === winSeg && t - winT < 2500 && Math.floor((t - winT) / 150) % 2 === 0) { g.fillStyle = 'rgba(255,255,255,0.55)'; g.fill(); }
    g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.stroke();
    // prize: icon + amount, reading outward
    g.save(); g.rotate(a0 + SEG / 2);
    const e = entries(w.b)[0], im = img(e.icon), is = r2 * 0.27;
    g.translate(r2 * 0.66, 0); g.rotate(Math.PI / 2);
    if (im.complete) g.drawImage(im, -is / 2, -is * 0.75, is, is);
    const txt = e.kind === 'item' ? '×' + e.n : fmt(e.n);
    g.font = `${Math.round(r2 * 0.13)}px "Lilita One", system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineJoin = 'round'; g.lineWidth = r2 * 0.045; g.strokeStyle = '#0B1A6B'; g.strokeText(txt, 0, is * 0.48);
    g.fillStyle = '#fff'; g.fillText(txt, 0, is * 0.48);
    if (w.jackpot) { g.font = `${Math.round(r2 * 0.075)}px "Lilita One", system-ui`; g.strokeText('JACKPOT', 0, -is * 0.95); g.fillStyle = '#FFF07A'; g.fillText('JACKPOT', 0, -is * 0.95); }
    g.restore();
  });
  g.restore();
  g.beginPath(); g.arc(c, c, r2, 0, Math.PI * 2); g.lineWidth = 4; g.strokeStyle = '#0B1A6B'; g.stroke();
  // pointer (kicks back when it hits a peg)
  g.save(); g.translate(c, c - R + R * 0.02); g.rotate(-flap * 0.45);
  g.beginPath(); g.moveTo(-R * 0.11, -R * 0.06); g.lineTo(R * 0.11, -R * 0.06); g.lineTo(0, R * 0.2); g.closePath();
  const pg = g.createLinearGradient(0, -R * 0.06, 0, R * 0.2); pg.addColorStop(0, '#FF6B85'); pg.addColorStop(1, '#C8002E');
  g.fillStyle = pg; g.fill(); g.lineWidth = 3; g.lineJoin = 'round'; g.strokeStyle = '#0B1A6B'; g.stroke();
  g.beginPath(); g.arc(0, -R * 0.02, R * 0.035, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  g.restore();
}
