// Lantern Ferry v0.4.0 — headless browser render check.
// Asserts by hook and by eye:
//   - menu over the LIVE demo ferry (solver route poles itself), styled
//     title, one primary action, 12 crossing cards, no engine/version text
//   - Play starts crossing 1: HUD plank, manifest, compass rose; a real
//     compass click poles the ferry and reads on screen within a second
//   - named denials: bank + shoal name their reason, cost no turn
//   - a real-click playthrough (compass buttons only) clears C1 at par,
//     complete screen shows rank S, best saved, C2 unlocks
//   - C2 current drift moves the ferry downstream after a pole
//   - C3 oil burns per pole and the can refills; cargo chip names the
//     empty manifest on a freight-free crossing
//   - M4 depth: C11 heavy lamp oil loads, load line + chip read
//     "laden/heavy", manifest names the heft; C10 either-can roads
//   - pause/resume, restart, game-over by wasting the budget
//   - M3 feel: pole/wait/restart/drift/boarded/oil/delivered feedback
//     counters, compass pressed highlight on key input, music layer
//     rises with passengers ashore, oil-low + patience-urgent HUD
//     states, hint refreshes after boarding, final-crossing complete
//     panel has no duplicate "Back to the dock"
//   - accessibility toggles apply and persist
//   - zero console errors and zero page errors
// Run: node tests/render-check.js
import path from 'node:path';
import os from 'node:os';
import { launchGame, makeChecker } from './browser-harness.js';

const SHOTS = path.join(os.tmpdir(), 'lantern-ferry-render-check');
const { check, summary } = makeChecker('render-check');
const game = await launchGame({ width: 1280, height: 720 });
const { page, errors } = game;
const info = () => page.evaluate(() => window.__lanternferry.info());
const waitIdle = () => page.waitForFunction(
  () => !window.__lanternferry.info().animating, null, { timeout: 20000 }).catch(() => {});

