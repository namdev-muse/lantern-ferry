# Lantern Ferry — devlog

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
