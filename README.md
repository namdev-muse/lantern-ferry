# Lantern Ferry

A 3D river-ferry puzzle at dusk. Pole the lantern ferry one cell at a
time across a teal river, ride the current where it helps, mind the
lantern oil, and land every passenger at their flagged dock before the
last light runs out.

**Play:** https://namdev-muse.github.io/lantern-ferry/

![Menu over the live dusk river](docs/screenshots/menu-1280x720.png)
![Crossing 1 — First Light](docs/screenshots/gameplay-1280x720.png)
![Crossing 2 — riding the current](docs/screenshots/crossing2-current-1280x720.png)
![The current carries the ferry — drift beat](docs/screenshots/motion-b-drift-1280x720.png)
![Crossing 7 — tea crates aboard](docs/screenshots/crossing7-cargo-1280x720.png)
![Crossing 12 — The Whole River](docs/screenshots/crossing12-whole-river-1280x720.png)

## How to play

- **Pole** one cell north / east / south / west — arrow keys, WASD, or
  tap the brass compass rose. Space waits a pole. Every input is a
  discrete tap; nothing is held.
- **Current** — pale chevrons carry the ferry one cell downstream
  after every pole. Ride it, or cross above it.
- **Passengers** board at their dock and land at the dock flying their
  cloak colour. The bench holds two; some passengers have patience
  deadlines.
- **Lantern oil** — where the gauge shows, every pole burns one. An
  oil can on a dock refills the lantern, once.
- **Cargo** — crates on a dock load aboard as you pass and must land
  at their dock too. Light for now; the manifest lists them.
- **Shoals and banks** refuse the hull — a refused pole costs nothing
  and names the reason.
- Land everyone before the **last light** (the pole budget) fades.
  Par is the ferryman's best route, certified by an exact solver;
  match it for rank S.

## Crossings (v0.3.0 — M3 feel & juice)

| # | Crossing | Identity | Par | Budget |
|---|----------|----------|-----|--------|
| 1 | First Light | poling, shoal gaps | 8 | 10 |
| 2 | The Drift | current drift | 10 | 13 |
| 3 | Oil and Wren | lantern oil, a second passenger, patience | 11 | 14 |
| 4 | North Water | north current, the can is with Bram | 12 | 15 |
| 5 | Can in the Reeds | east current hurries you past Sella's dock | 13 | 16 |
| 6 | Bench of Two | three fares, two seats — land someone first | 16 | 19 |
| 7 | Tea Crates | first cargo, shallows, east current | 17 | 20 |
| 8 | Wren's Deadline | patience bites if you dawdle | 18 | 21 |
| 9 | The Eddy | west water north, east water south | 19 | 22 |
| 10 | Two Cans | either oil detour feeds the crossing | 20 | 23 |
| 11 | Plum Dusk | crates + three fares, order is everything | 22 | 25 |
| 12 | The Whole River | every system at once, two crates | 23 | 26 |

Pars are solver-certified and strictly increase from Crossing 3 on.
Cargo is light in v0.3.0 (the heavy-hull rules — a laden ferry drifts
further and cannot cross shallows — are simulated and unit-tested,
and land as a depth system in a later milestone).

## Design notes

- One readable verb — pole one cell — with depth from systems
  colliding: current decides which cells are safe, oil decides which
  detours are affordable, passengers and patience decide the order.
- No oracle: chevrons, passengers and oil show where things **are**,
  never where to go.
- Deterministic pure sim in `physics.js` (no DOM, no Three.js, no
  randomness); an exact BFS solver certifies every par. Random,
  greedy and one-strategy bots fail every crossing; the solver clears
  each at par through the public pole inputs only.
- Feel: every pole, drift, boarding, delivery, refusal, oil refill,
  clear, fail and restart answers within a beat — poler dip, wake
  ripples, lantern sparks/flare/sputter/gutter, named refusal pops,
  manifest pulses, and generative river music that gains a layer
  with each passenger ashore and tightens as light or oil runs low.
- Palette: deep teal river, amber lantern light, plum dusk sky, cream
  canvas, weathered dock timber. The UI is the ferryman's dock-board —
  stitched manifest card, timber HUD plank, brass compass rose.

## Tech

- Three.js **0.160.0** via pinned jsdelivr import map, no build step —
  static files on GitHub Pages.
- `physics.js` — pure sim + BFS solver. `game.js` — scene, UI, juice,
  Web Audio synth (no audio assets).
- Tests: `npm run smoke` (sim), `npm run bot` (bot gates),
  `npm run render-check` / `tail-check` / `screenshots` (headless
  Chromium; needs `playwright-core`).

## License

MIT — see [LICENSE](LICENSE).
