# Layouts: who arranges parts, when, and where it is kept

**Decided:** option B, the owner's decision of 2026-12-09 on #194 (https://github.com/smor/nurbs-ts/issues/194#issuecomment-7562626318): exhibits in the document, jobs outside, on-screen choice as app state.

A user-journey analysis, asked by the owner on 2026-12-03 ("an editor takes a model and lays it out one way, 507
other ways for laser cutting or 3D printing: should this be stored in the model?"). It reads 507's fabrication
pipeline (smor/507 `docs/DESIGN.md` §10 and §12, read only) next to the editor's shelf.

## The journeys

| # | who | wants | what decides the arrangement | lives how long |
|---|---|---|---|---|
| 1 | a designer in the editor | to see every output at once while modelling | nothing but convenience: any tidy grid will do | the session |
| 2 | a curator (the ceramics sample) | the vessels by period (rows) and form (columns), with labels | the author's intent: which piece goes where, and what the rows mean | as long as the document; shared with it |
| 3 | a maker cutting a 507 movement | the laser parts on sheets of 3 mm ply and blue acrylic | the stock (sheet size, material, colour), the quantities, kerf: the **job**, not the model | the job; rebuilt when stock changes |
| 4 | a maker printing it | parts on plates, per printer, per colour | the fleet (beds, heads, loaded spools), the style (mono, multi, sequential), the deadline: the **job** | the job; 507's planner redoes it when the fleet changes |
| 5 | someone embedding `nurbs-view` | the parts arranged on a web page | the page author: "show the shelf" or "show it assembled" | the page |
| 6 | an assembler (milestone 4) | the mechanism exploded along its joints | the design's joints and an order of steps: authored, then animated | the document |

## What the journeys show

There are three different things under the one word "layout":

1. **Authored arrangements** (journeys 2, 5 and 6): placements someone chose on purpose, with meaning (labels, an
   order, explode directions). They describe the design's presentation, travel with the document and are shared
   with it. Losing them loses work.
2. **Computed arrangements** (journeys 3 and 4): nesting on sheets and plates on printers. They are functions of
   the parts **and of a job**: stock, machines, quantities, a deadline. 507 already treats them so: `dist/` and
   `prints/` are build products, never committed, and the planner redoes plates when the fleet changes (DESIGN
   §10.2, §12.2). The same model gives different sheets to two makers with different stock. Stored in the model,
   they would be stale the day the stock or the fleet changes, and they would tie a design to one workshop.
3. **What the app shows right now** (journey 1, and which arrangement is open): app state. It belongs in the app
   (local storage), never in the document.

What *does* belong in the model for 3 and 4 is not a position but **facts about the parts** that every job needs:
quantity, process and material (laser ply, FDM), and constraints such as "may turn 90°" or a grain direction.
507 keeps these per part today (profiles, intent, roles).

## Recommendation

- **The document stores authored arrangements only**, under `view.layouts` (named, each with a `kind`): the shelf
  now, exploded views later. Nesting is **not** a `view.layouts` kind.
- **Computed arrangements are functions, run per job**: the shared `Layout` interface in `src/scene` (parts with
  bounds or outlines in, a transform and a frame per part out) still serves both, so the shelf and nesting share
  code and tests. A nesting takes its stock and spacing from the job (and kerf from the machine settings, as
  decided), and its result goes into the job's output (SVG, DXF, 3MF), never back into the document.
- **No default is stored** (already decided): the app opens with no layout and remembers the last choice locally.
- This fixes the itch: the model says *what* the parts are and, optionally, how its author wants them presented;
  *where they go on a sheet or a plate* is decided by whoever makes them, with what they have.

## What changes in the phase-2 plan if the owner agrees

- `view.layouts` kinds: `"shelf"` only for now (exploded views join in milestone 4). Not `"nesting"`.
- The Nesting implementation of `Layout` stays (proves the interface; 507 moves to it later by request), with its
  stock and spacing as call arguments, not document fields.
- The decision of 2026-12-03 on #194 ("each with a kind, shelf or nesting") is amended only by the owner's word.