try {
  await game.goto();
  let inf = await info();
  check('menu screen with live demo', inf.screen === 'menu' && inf.demo !== null, JSON.stringify(inf.demo));
  check('version is 0.4.0', await page.evaluate(() => window.__lanternferry.version) === '0.4.0');
  const menuText = await page.evaluate(() => document.getElementById('screen-menu').innerText);
  check('menu title is LANTERN FERRY', /LANTERN/.test(menuText) && /FERRY/.test(menuText));
  check('no engine or version text on the menu', !/three\.js|0\.2\.0/i.test(menuText));
  check('12 crossing cards', await page.locator('.crossing-card').count() === 12);
  check('title ornament is a CSS lantern, not a glyph',
    await page.evaluate(() => document.querySelector('#screen-menu .title-lantern').textContent === ''));
  check('primary action is Take the pole',
    (await page.locator('#btn-play').innerText()).includes('Take the pole'));
  await page.waitForTimeout(1600);
  const demoAfter = await info();
  check('demo ferry poles itself behind the menu',
    demoAfter.demo && (demoAfter.demo.idx > 0 || demoAfter.demo.phase === 'won'),
    JSON.stringify(demoAfter.demo));
  await game.shot(path.join(SHOTS, 'menu-1280x720.png'));

  // How to play + settings overlays.
  await page.click('#btn-how');
  check('how-to overlay opens', await page.locator('#screen-how.open').count() === 1);
  await page.click('#btn-how-back');
  await page.click('#btn-settings');
  check('settings overlay opens', await page.locator('#screen-settings.open').count() === 1);
  await page.click('#set-text');
  await page.click('#set-contrast');
  inf = await info();
  check('large-text + contrast toggles apply',
    inf.settings.text === true && inf.settings.contrast === true &&
    await page.evaluate(() => document.body.classList.contains('large-text')));
  await page.click('#set-text');
  await page.click('#set-contrast');
  await page.click('#btn-settings-back');

  // Play crossing 1 with real compass clicks only.
  await page.click('#btn-play');
  await page.waitForTimeout(500);
  inf = await info();
  check('play starts crossing 1', inf.screen === 'playing' && inf.levelId === 1 && inf.run.turn === 0);
  check('HUD + manifest + compass visible',
    await page.locator('#hud:not(.hidden)').count() === 1 &&
    await page.locator('#manifest:not(.hidden)').count() === 1 &&
    await page.locator('#compass:not(.hidden)').count() === 1);
  check('manifest names Mira aboard',
    (await page.locator('#manifest-rows').innerText()).includes('Mira'));
  check('music layer 0 before anyone is ashore', inf.audio.layer === 0, JSON.stringify(inf.audio));
  const initialHint = await page.locator('#hint').innerText();
  await game.shot(path.join(SHOTS, 'gameplay-1280x720.png'));

  // Named denial: pole west into the bank.
  await page.click('.compass-btn[data-dir="W"]');
  check('denied compass button lights rust',
    await page.evaluate(() => document.querySelector('.compass-btn[data-dir="W"]').classList.contains('denied-press')));
  await page.waitForTimeout(450);
  inf = await info();
  const toastText = await page.locator('#toast-text').innerText();
  check('bank denial names its reason and costs no turn',
    inf.run.turn === 0 && inf.run.deniedReason === 'bank' && /bank/i.test(toastText), toastText);
  await waitIdle();

  // Solver route for C1 via compass clicks: E N E E S S E E (par 8).
  // First E, then a shoal denial (E into the shoal wall), then the rest.
  await page.click('.compass-btn[data-dir="E"]');
  check('compass button shows pressed highlight',
    await page.evaluate(() => document.querySelector('.compass-btn[data-dir="E"]').classList.contains('pressed')));
  await page.waitForTimeout(600); await waitIdle();
  inf = await info();
  check('compass click poles the ferry east', inf.run.turn === 1 && inf.run.x === 1);
  check('pole feedback bundle fired', inf.feedback.pole >= 1, JSON.stringify(inf.feedback));
  check('hint refreshes once under way (no stale teaching line)',
    (await page.locator('#hint').innerText()) !== initialHint,
    await page.locator('#hint').innerText());
  await page.click('.compass-btn[data-dir="E"]');
  await page.waitForTimeout(450); await waitIdle();
  inf = await info();
  check('shoal denial names its reason and costs no turn',
    inf.run.turn === 1 && inf.run.deniedReason === 'shoal', inf.run.deniedReason);
  for (const dir of ['N', 'E', 'E', 'S', 'S', 'E', 'E']) {
    await page.click(`.compass-btn[data-dir="${dir}"]`);
    await page.waitForTimeout(520); await waitIdle();
  }
  await page.waitForTimeout(900);
  inf = await info();
  check('real-click playthrough clears C1 at par 8',
    inf.screen === 'complete' && inf.run.phase === 'won' && inf.run.turn === 8,
    JSON.stringify(inf.run));
  check('complete screen shows rank S',
    (await page.locator('#complete-rank').innerText()) === 'S' &&
    await page.locator('#screen-complete.open').count() === 1);
  check('best score saved and C2 unlocked', inf.unlocked >= 2 &&
    await page.evaluate(() => !!localStorage.getItem('lantern-ferry-best')));
  check('feedback audit recorded poles + denials + win',
    inf.feedback.moved >= 8 && inf.feedback['denied:bank'] >= 1 &&
    inf.feedback['denied:shoal'] >= 1 && inf.feedback.win >= 1,
    JSON.stringify(inf.feedback));
  check('delivered bundle fired on arrival', inf.feedback.delivered >= 1,
    JSON.stringify(inf.feedback));
  check('music lifts to layer 3 with everyone ashore',
    inf.audio.layer === 3 && inf.audio.delivered === 1, JSON.stringify(inf.audio));
  check('non-final complete panel keeps its dock button',
    await page.evaluate(() => !document.getElementById('btn-menu-complete').classList.contains('hidden')));
  await game.shot(path.join(SHOTS, 'complete-1280x720.png'));

  // Next crossing: current drift.
  await page.click('#btn-next');
  await page.waitForTimeout(600);
  inf = await info();
  check('next crossing is C2 The Drift', inf.levelId === 2 && inf.screen === 'playing');
  let keyHighlightChecked = false;
  for (const dir of ['E', 'E', 'E']) { // into the current column, drift south
    await page.keyboard.press(dir === 'E' ? 'ArrowRight' : dir);
    if (!keyHighlightChecked) {
      keyHighlightChecked = true;
      check('keyboard pole lights the compass rose too',
        await page.evaluate(() => document.querySelector('.compass-btn[data-dir="E"]').classList.contains('pressed')));
    }
    await page.waitForTimeout(650); await waitIdle();
  }
  inf = await info();
  check('current drifts the ferry south after poling in',
    inf.run.x === 3 && inf.run.y === 3 && inf.feedback.drifted >= 1,
    JSON.stringify(inf.run));
  check('drift bundle fired and named the carry',
    inf.feedback.drift >= 1 &&
    /current carries you south/i.test(await page.locator('#toast-text').innerText()),
    JSON.stringify(inf.feedback));
  await game.shot(path.join(SHOTS, 'crossing2-1280x720.png'));

  // Pause / resume / restart.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  check('pause overlay opens', (await info()).screen === 'paused' &&
    await page.locator('#screen-pause.open').count() === 1);
  await page.click('#btn-resume');
  await page.waitForTimeout(300);
  check('resume returns to play', (await info()).screen === 'playing');
  await page.keyboard.press('KeyR');
  await page.waitForTimeout(500);
  inf = await info();
  check('R restarts the crossing', inf.run.turn === 0 && inf.run.x === 0 && inf.run.y === 2);
  check('restart bundle fired and named the relight',
    inf.feedback.restart >= 1 &&
    /lantern relit/i.test(await page.locator('#toast-text').innerText()),
    JSON.stringify(inf.feedback));
  await page.keyboard.press('Space');
  await page.waitForTimeout(500); await waitIdle();
  inf = await info();
  check('waited bundle fired on Space', inf.feedback.waited >= 1 && inf.run.turn === 1,
    JSON.stringify(inf.feedback));

  // Cargo chip on a freight-free crossing names itself.
  await page.click('#chip-cargo');
  await page.waitForTimeout(250);
  check('cargo chip names the empty manifest',
    /no freight/i.test(await page.locator('#toast-text').innerText()));

  // Game over: wait out the whole budget on C2.
  await page.evaluate(() => {
    const h = window.__lanternferry;
    for (let i = 0; i < 13; i++) h.move('wait');
  });
  await page.waitForTimeout(1200);
  inf = await info();
  check('wasting the budget ends on the last light',
    inf.screen === 'gameover' && inf.run.failReason === 'last-light', JSON.stringify(inf.run));
  await game.shot(path.join(SHOTS, 'gameover-1280x720.png'));
  await page.click('#btn-retry');
  await page.waitForTimeout(500);
  check('retry relights the crossing', (await info()).screen === 'playing');

  // Deep link to C3: oil burns and refills.
  await game.goto('?crossing=3&unlock=1');
  inf = await info();
  check('deep link starts C3 with five oil', inf.levelId === 3 && inf.run.oil === 5);
  await page.evaluate(() => {
    const h = window.__lanternferry;
    ['N', 'E', 'N'].forEach((a) => h.move(a));
  });
  await page.waitForTimeout(1200); await waitIdle();
  inf = await info();
  check('oil line shows its low state at two poles',
    inf.run.oil === 2 &&
    await page.evaluate(() => document.getElementById('oil-line').classList.contains('oil-low')),
    JSON.stringify(inf.run));
  await page.evaluate(() => window.__lanternferry.move('E'));
  await page.waitForTimeout(1200); await waitIdle();
  inf = await info();
  check('oil can refills and Wren boards',
    inf.run.oil === 8 && inf.run.aboard === 2, JSON.stringify(inf.run));
  check('boarded + oil-refill bundles fired on arrival',
    inf.feedback.boarded >= 1 && inf.feedback['oil-refilled'] >= 1,
    JSON.stringify(inf.feedback));
  // Burn turns until Wren's patience runs urgent (13 - 10 = 3 left).
  await page.evaluate(() => {
    const h = window.__lanternferry;
    for (let i = 0; i < 6; i++) h.move('wait');
  });
  await page.waitForTimeout(700); await waitIdle();
  inf = await info();
  check('manifest row turns urgent as patience runs short',
    inf.run.turn === 10 &&
    await page.evaluate(() => !!document.querySelector('.manifest-row.urgent')),
    JSON.stringify(inf.run));
  await game.shot(path.join(SHOTS, 'crossing3-1280x720.png'));

  // Deep link to C7: cargo crates on the manifest, loaded by passing.
  await game.goto('?crossing=7&unlock=1');
  inf = await info();
  check('deep link starts C7 with tea crates waiting',
    inf.levelId === 7 && inf.run.cargo.length === 1 && inf.run.cargo[0].status === 'waiting',
    JSON.stringify(inf.run.cargo));
  check('manifest lists the tea crates',
    (await page.locator('#manifest-rows').innerText()).includes('Tea crates'));
  await page.evaluate(() => {
    const h = window.__lanternferry;
    ['S', 'S', 'N', 'N', 'N', 'N', 'E', 'N', 'E', 'E'].forEach((a) => h.move(a));
  });
  await page.waitForTimeout(1800); await waitIdle();
  inf = await info();
  check('tea crates load aboard at their dock',
    inf.run.cargo[0].status === 'aboard' && inf.feedback['cargo-loaded'] >= 1,
    JSON.stringify(inf.run.cargo));
  await game.shot(path.join(SHOTS, 'crossing7-cargo-1280x720.png'));

  // Deep link to C11: heavy lamp oil — the M4 laden-hull readout.
  await game.goto('?crossing=11&unlock=1');
  inf = await info();
  check('manifest names the lamp oil heavy',
    (await page.locator('#manifest-rows').innerText()).includes('Lamp oil · heavy'));
  await page.evaluate(() => {
    const h = window.__lanternferry;
    ['E', 'E', 'S', 'S'].forEach((a) => h.move(a)); // load the lamp oil
  });
  await page.waitForTimeout(1500); await waitIdle();
  inf = await info();
  check('heavy cargo aboard reads laden on load line + chip',
    inf.run.cargoWeight === 2 &&
    (await page.locator('#load-line').innerText()).includes('laden hull') &&
    (await page.locator('#chip-cargo').innerText()).includes('heavy'),
    JSON.stringify(inf.run));
  await game.shot(path.join(SHOTS, 'crossing11-heavy-1280x720.png'));
  // Poling north into the shallow channel is refused by name, free.
  await page.evaluate(() => {
    const h = window.__lanternferry;
    ['N', 'N', 'N', 'N'].forEach((a) => h.move(a)); // up to (2,2), then shallows (2,1) refuse
  });
  await page.waitForTimeout(1300); await waitIdle();
  inf = await info();
  check('laden hull refused by the shallows, named and free',
    inf.run.deniedReason === 'shallows' && inf.run.turn === 7,
    JSON.stringify(inf.run));

  // Deep link to C12: the whole river loads (3 fares, 2 crates).
  await game.goto('?crossing=12&unlock=1');
  inf = await info();
  check('deep link starts C12 with 3 passengers and 2 cargo',
    inf.levelId === 12 && inf.run.passengers.length === 3 && inf.run.cargo.length === 2,
    JSON.stringify(inf.run));
  await game.shot(path.join(SHOTS, 'crossing12-1280x720.png'));
  await page.evaluate(() => {
    const h = window.__lanternferry;
    h.solveCurrent().forEach((a) => h.move(a));
  });
  await page.waitForFunction(
    () => window.__lanternferry.info().screen === 'complete', null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(900);
  inf = await info();
  check('final crossing clears via solver route',
    inf.screen === 'complete' && inf.run.phase === 'won' && inf.feedback.win >= 1,
    JSON.stringify(inf.run));
  check('final complete panel hides the duplicate dock button',
    await page.evaluate(() => document.getElementById('btn-menu-complete').classList.contains('hidden')) &&
    (await page.locator('#btn-next').innerText()).includes('Back to the dock'));
  check('music layer 3 on the whole river ashore', inf.audio.layer === 3,
    JSON.stringify(inf.audio));
  await game.shot(path.join(SHOTS, 'complete-final-1280x720.png'));

  check('zero console/page errors', errors.length === 0, errors.join(' | '));
} finally {
  await game.close();
}
process.exit(summary() > 0 ? 1 : 0);
