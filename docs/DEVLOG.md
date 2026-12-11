# Lantern Ferry — devlog

## v1.0.0 — release (2026-12-12)

- Release-only bump from the playtested v0.5.0 build: no gameplay,
  feel or UI code changes. Twelve crossings, solver-certified pars
  8–24, oil / passengers+patience / cargo-weight depth systems
  proven load-bearing by ablation bots, PEAK visual scorecard
  avg 2.5 with no category below 2 (hero/world/lighting/UI 3).
- Final verification: smoke, bot, headless render check, tail
  check and screenshots re-run for v1.0.0; live site fetch- and
  playthrough-verified before the v1.0.0 tag.

## v0.5.0 — M5 graphics & menu max-out (2026-12-12)

- Layered backdrop: plum ridges pushed back, a far-bank village
  (lit windows, chimneys) behind a pine tree line, a string of
  shore lanterns, drifting mist bands, floating paper lanterns,
  fireflies, and foreground reed silhouettes. The giant intruding
  hills are gone; the camera tilts a touch lower so the shore the
  ferry serves is in frame.
- Water: the flat teal checkerboard is replaced by ripple-textured
  tiles with deterministic per-cell tint drift and a soft emissive
  lift; the grid reads by seams and light. Shallows get sand bars,
  ripple rings and reeds; shoals get moss caps; current chevrons
  gain a trailing echo.
- Hero ferry: straked hull texture, gunwale trim, painted bow eyes,
  bench cushions, rope coil and bucket, scalloped canopy fringe, a
  string of mini lanterns under the eaves, a stern lantern, and a
  bow-lantern halo sprite that breathes with the oil gauge. The
  poler gains a rust scarf and sash; passengers gain arms, hands,
  satchels and cloak-hem trim. Heavy cargo rides the foredeck where
  the double stack reads clear of the canopy.
- Banks and docks dressed: grass texture with dusk flowers, varied
  pine/round-canopy trees with blossom, shoreline stones, mooring
  bollards, rope coils and barrels; destination docks ringed in the
  passenger's cloak colour; oil cans glow with an amber ring.
- Dock-board UI kit finished: stitched-canvas panels and manifest,
  timber-grain HUD plank with brass rivets, lantern-lit primary
  button, river-sliver crossing cards with lit-lantern dots,
  engraved compass tick ring, unmistakable keyboard focus, and a
  reduced-motion respect. Menu framing shifted so the demo ferry
  poles clear of the panel.
- Visual-only milestone: sim, pars and budgets untouched. Tests:
  smoke 223/223, bot 115/115, render-check + tail-check +
  screenshots re-run for v0.5.0; size sweep eye-inspected at
  1280x720 / 2560x1080 / 1080x2340.

## v0.4.0 — M4 depth systems (2026-12-11)

- Heavy cargo unlocked: the tea crates (C10, C12) and lamp oil (C11)
  are weight 2 — a laden hull drifts **two** cells in current and
  cannot cross the sandy shallows. C7 stays light, so the contrast
  teaches by doing. Heavy freight renders as a double crate stack;
  the manifest names the heft, a load line reads bench + hull state
  ("laden hull — drifts two cells, no shallows"), the cargo chip
  reads none/light/heavy, and the oil line names poles left.
- Late crossings retuned so each system is load-bearing, proven by
  new ablation bots (a solver blind to one system poles its best
  blind route in the real river): current-blind fails C9–C12,
  oil-blind fails C10, cargo-blind fails C10–C11. Greedy / random /
  one-strategy bots still fail everywhere; the decision solver
  clears all 12 at par.
- C9 The Eddy: mid-river south current added, Tomas lands one dock
  south, Sella's patience tightened — par 19→20. C10 Two Cans:
  heavy tea, shallows guard the east landing, a south current by
  Bram's dock — par 20→21, and either oil can alone still feeds
  the crossing (north road par, south road par+1). C11 Plum Dusk:
  heavy lamp oil and a shallow north channel force the deep-water
  detour through the north current — par stays 22. C12 The Whole
  River: heavy tea and a south current past the landing — par
  23→24. Budgets stay par+3; pars strictly increase from C3.
- Fixed: the Current chip always said "south" — it now names the
  actual drift direction and whether the laden hull rides two cells.
- Tests: smoke 223/223, bot 115/115 (incl. 7 ablation gates),
  render-check + tail-check + screenshots re-run for v0.4.0.

## v0.3.0 — M3 feel & juice (2026-12-11)

