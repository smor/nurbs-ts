# Sketches (`@nurbs-ts/sketch`)

A sketch is a flat drawing on a plane, in two coordinates (u, v) in millimetres: points, segments, circles and arcs,
held by constraints and dimensions, solved, and reported on. It is the project's rule "build everything flat on a
plane, then move the plane": the sketch never knows where its plane is; the sketch node (#323) places it. The plan is
[research/sketches-proposal.md](research/sketches-proposal.md); this page says what #322 built (sketch v0, written in
code or JSON) and its limits. The solver underneath is [constraints.md](constraints.md).

## A document

A sketch is a document, written by a program, a test or an agent, in TypeScript or as JSON. The format is a **draft**
until milestone 2 closes (#229): it may still change, each change with a conversion script.

```json
{
  "sketch": 1,
  "params": { "w": 40, "h": 20 },
  "entities": [
    { "id": "A", "kind": "point", "at": [0, 0] },
    { "id": "B", "kind": "point", "at": [41, 1] },
    { "id": "C", "kind": "point", "at": [39, 22] },
    { "id": "D", "kind": "point", "at": [-1, 19] },
    { "id": "a", "kind": "segment", "from": "A", "to": "B" },
    { "id": "b", "kind": "segment", "from": "B", "to": "C" },
    { "id": "c", "kind": "segment", "from": "C", "to": "D" },
    { "id": "d", "kind": "segment", "from": "D", "to": "A" }
  ],
  "constraints": [
    { "kind": "fixed", "of": ["A"] },
    { "kind": "horizontal", "of": ["a"] }, { "kind": "vertical", "of": ["b"] },
    { "kind": "horizontal", "of": ["c"] }, { "kind": "vertical", "of": ["d"] },
    { "id": "width", "kind": "length", "of": ["a"], "value": "w" },
    { "id": "height", "kind": "length", "of": ["b"], "value": "h" }
  ]
}
```

```js
import { solveSketch } from "@nurbs-ts/sketch";
const r = solveSketch(doc, { params: { w: 52.5 } });
r.status;   // "solved"
r.state;    // "full": fully constrained
r.points.C; // [52.5, 20]
```

* **Ids** are chosen by the writer (`a`, `top-edge`) and never indices: a letter or `_`, then letters, digits, `_` or
  `-`. A constraint without an id gets one from its words, `horizontal(a)`, `distance(A,B)`, which is just as stable;
  two with the same words need an id.
* **Recorded positions.** A point's `at` (and a circle's `radius`) is where the drawing, or the last saved solution, put
  it. The solve starts there, and the drawing's orientations are read from it (below). Solving never rewrites the
  document: the result depends only on the document and the parameters, so changing a dimension and changing it back
  gives the same bits.
* **Entities**: `point` (`at`); `segment` (`from`, `to`); `circle` (`centre`, `radius`, the radius an unknown); `arc`
  (`centre`, `from`, `to`, counter-clockwise from `from` to `to`; both ends are held at the same distance from the
  centre by the arc's own equation, reported as `arc(id)`); `spline` (#415: `through`, two or more points in order,
  and `mode`, `"through"` by default). Any of them may be `"auxiliary": true` (helper geometry: solved, but not part of
  the profile, and not looked at by the crossing check).
