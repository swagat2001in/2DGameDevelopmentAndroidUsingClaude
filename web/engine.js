/* Puzzle rules and the logic solver. No DOM here: the app, the generator and the tests all share it.
 *
 * Board 1 (walls): a number is never a wall, and counts the walls in the 8 squares around it.
 * Board 2 (loop):  one closed loop visits every square that is not a wall, moving up/down/left/right.
 *
 * Squares are numbered row by row. Edge 2*i joins square i to the one on its right, 2*i+1 to the one below.
 */
(function (root) {
  'use strict';

  function around(n, i) {
    const r = Math.floor(i / n), c = i % n, out = [];
    for (let y = r - 1; y <= r + 1; y++) for (let x = c - 1; x <= c + 1; x++) {
      if ((y !== r || x !== c) && y >= 0 && x >= 0 && y < n && x < n) out.push(y * n + x);
    }
    return out;
  }

  /** The edge joining two squares, or -1 when they are not side by side. */
  function edgeBetween(n, a, b) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    if (hi - lo === 1 && hi % n !== 0) return 2 * lo;
    if (hi - lo === n) return 2 * lo + 1;
    return -1;
  }

  function edgeEnds(n, e) {
    const a = e >> 1;
    return [a, e & 1 ? a + n : a + 1];
  }

  /** Edges that exist around square i, given the walls. */
  function edgesAt(n, walls, i) {
    if (walls[i]) return [];
    const r = Math.floor(i / n), c = i % n, out = [];
    if (r > 0 && !walls[i - n]) out.push(2 * (i - n) + 1);
    if (c > 0 && !walls[i - 1]) out.push(2 * (i - 1));
    if (c < n - 1 && !walls[i + 1]) out.push(2 * i);
    if (r < n - 1 && !walls[i + n]) out.push(2 * i + 1);
    return out;
  }

  // ---- Board 1 -----------------------------------------------------------
  // clues: array of -1 (blank) or a count. known: array of 0 unknown, 1 wall, -1 open.

  function clueState(p, known, i) {
    let need = p.clues[i];
    const open = [];
    for (const j of around(p.n, i)) {
      if (known[j] === 1) need--;
      else if (known[j] === 0 && p.clues[j] < 0) open.push(j);
    }
    return { i, need, open };
  }

  /** Next forced squares: {cells:[[square, value]], from:[clue squares], tier}, or null if none, or {bad:true}. */
  function wallStep(p, known, maxTier) {
    const states = [];
    for (let i = 0; i < p.clues.length; i++) {
      if (p.clues[i] < 0) continue;
      const s = clueState(p, known, i);
      if (s.need < 0 || s.need > s.open.length) return { bad: true, from: [i] };
      if (s.open.length) states.push(s);
    }
    for (const s of states) {
      if (s.need === 0) return { cells: s.open.map(j => [j, -1]), from: [s.i], tier: 1 };
      if (s.need === s.open.length) return { cells: s.open.map(j => [j, 1]), from: [s.i], tier: 1 };
    }
    if (maxTier < 2) return null;
    for (const a of states) for (const b of states) {
      if (a === b) continue;
      const onlyA = a.open.filter(j => !b.open.includes(j));
      if (onlyA.length === a.open.length || a.need - b.need !== onlyA.length) continue;
      const onlyB = b.open.filter(j => !a.open.includes(j));
      if (!onlyA.length && !onlyB.length) continue;
      return { cells: onlyA.map(j => [j, 1]).concat(onlyB.map(j => [j, -1])), from: [a.i, b.i], tier: 2 };
    }
    return null;
  }

  function solveWalls(p, maxTier) {
    const known = p.clues.map(c => (c >= 0 ? -1 : 0));
    let hard = 0;
    for (;;) {
      const s = wallStep(p, known, maxTier);
      if (s && s.bad) return { solved: false, bad: true };
      if (!s) return { solved: known.every(k => k !== 0), walls: known.map(k => (k === 1 ? 1 : 0)), hard };
      if (s.tier === 2) hard++;
      for (const [j, v] of s.cells) known[j] = v;
    }
  }

  /** What the player's wall marks say about one clue: 'ok', 'over' or 'open'. */
  function clueStatus(p, marks, i) {
    let count = 0;
    for (const j of around(p.n, i)) if (marks[j] === 1) count++;
    return count === p.clues[i] ? 'ok' : count > p.clues[i] ? 'over' : 'open';
  }

  function wallsDone(p, marks) {
    return p.clues.every((c, i) => c < 0 || clueStatus(p, marks, i) === 'ok');
  }

  // ---- Board 2 -----------------------------------------------------------
  // edges: array of 0 unknown, 1 drawn, -1 ruled out.

  function newEdges(n, walls) {
    const e = new Array(2 * n * n).fill(-1);
    for (let i = 0; i < n * n; i++) for (const k of edgesAt(n, walls, i)) e[k] = 0;
    return e;
  }

  /** Groups of squares joined by drawn edges. */
  function chains(n, edges) {
    const parent = Array.from({ length: n * n }, (_, i) => i);
    const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const size = new Array(n * n).fill(1), lines = new Array(n * n).fill(0);
    for (let k = 0; k < edges.length; k++) {
      if (edges[k] !== 1) continue;
      const [a, b] = edgeEnds(n, k).map(find);
      lines[a]++;
      if (a !== b) { parent[b] = a; size[a] += size[b]; lines[a] += lines[b]; }
    }
    return { find, size, lines };
  }

  /** One round of the basic rules. Returns [[edge, value]], [] when stuck, or null on a contradiction. */
  function loopRules(n, walls, total, edges) {
    const forced = [];
    for (let i = 0; i < n * n; i++) {
      if (walls[i]) continue;
      let on = 0;
      const free = [];
      for (const k of edgesAt(n, walls, i)) {
        if (edges[k] === 1) on++;
        else if (edges[k] === 0) free.push(k);
      }
      if (on > 2 || on + free.length < 2) return null;
      if (on === 2) for (const k of free) forced.push([k, -1]);
      else if (on + free.length === 2) for (const k of free) forced.push([k, 1]);
    }
    if (forced.length) return forced;
    const ch = chains(n, edges);
    for (let i = 0; i < n * n; i++) {
      if (!walls[i] && ch.find(i) === i && ch.lines[i] >= ch.size[i] && ch.size[i] < total) return null;
    }
    const out = [];
    for (let k = 0; k < edges.length; k++) {
      if (edges[k] !== 0) continue;
      const [a, b] = edgeEnds(n, k).map(ch.find);
      if (a === b && ch.size[a] < total) out.push([k, -1]);
    }
    return out;
  }

  /** Applies the basic rules until stuck. Returns the number of rounds, or -1 on a contradiction. */
  function settle(n, walls, total, edges) {
    for (let rounds = 0; ; rounds++) {
      const s = loopRules(n, walls, total, edges);
      if (!s) return -1;
      if (!s.length) return rounds;
      for (const [k, v] of s) edges[k] = v;
    }
  }

  /** The shortest "try it and it breaks" deduction, or null. */
  function lookAhead(n, walls, total, edges) {
    let best = null;
    for (let k = 0; k < edges.length; k++) {
      if (edges[k] !== 0) continue;
      for (const v of [1, -1]) {
        const trial = edges.slice();
        trial[k] = v;
        let rounds = 0, s;
        while ((s = loopRules(n, walls, total, trial)) && s.length) {
          for (const [j, w] of s) trial[j] = w;
          rounds++;
        }
        if (s === null && (!best || rounds < best.rounds)) best = { edge: k, value: -v, rounds };
      }
    }
    return best;
  }

  /** Solves by deduction only, so `solved` also proves there is exactly one loop. */
  function solveLoop(n, walls, start) {
    const total = walls.filter(w => !w).length;
    const edges = start ? start.slice() : newEdges(n, walls);
    let hard = 0, longest = 0;
    for (;;) {
      if (settle(n, walls, total, edges) < 0) return { solved: false, bad: true };
      if (!edges.includes(0)) return { solved: loopDone(n, walls, edges), edges, hard, longest };
      const s = lookAhead(n, walls, total, edges);
      if (!s) return { solved: false, edges, hard, longest };
      edges[s.edge] = s.value;
      hard++;
      longest = Math.max(longest, s.rounds);
    }
  }

  function degree(n, walls, edges, i) {
    return edgesAt(n, walls, i).filter(k => edges[k] === 1).length;
  }

  /** Number of closed loops when every open square has two lines, otherwise 0. */
  function closedLoops(n, walls, edges) {
    for (let i = 0; i < n * n; i++) if (!walls[i] && degree(n, walls, edges, i) !== 2) return 0;
    const ch = chains(n, edges);
    let count = 0;
    for (let i = 0; i < n * n; i++) if (!walls[i] && ch.find(i) === i) count++;
    return count;
  }

  function loopDone(n, walls, edges) { return closedLoops(n, walls, edges) === 1; }

  // ---- Hints -------------------------------------------------------------

  /** marks: 1 wall, -1 dot, 0 blank. */
  function wallHint(p, walls, marks) {
    const wrong = marks.findIndex((m, i) => p.clues[i] < 0 && ((m === 1 && !walls[i]) || (m === -1 && walls[i])));
    if (wrong >= 0) return { fix: wrong };
    const known = marks.map((m, i) => (p.clues[i] >= 0 ? -1 : m));
    return wallStep(p, known, 2);
  }

  function loopHint(n, walls, lines) {
    const answer = solveLoop(n, walls).edges;
    const wrong = lines.findIndex((v, k) => v === 1 && answer[k] !== 1);
    if (wrong >= 0) return { fix: wrong };
    const total = walls.filter(w => !w).length;
    const edges = newEdges(n, walls).map((v, k) => (lines[k] === 1 ? 1 : v));
    let simple = true;
    for (;;) {
      const s = loopRules(n, walls, total, edges);
      if (s && s.length) {
        const on = s.find(([, v]) => v === 1);
        if (on) return { edge: on[0], simple };
        for (const [k, v] of s) edges[k] = v;
        continue;
      }
      simple = false;
      const t = lookAhead(n, walls, total, edges);
      if (!t) return null;
      if (t.value === 1) return { edge: t.edge, simple };
      edges[t.edge] = t.value;
    }
  }

  // ---- Storage: one character per square, "." for blank. Walls are solved for, never stored.

  function parse(text) {
    const n = Math.sqrt(text.length);
    return { n, clues: Array.from(text, ch => (ch === '.' ? -1 : Number(ch))) };
  }
  function format(p) { return p.clues.map(c => (c < 0 ? '.' : String(c))).join(''); }

  const api = {
    around, edgeBetween, edgeEnds, edgesAt, wallStep, solveWalls, clueStatus, wallsDone,
    newEdges, chains, solveLoop, degree, closedLoops, loopDone, wallHint, loopHint, parse, format,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Engine = api;
})(this);
