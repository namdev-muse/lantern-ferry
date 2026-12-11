// Lantern Ferry v0.5.0 — pure deterministic sim (no DOM, no Three.js,
// no Math.random). One readable verb: pole the ferry one cell N/E/S/W
// (or wait); after each move the marked river current drifts the ferry
// downstream. Deliver every passenger to their dock before the turn
// budget (the last light) runs out.
//
// Depth systems, defined + unit-tested from M1 and unlocked at M4
// (v0.5.0 — heavy cargo on C10–C12, load-bearing current/oil):
//   (a) lantern oil economy — each move burns oil, oil cans refill
//       (one dip each), detours vs shortcuts;
//   (b) passengers with destinations + patience deadlines and a bench
//       capacity — pickup order matters;
//   (c) cargo weight — a heavily loaded ferry drifts further in the
//       current and cannot cross shallows.
// Crossings 1–3 teach oil + a second passenger by doing; C7 teaches
// light cargo, C10–C12 carry heavy cargo (weight 2) where the
// shallows and the extra drift cell decide which water is safe.
//
// No oracle: current arrows, passengers and oil show where things ARE,
// never where to go. Denied moves (shoal, bank, full bench, empty oil,
// shallows under a heavy load) cost no turn and name the reason.

export const VERSION = '0.5.0';

export const DIRS = {
  N: { dx: 0, dy: -1, label: 'north' },
  E: { dx: 1, dy: 0, label: 'east' },
  S: { dx: 0, dy: 1, label: 'south' },
  W: { dx: -1, dy: 0, label: 'west' },
  wait: { dx: 0, dy: 0, label: 'wait' },
};
export const ACTIONS = ['N', 'E', 'S', 'W', 'wait'];

// Passenger cloak colours double as their dock-flag colours — identity
// by colour + name, readable in a still frame.
export const CLOAKS = {
  mira: 0xc8543c,   // madder rust
  tomas: 0x3c6e8c,  // river slate blue
  wren: 0xd9a441,   // ochre gold
  bram: 0x6e8c4a,   // reed green
  sella: 0x8c4a6e,  // plum
  otis: 0x4a7a72,   // deep teal
};

function cells(list) { return list.map(([x, y]) => ({ x, y })); }

