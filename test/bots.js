/* Bots that play the real game through its screen, in a phone-sized browser.
 *   solver  taps the walls and drags the loop for every day
 *   hinter  makes some wrong moves on every day, then presses Hint until the puzzle is finished
 *   monkey  taps, drags, changes day and reloads at random
 * The solver uses the browser's real mouse. The other two send pointer events inside the page, which is far faster.
 * Usage: node test/bots.js [solver|hinter|monkey ...]     (needs the playwright package and Chromium)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const E = require('../web/engine.js');
const P = require('../web/puzzles.js');
const { rng } = require('../tools/generate.js');

const WEB = path.join(__dirname, '../web');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const file = path.join(WEB, new URL(req.url, 'http://x').pathname.replace(/^\/$/, '/index.html'));
  if (!file.startsWith(WEB) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] }).end(fs.readFileSync(file));
});

const dateOf = day => new Date(Date.parse(P.first) + day * 86400000).toISOString().slice(0, 10);

function answer(day) {
  const p = E.parse(P.list[day]), walls = E.solveWalls(p, 2).walls;
  const edges = E.solveLoop(p.n, walls).edges, route = [walls.indexOf(0)];
  let from = -1;
  do {
    const at = route[route.length - 1];
    const k = E.edgesAt(p.n, walls, at).find(e => edges[e] === 1 && e !== from);
    route.push(E.edgeEnds(p.n, k).find(i => i !== at));
    from = k;
  } while (route[route.length - 1] !== route[0]);
  return { p, walls, route };
}

async function newPlayer(browser, base, errors) {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  await context.addInitScript(() => localStorage.setItem('wl:seen', '1'));
  await context.addInitScript(installFinger);
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
  page.play = async day => { await page.goto(`${base}/?date=${dateOf(day)}`); return page.locator('#board').boundingBox(); };
  page.won = () => page.locator('#done').isVisible();
  return page;
}
function spot(box, n, i) {
  const u = box.width / (n * 100 + 8);
  return [box.x + ((i % n) * 100 + 54) * u, box.y + (Math.floor(i / n) * 100 + 54) * u];
}

async function solver(page, day) {
  const { p, walls, route } = answer(day);
  const box = await page.play(day);
  for (let i = 0; i < walls.length; i++) if (walls[i]) await page.mouse.click(...spot(box, p.n, i));
  if (await page.locator('#s2.on').count() !== 1) throw new Error('board 2 did not open');
  const box2 = await page.locator('#board').boundingBox();
  await page.mouse.move(...spot(box2, p.n, route[0]));
  await page.mouse.down();
  for (const i of route.slice(1)) await page.mouse.move(...spot(box2, p.n, i));
  await page.mouse.up();
  if (!await page.won()) throw new Error('the right loop was not accepted');
  await page.reload();
  if (!await page.won()) throw new Error('the finished puzzle was not saved');
}

/** Runs in the page: `finger` drags through points given as fractions of the board's width. */
function installFinger() {
  window.finger = points => {
    const board = document.getElementById('board'), box = board.getBoundingClientRect();
    const send = (type, [x, y]) => board.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, isPrimary: true, bubbles: true, cancelable: true,
      clientX: box.left + x * box.width, clientY: box.top + y * box.width,
    }));
    send('pointerdown', points[0]);
    for (const q of points.slice(1)) send('pointermove', q);
    send('pointerup', points[points.length - 1]);
  };
}

async function hinter(page, day) {
  const rand = rng(day + 1);
  const some = (count, points) => Array.from({ length: count }, () => Array.from({ length: points }, () => [rand(), rand()]));
  await page.play(day);
  const result = await page.evaluate(({ taps, drags }) => {
    const $ = id => document.getElementById(id);
    let presses = 0, muddled = false;
    taps.forEach(finger);
    while ($('done').hidden && presses < 250) {
      if (!muddled && $('s2').className === 'on') { muddled = true; drags.forEach(finger); continue; }
      $('hint').click();
      presses++;
    }
    return { won: !$('done').hidden, presses };
  }, { taps: some(6, 1), drags: some(6, 2) });
  if (!result.won || !await page.won()) throw new Error('hints never finished the puzzle');
  return result.presses;
}

async function monkey(page, run) {
  const rand = rng(9000 + run), day = Math.floor(rand() * P.list.length);
  const buttons = ['undo', 'clear', 'prev', 'next', 'onward', 'help', 'practice', 'close'];
  await page.play(day);
  for (let round = 0; round < 10; round++) {
    const moves = Array.from({ length: 100 }, () => {
      const roll = rand(), point = () => [rand() * 1.1 - 0.05, rand() * 1.1 - 0.05];
      if (roll < 0.45) return [point()];
      if (roll < 0.75) return [point(), point(), point(), point()];
      return roll < 0.95 ? 'hint' : buttons[Math.floor(rand() * buttons.length)];
    });
    const drawn = await page.evaluate(list => {
      for (const m of list) {
        if (typeof m !== 'string') { finger(m); continue; }
        const b = document.getElementById(m);
        if (b.offsetParent && !b.disabled) b.click();
      }
      return document.querySelectorAll('#board rect').length;
    }, moves);
    if (![25, 36, 49, 64].includes(drawn)) throw new Error(`the board shows ${drawn} squares`);
    if (round % 3 === 2) await page.reload();
  }
}

const BOTS = { solver: [solver, P.list.length], hinter: [hinter, P.list.length], monkey: [monkey, 60] };

(async () => {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  let failed = 0;
  for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BOTS)) {
    const [bot, runs] = BOTS[name], problems = [];
    let next = 0, presses = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      const errors = [], page = await newPlayer(browser, base, errors);
      while (next < runs) {
        const run = next++;
        try { presses += (await bot(page, run)) || 0; } catch (e) { errors.push(e.message.split('\n')[0]); }
        for (const e of errors.splice(0)) problems.push(`${name} ${run}: ${e}`);
      }
      await page.context().close();
    }));
    problems.slice(0, 20).forEach(x => console.log(x));
    console.log(`${name}: ${runs} games, ${problems.length} problems${presses ? `, ${(presses / runs).toFixed(1)} hints a game` : ''}`);
    failed += problems.length;
  }
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
})();
