# Lantern Ferry

A 3D river-ferry puzzle at dusk. Pole the lantern ferry one cell at a
time across a teal river, ride the current where it helps, mind the
lantern oil, and land every passenger at their flagged dock before the
last light runs out.

**Play:** https://namdev-muse.github.io/lantern-ferry/ *(live from the
first milestone push)*

![Menu over the live dusk river](docs/screenshots/menu-1280x720.png)
![Crossing 1 — First Light](docs/screenshots/gameplay-1280x720.png)
![Crossing 2 — riding the current](docs/screenshots/crossing2-current-1280x720.png)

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
- **Shoals and banks** refuse the hull — a refused pole costs nothing
  and names the reason.
- Land everyone before the **last light** (the pole budget) fades.
  Par is the ferryman's best route, certified by an exact solver;
  match it for rank S.

## Crossings (v0.1.0 — M1 core)

| # | Crossing | Teaches | Par | Budget |
|---|----------|---------|-----|--------|
| 1 | First Light | poling, shoal gaps | 8 | 10 |
| 2 | The Drift | current drift | 10 | 13 |
| 3 | Oil and Wren | lantern oil, a second passenger, patience | 11 | 14 |

More crossings, the cargo-weight system (a heavy ferry drifts further
and cannot cross shallows — already simulated and unit-tested, locked
in the UI as a `?` slot), and the full depth readouts land in later
milestones of the sprint.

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
