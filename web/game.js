/* Screens, touch input and saved progress. The rules live in engine.js. */
(function () {
  'use strict';
  const E = window.Engine, P = window.PUZZLES;
  const $ = id => document.getElementById(id);
  const PRACTICE = 'practice';

  // ---- Days: whole numbers counted from the first puzzle, in the player's own time zone ----
  const DAY = 86400000;
  const [fy, fm, fd] = P.first.split('-').map(Number);
  const FIRST = Date.UTC(fy, fm - 1, fd);
  function today() {
    const fixed = /[?&]date=(\d+)-(\d+)-(\d+)/.exec(location.search); // lets the test bots pick a day
    const d = new Date();
    const utc = fixed ? Date.UTC(+fixed[1], fixed[2] - 1, +fixed[3]) : Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
    return Math.max(0, Math.round((utc - FIRST) / DAY));
  }
  function dayName(day) {
    return new Date(FIRST + day * DAY).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  // ---- Saved progress. Storage can be missing or full, and the game must still work ----
  function load(key) {
    try { return JSON.parse(localStorage.getItem('wl:' + key)); } catch (e) { return null; }
  }
  function store(key, value) {
    try { localStorage.setItem('wl:' + key, JSON.stringify(value)); } catch (e) { /* play on without saving */ }
  }

  let day, p, n, walls, s, now = today();
  let undo = [], lit = [], note = '';

  function open(which) {
    day = which;
    const text = day === PRACTICE ? P.practice : P.list[day % P.list.length];
    p = E.parse(text);
    n = p.n;
    walls = E.solveWalls(p, 2).walls;
    const saved = day === PRACTICE ? null : load(text);
    s = saved || { marks: new Array(n * n).fill(0), lines: new Array(2 * n * n).fill(0), phase: 1, ms: [0, 0], hints: 0 };
    undo = [];
    lit = [];
    note = '';
    draw();
  }
  function save() {
    if (day !== PRACTICE) store(P.list[day % P.list.length], s);
  }

  setInterval(() => {
    if (document.hidden || s.phase > 2 || $('how').open) return;
    s.ms[s.phase - 1] += 1000;
    if (s.ms[s.phase - 1] % 10000 === 0) save();
  }, 1000);

  /** Days in a row finished on the day itself, ending today or yesterday. */
  function streak() {
    const won = load('won') || [];
    let at = won.includes(now) ? now : now - 1, count = 0;
    while (won.includes(at)) { at--; count++; }
    return count;
  }

  // ---- Drawing ----
  const RULES = [
    'Each number counts the walls around it, diagonals included. Tap for a wall, tap again for a dot.',
    'Your walls are now the only clues. Drag one closed loop through every other square.',
  ];
  function clock(ms) {
    const t = Math.round(ms / 1000);
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  function draw() {
    $('day').textContent = day === PRACTICE ? 'Practice' : day === now ? 'Today' : dayName(day);
    $('prev').disabled = day === 0;
    $('next').disabled = day === now;
    $('s1').className = s.phase === 1 ? 'on' : '';
    $('s2').className = s.phase > 1 ? 'on' : '';
    $('rule').textContent = s.phase > 2 ? '' : RULES[s.phase - 1];
    $('undo').disabled = !undo.length;
    $('clear').disabled = $('hint').disabled = s.phase > 2;
    $('tools').hidden = s.phase > 2;
    $('done').hidden = s.phase < 3;
    $('msg').hidden = s.phase > 2;
    $('msg').textContent = note;
    if (s.phase > 2) drawDone();
    drawBoard();
  }

  function drawDone() {
    const run = streak();
    $('doneTitle').textContent = 'Loop closed';
    $('doneText').textContent = `Walls ${clock(s.ms[0])}, loop ${clock(s.ms[1])}, ` +
      (s.hints ? `${s.hints} ${s.hints === 1 ? 'hint' : 'hints'}.` : 'no hints.') +
      (day === now ? ` ${run} ${run === 1 ? 'day' : 'days'} in a row. A new puzzle arrives at midnight.` : '');
    $('onward').textContent = day === now ? 'Play an earlier day' : 'Go to today';
    $('onward').hidden = day === now && now === 0;
  }

  function drawBoard() {
    const out = [], mid = i => [(i % n) * 100 + 54, Math.floor(i / n) * 100 + 54];
    for (let i = 0; i < n * n; i++) {
      const [x, y] = mid(i);
      const wall = s.phase === 1 ? s.marks[i] === 1 : walls[i];
      const cls = lit.includes(i) ? 'lit' : wall ? 'wall' : 'tile';
      out.push(`<rect data-i="${i}" class="${cls}" x="${x - 47}" y="${y - 47}" width="94" height="94" rx="8"/>`);
      if (wall) out.push(`<path class="brick" d="M${x - 40} ${y - 14}h80M${x - 40} ${y + 14}h80M${x} ${y - 40}v26M${x - 20} ${y - 14}v28M${x + 20} ${y - 14}v28M${x} ${y + 14}v26"/>`);
      else if (s.phase === 1 && p.clues[i] >= 0) out.push(`<text class="num ${E.clueStatus(p, s.marks, i)}" x="${x}" y="${y}">${p.clues[i]}</text>`);
      else if (s.phase === 1 && s.marks[i] === -1) out.push(`<circle class="dot" cx="${x}" cy="${y}" r="9"/>`);
      else if (s.phase > 1) out.push(`<circle class="node" cx="${x}" cy="${y}" r="8"/>`);
    }
    if (s.phase > 1) s.lines.forEach((v, k) => {
      if (v !== 1) return;
      const [a, b] = E.edgeEnds(n, k).map(mid);
      out.push(`<line class="line" x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}"/>`);
    });
    const svg = $('board');
    svg.setAttribute('viewBox', `0 0 ${n * 100 + 8} ${n * 100 + 8}`);
    svg.setAttribute('class', s.phase > 2 ? 'won' : '');
    svg.innerHTML = out.join('');
  }

  // ---- Moves ----
  function remember() {
    undo.push(JSON.stringify([s.marks, s.lines]));
    if (undo.length > 200) undo.shift();
  }

  function after() {
    if (s.phase === 1 && E.wallsDone(p, s.marks)) {
      s.phase = 2;
      undo = [];
      lit = [];
      note = 'Walls found. They now shape board 2.';
    } else if (s.phase === 2) {
      const loops = E.closedLoops(n, walls, s.lines);
      if (loops > 1) note = `That makes ${loops} separate loops. Join them into one.`;
      if (loops === 1) {
        s.phase = 3;
        undo = [];
        lit = [];
        if (day === now) {
          const won = load('won') || [];
          if (!won.includes(day)) store('won', won.concat(day));
        }
      }
    }
    save();
    draw();
  }

  function tap(i) {
    if (p.clues[i] >= 0) return;
    remember();
    s.marks[i] = s.marks[i] === 0 ? 1 : s.marks[i] === 1 ? -1 : 0;
    after();
  }

  let stroke = null; // {at, x, y, path, mode, moved}

  function squareAt(x, y) {
    const box = $('board').getBoundingClientRect(), size = (n * 100 + 8) / box.width;
    const c = Math.floor(((x - box.left) * size - 4) / 100), r = Math.floor(((y - box.top) * size - 4) / 100);
    return c < 0 || r < 0 || c >= n || r >= n ? -1 : r * n + c;
  }

  /** Moves the pen to a neighbouring square, drawing or rubbing out the line between. */
  function pen(to) {
    const from = stroke.at, k = E.edgeBetween(n, from, to);
    if (k < 0 || walls[to]) return false;
    const drawn = s.lines[k] === 1;
    const back = stroke.path[stroke.path.length - 1] === k;
    if (!stroke.mode) stroke.mode = drawn ? 'erase' : 'draw';
    if (stroke.mode === 'erase') s.lines[k] = 0;
    else if (back) { s.lines[k] = 0; stroke.path.pop(); }
    else if (!drawn) {
      if (E.degree(n, walls, s.lines, from) > 1 || E.degree(n, walls, s.lines, to) > 1) {
        note = 'A square can only have two lines. Rub one out first.';
        return false;
      }
      s.lines[k] = 1;
      stroke.path.push(k);
    }
    stroke.at = to;
    stroke.moved = true;
    return true;
  }

  function goTo(i) {
    if (i < 0 || i === stroke.at) return;
    if (pen(i)) return;
    // A fast finger can cut a corner: go round it through whichever side square is open.
    const from = stroke.at, dc = (i % n) - (from % n), dr = Math.floor(i / n) - Math.floor(from / n);
    if (Math.abs(dc) === 1 && Math.abs(dr) === 1) {
      const via = [from + dc, from + dr * n].find(j => !walls[j]);
      if (via !== undefined && pen(via)) pen(i);
    }
  }

  const board = $('board');
  board.addEventListener('pointerdown', e => {
    if (!e.isPrimary || s.phase > 2) return;
    e.preventDefault();
    const i = squareAt(e.clientX, e.clientY);
    if (i < 0) return;
    lit = [];
    note = '';
    if (s.phase === 1) { tap(i); return; }
    if (walls[i]) return;
    remember();
    stroke = { at: i, x: e.clientX, y: e.clientY, path: [], mode: '', moved: false };
    try { board.setPointerCapture(e.pointerId); } catch (err) { /* the pointer has already gone */ }
  });
  board.addEventListener('pointermove', e => {
    if (!stroke || !e.isPrimary) return;
    const cell = board.getBoundingClientRect().width / n;
    const steps = Math.ceil(Math.hypot(e.clientX - stroke.x, e.clientY - stroke.y) / (cell / 4));
    const { x, y } = stroke, was = stroke.at;
    for (let k = 1; k <= steps; k++) goTo(squareAt(x + (e.clientX - x) * k / steps, y + (e.clientY - y) * k / steps));
    stroke.x = e.clientX;
    stroke.y = e.clientY;
    if (stroke.at !== was) drawBoard();
  });
  function lift(e) {
    if (!stroke || !e.isPrimary) return;
    if (!stroke.moved) undo.pop();
    stroke = null;
    after();
  }
  board.addEventListener('pointerup', lift);
  board.addEventListener('pointercancel', lift);

  // ---- Buttons ----
  $('undo').onclick = () => {
    if (!undo.length) return;
    [s.marks, s.lines] = JSON.parse(undo.pop());
    lit = [];
    note = '';
    save();
    draw();
  };
  $('clear').onclick = () => {
    remember();
    (s.phase === 1 ? s.marks : s.lines).fill(0);
    lit = [];
    note = '';
    save();
    draw();
  };
  $('hint').onclick = () => {
    if (s.phase > 2) return;
    s.hints++;
    remember();
    if (s.phase === 1) {
      const h = E.wallHint(p, walls, s.marks);
      if (h.fix !== undefined) {
        s.marks[h.fix] = 0;
        lit = [h.fix];
        note = 'That mark was wrong, so it is gone.';
      } else {
        for (const [i, v] of h.cells) s.marks[i] = v;
        lit = h.from;
        note = h.tier === 1 ? 'The lit number settles every blank square around it.' : 'Compare the two lit numbers. Together they settle the squares they do not share.';
      }
    } else {
      const h = E.loopHint(n, walls, s.lines);
      const k = h.fix !== undefined ? h.fix : h.edge;
      s.lines[k] = h.fix !== undefined ? 0 : 1;
      lit = E.edgeEnds(n, k);
      note = h.fix !== undefined ? 'That line was wrong, so it is gone.'
        : h.simple ? 'The loop has no other way through here.' : 'Leave this line out and the loop breaks a few squares later.';
    }
    after();
  };
  $('prev').onclick = () => { if (day === PRACTICE) open(now); else if (day > 0) open(day - 1); };
  $('next').onclick = () => { if (day === PRACTICE) open(now); else if (day < now) open(day + 1); };
  $('onward').onclick = () => open(day === now ? now - 1 : now);
  $('help').onclick = () => $('how').showModal();
  $('close').onclick = () => $('how').close();
  $('practice').onclick = () => { $('how').close(); open(PRACTICE); };

  // The app can stay open past midnight: move on only from a day that was "today" and is finished or untouched.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { save(); return; }
    const was = now;
    now = today();
    if (now === was) return;
    if (day === was && (s.phase > 2 || !undo.length)) open(now);
    else draw();
  });

  open(now);
  if (!load('seen')) {
    store('seen', 1);
    $('how').showModal();
  }
})();
