// Lantern Ferry v1.0.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, DIRS, ACTIONS, LEVELS, levelById, createRun, startRun, act,
  solve, solveFromRun, rankFor, aboardCount, deliveredCount, cargoWeight,
  currentAt, isShoal, isBank, isShallow, cloneRun, mulberry32,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Lantern Ferry ' + VERSION);
check('version is 1.0.0', VERSION === '1.0.0', VERSION);
check('12 crossings defined (M2)', LEVELS.length === 12);
check('four compass poles plus wait', ACTIONS.join(',') === 'N,E,S,W,wait');
check('north is up the grid, east is across', DIRS.N.dy === -1 && DIRS.E.dx === 1);

// --- level data sanity + solver-certified pars -----------------------------
const pars = [];
for (const level of LEVELS) {
  check(`C${level.id} ${level.name}: 1–3 passengers, bench 2`, level.passengers.length >= 1 && level.passengers.length <= 3 && level.bench === 2);
  check(`C${level.id}: budget is par+2..par+3`, level.budget >= level.par + 2 && level.budget <= level.par + 3, `budget=${level.budget} par=${level.par}`);
  check(`C${level.id}: start cell is water/dock, not shoal or bank`,
    !isShoal(level, level.start.x, level.start.y) && !isBank(level, level.start.x, level.start.y));
  for (const p of level.passengers) {
    check(`C${level.id}: ${p.name} waits and lands on open cells`,
      !isShoal(level, p.from.x, p.from.y) && !isBank(level, p.from.x, p.from.y) &&
      !isShoal(level, p.to.x, p.to.y) && !isBank(level, p.to.x, p.to.y));
    check(`C${level.id}: ${p.name} patience inside budget or none`,
      p.patience == null || (p.patience > 0 && p.patience <= level.budget));
  }
  const run = startRun(level.id);
  check(`C${level.id}: starting state is NOT won (no-input loses)`, run.phase === 'playing');
  check(`C${level.id}: nobody delivered at start`, deliveredCount(run) === 0);
  const sol = solve(level);
  check(`C${level.id}: solver finds a solution`, sol !== null);
  if (sol) {
    pars.push(sol.length);
    check(`C${level.id}: solver par matches level par`, sol.length === level.par, `solver=${sol.length} par=${level.par}`);
    // Replay through the public input only.
    const replay = startRun(level.id);
    let allOk = true;
    for (const a of sol) { if (!act(replay, a).ok) allOk = false; }
    check(`C${level.id}: solver route replays via public poles and wins at par`,
      allOk && replay.phase === 'won' && replay.turn === level.par,
      `phase=${replay.phase} turn=${replay.turn}`);
    check(`C${level.id}: par clear ranks S`, rankFor(level, replay.turn) === 'S');
    check(`C${level.id}: score is positive with a clear bonus`, replay.score > 500, replay.score);
  }
}
check('pars strictly increase from C3 on (difficulty curve)',
  pars.length === 12 && pars.slice(2).every((p, i, a) => i === 0 || p > a[i - 1]),
  pars.join(','));
check('every crossing has a distinct name', new Set(LEVELS.map((l) => l.name)).size === 12);
// M4 depth unlock: C7 teaches light cargo; C10–C12 carry heavy cargo
// (weight 2) so the laden-hull rules (extra drift, no shallows) bite.
check('cargo lands on open cells, weights 1–2',
  LEVELS.every((l) => (l.cargo || []).every((c) => c.weight >= 1 && c.weight <= 2 &&
    !isShoal(l, c.at.x, c.at.y) && !isBank(l, c.at.x, c.at.y) &&
    !isShoal(l, c.to.x, c.to.y) && !isBank(l, c.to.x, c.to.y))));
check('C7 cargo is light, C10/C11/C12 cargo is heavy (M4 unlock)',
  LEVELS[6].cargo[0].weight === 1 && LEVELS[9].cargo[0].weight === 2 &&
  LEVELS[10].cargo[0].weight === 2 && LEVELS[11].cargo[0].weight === 2 &&
  LEVELS[11].cargo[1].weight === 1);
check('cargo appears from C7, two crates on C12',
  LEVELS[6].cargo.length === 1 && LEVELS[11].cargo.length === 2);
check('shallows seed the late crossings',
  LEVELS.slice(3).filter((l) => l.shallows.length > 0).length >= 6);
check('patience deadlines seed the late crossings',
  LEVELS.slice(3).filter((l) => l.passengers.some((p) => p.patience != null)).length >= 4);
check('C10 either oil can alone feeds the crossing (choice detours)',
  [0, 1].every((i) => {
    const v = { ...LEVELS[9], cans: LEVELS[9].cans.filter((_, j) => j === i) };
    const s = solve(v);
    return s !== null && s.length <= LEVELS[9].budget;
  }));
