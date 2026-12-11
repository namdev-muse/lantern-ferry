// Lantern Ferry v1.0.0 — bot gates. The anti-slop contract:
//   - a no-input bot fails every crossing (nothing is delivered);
//   - a random-pole bot cannot flail into a win;
//   - a greedy current/oil-blind bot (pole toward the nearest goal by
//     Manhattan distance, never reading current, shoals or oil) must
//     FAIL every crossing (C1 shoal gaps, C2 current trap, C3 oil);
//   - one-strategy bots (always east / always north / ...) fail
//     everywhere;
//   - the solver bot clears every crossing in exactly par turns,
//     replaying only the public pole inputs.
// Run: node tests/bot.js
import { VERSION, DIRS, ACTIONS, LEVELS, startRun, createRun, act, solve, mulberry32 } from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
console.log('bot: Lantern Ferry ' + VERSION);

// No-input: the ferry never moves; the crossing is never won.
for (const level of LEVELS) {
  const run = startRun(level.id);
  check(`C${level.id}: no-input bot never wins`, run.phase !== 'won' && run.turn === 0);
}

// Random poles (seeded): 500 attempts per crossing, zero wins allowed.
for (const level of LEVELS) {
  let wins = 0;
  for (let trial = 0; trial < 500; trial++) {
    const rng = mulberry32(1000 * level.id + trial);
    const run = startRun(level.id);
    let attempts = 0;
    while (run.phase === 'playing' && attempts < 200) {
      attempts++;
      act(run, ACTIONS[Math.floor(rng() * ACTIONS.length)]);
    }
    if (run.phase === 'won') wins++;
  }
  check(`C${level.id}: random bot wins 0/500`, wins === 0, `wins=${wins}`);
}

// Greedy: pole toward the first aboard passenger's dock (else the first
// waiting passenger) by Manhattan distance of the destination cell.
// It never reads current chevrons or the oil gauge.
function greedyRun(level) {
  const run = startRun(level.id);
  let attempts = 0;
  while (run.phase === 'playing' && attempts < 200) {
    attempts++;
    const aboard = run.passengers.findIndex((p) => p.status === 'aboard');
    const waiting = run.passengers.findIndex((p) => p.status === 'waiting');
    const target = aboard >= 0 ? level.passengers[aboard].to
      : waiting >= 0 ? level.passengers[waiting].from : null;
    if (!target) break;
    let best = null; let bestDist = Infinity;
    for (const a of ['E', 'N', 'S', 'W']) {
      const d = DIRS[a];
      const dist = Math.abs(run.x + d.dx - target.x) + Math.abs(run.y + d.dy - target.y);
      if (dist < bestDist) { bestDist = dist; best = a; }
    }
    act(run, best);
  }
  return run;
}
{
  for (const level of LEVELS) {
    const run = greedyRun(level);
    check(`C${level.id}: greedy current/oil-blind bot FAILS`, run.phase !== 'won',
      `phase=${run.phase} turn=${run.turn} reason=${run.failReason}`);
  }
}

// One-strategy bots: repeat a single pole forever.
for (const strategy of ['E', 'N', 'S', 'W', 'wait']) {
  for (const level of LEVELS) {
    const run = startRun(level.id);
    let attempts = 0;
    while (run.phase === 'playing' && attempts < 200) { attempts++; act(run, strategy); }
    const tutorialStraight = false;
    check(`C${level.id}: always-${strategy} bot ${tutorialStraight ? 'clears only the tutorial' : 'fails'}`,
      tutorialStraight ? run.phase === 'won' : run.phase !== 'won', run.phase);
  }
}

// M4 ablation bots: a solver that is blind to one depth system plans
// its best route in the blind model, then poles that route in the
// real river. If the system is load-bearing, the blind route fails.
//   current-blind must fail the late eddy crossings (C9–C12);
//   oil-blind must fail C10 (either-can choice — blind route gutters);
//   cargo-blind must fail C10/C11 (heavy hull, shallows, extra drift).
function blindRun(level, mutate) {
  const blind = JSON.parse(JSON.stringify(level));
  mutate(blind);
  const route = solve(blind);
  const run = createRun(JSON.parse(JSON.stringify(level)));
  if (!route) return { route: null, run };
  for (const a of route) act(run, a);
  return { route, run };
}
{
  const cases = [
    ['current-blind', (l) => { l.current = []; }, [9, 10, 11, 12]],
    ['oil-blind', (l) => { l.oil = null; l.cans = []; }, [10]],
    ['cargo-blind', (l) => { l.cargo.forEach((c) => { c.weight = 0; }); }, [10, 11]],
  ];
  for (const [name, mutate, ids] of cases) {
    for (const id of ids) {
      const level = LEVELS[id - 1];
      const { route, run } = blindRun(level, mutate);
      check(`C${id}: ${name} bot FAILS (system is load-bearing)`,
        run.phase !== 'won',
        `blindRoute=${route ? route.length : 'none'} phase=${run.phase} turn=${run.turn} reason=${run.failReason}`);
    }
  }
}

// Solver bot: exact BFS, public inputs only, wins at par.
for (const level of LEVELS) {
  const sol = solve(level);
  const run = startRun(level.id);
  for (const a of sol || []) act(run, a);
  check(`C${level.id}: solver bot clears at par ${level.par}`,
    sol !== null && run.phase === 'won' && run.turn === level.par,
    `phase=${run.phase} turn=${run.turn}`);
  console.log(`  C${level.id} ${level.name}: par ${level.par}, budget ${level.budget}, route ${sol ? sol.join(' ') : 'none'}`);
}

console.log(`bot: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
