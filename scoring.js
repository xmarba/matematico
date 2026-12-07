'use strict';
// Bodování hry Matematico.
// Vyhodnocuje se 5 řádků, 5 sloupců a 2 uhlopříčky (mezi rohy tabulky).

const NAMES = {
  pair: 'dvojice',
  twoPairs: '2 × dvojice',
  three: 'trojice',
  fullHouse: 'dvojice a trojice',
  four: 'čtveřice',
  straight: 'postupka',
  straight913: 'postupka 9–13',
  ones3k2: '1-1-1-13-13',
  ones2k3: '1-1-13-13-13',
};

const POINTS = {
  pair: 10,
  twoPairs: 30,
  three: 50,
  fullHouse: 80,
  four: 100,
  straight: 100,
  straight913: 110,
  ones3k2: 110,
  ones2k3: 110,
};

const DIAGONAL_BONUS = 10;

/** Vrátí klíč figury pro pětici čísel, nebo null. */
function figureOf(nums) {
  const counts = new Map();
  for (const n of nums) counts.set(n, (counts.get(n) || 0) + 1);
  const c1 = counts.get(1) || 0;
  const c13 = counts.get(13) || 0;
  if (c1 === 3 && c13 === 2) return 'ones3k2';
  if (c1 === 2 && c13 === 3) return 'ones2k3';

  const freq = [...counts.values()].sort((a, b) => b - a);
  if (freq[0] === 4) return 'four';
  if (freq[0] === 3 && freq[1] === 2) return 'fullHouse';
  if (counts.size === 5) {
    const sorted = [...nums].sort((a, b) => a - b);
    if (sorted[4] - sorted[0] === 4) return sorted[0] === 9 ? 'straight913' : 'straight';
    return null;
  }
  if (freq[0] === 3) return 'three';
  if (freq[0] === 2 && freq[1] === 2) return 'twoPairs';
  if (freq[0] === 2) return 'pair';
  return null;
}

function lines() {
  const out = [];
  for (let r = 0; r < 5; r++) out.push({ kind: 'row', label: `${r + 1}. řádek`, cells: [0, 1, 2, 3, 4].map(c => r * 5 + c) });
  for (let c = 0; c < 5; c++) out.push({ kind: 'col', label: `${c + 1}. sloupec`, cells: [0, 1, 2, 3, 4].map(r => r * 5 + c) });
  out.push({ kind: 'diag', label: 'hlavní uhlopříčka', cells: [0, 6, 12, 18, 24] });
  out.push({ kind: 'diag', label: 'vedlejší uhlopříčka', cells: [4, 8, 12, 16, 20] });
  return out;
}
const LINES = lines();

/** grid: pole 25 čísel. Vrací { total, items: [{label, cells, figure, name, points}] } */
function scoreGrid(grid) {
  const items = [];
  let total = 0;
  for (const line of LINES) {
    const nums = line.cells.map(i => grid[i]);
    if (nums.some(n => typeof n !== 'number')) continue;
    const fig = figureOf(nums);
    if (!fig) continue;
    const bonus = line.kind === 'diag' ? DIAGONAL_BONUS : 0;
    const points = POINTS[fig] + bonus;
    total += points;
    items.push({ label: line.label, cells: line.cells, figure: fig, name: NAMES[fig], points, bonus });
  }
  return { total, items };
}

module.exports = { figureOf, scoreGrid, POINTS, NAMES, LINES };