// Level shape:
//   w,h grid; start {x,y}; bench capacity;
//   shoals: blocked rock cells; banks: blocked bank cells (the grid
//     edge is also bank); shallows: sandy cells a heavy ferry cannot
//     enter; current: [{x,y,dir}] drift cells;
//   oil: null (lantern full, no economy yet) or {start, cap};
//   cans: [{x,y}] one-dip oil cans;
//   passengers: [{id,name,from:{x,y},to:{x,y},patience|null}];
//   cargo: [{id,name,at:{x,y},to:{x,y},weight}] (M4 system, seeded).
// Pars are certified by the exact BFS solver in tests, never by formula;
// `par` below is the solver's number and smoke asserts it.
export const LEVELS = [
  {
    id: 1, name: 'First Light', w: 6, h: 4,
    start: { x: 0, y: 1 }, bench: 2, budget: 10, par: 8,
    hint: 'Mira is for the far dock. Pole with the arrow keys or the compass — mind the shoal gaps, north first, then south.',
    shoals: cells([[2, 1], [2, 2], [2, 3], [4, 0], [4, 1]]),
    banks: cells([[0, 0], [0, 3], [5, 0], [5, 3]]),
    shallows: [], current: [], oil: null, cans: [], cargo: [],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 1 }, to: { x: 5, y: 2 }, patience: null },
    ],
  },
  {
    id: 2, name: 'The Drift', w: 8, h: 5,
    start: { x: 0, y: 2 }, bench: 2, budget: 13, par: 10,
    hint: 'The pale chevrons are current — it carries you south after every pole. Ride it, or cross above it.',
    shoals: cells([[4, 3], [5, 3], [4, 4], [5, 4], [1, 4], [5, 2]]),
    banks: cells([[0, 0], [0, 4], [7, 0], [7, 1], [7, 3], [7, 4]]),
    shallows: [],
    current: [
      { x: 3, y: 1, dir: 'S' }, { x: 3, y: 2, dir: 'S' }, { x: 3, y: 3, dir: 'S' },
    ],
    oil: null, cans: [], cargo: [],
    passengers: [
      { id: 'tomas', name: 'Tomas', from: { x: 0, y: 2 }, to: { x: 7, y: 2 }, patience: null },
    ],
  },
  {
    id: 3, name: 'Oil and Wren', w: 7, h: 5,
    start: { x: 0, y: 2 }, bench: 2, budget: 14, par: 11,
    hint: 'Your lantern holds five poles of oil. Wren waits on the north dock — and so does an oil can.',
    shoals: cells([[2, 4], [5, 4], [1, 3]]),
    banks: cells([[0, 0], [0, 4], [6, 0], [6, 4]]),
    shallows: cells([[3, 4], [4, 4]]),
    current: [
      { x: 4, y: 2, dir: 'S' }, { x: 4, y: 3, dir: 'S' },
    ],
    oil: { start: 5, cap: 8 },
    cans: cells([[2, 0]]),
    cargo: [],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 2 }, to: { x: 6, y: 1 }, patience: null },
      { id: 'wren', name: 'Wren', from: { x: 2, y: 0 }, to: { x: 6, y: 3 }, patience: 13 },
    ],
  },
  {
    id: 4, name: 'North Water', w: 7, h: 5,
    start: { x: 0, y: 3 }, bench: 2, budget: 15, par: 12,
    hint: 'Bram waits on the north dock, and his lantern can with him. Mira is for the far shore.',
    shoals: cells([[3, 3], [3, 4], [5, 2], [1, 4]]),
    banks: cells([[0, 4], [6, 0], [6, 4]]),
    shallows: cells([[4, 4], [5, 4]]),
    current: [
      { x: 3, y: 1, dir: 'N' }, { x: 3, y: 2, dir: 'N' },
    ],
    oil: { start: 5, cap: 10 },
    cans: cells([[0, 0]]),
    cargo: [],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 3 }, to: { x: 6, y: 1 }, patience: null },
      { id: 'bram', name: 'Bram', from: { x: 0, y: 0 }, to: { x: 6, y: 3 }, patience: null },
    ],
  },
  {
    id: 5, name: 'Can in the Reeds', w: 8, h: 6,
    start: { x: 0, y: 1 }, bench: 2, budget: 16, par: 13,
    hint: 'Otis waits in the south reeds with the oil can. The east current will hurry you — mind where it sets you down.',
    shoals: cells([[3, 1], [4, 1], [6, 2], [2, 3], [5, 5]]),
    banks: cells([[0, 0], [0, 5], [7, 0], [7, 5]]),
    shallows: cells([[4, 3], [5, 3]]),
    current: [
      { x: 3, y: 4, dir: 'E' }, { x: 4, y: 4, dir: 'E' }, { x: 5, y: 4, dir: 'E' },
    ],
    oil: { start: 6, cap: 9 },
    cans: cells([[1, 5]]),
    cargo: [],
    passengers: [
      { id: 'sella', name: 'Sella', from: { x: 0, y: 1 }, to: { x: 7, y: 4 }, patience: null },
      { id: 'otis', name: 'Otis', from: { x: 1, y: 5 }, to: { x: 7, y: 1 }, patience: null },
    ],
  },
  {
    id: 6, name: 'Bench of Two', w: 8, h: 6,
    start: { x: 0, y: 3 }, bench: 2, budget: 19, par: 16,
    hint: 'Three fares, two bench seats. Tomas waits on the far shore — land someone before you take him.',
    shoals: cells([[4, 2], [4, 3], [4, 4], [6, 0], [2, 0]]),
    banks: cells([[0, 0], [0, 5]]),
    shallows: [],
    current: [
      { x: 5, y: 1, dir: 'S' }, { x: 5, y: 2, dir: 'S' },
    ],
    oil: { start: 7, cap: 12 },
    cans: cells([[3, 0]]),
    cargo: [],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 3 }, to: { x: 7, y: 1 }, patience: null },
      { id: 'wren', name: 'Wren', from: { x: 3, y: 0 }, to: { x: 7, y: 3 }, patience: null },
      { id: 'tomas', name: 'Tomas', from: { x: 7, y: 2 }, to: { x: 7, y: 5 }, patience: null },
    ],
  },
  {
    id: 7, name: 'Tea Crates', w: 8, h: 6,
    start: { x: 0, y: 3 }, bench: 2, budget: 20, par: 17,
    hint: 'Sella waits south, the tea crates north, and both must land. The crates are light — the shallows will take this hull.',
    shoals: cells([[4, 1], [4, 2], [3, 4], [5, 4]]),
    banks: cells([[0, 0], [7, 5]]),
    shallows: cells([[4, 3], [5, 3]]),
    current: [
      { x: 2, y: 3, dir: 'S' }, { x: 2, y: 4, dir: 'S' },
      { x: 5, y: 0, dir: 'E' }, { x: 6, y: 0, dir: 'E' },
    ],
    oil: { start: 11, cap: 12 },
    cans: cells([[3, 0]]),
    cargo: [
      { id: 'tea', name: 'Tea crates', at: { x: 3, y: 0 }, to: { x: 7, y: 3 }, weight: 1 },
    ],
    passengers: [
      { id: 'bram', name: 'Bram', from: { x: 0, y: 3 }, to: { x: 7, y: 1 }, patience: null },
      { id: 'sella', name: 'Sella', from: { x: 0, y: 5 }, to: { x: 7, y: 4 }, patience: null },
    ],
  },
  {
    id: 8, name: "Wren's Deadline", w: 9, h: 6,
    start: { x: 0, y: 5 }, bench: 2, budget: 21, par: 18,
    hint: "Wren's patience is short tonight. Read the manifest before you read the river.",
    shoals: cells([[4, 1], [4, 2], [4, 3], [6, 4], [2, 2], [7, 0]]),
    banks: cells([[0, 0], [8, 0]]),
    shallows: cells([[6, 5], [7, 5]]),
    current: [
      { x: 5, y: 2, dir: 'S' }, { x: 5, y: 3, dir: 'S' },
    ],
    oil: { start: 8, cap: 13 },
    cans: cells([[2, 0]]),
    cargo: [],
    passengers: [
      { id: 'otis', name: 'Otis', from: { x: 0, y: 5 }, to: { x: 8, y: 1 }, patience: null },
      { id: 'wren', name: 'Wren', from: { x: 2, y: 0 }, to: { x: 8, y: 4 }, patience: 17 },
      { id: 'mira', name: 'Mira', from: { x: 8, y: 3 }, to: { x: 8, y: 5 }, patience: null },
    ],
  },
  {
    id: 9, name: 'The Eddy', w: 9, h: 7,
    start: { x: 0, y: 5 }, bench: 2, budget: 23, par: 20,
    hint: 'West water runs north, east water runs south, and the mid-river runs south too. The eddy is the whole crossing — and Sella will not wait all evening.',
    shoals: cells([[4, 0], [4, 6], [7, 3], [2, 3]]),
    banks: cells([[0, 0], [0, 6]]),
    shallows: cells([[6, 0], [7, 0]]),
    current: [
      { x: 2, y: 2, dir: 'N' }, { x: 2, y: 4, dir: 'N' },
      { x: 5, y: 1, dir: 'S' },
      { x: 6, y: 2, dir: 'S' }, { x: 6, y: 3, dir: 'S' }, { x: 6, y: 4, dir: 'S' },
    ],
    oil: { start: 10, cap: 12 },
    cans: cells([[4, 1]]),
    cargo: [],
    passengers: [
      { id: 'tomas', name: 'Tomas', from: { x: 0, y: 5 }, to: { x: 8, y: 2 }, patience: null },
      { id: 'sella', name: 'Sella', from: { x: 1, y: 0 }, to: { x: 8, y: 6 }, patience: 17 },
    ],
  },
  {
    id: 10, name: 'Two Cans', w: 10, h: 6,
    start: { x: 0, y: 2 }, bench: 2, budget: 24, par: 21,
    hint: 'Two oil cans, one lantern — either detour feeds the crossing. But the tea is heavy tonight: a laden hull cannot cross the shallows, and the current takes it further.',
    shoals: cells([[5, 1], [5, 2], [5, 3], [5, 4], [8, 0], [3, 0], [6, 4]]),
    banks: cells([[0, 0], [0, 5], [9, 0]]),
    shallows: cells([[8, 1], [8, 2], [8, 4]]),
    current: [
      { x: 6, y: 0, dir: 'E' }, { x: 7, y: 0, dir: 'E' },
      { x: 7, y: 4, dir: 'S' },
    ],
    oil: { start: 7, cap: 18 },
    cans: cells([[2, 0], [4, 5]]),
    cargo: [
      { id: 'tea', name: 'Tea crates', at: { x: 7, y: 3 }, to: { x: 9, y: 2 }, weight: 2 },
    ],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 2 }, to: { x: 9, y: 1 }, patience: null },
      { id: 'bram', name: 'Bram', from: { x: 7, y: 3 }, to: { x: 9, y: 4 }, patience: null },
      { id: 'wren', name: 'Wren', from: { x: 9, y: 3 }, to: { x: 9, y: 5 }, patience: null },
    ],
  },
  {
    id: 11, name: 'Plum Dusk', w: 10, h: 7,
    start: { x: 0, y: 3 }, bench: 2, budget: 25, par: 22,
    hint: 'The lamp oil is heavy, and the north channel is shallow. Order is everything tonight — Otis will not wait, and a laden hull must find deep water.',
    shoals: cells([[4, 2], [4, 3], [4, 4], [7, 5], [2, 6], [8, 0]]),
    banks: cells([[0, 0], [0, 6], [9, 0]]),
    shallows: cells([[2, 1], [7, 2], [8, 2]]),
    current: [
      { x: 3, y: 1, dir: 'N' }, { x: 3, y: 2, dir: 'N' },
      { x: 6, y: 4, dir: 'S' }, { x: 6, y: 5, dir: 'S' },
    ],
    oil: { start: 9, cap: 14 },
    cans: cells([[2, 0], [5, 6]]),
    cargo: [
      { id: 'lamp-oil', name: 'Lamp oil', at: { x: 2, y: 5 }, to: { x: 9, y: 2 }, weight: 2 },
    ],
    passengers: [
      { id: 'sella', name: 'Sella', from: { x: 0, y: 3 }, to: { x: 9, y: 1 }, patience: null },
      { id: 'otis', name: 'Otis', from: { x: 2, y: 0 }, to: { x: 9, y: 4 }, patience: 20 },
      { id: 'tomas', name: 'Tomas', from: { x: 9, y: 3 }, to: { x: 9, y: 6 }, patience: null },
    ],
  },
  {
    id: 12, name: 'The Whole River', w: 10, h: 7,
    start: { x: 0, y: 4 }, bench: 2, budget: 27, par: 24,
    hint: 'Every dock is lit, the tea is heavy, and the east water runs south past the landing. Pole like the ferryman you have become.',
    shoals: cells([[3, 3], [3, 4], [6, 2], [6, 3], [8, 5], [1, 1], [7, 0]]),
    banks: cells([[0, 0], [0, 6], [9, 0]]),
    shallows: cells([[5, 6], [6, 6], [8, 1]]),
    current: [
      { x: 4, y: 1, dir: 'N' }, { x: 4, y: 2, dir: 'N' },
      { x: 7, y: 3, dir: 'S' }, { x: 7, y: 4, dir: 'S' },
      { x: 8, y: 2, dir: 'S' },
      { x: 5, y: 5, dir: 'E' },
    ],
    oil: { start: 9, cap: 15 },
    cans: cells([[2, 0], [5, 0]]),
    cargo: [
      { id: 'tea', name: 'Tea crates', at: { x: 0, y: 5 }, to: { x: 9, y: 2 }, weight: 2 },
      { id: 'letters', name: 'Letter satchel', at: { x: 6, y: 0 }, to: { x: 9, y: 5 }, weight: 1 },
    ],
    passengers: [
      { id: 'mira', name: 'Mira', from: { x: 0, y: 4 }, to: { x: 9, y: 1 }, patience: null },
      { id: 'wren', name: 'Wren', from: { x: 2, y: 0 }, to: { x: 9, y: 3 }, patience: 21 },
      { id: 'bram', name: 'Bram', from: { x: 9, y: 4 }, to: { x: 9, y: 6 }, patience: null },
    ],
  },
];

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

