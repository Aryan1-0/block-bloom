// Block Bloom — piece shapes. Each shape is a list of [row, col] cells.
const raw = [
  // [weight, rows as strings]
  [3, ['#']],
  [4, ['##']], [4, ['#', '#']],
  [4, ['###']], [4, ['#', '#', '#']],
  [3, ['####']], [3, ['#', '#', '#', '#']],
  [2, ['#####']], [2, ['#', '#', '#', '#', '#']],
  [5, ['##', '##']],
  [2, ['###', '###', '###']],
  [2, ['###', '###']], [2, ['##', '##', '##']],
  // small corners
  [3, ['##', '#.']], [3, ['##', '.#']], [3, ['#.', '##']], [3, ['.#', '##']],
  // L / J
  [2, ['#.', '#.', '##']], [2, ['.#', '.#', '##']], [2, ['##', '#.', '#.']], [2, ['##', '.#', '.#']],
  [2, ['###', '#..']], [2, ['###', '..#']], [2, ['#..', '###']], [2, ['..#', '###']],
  // T
  [2, ['###', '.#.']], [2, ['.#.', '###']], [2, ['#.', '##', '#.']], [2, ['.#', '##', '.#']],
  // S / Z
  [2, ['.##', '##.']], [2, ['##.', '.##']], [2, ['#.', '##', '.#']], [2, ['.#', '##', '#.']],
  // big corners
  [1, ['###', '#..', '#..']], [1, ['###', '..#', '..#']], [1, ['#..', '#..', '###']], [1, ['..#', '..#', '###']],
  // diagonals
  [1, ['#.', '.#']], [1, ['.#', '#.']],
];

export const SHAPES = raw.map(([w, rows], id) => {
  const cells = [];
  rows.forEach((r, y) => [...r].forEach((ch, x) => { if (ch === '#') cells.push([y, x]); }));
  const n = cells.length;
  const diagonal = n === 2 && rows.length === 2 && rows[0].length === 2;
  // size class drives how difficulty reweights it
  const cls = diagonal ? 'awkward' : n <= 2 ? 'small' : n <= 4 ? 'medium' : 'large';
  return { id, w, cells, rows: rows.length, cols: rows[0].length, cls };
});

// d = difficulty 0..1. Easy: lots of small pieces, few big/awkward ones.
// Hard: small pieces get rare, big blocks & diagonals show up a lot more.
function weightOf(s, d) {
  const m = { small: 1.5 - 1.1 * d, medium: 1, large: 0.45 + 2.3 * d, awkward: 0.2 + 2.2 * d }[s.cls];
  return s.w * m;
}

export function randomShape(d = 0) {
  let total = 0;
  for (const s of SHAPES) total += weightOf(s, d);
  let r = Math.random() * total;
  for (const s of SHAPES) { if ((r -= weightOf(s, d)) < 0) return s; }
  return SHAPES[0];
}

export function randomPiece(d = 0) {
  return { shape: randomShape(d).id, color: 1 + Math.floor(Math.random() * 7) };
}

// Difficulty from score (10 per block, 100+ per line): easy until 5,000, gentle ramp to 10,000,
// then steadily harder all the way to 200,000 where it maxes out.
export function difficulty(score) {
  if (score < 5000) return 0;
  if (score < 10000) return 0.15 * (score - 5000) / 5000;
  if (score < 100000) return 0.15 + 0.55 * (score - 10000) / 90000;
  return Math.min(1, 0.7 + 0.3 * (score - 100000) / 100000);
}
