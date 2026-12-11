// Lantern Ferry v1.0.0 — capture the README / scorecard evidence set
// into docs/screenshots/: menu, active play at three sizes, C2 current,
// C3 oil, complete, game-over, and a pole motion sequence.
// Run: node tests/screenshots.js
import path from 'node:path';
import { launchGame, makeChecker, GAME_DIR } from './browser-harness.js';

const OUT = path.join(GAME_DIR, 'docs', 'screenshots');
const { check, summary } = makeChecker('screenshots');
const taken = [];
async function snap(game, name) {
  const ok = await game.shot(path.join(OUT, name));
  check(`captured ${name}`, ok);
  if (ok) taken.push(name);
}

{
  const game = await launchGame({ width: 1280, height: 720 });
  const { page } = game;
  try {
    await game.goto();
    await page.waitForTimeout(1800);
    await snap(game, 'menu-1280x720.png');
    await page.click('#btn-play');
    await page.waitForTimeout(700);
    await page.evaluate(() => window.__lanternferry.move('E'));
    await page.waitForTimeout(250);
    await snap(game, 'motion-a-pole-1280x720.png');
    await page.waitForTimeout(500);
    await snap(game, 'gameplay-1280x720.png');
    await page.evaluate(() => {
      const h = window.__lanternferry;
      ['N', 'E', 'E', 'S', 'S', 'E', 'E'].forEach((a) => h.move(a));
    });
    await page.waitForTimeout(1600);
    await snap(game, 'complete-1280x720.png');
    await page.click('#btn-next');
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const h = window.__lanternferry;
      ['E', 'E'].forEach((a) => h.move(a));
    });
    await page.waitForTimeout(900);
    // Motion sequence b: the drift beat itself — chevron pulse, wake
    // trail and ripple mid-carry (M3 evidence).
    await page.evaluate(() => window.__lanternferry.move('E'));
    await page.waitForTimeout(420);
    await snap(game, 'motion-b-drift-1280x720.png');
    await page.waitForTimeout(900);
    await snap(game, 'crossing2-current-1280x720.png');
    await game.goto('?crossing=3&unlock=1');
    await page.evaluate(() => {
      const h = window.__lanternferry;
      ['N', 'E', 'N', 'E', 'E'].forEach((a) => h.move(a));
    });
    await page.waitForTimeout(1600);
    await snap(game, 'crossing3-oil-1280x720.png');
    await game.goto('?crossing=7&unlock=1');
    await page.evaluate(() => {
      const h = window.__lanternferry;
      ['S', 'S', 'N', 'N', 'N', 'N', 'E', 'N', 'E', 'E', 'E'].forEach((a) => h.move(a));
    });
    await page.waitForTimeout(2000);
    await snap(game, 'crossing7-cargo-1280x720.png');
    await game.goto('?crossing=11&unlock=1');
    await page.evaluate(() => {
      const h = window.__lanternferry;
      ['E', 'E', 'S', 'S', 'N', 'N'].forEach((a) => h.move(a)); // heavy lamp oil aboard
    });
    await page.waitForTimeout(1800);
    await snap(game, 'crossing11-heavy-1280x720.png');
    await game.goto('?crossing=12&unlock=1');
    await page.evaluate(() => {
      const h = window.__lanternferry;
      ['S', 'N', 'N', 'N', 'E', 'E', 'N', 'N', 'E', 'E'].forEach((a) => h.move(a));
    });
    await page.waitForTimeout(2000);
    await snap(game, 'crossing12-whole-river-1280x720.png');
    await game.goto('?crossing=3&unlock=1');
    await page.evaluate(() => {
      const h = window.__lanternferry;
      for (let i = 0; i < 14; i++) h.move('wait');
    });
    await page.waitForTimeout(1400);
    await snap(game, 'gameover-1280x720.png');
    check('zero console/page errors (1280x720)', game.errors.length === 0, game.errors.join(' | '));
  } finally { await game.close(); }
}
for (const [w, h, label] of [[2560, 1080, '2560x1080'], [1080, 2340, '1080x2340']]) {
  const game = await launchGame({ width: w, height: h });
  try {
    await game.goto('?crossing=1&unlock=1');
    await game.page.evaluate(() => window.__lanternferry.move('E'));
    await game.page.waitForTimeout(900);
    await snap(game, `gameplay-${label}.png`);
    check(`zero console/page errors (${label})`, game.errors.length === 0, game.errors.join(' | '));
  } finally { await game.close(); }
}
console.log('screenshots: ' + taken.join(', '));
process.exit(summary() > 0 ? 1 : 0);
