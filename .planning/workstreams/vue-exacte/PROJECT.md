# nurbs-ts, workstream `vue-exacte`: Exact view by rays

## What This Is

The editor's 3D view drawn by rays from the operands' closed-form formulas, with no mesh in the loop, rebuilt in safe,
tested pieces from the exact view spike (#614, tag `spike/vue-exacte-v1`). The milestone is #650, GitHub milestone 7
"Exact view by rays". It runs beside milestone 1 (`.planning/ROADMAP.md`), which this workstream does not touch.

The spike proved the goal reachable: 176 of 178 sample outputs drawn by rays, a slider followed in about 45 ms on the
krater and 35 ms on the vine column, the volume by rays within 0.06 to 0.13 % of the exact one, the pottery shelf (73
revolutions) drawn as one tree. It is a specification, not code to merge (#606, #609). Its reusable parts and its
shortcuts, with file and line at the tag, are in the harvest comment on #614; its pictures, drawn by rays on a hardware
GPU, are on the branch `archive/vue-exacte-harvest` (`ROADMAP.md` links them).

`docs/roadmap.md` ("Exact view by rays") is the record; this file follows it and #650.

## Core Value

An instant edit: a slider moves and the picture follows at once, drawn from the exact formulas, while nothing of main's
mesh path is lost (STL export, the print verdict, a software GPU).

## The principle: view adapters

The 3D view draws through one interface (camera, pick, capabilities). Adapters: the mesh (main's view today), rays (the
spike's technique, done properly), and later generic counting (#618) and milestone 5's exact patches. "Auto" picks the
adapter per part and per machine. All read the same exact kernel. An **overlay layer** in HTML, independent of any
canvas, holds menus, shelf labels, hover cards, badges and notes; it asks the active adapter only for the camera, the
pick and its capabilities, and a menu offers only what the active adapter can do.

## Requirements

`REQUIREMENTS.md` (ids `XV-01` to `XV-31`), each traced to a slice of #650 and to its test.

## Constraints

- **The owner's decisions of 2026-12-20** (#650): a milestone of its own, started now behind a switch; "Auto" the
  default at the end; #570 reframed (the list that shrinks counts only exact decisions made on a mesh); the switch a
  "View" menu in the overlay layer (Auto, Rays, Mesh); one industrialisation at a time (#611); an autonomous run.
- **Autonomous run**: one agent session drives the milestone to its end in its own worktrees. Every slice is a pull
  request stacked on the previous one; the agent never merges and never waits for a merge, and retargets the next PR to
  main once its base merges. Each PR passes `npm run gate:fast` and a fresh reviewer agent's verdict before the next slice
  starts, and links a check page. The agent sets the `coderabbit` label itself when AGENTS.md's criteria hold (kernel
  numerics, an intersection, a Boolean, a tolerance, a gate, a change it is unsure of), with the reason on the PR's second
  line. It stops before the end only for AGENTS.md's "Stop and ask".
- **Shared package `@nurbs-ts/sketch`** (the owner's decision of 2026-12-20, slice 4, comment on #650): slice 4 may add,
  without asking, the option that reuses an earlier diagnosis while a value moves, if it is purely additive (an optional
  field, the default unchanged) and lands in a pull request of its own with its tests (byte-identical without the
  option; with it, the same solved points, and the full solve diagnoses again). Altering an existing behaviour is a
  "Stop and ask".
- **No spike code without its tests**: each slice redoes the shortcuts the harvest names for it; nothing is copied from
  the tag without the tests that state its geometric property.
- **No slowdown** (#371): the spike's numbers are the bar (from a slider to the new picture, krater about 45 ms, vine
  column about 35 ms; shelf trees 16 ms after an edit).
- **Exact geometry first** (AGENTS.md): rays read the exact formulas; a mesh is only an output (export, printing, the
  verdict) or a fallback, said as a limit where it is used.
- **Behind a switch until slice 7**: nothing of the rays is the default before "Auto" is; main's view is unchanged for a
  user who does not open the "View" menu.
- **Open kernel bugs the slices meet**: #612 (exact volume of pipes and revolved parts low), #613 (a pipe bent tighter
  than its radius passes every check), #633 (closest point NaN near a pole), #646 (a switch wears the looks of both
  sides). A slice whose test meets one cites it; it does not hide it.

## Key Decisions

| Decision | Rationale | Outcome |
|---|---|---|
| A milestone of its own, before milestone 5 (2026-12-20) | the spike showed an instant edit; milestone 5's exact patches keep their order and become a fourth adapter | Pending |
| Slices end to end, one or a few stacked PRs each | each slice visible and checkable by the owner | Pending |
| A software GPU falls back to the mesh (slice 2) | the spike froze the page about a minute per picture there | Pending |

---
*Created 2026-12-20 for #650, slice 0.*
