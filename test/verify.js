/* Proves every puzzle has exactly one answer, by counting answers with methods that share nothing with the
 * app's solver: plain backtracking for the walls, a row-by-row profile count for the loop.
 * Usage: node test/verify.js
 */
'use strict';
const E = require('../web/engine.js');
const P = require('../web/puzzles.js');

function wallAnswers(n, clues, limit) {
  const walls = new Array(n * n).fill(0), found = [];
  const near = clues.map((_, i) => {
    const out = [];
    for (let j = 0; j < n * n; j++) {
      if (j !== i && Math.abs((j % n) - (i % n)) < 2 && Math.abs(Math.floor(j / n) - Math.floor(i / n)) < 2) out.push(j);
    }
    return out;
  });
  const fits = upTo => {
    for (let i = 0; i < n * n; i++) {
      if (clues[i] < 0) continue;
      let have = 0, left = 0;
      for (const j of near[i]) { if (j <= upTo) have += walls[j]; else if (clues[j] < 0) left++; }
      if (have > clues[i] || have + left < clues[i]) return false;
    }
    return true;
  };
  (function go(i) {
    if (found.length >= limit) return;
    if (i === n * n) { found.push(walls.slice()); return; }
    for (const w of clues[i] < 0 ? [0, 1] : [0]) {
      walls[i] = w;
      if (fits(i)) go(i + 1);
    }
    walls[i] = 0;
  })(0);
  return found;
}

/** Counts single loops through every open square. The profile is a bracket string: 0 none, 1 opens, 2 closes. */
function loopCount(n, walls) {
  let last = -1;
  walls.forEach((w, i) => { if (!w) last = i; });
  let states = new Map([['0'.repeat(n + 1), 1]]), total = 0;
  for (let i = 0; i < n * n; i++) {
    const c = i % n, next = new Map();
    const add = (a, v) => { const k = a.join(''); next.set(k, (next.get(k) || 0) + v); };
    for (let [key, ways] of states) {
      if (c === 0) key = '0' + key.slice(0, n);
      const a = key.split(''), left = a[c], up = a[c + 1];
      const right = c < n - 1 && !walls[i + 1], down = i + n < n * n && !walls[i + n];
      const put = (l, u) => { const b = a.slice(); b[c] = l; b[c + 1] = u; return b; };
      if (walls[i]) { if (left === '0' && up === '0') add(put('0', '0'), ways); continue; }
      if (left === '0' && up === '0') { if (right && down) add(put('1', '2'), ways); continue; }
      if (left === '0' || up === '0') {
        const v = left === '0' ? up : left;
        if (down) add(put(v, '0'), ways);
        if (right) add(put('0', v), ways);
        continue;
      }
      const b = put('0', '0');
      if (left === '1' && up === '2') { if (i === last && b.every(x => x === '0')) total += ways; continue; }
      if (left === up) {
        const step = left === '1' ? 1 : -1;
        let j = left === '1' ? c + 1 : c, depth = 1;
        while (depth) { j += step; if (a[j] === left) depth++; else if (a[j] !== '0') depth--; }
        b[j] = left;
      }
      add(b, ways);
    }
    states = next;
  }
  return total;
}

if (require.main === module) {
  // The counters themselves, on grids with known answers.
  const known = [[4, 6], [6, 1072]];
  for (const [n, want] of known) {
    const got = loopCount(n, new Array(n * n).fill(0));
    if (got !== want) throw new Error(`loop counter is wrong: ${n}x${n} gave ${got}, expected ${want}`);
  }
  if (wallAnswers(2, [1, -1, -1, -1], 9).length !== 3) throw new Error('wall counter is wrong');

  let bad = 0;
  [P.practice, ...P.list].forEach((text, i) => {
    const p = E.parse(text), answers = wallAnswers(p.n, p.clues, 2);
    const mine = E.solveWalls(p, 2);
    const loops = answers.length === 1 ? loopCount(p.n, answers[0]) : 0;
    const ok = answers.length === 1 && loops === 1 && mine.solved && mine.walls.join() === answers[0].join()
      && E.solveLoop(p.n, answers[0]).solved;
    if (!ok) { bad++; console.log(`puzzle ${i - 1}: ${answers.length} wall answers, ${loops} loops`); }
  });
  console.log(`${P.list.length + 1} puzzles checked, ${bad} bad`);
  process.exitCode = bad ? 1 : 0;
}
module.exports = { wallAnswers, loopCount };
