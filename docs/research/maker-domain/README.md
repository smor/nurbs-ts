# A maker's domain of constraints: probes and figures

The probes and figures of the workshop of 2026-12-19, "the domain of constraints of a maker who shares a parametric
model". The workshop's text (its framing, 102 ideas, a fresh evaluator's scores, the pistes) lives in issue #638. The
spike it led to is #639. The research on the valid domain of a sketch's parameters is #350 (PR #631).

The figures' labels are in French, as they were shown in the workshop.

## The probes

Both read `editor/samples/support-tv-vivatech.graph.json` (the TV stand, #620) and solve its sketches with
`solveSketch` from `packages/sketch`. A setting counts as valid when the sketch solves on its recorded signs with no
failed check. They measure sketches only: no solid is built, and the print volume is not looked at.

```bash
npm run build
```

```bash
node docs/research/maker-domain/probe2d.mjs . 41
```

```bash
node docs/research/maker-domain/grid.mjs . facade_creux_cote t hh 61
```

**`probe2d.mjs`** covers the 11 pairs of slider parameters that share a sketch, each on a 41 × 41 grid over today's
guessed ranges. Results, measured again on main at 88fa7c9c, identical to the workshop's apart from the timings,
which vary by a few percent from run to run:

- **Cost.** One pair takes 43 to 493 ms, and all 11 take 2.3 s.
- **Pieces.** One pair has y-slices in two pieces (the upright, h × dm, on 8 rows of 41). The others are in one piece.
- **Nearest value.** In 10 pairs of 11, when moving x breaks the sketch with y held, no value of y repairs it: x
  itself has left its range.
- **One real dependency.** The side recess, t × hh. When x breaks y, 14 of the 17 moves have a valid y, and the jump to the nearest valid y is 21 on a range
  of 120 (median), 36 at most.
- **Safe box.** The largest box of independent ranges around the default covers 16 % to 96 % of the valid 2D domain
  (its valid cells), 61 % median. The box is grown greedily, so it is not always the largest.

**`grid.mjs`** prints one pair's grid as rows of 0 and 1. `domain-t-hh.svg` was drawn from its output for the side
recess, at 61 × 61.

## The figures

| file | what it shows | drawn from |
|---|---|---|
| `domain-t-hh.svg` | the real domain of the wall thickness t and the height above the rail hh: at t = 20, hh ≥ 10; at t = 30, hh ≥ 30. The current setting, the stop at t = 30 when hh = 30, and the safe box | `grid.mjs`, 61 × 61 (the safe box from `probe2d.mjs`, 41 × 41) |
| `sliders.svg` | the two sliders as they would look: solid for valid with the other fixed, hatched for valid if the other moves | the same grid |
| `nodes-ratio.svg`, `nodes-formula-bounds.svg`, `nodes-table.svg`, `nodes-guard.svg` | four ways to write a dependency, as editor-style nodes: a bounded ratio, bounds as formulas, a table of cases, a guard on the whole part | mockups, not the editor |
| `cell-sketch.svg` | a storage cell as a constrained sketch, each dimension with its range coloured by its source (the maker's style, the geometry, the printer), a guard on the fillet, and a screw choice with M5 greyed | a mockup, not the editor |

The mockups show proposals of #638. None of them is built.
