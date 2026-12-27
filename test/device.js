/* Plays today's puzzle inside the installed app on a connected Android device or emulator.
 * Usage: node test/device.js [screenshot folder]      (needs adb and the playwright package)
 */
'use strict';
const path = require('path');
const { _android } = require('playwright');
const E = require('../web/engine.js');

const PKG = 'com.wallloop.daily';
const out = process.argv[2] || '.';

(async () => {
  const [device] = await _android.devices();
  if (!device) throw new Error('no device');
  const start = async () => {
    await device.shell(`am force-stop ${PKG}`);
    await device.shell(`am start -W -n ${PKG}/.MainActivity`);
    const page = await (await device.webView({ pkg: PKG })).page();
    await page.waitForSelector('#board rect');
    return page;
  };
  const shot = name => device.screenshot({ path: path.join(out, name) });

  await device.shell(`pm clear ${PKG}`);
  let page = await start();
  await page.waitForSelector('#how[open]');
  await shot('1-help.png');
  await page.click('#close');

  // Touch events, not mouse events, because touch is what the page could mistake for scrolling.
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, point) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: point ? [{ x: point[0], y: point[1] }] : [] });
  const clues = await page.$$eval('#board rect', rects => {
    const text = [...document.querySelectorAll('#board text')];
    return rects.map(r => {
      const x = +r.getAttribute('x') + 47, y = +r.getAttribute('y') + 47;
      const t = text.find(e => +e.getAttribute('x') === x && +e.getAttribute('y') === y);
      return t ? Number(t.textContent) : -1;
    });
  });
  const n = Math.sqrt(clues.length), walls = E.solveWalls({ n, clues }, 2).walls;
  const middle = async i => {
    const b = await page.locator(`#board rect[data-i="${i}"]`).boundingBox();
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  for (let i = 0; i < walls.length; i++) {
    if (!walls[i]) continue;
    await touch('touchStart', await middle(i));
    await touch('touchEnd');
  }
  await page.waitForSelector('#s2.on');
  await shot('2-loop.png');

  const edges = E.solveLoop(n, walls).edges;
  let here = walls.indexOf(0), came = -1;
  const home = here;
  await touch('touchStart', await middle(here));
  do {
    came = E.edgesAt(n, walls, here).find(k => edges[k] === 1 && k !== came);
    here = E.edgeEnds(n, came).find(i => i !== here);
    await touch('touchMove', await middle(here));
  } while (here !== home);
  await touch('touchEnd');
  await page.waitForSelector('#done:not([hidden])');
  await shot('3-done.png');

  page = await start();
  await page.waitForSelector('#done:not([hidden])');
  console.log(`Solved today's ${n}x${n} puzzle in the app, and it was still solved after a restart.`);
  await device.close();
})().catch(e => { console.error(e); process.exit(1); });