* **Splines** (#415). A spline is one smooth curve, drawn one of three ways (the owner's decision, 2026-12-14, on
  #372): `through` its points (built), `pen`, anchors with handles (#372), or by `control` points (#372). Drawn
  `through`, it passes exactly through its points, which stay ordinary points: fixed, dimensioned, driven by
  parameters. Its curve is the kernel's `Fit.throughPoints` (cubic, centripetal parameters, Lee 1989), the same one the
  curve node through points of #181 is to use, so the sketch's checks, its regions and the solid built from it see one
  curve. A `tangent` between a spline end and a segment or an arc that ends at the same place makes the spline leave
  (or arrive) along that curve with no corner: the direction is a condition of the curve, so the tangency holds by
  construction, adds no equation, and is reported held with residual 0. An end with no tangent is free. Built, a spline
  is **one** face, named after it (`pot.sk.w`), however many points it has.
* **Dimensions** take a `value`: a number, or an expression over the parameters (`"w / 4 + 5"`), with the grammar of the
  graph's number inputs ([formats.md](formats.md); `core/Expr`, moved there from `model` for this). Lengths in
  millimetres, angles in degrees. `"drives": false` makes a measured dimension: it reads its value instead of imposing
  it. `params` gives defaults; `solveSketch(doc, { params })` overrides them.
* **`requireFull: true`** asks for a sketch with no freedom left (a redundant but consistent one passes; its groups are
  reported) (decision D5: partial sketches are accepted unless the
  document asks; 507's models ask).

## The words (decision D7)

The owner's word table of 2026-12-12 (#197): English ids, French labels.

| id | fr | `of` | how it is solved |
|---|---|---|---|
| `coincident` | coïncident | point, point | two merges (exact) |
| `on` | sur la courbe | point, segment / circle / arc | equation (on the segment's line, or the circle) |
| `horizontal`, `vertical` | horizontal, vertical | segment, or point, point | one merge (exact) |
| `parallel`, `perpendicular` | parallèle, perpendiculaire | segment, segment | equation |
| `tangent` | tangent | segment, circle / arc; or circle / arc, circle / arc; or spline, segment / arc sharing an end | equation, on the side drawn; with a spline, its end direction (no equation) |
| `equal` | égal | segment, segment (lengths); circle / arc, circle / arc (radii) | equation; two circles' radii: a merge |
| `symmetric` | symétrique | point, point, `about` a segment or a point | two equations |
| `midpoint` | milieu | point, segment | two equations |
| `concentric` | concentrique | circle / arc, circle / arc | two merges of the centres (exact) |
| `fixed` | fixe | point, `at` (default: where it is recorded) | two fixes (exact) |
| `distance` | distance | point, point; or point, segment (to its line, on the side drawn) | equation |
| `length` | longueur | segment | equation |
| `radius`, `diameter` | rayon, diamètre | circle / arc | a circle's: a fix (exact); an arc's: equation |
| `angle` | angle | segment, segment: counter-clockwise from the first's direction to the second's | equation, and its half turn checked |

Every equation is written so that its residual is about a length in millimetres near the solution, and so that it is a
polynomial (or a square root of one) of the coordinates, as the exact witness (#333) will need: a distance d is
`(|PQ|² − d²) / (2d)`, which unlike `|PQ| − d` has a derivative where the two points start at the same place. A tangency
at a shared end is written as a right angle (the radius to that end against the segment, or the two centres and the end
on one line): written as "distance from the centre to the line equals the radius", the contact would be a double root,
found only to the square root of the residual (an angle of 1e-6 for a residual of 1e-13).

## Orientations and flips (decision D1)

A dimension has a mirror solution: a triangle from three distances can be drawn either way up. The equations do not
choose; the drawing does. On reading, the sketch records the orientation of the drawing:

* the turn at each **corner** where two curves meet, `corner(a|b)` (`corner(a|b@P)` for the second corner of two curves
  that meet at both ends). Not for a tangent pair, which meets straight on purpose, nor for two segments tied by a
  driving angle, which turn the way its value says: an angle typed past a half turn is what was asked, not a flip;
* the side of its chord each **arc**'s centre lies on (an arc under or over a half turn), `arc(b)`;
* the **side** of a line a tangent circle's centre or a dimensioned point lies on, `side(k|a)`;
* whether two arcs tangent at a shared end **touch** outside or inside, `touch(p|q)`;
* the order of three points pairwise tied by segments or distances, `triangle(A|B|C)`;
* the half turn of each dimensioned angle, from its value, `angle(a,b)` (named by the dimension).

After solving each is read again. One that is clearly the other way, beyond `SIGN_TOLERANCE` (a sine of 1e-6), is a
**flip**: the status is `"flipped"` and `flips` names it. The sketch never returns the mirror figure as solved, and
never jumps to the other branch by itself: switching is done on purpose, by changing the drawing (later, by choosing a
construction step, #326). A sign is recorded only when the drawing shows it clearly; one that ends too close to zero to
say is reported `"degenerate"`, not a flip.

The case of Hoffmann ("Constraint-based computer-aided design", Purdue, 2005, §2.4): a profile whose top arc touches
both sides, its centre inside, the base angles 45° and 68°. Typed to 20° and 20°, no arc can touch the sides from inside
any more. The sketch reports `side(b|c)` and `side(b|d)` flipped, and the crossing of the two sides at the apex, instead
of returning a profile that crosses itself (`test/testSketch.cjs`; the paper's figure gives no lengths, so the test's
are ours).

## The report

`solveSketch` returns:

* `status`: `solved`, `flipped`, `not-fully-constrained` (when the document requires it), `conflict` or `not-converged`
  (as the solver says);
* `state`, in the words of D7: `conflict`, `redundant`, `free` or `full`, by that precedence (a solve that does not
  converge is called `conflict`: its constraints cannot all hold from where it stopped);
* `points` and `radii`: the solved positions and radii, by id;
* `constraints`: for each constraint and dimension, in document order, its `status` (`held`, `redundant`, `conflict`,
  `not-held`, `measured`; a held constraint that a group names as the one too many is `redundant` or `conflict`), `by` (`elimination`, exact, or `residual`), its largest `residual` (mm), and for a dimension
  its `value` and the value `measured` on the solved sketch;
* `groups`: the dependent groups (fundamental circuits in document order, [constraints.md](constraints.md)), by document
  ids, eliminated constraints included: a rectangle with a diagonal that fits gives `horizontal(a), vertical(b), width,
  height, diagonal`, redundant; with one that does not fit, the same group in conflict;
* `freedom`, `displacements` (the sketch slides or turns on its plane: a combination of "slide along u", "slide along
  v" and "turn about the origin") and `flexions` (the shape changes), each flexion **by entity**: which points move, at
  what rate, and the curve a point slides `along` when it lies on it by an `on` constraint;
* `signs` and `flips` (above);
* `checks` (below);
* `missing`: for a partial sketch, one set of dimensions that fixes its flexions, as many as there are, each ready to add
  to the document with the value measured now (below), and `missingComplete`, false when the candidates could not
  remove every flexion;
* the `system`, `solve` and `diagnosis` of `@nurbs-ts/constraints`, for tools that want the details.

## Checks after solving

Each is reported and named, never corrected:

* `zero-length`: a segment whose ends are one point, or a spline two of whose consecutive points are, **by
  elimination** (horizontal and vertical on the same segment, a coincident: the merges named) or by measure
  (`ZERO_LENGTH`, 1e-9 mm); `zero-radius` and `negative-radius` for circles and arcs;
* `not-checked`: a curve longer than `ZERO_LENGTH` but not longer than `CONTACT_TOLERANCE` (or an arc of a whole turn,
  drawn with both ends at one place), too small for the crossing test: named so that a crossing on it is not missed
  silently;
* `crossing`: two curves of the profile in contact where nothing joins them (`Crossings.of` of #327 at
  `CONTACT_TOLERANCE`, 1e-6 mm): a crossing, a touch, an end lying on a curve, an overlap. Contacts the sketch means are
  not reported: two ends at one place, the touch of a tangent pair at one end, an end lying on a curve by an `on` or
  `midpoint` constraint (on that end, or on a point coincident with it, also when the other curve ends there too). A
  spline is also checked against itself: cut into pieces that each turn by less than a half turn (so cannot cross
  themselves), it is reported crossing itself, `[w, w]`, where two of them meet;
* `coincident-by-chance` and `aligned-by-chance`: two points in the same place, or three on one line (within
  `ALIGNED_TOLERANCE`, 1e-6 mm), that no constraint explains. After Foufou and Michelucci ("Interrogating witnesses for
  geometric constraint solving", Information and Computation 216, 2012, §4.4): the degeneracy is explained when the
  gradient of its polynomial lies in the span of the constraints' gradients, that is, has no part (beyond
  `EXPLAINED_TOLERANCE`) in the kernel of the Jacobian. The kernel never adds a constraint by itself; an editor may
  offer one.

## Missing dimensions (decision D5)

A partial sketch is accepted, with its free directions. `missing` lists one dimension per flexion, chosen greedily from
candidates in a fixed order: the segments' lengths, the radii, the angles between segments that meet, then the
distances between points, each in document order. A candidate is taken when its gradient removes a free direction (it
has a part in the kernel that the candidates taken before have not removed). This is the rank form of "free
completion" (Fudos, Hoffmann and Joan-Arinyo, *Handbook of Geometric Constraint Systems Principles*, 2018, ch. 6):
added at their measured values, the missing dimensions make the sketch fully constrained without moving it (tested).
The candidates measure shape only, so they never fix a displacement: a sketch that can still slide or turn needs a
`fixed` point and a direction (a `horizontal`, say), which the report shows as displacements.

The candidates do not always reach every flexion: two free points drawn at one place have only a distance of zero
between them, which no dimension drives. Then `missing` is shorter than the flexions and `missingComplete` is false;
the sketch is still accepted. A suggestion whose default id is taken already (a measured `length(a)`, say) comes with
an `id` of its own (`length_a`, then `length_a_2`, …), so that every suggestion can be appended as it is.

## Regions, published outputs and the sketch node (#323)

`sketchRegions( doc, result )` joins the curves that are not auxiliary into closed loops: two curves join where they
share a point, or points made one by `coincident`; a place where exactly two curves end is a joint, and a circle is a
loop of its own. A curve that ends where nothing goes on (open) or where three or more curves meet (a branch) is in no
loop, and is named in `loose`, never dropped. Loops are nested by their exact winding numbers (the polygon through
the pieces' ends, plus the circular segment of each arc, plus each spline's bulge: its Bézier pieces cut in halves
until the point is outside the box of their control points, where a piece counts as its chord), no sampling: a loop inside an even number of others is the
outside of a region, one inside an odd number a hole of the loop just around it. Loops and regions come in the order
of their first curve in the document; regions are told apart by their pieces, never by area. This is the first form,
for the node; the arrangement of #328 (crossings, regions named `region(a|b|c)`) replaces it.

`publish` lists, by id, what the sketch gives other nodes: a dimension (its value measured on the solved sketch: a
measured dimension, `"drives": false`, is a reading) or a point, a segment, a circle or an arc (a spline is refused for
now: it is published as a curve once the graph has curves through points, #181). `publishedOf( doc )`
reads and checks it (`unknown-entity` for an id the sketch does not have, `format` for a constraint without a value
or an id listed twice). Only what is listed becomes an output (the owner's decision, 2026-12-13).

In a graph, the sketch node solves the document, takes its parameters as inputs by name, and gives its regions to an
extrusion, a revolve or a sweep, whose side faces are then named by the curves (`plate.sk.bottom`; decision D4).
[formats.md, Sketches](formats.md#sketches) says what it takes, gives and refuses. A library user imports the
package from the one install: `import { solveSketch } from "nurbs-ts/sketch"` (docs/packages.md).


* **Which branch a large change lands on.** The solve starts from the recorded positions. For a large change of a
  dimension, Newton's method can land on another branch even where the drawn one still exists; the flip check then
  reports it, wrongly called impossible but never returned as solved. The constructive layer (#326) will place the
  drawn branch in closed form.
* **Not every branch has a recorded sign.** A point `on` a circle and held by a distance from a point that is not the
  centre has two places, and no triangle records which: were Newton to jump to the other, it would be returned as
  solved (500 sampled starts did not make it jump). The constructive layer (#326) records the sign of each construction
  step.
* **Signs read at the drawing.** A corner drawn straight, an arc drawn as a half turn, records nothing, and so cannot
  flip. A corner straight by chance in the drawing but bent at the solution is not judged.
* **`on` a segment means on its line**, not between its ends; a dimension `distance` to a segment, likewise.
* **Aligned by chance in a fully constrained sketch.** There the kernel holds only the displacements, so every
  alignment the values produce is "explained": the check can only flag what a free direction could undo. This is the
  theory's own scope (the test is meant at a generic witness, #333).
* **Crossings are looked at pairwise**, between curves that are not auxiliary, and each spline against itself.
* **Splines** (#415): only `through` is built (`pen` and `control` come with #372); a spline is open (one that ends
  where it starts is refused: draw two); it is tangent to a segment or an arc at a shared end, not to another spline
  (#372, with curvature continuity), and no point can be put `on` it, nor a `length` taken of it. The corner between a
  spline and a curve it is not tangent to is recorded from the spline's own end direction, so it can flip like any
  corner. The model's mesh of a turned spline has 16 rings per span, like a cubic's.
* **Zero size in the drawing**, by case: a segment from a point to itself, an arc whose three points are not three
  different ids, or a circle whose recorded radius is not positive is refused with `bad-value`. Distinct points drawn
  at one place are refused with `degenerate-drawing` where a residual takes its scale from that size (an arc's radius,
  a segment that a constraint or a dimension uses as a line, a measured `length` included); a segment that none uses
  as a line is accepted, and reported
  `zero-length` if it is still of no length after the solve.
* **Measured values** of angles use `Fdlibm.atan2`, exact to two units in the last place, not at quarter turns.
* **Words.** `distance` between two segments, and ellipses, are not in v0.
* **Regions.** One region per sketch node for now (several are refused until #328); loops are assumed not to cross
  (the crossing check refuses a sketch whose curves do). A circle's side face is two halves with the circle's name
  (#122). A sketch on a plane is placed for an extrusion only; a revolve or a sweep takes its region in its own plane.
* **Parameters' metadata.** A parameter is a name and a value: its range, step and unit come with #174; the editor's
  slider range is a guess from the value, never a limit. Linked, valid domains of parameters are research (#350).
* Every number compared against is named in `packages/sketch/src/Tolerances.ts`, with what it measures.
