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

// Difficulty from score: flat easy until 500, gentle ramp to 700, then steadily harder to 2000, maxing at 4000.
export function difficulty(score) {
  if (score < 500) return 0;
  if (score < 700) return 0.15 * (score - 500) / 200;
  if (score < 2000) return 0.15 + 0.6 * (score - 700) / 1300;
  return Math.min(1, 0.75 + 0.25 * (score - 2000) / 2000);
}