const key = (x, y) => x + ',' + y;
function cellSet(list) { return new Set((list || []).map((c) => key(c.x, c.y))); }

export function currentAt(level, x, y) {
  return (level.current || []).find((c) => c.x === x && c.y === y) || null;
}
export function isShoal(level, x, y) { return cellSet(level.shoals).has(key(x, y)); }
export function isBank(level, x, y) {
  return x < 0 || y < 0 || x >= level.w || y >= level.h || cellSet(level.banks).has(key(x, y));
}
export function isShallow(level, x, y) { return cellSet(level.shallows).has(key(x, y)); }

// --- run state -------------------------------------------------------------
// passengers: [{id, status: 'waiting'|'aboard'|'delivered'}]
// cargo:      [{id, status: 'waiting'|'aboard'|'delivered'}]
// cans:       [bool used]
// phase: 'playing' | 'won' | 'failed'; failReason names the cause.
export function createRun(level) {
  const run = {
    level, x: level.start.x, y: level.start.y, turn: 0,
    oil: level.oil ? level.oil.start : null,
    passengers: level.passengers.map((p) => ({ id: p.id, status: 'waiting' })),
    cargo: (level.cargo || []).map((c) => ({ id: c.id, status: 'waiting' })),
    cans: (level.cans || []).map(() => false),
    phase: 'playing', failReason: null, deniedReason: null,
    lastEvent: null, events: [], score: 0,
  };
  settle(run, []); // board anyone waiting at the start dock
  return run;
}
export function startRun(id) {
  const level = levelById(id);
  if (!level) throw new Error('unknown crossing ' + id);
  return createRun(level);
}