- One feedback system, three tiers: immediate (pole/wait/refusal on
  the tap — poler dip, stern splash, ripple rings, hull lean, compass
  button lights even for key input), drift-beat (current carry fires
  exactly as the drift begins — foam, chevron pulse, "The current
  carries you…" pop), arrival (boarding, cargo, oil refill and
  delivery bundles land when the ferry does, not before it travels).
- Refusals are per-reason: named toast, rust vignette pulse, compass
  shake, category pop (Shoal! / Bank! / Dry lantern / Bench full).
  Drift-blocked thuds against the shoal. Restart relights the
  lantern with its own bundle; clear celebrates with sparks and a
  rank-badge pop; fail gutters the lantern and darkens the river.
- HUD reads state at a glance: animated score count, oil-low and
  light-low pulses, patience-urgent manifest rows, status-change
  row highlights, and a hint that follows the crossing state instead
  of going stale after the first boarding.
- Generative river music in layers 0–3 by passengers ashore (drone +
  pluck → harmony fifth → octave sparkle → full lift), tightening to
  a sparser, flattened colour when light or oil runs low.
- Lantern states: dims with oil, sputters at two poles left, flares
  on refill, gutters on fail. Pooled ripple rings + amber sparks,
  wake trail while poling; shake/flash settings respected.
- Polish: final-crossing panel no longer shows two "Back to the
  dock" buttons; the title ornament is a CSS lantern, not a glyph.
- Tests: smoke 221/221, bot 108/108, render-check 54/54 (feedback
  audit per event, music layer 0→3, HUD low/urgent states, hint
  change, C12 duplicate-button hidden), tail-check 12/12.

## v0.2.0 — M2 level craft (2026-12-11)

- 12 hand-crafted crossings, each with its own layout, current
  topology, oil profile and passenger order. Solver-certified pars
  8 / 10 / 11 / 12 / 13 / 16 / 17 / 18 / 19 / 20 / 22 / 23 — strictly
  increasing from Crossing 3 on; budgets sit at par + 3 (par + 2 on
  the teaching crossing).
- Seeds of the depth systems, playable now: light cargo crates
  (tea, lamp oil, letter satchel — rendered on their docks, aboard
  on the foredeck, and landed at their landing; listed on the
  manifest), shallows on the late crossings, patience deadlines
  that bite a dawdling ferryman, and a bench of two against three
  fares (land someone on the far shore before you can take the
  next fare). Heavy-hull cargo rules stay locked for M4.
- Crossing 10 is a real choice: either oil can alone feeds the
  crossing (asserted in smoke) — the south road is par, the north
  road rides the current at par + 1.
- Bot gates on all 12: random 0/500 wins per crossing, greedy
  current/oil-blind fails everywhere, one-strategy bots fail
  everywhere, solver clears each at par through the public poles.
- Solver: BFS now prunes dominated states (first arrival at a state
  has the most light and patience left), so certifying Crossing 12
  takes ~0.25 s instead of seconds — pars unchanged.
- Menu crossing cards are a 4×3 dock-board grid; wide crossings
  pull the camera back so both docks clear the manifest and compass.

## v0.1.0 — M1 core (2026-12-11)

Game #39, chained from the Hearthloom finale: the first 3D game of
the next loop. A dusk river-ferry puzzle — pole one cell at a time,
the current drifts you downstream, land every passenger before the
last light.

- Core verb + named denials (shoal, bank, full bench, empty oil,
  shallows under a heavy load) that cost no turn and name the reason.
- 3 teaching crossings, solver-certified pars 8 / 10 / 11: poling and
  shoal gaps → current drift → lantern oil + a second passenger with
  a patience deadline.
- Depth systems defined and unit-tested in the pure sim from day one:
  oil economy, passengers/bench/patience, cargo weight (heavy ferry
  drifts further, cannot cross shallows). Cargo is locked in the UI
  as a `?` slot until the M4 depth milestone.
- Bot gates: random 0/500 wins per crossing, greedy current/oil-blind
  bot fails all three, one-strategy bots fail everywhere, solver
  clears each crossing at par through the public pole inputs.
- The ferry is the hero: rust hull, cream canvas canopy, lantern mast
  with a real point light that dims as oil runs low, poler silhouette,
  passengers seated on the bench; delivered passengers wait under the
  dock lanterns. Menu over the live demo ferry poling itself.
- Local M1 tree only at sprint start; repo creation + first push at
  the first milestone run.