check('C10 the two can roads differ (north par, south longer)',
  (() => {
    const north = solve({ ...LEVELS[9], cans: [LEVELS[9].cans[0]] });
    const south = solve({ ...LEVELS[9], cans: [LEVELS[9].cans[1]] });
    return north.length === LEVELS[9].par && south.length > north.length;
  })());

// --- teaching shape ----------------------------------------------------------
check('C1 has no current and no oil economy (teach the pole)',
  LEVELS[0].current.length === 0 && LEVELS[0].oil === null);
check('C2 teaches current drift', LEVELS[1].current.length >= 3 && LEVELS[1].oil === null);
check('C3 teaches oil + a second passenger',
  LEVELS[2].oil !== null && LEVELS[2].passengers.length === 2 && LEVELS[2].cans.length === 1);
check('C1 passenger boards at the start dock', aboardCount(startRun(1)) === 1);
check('C3 second passenger waits ashore', aboardCount(startRun(3)) === 1);

// --- named denials cost no turn ----------------------------------------------
{
  const run = startRun(1);
  const before = { x: run.x, y: run.y, turn: run.turn };
  const res = act(run, 'W'); // off the west edge: bank
  check('poling into the bank is a named denial', !res.ok && res.reason === 'bank' && /bank/i.test(res.text));
  check('bank denial costs no turn and does not move', run.turn === before.turn && run.x === before.x && run.y === before.y);
  const res2 = act(run, 'sideways');
  check('unknown pole is a named denial', !res2.ok && res2.reason === 'unknown' && run.turn === 0);
}
{
  const run = startRun(1);
  act(run, 'E'); // (1,1)
  const res = act(run, 'E'); // shoal wall at (2,1)
  check('poling onto a shoal is a named denial', !res.ok && res.reason === 'shoal' && /shoal/i.test(res.text));
  check('shoal denial costs no turn', run.turn === 1);
}

// --- current drift -------------------------------------------------------------
{
  const run = startRun(2);
  act(run, 'E'); act(run, 'E'); // (2,2)
  const res = act(run, 'E'); // (3,2) current -> drift (3,3)
  check('current drifts the ferry downstream after a pole',
    run.x === 3 && run.y === 3 && res.events.some((e) => e.type === 'drifted'),
    `${run.x},${run.y}`);
  const res2 = act(run, 'wait'); // still on current at (3,3) -> (3,4)
  check('waiting on current also drifts', run.x === 3 && run.y === 4 && res2.ok);
  check('currentAt reads the marked cells', currentAt(LEVELS[1], 3, 2).dir === 'S' && currentAt(LEVELS[1], 0, 0) === null);
}
{
  // Drift blocked by a shoal holds position and names itself.
  const level = {
    id: 90, name: 'Blocked', w: 3, h: 3, start: { x: 1, y: 0 }, bench: 1,
    budget: 9, par: 1, shoals: [{ x: 1, y: 2 }], banks: [], shallows: [],
    current: [{ x: 1, y: 1, dir: 'S' }], oil: null, cans: [], cargo: [],
    passengers: [{ id: 'mira', name: 'Mira', from: { x: 1, y: 0 }, to: { x: 2, y: 0 }, patience: null }],
  };
  const run = createRun(level);
  const res = act(run, 'S');
  check('drift into a shoal is blocked and named',
    run.x === 1 && run.y === 1 && res.events.some((e) => e.type === 'drift-blocked'));
}

// --- oil economy (depth system a) ----------------------------------------------
{
  const run = startRun(3);
  check('C3 lantern starts with five poles of oil', run.oil === 5);
  act(run, 'E');
  check('each pole burns one oil', run.oil === 4);
  const dry = startRun(3);
  dry.oil = 0;
  const res = act(dry, 'E');
  check('poling with a dry lantern is a named denial',
    !res.ok && res.reason === 'empty-oil' && dry.turn === 0);
  const route = startRun(3);
  for (const a of ['N', 'E', 'N', 'E']) act(route, a); // to Wren's dock + can at (2,0)
  check('oil can refills to cap and Wren boards',
    route.oil === LEVELS[2].oil.cap && aboardCount(route) === 2 && route.cans[0] === true,
    `oil=${route.oil} aboard=${aboardCount(route)}`);
  const greedy = startRun(3);
  for (const a of ['E', 'E', 'E', 'E', 'E']) act(greedy, a);
  check('ignoring the oil can gutters the lantern mid-river',
    greedy.phase === 'failed' && greedy.failReason === 'empty-oil', greedy.failReason);
}