export function aboardCount(run) {
  return run.passengers.filter((p) => p.status === 'aboard').length;
}
export function deliveredCount(run) {
  return run.passengers.filter((p) => p.status === 'delivered').length;
}
export function cargoWeight(run) {
  return run.cargo.reduce((sum, c, i) =>
    sum + (c.status === 'aboard' ? (run.level.cargo[i].weight || 1) : 0), 0);
}
export function passengerById(level, id) {
  return level.passengers.find((p) => p.id === id) || null;
}

// Board/deliver/refill whatever shares the ferry's cell. Mutates run,
// appends named events. A full bench is a named denial, never silence.
function settle(run, events) {
  const level = run.level;
  run.passengers.forEach((p, i) => {
    const def = level.passengers[i];
    if (p.status === 'aboard' && def.to.x === run.x && def.to.y === run.y) {
      p.status = 'delivered';
      events.push({ type: 'delivered', id: p.id, name: def.name });
    }
  });
  run.cargo.forEach((c, i) => {
    const def = level.cargo[i];
    if (c.status === 'aboard' && def.to.x === run.x && def.to.y === run.y) {
      c.status = 'delivered';
      events.push({ type: 'cargo-delivered', id: c.id, name: def.name });
    }
  });
  run.passengers.forEach((p, i) => {
    const def = level.passengers[i];
    if (p.status === 'waiting' && def.from.x === run.x && def.from.y === run.y) {
      if (aboardCount(run) < level.bench) {
        p.status = 'aboard';
        events.push({ type: 'boarded', id: p.id, name: def.name });
      } else {
        events.push({
          type: 'denied', reason: 'bench-full', id: p.id,
          text: `The bench is full — ${def.name} cannot board. Deliver someone first.`,
        });
      }
    }
  });
  run.cargo.forEach((c, i) => {
    const def = level.cargo[i];
    if (c.status === 'waiting' && def.at.x === run.x && def.at.y === run.y) {
      c.status = 'aboard';
      events.push({ type: 'cargo-loaded', id: c.id, name: def.name, weight: def.weight || 1 });
    }
  });
  (level.cans || []).forEach((can, i) => {
    if (!run.cans[i] && can.x === run.x && can.y === run.y && level.oil) {
      run.cans[i] = true;
      run.oil = level.oil.cap;
      events.push({ type: 'oil-refilled', oil: run.oil });
    }
  });
}

