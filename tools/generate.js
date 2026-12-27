/* Writes web/puzzles.js: one puzzle per day, harder through the week. Same seed, same puzzles.
 * Usage: node tools/generate.js
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const E = require('../web/engine.js');

const FIRST_DAY = '2026-12-27';
const DAYS = 366;

// Index 0 is Sunday. tier: hardest wall rule needed. spare: clues kept beyond the minimum.
// hard: how many "try it and it breaks" steps the loop may need. longest: how far ahead each looks.
const WEEK = [
  { n: 8, tier: 2, spare: 1, hard: [1, 6], longest: 7 },
  { n: 6, tier: 1, spare: 4, hard: [0, 0], longest: 0 },
  { n: 6, tier: 1, spare: 1, hard: [0, 0], longest: 0 },
  { n: 7, tier: 1, spare: 3, hard: [0, 0], longest: 0 },
  { n: 7, tier: 2, spare: 2, hard: [0, 0], longest: 0 },
  { n: 7, tier: 2, spare: 0, hard: [1, 5], longest: 6 },
  { n: 8, tier: 2, spare: 3, hard: [0, 0], longest: 0 },
];

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(a, rand) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Grows a loop from a 2x2 block by pushing random edges outwards, until about `fill` of the grid is used.
 * Squares it never reaches are the walls. Open 2x2 blocks make for several possible loops, so avoid them. */
function randomWalls(n, rand, fill) {
  const r = Math.floor(rand() * (n - 1)), c = Math.floor(rand() * (n - 1)), s = r * n + c;
  const loop = [s, s + 1, s + n + 1, s + n];
  const used = new Set(loop);
  const beside = (i, d) => {
    const x = (i % n) + (d === 1 ? 1 : d === -1 ? -1 : 0), y = i + (Math.abs(d) === n ? d : 0);
    return x < 0 || x >= n || y < 0 || y >= n * n ? -1 : i + d;
  };
  const blocksMade = (x, y) => {
    let made = 0;
    const has = i => used.has(i) || i === x || i === y;
    for (let i = 0; i < n * (n - 1); i++) {
      if (i % n === n - 1) continue;
      const block = [i, i + 1, i + n, i + n + 1];
      if ((block.includes(x) || block.includes(y)) && block.every(has)) made++;
    }
    return made;
  };
  while (loop.length < fill * n * n) {
    const moves = [];
    let sum = 0;
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k], b = loop[(k + 1) % loop.length];
      for (const d of Math.abs(a - b) === 1 ? [n, -n] : [1, -1]) {
        const x = beside(a, d), y = beside(b, d);
        if (x >= 0 && y >= 0 && !used.has(x) && !used.has(y)) {
          sum += Math.pow(0.15, blocksMade(x, y));
          moves.push([k, x, y, sum]);
        }
      }
    }
    if (!moves.length) break;
    const pick = rand() * sum;
    const [k, x, y] = moves.find(m => m[3] >= pick);
    loop.splice(k + 1, 0, x, y);
    used.add(x).add(y);
  }
  return Array.from({ length: n * n }, (_, i) => (used.has(i) ? 0 : 1));
}

function make(spec, rand) {
  const { n } = spec;
  for (;;) {
    const walls = randomWalls(n, rand, 0.66 + rand() * 0.16);
    const count = walls.filter(Boolean).length;
    if (count < n - 1 || count > n * n * 0.36) continue;
    const loop = E.solveLoop(n, walls);
    if (!loop.solved || loop.hard < spec.hard[0] || loop.hard > spec.hard[1] || loop.longest > spec.longest) continue;

    const clues = walls.map((w, i) => (w ? -1 : E.around(n, i).filter(j => walls[j]).length));
    const p = { n, clues };
    if (!E.solveWalls(p, spec.tier).solved) continue;
    const removed = [];
    for (const i of shuffle(clues.map((_, i) => i).filter(i => clues[i] >= 0), rand)) {
      const keep = clues[i];
      clues[i] = -1;
      if (E.solveWalls(p, spec.tier).solved) removed.push([i, keep]);
      else clues[i] = keep;
    }
    for (const [i, v] of removed.slice(0, spec.spare)) clues[i] = v;
    if (spec.tier === 2 && E.solveWalls(p, 2).hard < 1) continue;
    return E.format(p);
  }
}

function dayText(day) {
  const [y, m, d] = FIRST_DAY.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d + day)).getUTCDay();
  return make(WEEK[weekday], rng(1000003 * (day + 1)));
}

/** Days are independent, so each worker takes every nth one. */
async function main() {
  const count = Math.min(os.cpus().length, 8);
  const list = new Array(DAYS);
  await Promise.all(Array.from({ length: count }, (_, from) => new Promise((resolve, reject) => {
    const w = new Worker(__filename, { workerData: { from, count } });
    w.on('message', ([day, text]) => { list[day] = text; });
    w.on('error', reject);
    w.on('exit', resolve);
  })));
  if (new Set(list).size !== DAYS || list.includes(undefined)) throw new Error('missing or repeated puzzle');
  const practice = make({ n: 5, tier: 1, spare: 4, hard: [0, 0], longest: 0 }, rng(5));
  const rows = list.map(t => `      '${t}',`).join('\n');
  fs.writeFileSync(path.join(__dirname, '../web/puzzles.js'),
`/* Generated by tools/generate.js. Do not edit by hand. */
(function (root) {
  const data = {
    first: '${FIRST_DAY}',
    practice: '${practice}',
    list: [
${rows}
    ],
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = data;
  else root.PUZZLES = data;
})(this);
`);
  console.log(`${DAYS} puzzles written`);
}

if (!isMainThread) {
  for (let day = workerData.from; day < DAYS; day += workerData.count) parentPort.postMessage([day, dayText(day)]);
} else if (require.main === module) {
  main();
}
module.exports = { make, randomWalls, rng, WEEK };