// --- passengers, bench, patience (depth system b) --------------------------------
{
  const level = {
    id: 91, name: 'Bench', w: 4, h: 2, start: { x: 0, y: 0 }, bench: 1,
    budget: 9, par: 3, shoals: [], banks: [], shallows: [], current: [],
    oil: null, cans: [], cargo: [],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 0 }, to: { x: 3, y: 0 }, patience: null },
      { id: 'wren', name: 'Wren', from: { x: 1, y: 0 }, to: { x: 3, y: 1 }, patience: null },
    ],
  };
  const run = createRun(level);
  const res = act(run, 'E');
  check('a full bench is a named denial, passenger stays ashore',
    res.events.some((e) => e.type === 'denied' && e.reason === 'bench-full') &&
    run.passengers[1].status === 'waiting' && aboardCount(run) === 1);
}
{
  const level = {
    id: 92, name: 'Patience', w: 5, h: 2, start: { x: 0, y: 0 }, bench: 2,
    budget: 9, par: 4, shoals: [], banks: [], shallows: [], current: [],
    oil: null, cans: [], cargo: [],
    passengers: [
      { id: 'wren', name: 'Wren', from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, patience: 2 },
    ],
  };
  const run = createRun(level);
  act(run, 'wait'); act(run, 'wait');
  check('passenger still aboard on their patience turn', run.phase === 'playing');
  act(run, 'wait');
  check('patience expiry fails the crossing by name',
    run.phase === 'failed' && run.failReason === 'patience');
}

// --- cargo weight (depth system c, seeded for M4) ---------------------------------
{
  const level = {
    id: 93, name: 'Cargo', w: 5, h: 5, start: { x: 0, y: 1 }, bench: 2,
    budget: 12, par: 4, shoals: [], banks: [], shallows: [{ x: 3, y: 1 }],
    current: [{ x: 2, y: 1, dir: 'S' }, { x: 2, y: 2, dir: 'S' }],
    oil: null, cans: [],
    cargo: [{ id: 'crates', name: 'Tea crates', at: { x: 1, y: 1 }, to: { x: 4, y: 1 }, weight: 2 }],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 1 }, to: { x: 4, y: 1 }, patience: null },
    ],
  };
  const run = createRun(level);
  act(run, 'E'); // load crates at (1,1)
  check('cargo loads aboard with its weight', cargoWeight(run) === 2);
  const res = act(run, 'E'); // (2,1) current: heavy load drifts two cells
  check('a heavy load drifts one cell further in current',
    res.events.filter((e) => e.type === 'drifted').length === 2 && run.y === 3,
    `${run.x},${run.y}`);
  const shallowRun = createRun(level);
  act(shallowRun, 'E'); act(shallowRun, 'N'); act(shallowRun, 'E'); act(shallowRun, 'E');
  const denied = act(shallowRun, 'S'); // (3,1) shallows under weight 2
  check('a heavy ferry cannot cross shallows (named denial)',
    isShallow(level, 3, 1) && !denied.ok && denied.reason === 'shallows');
  const light = createRun({ ...level, cargo: [] });
  act(light, 'E'); act(light, 'E'); // (2,1) current, light: one drift cell
  check('a light ferry drifts exactly one cell', light.x === 2 && light.y === 2);
  check('solver handles cargo levels via public poles', solve(level) !== null);
}

// --- budget / last light, ranks, determinism ---------------------------------------
{
  const run = startRun(1);
  for (let i = 0; i < LEVELS[0].budget; i++) act(run, 'wait');
  check('spending the whole budget fails on the last light',
    run.phase === 'failed' && run.failReason === 'last-light');
  const res = act(run, 'E');
  check('poling after the crossing ends is a named denial', !res.ok && res.reason === 'crossing-over');
}
check('ranks: par=S, par+2=A, slower=B',
  rankFor(LEVELS[0], LEVELS[0].par) === 'S' &&
  rankFor(LEVELS[0], LEVELS[0].par + 2) === 'A' &&
  rankFor(LEVELS[0], LEVELS[0].par + 3) === 'B');
{
  const a = startRun(3); const b = startRun(3);
  const seq = ['N', 'E', 'N', 'E', 'E', 'S'];
  for (const s of seq) { act(a, s); act(b, s); }
  check('sim is deterministic for identical inputs',
    a.x === b.x && a.y === b.y && a.turn === b.turn && a.oil === b.oil && a.score === b.score);
  const c = cloneRun(a);
  act(c, 'E');
  check('cloneRun is independent of the original', c.turn === a.turn + 1);
  const rest = solveFromRun(a);
  check('solver can finish from a mid-crossing state', rest !== null && rest.length > 0);
}
{
  const rng = mulberry32(42);
  const vals = [rng(), rng(), rng()];
  check('mulberry32 is seeded and in range', vals.every((v) => v >= 0 && v < 1));
  check('unknown crossing throws', (() => { try { startRun(99); return false; } catch { return true; } })());
  check('levelById finds crossings', levelById(2).name === 'The Drift' && levelById(99) === null);
}

console.log(`smoke: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