function deny(run, reason, text) {
  run.deniedReason = reason;
  run.lastEvent = { type: 'denied', reason, text };
  run.events = [run.lastEvent];
  return { ok: false, denied: true, reason, text, events: run.events };
}

export function scoreFor(run) {
  const spare = Math.max(0, run.level.budget - run.turn);
  const parts = {
    delivered: deliveredCount(run) * 300,
    cargo: run.cargo.filter((c) => c.status === 'delivered').length * 150,
    spare: run.phase === 'won' ? spare * 50 : 0,
    clear: run.phase === 'won' ? 500 : 0,
  };
  return { total: parts.delivered + parts.cargo + parts.spare + parts.clear, parts };
}
export function rankFor(level, turns) {
  if (turns <= level.par) return 'S';
  if (turns <= level.par + 2) return 'A';
  return 'B';
}

// One public input: pole N/E/S/W or wait. Returns {ok, events} or a
// named denial that costs no turn. The ferry then drifts with any
// current under it (a heavy cargo load drifts one cell further).
export function act(run, action) {
  const level = run.level;
  if (run.phase !== 'playing') {
    return deny(run, 'crossing-over',
      run.phase === 'won' ? 'This crossing is done — everyone is ashore.' : 'The last light is gone. Restart the crossing.');
  }
  const dir = DIRS[action];
  if (!dir) return deny(run, 'unknown', `No such pole: ${action}.`);
  if (level.oil && run.oil <= 0) {
    return deny(run, 'empty-oil', 'The lantern is dry — no oil to pole by.');
  }
  const nx = run.x + dir.dx;
  const ny = run.y + dir.dy;
  if (action !== 'wait') {
    if (isShoal(level, nx, ny)) {
      return deny(run, 'shoal', `Shoal water ${dir.label} — the hull would ground on the rocks.`);
    }
    if (isBank(level, nx, ny)) {
      return deny(run, 'bank', `The bank is ${dir.label} — there is no water that way.`);
    }
    if (isShallow(level, nx, ny) && cargoWeight(run) >= 2) {
      return deny(run, 'shallows', `Too heavily laden for the shallows ${dir.label} — deliver some cargo first.`);
    }
  }

  const events = [];
  run.deniedReason = null;
  run.turn += 1;
  if (level.oil) run.oil -= 1;
  const from = { x: run.x, y: run.y };
  run.x = nx; run.y = ny;
  events.push({ type: action === 'wait' ? 'waited' : 'moved', action, from, to: { x: nx, y: ny } });
  settle(run, events);

  // Current drift: one cell downstream, plus one more under a heavy
  // load (cargo weight >= 2). Blocked drift holds the ferry in place
  // and says so.
  let driftSteps = cargoWeight(run) >= 2 ? 2 : 1;
  while (driftSteps > 0) {
    const cur = currentAt(level, run.x, run.y);
    if (!cur) break;
    const d = DIRS[cur.dir];
    const tx = run.x + d.dx;
    const ty = run.y + d.dy;
    if (isShoal(level, tx, ty) || isBank(level, tx, ty) ||
        (isShallow(level, tx, ty) && cargoWeight(run) >= 2)) {
      events.push({ type: 'drift-blocked', dir: cur.dir, at: { x: run.x, y: run.y } });
      break;
    }
    const dFrom = { x: run.x, y: run.y };
    run.x = tx; run.y = ty;
    events.push({ type: 'drifted', dir: cur.dir, from: dFrom, to: { x: tx, y: ty } });
    settle(run, events);
    driftSteps -= 1;
  }

  // End-of-turn verdicts, in order: everyone ashore wins even on the
  // last drop of oil / last turn; then patience, oil, last light.
  const allDelivered = run.passengers.every((p) => p.status === 'delivered') &&
    run.cargo.every((c) => c.status === 'delivered');
  if (allDelivered) {
    run.phase = 'won';
    events.push({ type: 'won', turn: run.turn });
  } else {
    const impatient = run.passengers.find((p, i) =>
      p.status !== 'delivered' && level.passengers[i].patience != null &&
      run.turn > level.passengers[i].patience);
    if (impatient) {
      const def = passengerById(level, impatient.id);
      run.phase = 'failed';
      run.failReason = 'patience';
      events.push({ type: 'failed', reason: 'patience', id: impatient.id,
        text: `${def.name} gave up waiting and walked home.` });
    } else if (level.oil && run.oil <= 0) {
      run.phase = 'failed';
      run.failReason = 'empty-oil';
      events.push({ type: 'failed', reason: 'empty-oil',
        text: 'The lantern guttered out mid-river. The crossing is lost.' });
    } else if (run.turn >= level.budget) {
      run.phase = 'failed';
      run.failReason = 'last-light';
      events.push({ type: 'failed', reason: 'last-light',
        text: 'The last light faded with passengers still aboard.' });
    }
  }

  run.score = scoreFor(run).total;
  run.events = events;
  run.lastEvent = events[events.length - 1] || null;
  return { ok: true, events };
}

export function cloneRun(run) {
  return {
    level: run.level, x: run.x, y: run.y, turn: run.turn, oil: run.oil,
    passengers: run.passengers.map((p) => ({ ...p })),
    cargo: run.cargo.map((c) => ({ ...c })),
    cans: [...run.cans], phase: run.phase, failReason: run.failReason,
    deniedReason: run.deniedReason, lastEvent: run.lastEvent,
    events: [], score: run.score,
  };
}

function stateKey(run) {
  return [run.x, run.y, run.oil == null ? '-' : run.oil,
    run.passengers.map((p) => p.status[0]).join(''),
    run.cargo.map((c) => c.status[0]).join(''),
    run.cans.map((c) => (c ? '1' : '0')).join('')].join('|');
}

// Exact BFS solver over (cell × oil × passenger/cargo/can states),
// replaying only the public act() inputs. Returns the shortest action
// list that wins, or null. Turn is BFS depth, so patience deadlines
// and the budget are honoured by construction.
export function solveFromRun(start) {
  if (start.phase === 'won') return [];
  // BFS visits states in turn order, so the first arrival at a state
  // dominates every later one (more light and patience left, same
  // everything else) — the turn itself need not be in the key.
  const seen = new Set([stateKey(start)]);
  const queue = [{ run: cloneRun(start), path: [] }];
  for (let head = 0; head < queue.length; head++) {
    const { run, path } = queue[head];
    if (run.turn >= run.level.budget) continue;
    for (const action of ACTIONS) {
      const next = cloneRun(run);
      const res = act(next, action);
      if (!res.ok) continue;
      const nextPath = [...path, action];
      if (next.phase === 'won') return nextPath;
      if (next.phase !== 'playing') continue;
      const k = stateKey(next);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push({ run: next, path: nextPath });
    }
  }
  return null;
}
export function solve(level) { return solveFromRun(createRun(level)); }

// Deterministic PRNG for bots/tests (never used by the sim itself).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
