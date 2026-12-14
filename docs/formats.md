# Document formats

Other projects store their designs in two JSON formats, so these are the library's contract with them. This page is
the reference: what each format holds, what it means, and what may change. Both formats are checked by schemas in
`schema/` and by `test/testFormats.cjs`.

| Format | Version | Who writes it | Schema | Code |
|---|---|---|---|---|
| Graph document | 2 | people, in the node editor or by hand | `schema/graph.v2.schema.json` (made from the registry) | `Graph` (`src/model/Graph.ts`) |
| Model document | 1 | `Graph.compile`, or by hand | `schema/model.v1.schema.json` (written by hand) | `Model` (`src/model/Model.ts`, docs/model.md) |

**Store the graph document.** It is the source. A model document is what one output of a graph compiles to, the way an
object file comes from source code: a project may keep it as a cache or for review, but should regenerate it from the
graph. Model documents written by hand stay supported (they are what `docs/model.md` describes).

## Vocabulary

The words below have one meaning each, in this repository and in projects built on it. They follow STEP (ISO 10303,
whose product structure separates a definition from its occurrences), the mechanical CAD systems (Onshape, Fusion)
and USD. The key distinction is between a **definition** (what a thing is) and an **instance** (one place it is used).

| Term | Meaning | Elsewhere |
|---|---|---|
| **Document** | one JSON file: a graph document or a model document | |
| **Node** | one operation in a graph document, of a type from the registry | Grasshopper component, Dynamo node |
| **Feature** | a solid node once compiled into a model document | history-based CAD feature |
| **Body** | one closed solid, the result of a solid node | Onshape part, Fusion body |
| **Part** | a body made as one piece, exported by name from a document (an output), with a role and a process | STEP product (a part), 507 manifest `parts` |
| **Region** | a named set of a part's faces, chosen by face-name patterns, for a colour, a material or an engraving | 507 manifest `regions` |
| **Imported part** | a part whose geometry is a mesh file pinned by its hash: no named faces, so no fillet or Boolean on it | reference geometry |
| **Standard part** | a part that is bought, not made (screw, washer, standoff): listed in the bill of materials, drawn from a catalogue | purchased part, 507 `hardware` |
| **Parameter** | a number node a document exposes to whoever uses it | Onshape configuration input, Houdini promoted parameter |
| **Component** | a document used by other documents: its parameters are its inputs, its outputs are parts or placed instances | Fusion component, Grasshopper cluster, Houdini digital asset |
| **Instance** | one use of a component inside another document, with its own parameter values and placement; names nest (`crank1/rod`) | STEP occurrence, USD instance |
| **Placement** | the rigid motion (rotation, then translation) that puts an instance or a part where it goes | STEP placement, glTF node transform |
| **Assembly** | a component whose outputs are placed instances, adding no geometry of its own; a **sub-assembly** is one used as an instance | STEP assembly |
| **Variant** | a named set of parameter values of a component | Onshape configuration, USD variant, 507 `variant` |
| **Library** | a folder of components, referred to by path and pinned by content hash | |
| **Joint** | (later) a constraint between two instances (revolute, slider, gear ratio) that drives motion | Onshape mate, Fusion joint |
| **Make check** | a part checked for manufacture: closed, oriented, walls, machine (the verdict) | |
| **Fit check** | (later) an assembly checked for clearance and interference between its instances | interference detection |

Today a document has nodes, parameters (its `number` nodes, set from outside with `set`), parts (its outputs), and
instances of components (below). Placements on outputs, assemblies, variants, regions, imported parts and joints are
the planned additions, named here first so that they keep these names.

## Units

Lengths are in millimetres and angles in degrees, everywhere, with no unit field and no conversion. The
exceptions are the math nodes `math/sin` and `math/cos` and the expression functions `sin` and `cos`, which take
radians as in every programming language (`math/rad` and `rad()` convert). The expression functions `sind`, `cosd`
and `tand` take degrees. Volumes are reported in mm³.

**Turns are exact at quarter turns.** Every turn given in degrees (a `transform`'s `rotate`, a pose, a motion, an
extrusion's `twist`, `sind` and `cosd`) takes its sine and cosine from `Degrees.sinCos` (`src/core/Degrees.ts`, #231):
the angle is reduced exactly to within 45° of a quarter turn before `Fdlibm.sin` and `Fdlibm.cos` see it, as `sinpi` and
`cospi` do in IEEE 754-2008. So 90°, 180° and 270° give exactly 0 and ±1, 30° gives exactly 0.5, a huge angle such as
3 600 090° is as exact as 90°, and a chain of quarter turns about x, y or z gives back every coordinate bit for bit
(`sin(rad(180))` is still 1.2e-16: use `sind`). The turn's matrix comes from `Degrees.rotation`, whose diagonal
kx² + c (ky² + kz²) is written so that no term cancels: a turn about x, y or z leaves that coordinate exactly as it was at
any angle (the usual c + (1 − c) k² left a cube turned 91° about z with its top at 9.999999999999998, #239). Limits: an angle whose sine has no exact double (45°, 10°) is within a
rounding of the true value, and those roundings add up along a chain of turns, a few units in the last place per turn
(measured in `test/testDegrees.cjs`); a turn about an axis that is not x, y or z divides the axis by its length, which
is not exact. Adding the angles of a chain before turning once belongs to the plane work (#224).

## Graph document, version 2

```json
{
  "version": 2,
  "meta": { "name": "Crank and connecting rod" },
  "nodes": {
    "crank":     { "type": "number", "in": { "value": 20 }, "label": "Crank radius" },
    "pinR":      { "type": "number", "in": { "value": 2.5 } },
    "clearance": { "type": "number", "in": { "value": 0.2 } },
    "disc":      { "type": "primitive/cylinder", "in": { "radius": 35, "height": 6 } },
    "boreShape": { "type": "primitive/cylinder", "in": { "radius": "pinR + clearance", "height": 8 } },
    "bore":      { "type": "transform/move", "in": { "of": "@boreShape", "z": -1 } },
    "flywheel":  { "type": "boolean/difference", "in": { "from": "@disc", "minus": "@bore" } }
  },
  "outputs": { "flywheel": "@flywheel" },
  "machine": "fdm",
  "view": { "nodes": { "crank": { "x": 0, "y": 0 } } }
}
```

`test/fixtures/formats/` has complete examples: `cone-cut.graph.json` (the editor's sample) and `crank.graph.json`
(two printed parts with fit clearances), each with the model documents it compiles to.

### Top level

| Key | Required | Meaning |
|---|---|---|
| `version` | yes | `2` |
| `nodes` | yes | the nodes, by id |
| `outputs` | yes | the solids the document exports, by name; at least one |
| `meta` | no | about the document: `name`, `description`, anything else; never read by the evaluator |
| `machine` | no | the machine every output is checked against for its verdict: a key of `Makeable.MACHINES` (`"fdm"`, `"sla"`, ...) or a machine object |
| `components` | no | the document's own components, by name: graph documents its `"#name"` instances use ([Components](#components)) |
| `requireFull` | no | `true`: every sketch of the document must be fully constrained, or the document is refused with what is missing (decision D5 of #197; 507's models carry it, #323) |
| `view` | no | the editor's state: `nodes` (positions by id), `show` (the node on display), `preview` (the ids of the nodes whose value is drawn in the 3D view), anything else |

Any other top-level key is refused. `meta` and `view` never change what is built: editing them rebuilds nothing.

### Nodes

A node is `{ "type": ..., "in": { port: value }, "label": ... }`.

* **The id** (the key in `nodes`) is a name: letters, digits and `_`, not starting with a digit. It is permanent:
  number nodes are named by it in expressions, and the faces a solid node makes are named after it (`disc.top`,
  `round(box.-x|box.-y)`), which is what edge and face patterns select. Number node ids must not be an expression
  function or constant (`pi`, `sin`, `round`).
* **`type`** is a key of `Graph.REGISTRY`. The schema lists every type with its ports, kinds and defaults.
* **`in`** holds input values by port. A port left out takes its default. A port the type does not have is refused.
* **`label`** is free text for the canvas. It is never used in names, so renaming a node on screen changes no face
  name.

An input value is one of:

| Port kind | Value |
|---|---|
| number | a number (`24`); an expression over number nodes (`"h + 10"`, `"@h * 2"`); or a wire from a number node (`"@h"`) |
| solid | a wire from a solid node, `"@cut"`; required |
| choice | one of the type's options (`"circular"`) |
| text | text that is not an expression: edge or face patterns, comma separated (`"box.*\|box.*"`) |
| function | an expression of the variable `t` (0 to 1) and of number nodes, sampled by the node (`"a + 2 * sin(pi * t)"`); the freeform nodes' radius and coordinates |
| profile | a half-section, points `"r z; r z; ..."` in millimetres from the base up (`freeform/vessel`); empty for none where the port allows it |
| points | a closed outline, points `"x, y; x, y, r; ..."` (`freeform/prism`); each value a number or an expression over number nodes, an optional third value rounding that corner |
| outline | a planar region as JSON, `{ "outer": path, "holes": [path, ...] }` (`profile/extrude`; see Profiles below) |
| region | a wire from a sketch's closed regions, `"@sk.regions"`: in place of the outline beside it (`profile/extrude`, `profile/revolve`, `profile/sweep`, `freeform/sweep2`; see [Sketches](#sketches)) |
| integer | a whole number (`7`), an expression that comes out whole, or a wire from an `integer` node; checked when evaluated |
| boolean | `true` or `false` |
| colour | `"#rrggbb"` |
| domain | `[from, to]`, each a number or an expression; or a wire from a number node, which stands for `[0, n]` |
| point, vector | `[x, y, z]`, each a number or an expression; a vector port also takes a wire from a point |
| plane | `{ "origin": [x, y, z], "x": [x, y, z], "y": [x, y, z] }` |
| curve | a wire from a curve node (`"@rail"`); optional, and it takes the place of the ports it replaces (see [Wire types](#wire-types)) |
| surface, mesh | a wire (`"@node"`) |
| geometry | a wire from a curve, a surface or a mesh: the transforms' port beside `of` (see [Wire types](#wire-types)) |

#### Profiles

An outline is 507's profile JSON, taken as it is:

```json
{ "outer": { "kind": "path", "start": [0, 0], "segments": [
    { "type": "line", "to": [30, 0] },
    { "type": "arc", "via": [38, 10], "to": [30, 20] },
    { "type": "cubic", "c1": [20, 26], "c2": [10, 26], "to": [0, 20] },
    { "type": "line", "to": [0, 0] } ] },
  "holes": [ { "kind": "circle", "center": [12, 10], "r": 4 } ] }
```

A path starts at `start`, and each segment runs from where the last one ended. A `line` goes to `to`. An `arc` goes
through `via` to `to`, as a circle through three points. A `cubic` is a Bézier curve with control points `c1` and `c2`.
A `spline` (#415) goes through the points `through` (none or more) to `to`, smoothly (`Fit.throughPoints`: cubic,
centripetal), leaving along the direction `start` and arriving along `end` when they are given; it is one side face.
A sketch's spline reaches a profile node as one.
The last segment ends at `start`. A `circle` has a `center` and a radius `r`. Paths can run either way round. Holes lie
inside the outer path and don't overlap. Coordinates are millimetres in the x, y plane.

Since #323 a segment may carry an `id` (letters, digits, `_` and `-`), and a path a `name`; a circle may carry both.
The side face of a segment is then `{name}.{id}` (by default `outer` or `hole{i}`, then the rank): an id is the
segment's own, so inserting or removing a segment renames no other face (decision D4 of #197). A path gives an id to
all its segments or to none, ids are unique in their path, and two paths may not name the same face. A profile written
before #323 has no ids, and its faces keep their rank names; `node scripts/convert-profile-ids.mjs <file.json> ...`
writes the ranks out as ids, so its names are the same and stay put from then on (`--require-full` also sets the flag
above, `--check` only says what it would change). A component pinned by its hash changes with its ids: the script
writes anew a pin on a component of the same file (`use: "#name"`) when the pin matched that component before the
conversion (a pin already stale stays, for the build to report), and prints a converted file's new hash for the
documents of other files that pin it, to be updated by hand. Known limit: a component of another file that pins a
component of the consuming file's library is not visited, so that pin is updated by hand too (the build refuses it
until then; no silent change). A sketch's region is such a profile: its path's name is the sketch
node's id and its ids are the curves' ids.

`profile/extrude` makes the solid between `z` and `z + height` over the outline, with every face exact: lines, arcs
and circles are rational, cubics are Bézier curves, and the sides are ruled surfaces over them (`Extrusion`). Its
faces are `bottom`, `top`, `outer.k` for the outer path's segment k, and `hole{i}.k` for hole i's, both counted from
0, so `gear.outer.12` or `plate.hole0.0`. Names follow the segments as written, whichever way round the path runs, so
they stay put as parameters change. A circle's side is built as two exact halves, so that no face meets itself along a
seam (the Booleans don't cut a face against itself there, #122). The two halves keep the circle's one name. They are
numbered `#1`, `#2`, ... like the pieces of any face only once a Boolean splits one of them. The solid is a shell of trimmed faces, an operand of any Boolean. A round over an
extrusion is not built yet: rounding the edges of a trimmed solid is step A5 of docs/exact-booleans.md.

`twist` (degrees, default 0) turns the top about the z axis, and `scaleTop` (default 1) scales it about the origin, so a
worm's tooth is `twist = 360 × height / lead` and a tapered boss is `scaleTop < 1`. Both stay exact: the top is the
bottom moved by a rotation and scale, so its edges and cap are those of the bottom, moved. Without twist the sides are
ruled between the two. With twist each side is its segment swept along a cubic path that follows the turn, fitted every
5° with its ends exact (a twist of 90° gives a volume within 1e-7 of exact; a worm of three turns within 2e-7).
The volume reported is the shell's, in closed form: each section is the profile turned and scaled, so the volume is
the profile's area times the integral of the path's squared scale up its height (`rect(20, 2)` twisted 360° over 10:
399.99995, #117). A result that is one extrusion, as it is, keeps its shell: its export mesh is that shell's mesh,
not a shell fitted back to the result (a 60-cubic worm turned 1 375° at `print`: 84 s before, about 4 s, #117).

`profile/revolve` turns the same outline, drawn in the (r, z) half-plane (x is the radius, y the height), a full turn
about the z axis (`Lathe`; #87): lines become planes, cylinders and cones, arcs spheres and tori, cubics their exact
surfaces of revolution, and a circle a torus (a belt groove to subtract). A segment along the axis (x = 0 at both ends)
is the axis itself and makes no face; a path off the axis makes a solid with a hole through it (a pulley and its
bore). Faces are `outer.k` for segment k. `degrees` must be 360 for now, and the outline has no holes (revolve each
and subtract it): a part turn needs its end caps, which are not built yet.

### Sketches

A `sketch` node holds a sketch document (`"sketch": { "sketch": 1, ... }`, written in code or by an agent for now;
docs/sketch.md, #322) under the key `sketch`, beside `in`, and solves it (#323):

```json
"sk": { "type": "sketch", "sketch": { "sketch": 1, "params": { "w": 60, "h": 30 }, "entities": [ ... ],
        "constraints": [ ..., { "id": "width", "kind": "length", "of": ["bottom"], "value": "w" } ],
        "publish": ["diagonal", "E"] },
        "in": { "w": "@length", "plane": "@pl" } },
"plate": { "type": "profile/extrude", "in": { "region": "@sk.regions", "height": 8 } }
```

* **Inputs**: `plane` (optional; the sketch is built flat, then the plane moves it, as everything else), then each
  parameter of the document's `params`, by its name, as a number port. Wired (or given a value or an expression on the
  node), it sets the parameter; left alone, it keeps the document's value. A wired value solves the sketch bit for bit
  as the same value written in the document. A parameter is added from the node ("+ parameter" in the editor): it goes
  into `params`, becomes an input, and can be named in the dimensions. Only names and values for now: types, ranges,
  steps and units come with #174, and nothing is ever clamped. An input the document has no parameter for is refused,
  and nothing is read by name behind the wires' back (catalogue decision 7).
* **Outputs**, always: `regions` (type `region`, what Extrude, Revolve, Sweep and two-rail Sweep take in place of their
  outline), `sketch` (type `sketch`: the solved sketch, its points and radii) and `report` (text: solved or not, fully
  constrained or how many directions are free, the regions). Besides, only what the document lists in `publish`: a
  dimension's id gives a number (its value measured on the solved sketch, so a measured dimension, `"drives": false`,
  is a reading other nodes can use), a point's id a point, a segment's, a circle's or an arc's a curve, on the
  sketch's plane. Points and frames as ports for joints and rigging (#152, #313) build on these.
* **Faces**: an extrusion of a sketch's region names its side faces `{node}.{sketch}.{curve}`, `plate.sk.bottom`; a
  curve inserted later adds its own face and renames none.
* **Refused**, with the reason: a sketch that does not solve, whose curves cross (#327), that has curves in no closed
  loop (named, open or branched), that has several separate regions (one per node until #328), a region wired next to
  an outline written out, a plane on a revolved or swept sketch (they are built in their own planes), and, with
  `requireFull`, a sketch that is not fully constrained.

The compiled model document carries the sketches under `sketches` (by node id: the document, the parameters wired,
the plane), and a published dimension as a parameter `{ "sketch": "sk", "measure": "width" }` (named `sk_width`), so
the model regenerates them as it regenerates expressions.

### Sweeps

`profile/sweep` (#134) sweeps the same outline, drawn in the section's (u, v) plane, along a rail: the curve through
(x(t), y(t), z(t)) at `samples` evenly spaced values of t from 0 to 1 (a cubic spline through them, `ProfileSweep`).
The section stays normal to the rail. Its v axis is held by the `frame`:

* `radial`: pointing away from the `axis` (through the origin). A barrel cam's groove, its cutter's axis pointing
  at the drum's.
* `up`: along the axis, less its part along the rail.
* `rotation-minimizing`: from the axis at the start, carried along without spin (Wang et al. 2008).

u is v × t, so a counter-clockwise outline faces out. The faces are exact. The rail and the frame's two axes are
interpolated on the same knots, and a section segment sweeps the tensor product C(t) + x U(t) + y V(t): its control
points are the segment's and the splines'. So every section along the rail is the outline's exact curve.

* **Closed rails.** With `rail` set to `closed` (t = 1 back at t = 0, the first point not repeated), the sweep is a
  ring with no caps, built as two halves that keep one name. A rotation-minimizing frame's twist after one loop is
  spread along it, so the section meets itself exactly.
* **Open rails.** An open rail is capped flat at both ends: faces `start` and `end`. The faces round the sides are
  `outer.k` and `hole{i}.k`, as for an extrusion.
* **Volume.** The volume is in closed form: the integral of det(U, V, C' + x U' + y V') over the section and the rail.
* **End outputs.** The node also gives each end's point, unit tangent and u and v axes as numbers (`start_x` ...
  `end_vz`), for `transform/place`. They are expressions over the rail's functions: the derivative is taken by
  fourth-order one-sided differences, and the sweep takes the same derivatives at its ends, so its caps lie in the
  planes they give. A rotation-minimizing frame at the end is carried along the whole rail, so it is not an expression,
  and the node does not give `end_u*` or `end_v*` then.

**Two rails** (`profile/sweep2`, #159, Grasshopper's Sweep2). The section rides on two rails, (x, y, z) and (x2, y2,
z2) of t, sampled at the same t. It is drawn with the first rail at u = 0 and the second at u = the rails' distance at
the start (so at the start it is as drawn), and stretched along u to the rails' distance as it goes; across, v is
scaled the same (`height` `scale`, the default: the section grows as a whole) or kept (`keep`: only its width
follows the rails). Its plane is spanned by the line from the first rail to the second and the direction square to
that line and to the mean of the rails' unit tangents (v = t × u). It is the same tensor product, C(t) + x U(t) +
y V(t), with C the first rail, U the line to the second over the start's distance and V the scaled v axis, so the
faces, the caps, the volume in closed form and the fold check are those above: a rectangle on parallel straight
rails is a box, a circle on diverging straight rails a frustum (or with its height kept a truncated elliptic cone),
to rounding. Its end outputs are the first rail's point, the unit mean tangent, u and v at each end, and the second
rail's point (`start_x2` ... `end_z2`). The rails have as many samples each, and may not meet. `ProfileSweep` takes
the second rail as `rail2` (and `height`, `startTangent2`, `endTangent2`).

**Limits.**

* **Folds.** A section that reaches further towards the centre of a bend than the bend's radius folds over there:
  the swept shape passes through itself, so it encloses no well-defined solid. It is built all the same, a shape to
  look at, and its folds are said: `ProfileSweep.build` gives them (`SweepFold`: where, the bend's radius, how far the
  section reaches towards its centre), and a model or graph with such a sweep is **visual**, with a failed `fold`
  check and the folds in `verdict.defects` (`ModelDefect`), for a program to read and try other values. The check is
  a proof either way: on each knot span of the rail the Jacobian of the sweep is a polynomial in t, and its Bernstein
  coefficients at the corners of the section's control polygons bound it (all positive: no fold); a negative value at
  a point of the section proves a fold; what neither settles is halved, 12 times at most, and what is left is said as
  not proven free of folds (`proven: false`), which makes the model visual too. The other checks do not see a fold: a
  folded sweep is closed and outward. For example, ~167's heart-cam groove with 10° blends: the rail turns with a
  radius of 4.7 mm at the reversals, and the section reaches 6.3 mm towards the bend's centre (the groove is 5.9 to
  6.9 mm wide on each side of the rail). 13° still folds; 14° and 15° are proven free of folds. A cutter's swept
  volume there is wider than its section swept.
* **Passing through itself further along.** The fold check is local. A sweep whose rail comes back near itself (a
  helix whose pitch is less than the section's height) passes through itself without folding. That is proven not to
  happen only where every section lies in one of a family of parallel planes that the rail rises through (the frame's
  U and V square to one direction for every t, and the rail's rate along it positive on every knot span by its
  Bernstein coefficients): a box, a frustum, a loft between parallel planes, which are then buildable. Elsewhere the
  `self-contact` check passes unproven: with a machine, `Makeable.check` finds a crossing on the mesh
  (`selfIntersections`).
* **Cutters turning with a drum.** A cone turning with a drum also reaches further than its section past the rim: the
  cone's sides, ahead and behind, are further from the drum's axis than its axial section. Inside the drum, the
  section's sweep is the cones' union: within 0.035 mm for ~167's groove with 15° blends, against the exact union.
  507's hull-of-cones build is itself up to 0.025 mm off the exact union, so the two builds differ by up to 0.075 mm
  at the reversals.
* **Parts placed at an end.** A part placed at an end that carries the sweep's faces on exactly (the cutter cone
  itself) meets them along the end section: the end cap's rim lies on the cone, the cone's flat tip on the sweep's
  floor, and the cone crosses the sweep's sides at a grazing angle beside it. The Booleans close this (#163: 507's
  cutter on an arc, and ~167's open groove with a cone at each end cut from the drum, within 0.05 mm of the cones'
  union). Give the part a runout of its own beyond the section's (the test's cone runs out to v = 2 where the
  section stops at 1). Keep a revolved part's seam out of the end section's plane: turn it about its axis first
  (90° or 30° closes; a seam in the plane, 0° or 180°, does not yet). A part moved off the end by a few hundredths
  does not close either: its faces then cross the sweep's within that distance.

A wire is `"@id"` (the node's first output) or `"@id.port"`. Wires are typed ([Wire types](#wire-types)): a number
cannot go into a solid input or the reverse. Number nodes (`number`, `expression`, the `math/` nodes) form an acyclic
graph of parameters; a cycle is refused.

### Wire types

A wire carries a value of one of 15 types (`sketch` and `region` since #323). A node's output has a type, a port takes a type, and the compiler and the
editor both ask one table (`Wires`, `src/model/Wires.ts`) whether a wire fits, so the editor cannot draw a wire that
the compiler refuses. A type has a JSON form for the ports that hold it written down (a value node's `value`, the
`plane` and `angles` of an arc); a solid and a mesh have none and are only ever wired.

| Type | Family | JSON form | Example | Given by |
|---|---|---|---|---|
| number | numbers | a number, or an expression over number nodes | `24`, `"h + 10"` | `number`, `expression`, `math/` |
| integer | numbers | a whole number, checked when evaluated | `7` | `integer` |
| boolean | numbers | `true` or `false` | `true` | `boolean` |
| domain | numbers | `[from, to]` | `[2, 9.5]` | `domain` |
| point | placement | `[x, y, z]` | `[1, 2.5, -3]` | `point` |
| vector | placement | `[x, y, z]` | `[0, 1, 0]` | `vector` |
| plane | placement | `{ origin, x, y }`, each `[x, y, z]`; x and y at right angles, of any length (only their directions count); the node that takes it makes them unit (z is x × y). A plane may face any way, but one whose y is not at right angles to x is refused, naming the angle, not squared: squaring would move what is placed along y (the owner's decision of 2026-12-10 on #175; `transform/place` and a model frame likewise). Axes that are expressions are checked at the parameters' values each time the document is built, a component's at each instance's own inputs | `{ "origin": [0, 0, 0], "x": [1, 0, 0], "y": [0, 1, 0] }` | `plane` |
| curve | curves | a NURBS, `{ degree, knots, points, weights? }` | `{ "degree": 1, "knots": [0, 0, 1, 1], "points": [[0, 0, 0], [10, 0, 0]] }` | `curve`, `curve/function`, `curve/line`, `curve/arc`, `curve/circle`, a transform's `geometry` |
| sketch | curves | a wire only, `"@sk.sketch"`: a solved sketch (its points and radii) | `"@sk.sketch"` | `sketch` |
| region | curves | a wire only, `"@sk.regions"`: a sketch's closed regions, taken in place of an outline ([Sketches](#sketches)) | `"@sk.regions"` | `sketch` |
| surface | surfaces and solids | a NURBS, `{ degreeU, degreeV, knotsU, knotsV, points, weights? }`, `points` a grid | see `test/fixtures/wires/types.graph.json` | `surface`, a transform's `geometry` |
| solid | surfaces and solids | a wire only, `"@node"` | `"@box"` | every solid node |
| mesh | surfaces and solids | a wire only | `"@mesh"` | `mesh/from-solid`, a transform's `geometry` |
| text | text and colour | a string, written in the `text` node | `"Rev A"` | `text` |
| colour | text and colour | `"#rrggbb"` | `"#b5653a"` | `colour` |

**The lattice.** Function, line, arc, circle and NURBS curves are all a `curve` on a wire (the node says which kind it
is; a pipe or a sweep sees only the curve). Curves, surfaces, solids and meshes are **geometry**: a port that takes
geometry takes any of the four, as the transforms' `geometry` port does. Nothing else is a subtype of anything else.

**Conversions (table version 1).** A wire fits a port of its own type as it is. A wire of another type fits only when
this table says so; a lossless conversion is applied by the compiler and the editor, a lossy one only by the node
named in the last column, which you place yourself. Nothing else converts: a number does not become an integer, a
point does not become a number, a curve does not become a surface. The editor and the evaluator read this one table,
and **the table is part of the format**: a row is not removed or changed, and a new row comes only with a new table
version, as a node type or a port kind would (see [Stability](#stability)).

| From | To | Lossless | What it does | Converter |
|---|---|---|---|---|
| point | vector | yes | the vector from the origin to the point | |
| number | domain | yes | the domain from 0 to the number | |
| integer | number | yes | the same value, as a number | |
| solid | mesh | no | the solid's faces meshed within a tolerance; the exact faces are lost | `mesh/from-solid` |

**The new nodes.** Value nodes give one value from their `value` port: `integer`, `boolean`, `text`, `colour`, `domain`
(category Values), `point`, `vector`, `plane` (Points), `curve` (Curves, a NURBS written out) and `surface` (Surfaces).
Curve nodes: `curve/function` (three expressions of `t`, as a pipe's x, y and z), `curve/line` (`from`, `to`),
`curve/arc` (`plane`, `radius`, `angles` in degrees) and `curve/circle` (`plane`, `radius`). `mesh/from-solid` ("Solid
to mesh", `of`, `tolerance`) is the explicit conversion of the table. A value node that gives a value and builds
nothing compiles to no parameter and no feature: it changes no model, only what its consumers take. A number node
wired into a `domain`, an integer wired into `primitive/box.width`: both are the table's lossless rows.

```json
"nodes": {
  "rail": { "type": "curve/function", "in": { "x": "20 * cos(2 * pi * t)", "y": "20 * sin(2 * pi * t)", "z": "30 * t" } },
  "tube": { "type": "freeform/pipe", "in": { "path": "@rail", "radius": 2, "samples": 24 } },
  "groove": { "type": "profile/sweep", "in": { "path": "@rail", "samples": 64 } }
}
```

(`test/fixtures/wires/curve-shared.graph.json`: one curve feeds a pipe and a sweep, each equal to the same node with its
own `x`, `y` and `z`.)

**The new ports.** Every one is optional and added beside released ports, so no document that was valid is changed
(`test/fixtures/wire-baseline.json` records what every fixture compiled to, and builds, before the phase; a test builds
each again and compares).

* **`path`** on `freeform/pipe`, `profile/sweep` and `profile/sweep2`, and **`path2`** on `profile/sweep2`, take a
  curve in place of `x`, `y`, `z` (and of `x2`, `y2`, `z2`). A curve and the ports it replaces together are refused,
  naming the ports that would be ignored.
* **`outer`** on `profile/extrude` takes a closed curve in place of `profile`. It is taken only drawn in z = 0, and
  built exactly, with the extrusion standing at `z`: a **circle** (`curve/circle`, or `curve/arc` with numeric angles
  exactly 360 apart, also after a transform) whose radius and centre are numbers, built as the profile's own circle, so
  its faces are `{id}.bottom`, `{id}.top` and `{id}.outer.0`, as for the released profile, and its volume is exact; a
  **closed polynomial NURBS curve** of degree 1 to 3 without weights, with numeric points all at z = 0, built as the
  profile's own lines and cubics (a quadratic is raised to a cubic exactly), with faces `{id}.outer.k` for its
  segment k. Everything else is refused with the reason and what can be drawn: a circle off z = 0 (tilted, parallel at
  another height, or turned there by a transform) names z = 0; a radius, a centre or a plane given as an expression,
  including from a number node, is refused by name, because the model's profile holds numbers only; a NURBS curve off
  z = 0, rational, of degree above 3, or not closed; a line, an open arc and a function curve are not closed. The
  outline has no holes through `outer` yet. A circle turned about an axis other than z can leave floating point
  residue in its plane, so a circle turned 180° about x is refused although it ends in the same plane.
* **`geometry`** on `transform/move`, `rotate`, `scale` and `place`, an input beside `of` and an output beside `solid`
  (the output is `"@id.geometry"`; `"@id"` is the solid output, the first). A solid goes to `of` and comes out at
  `solid`, exactly as before. A curve, a surface or a mesh goes to `geometry` and comes out at `geometry` as the same
  kind: a curve is mapped exactly and keeps its kind (an arc stays an arc, a circle's radius grows by the absolute
  value of a scale factor, a function curve keeps its functions, a NURBS curve has its control points mapped); a surface
  has its control points mapped, so its image is exact; a mesh is kept as it is, with the map's rows, and mapped when
  it is drawn or exported. A point is not mapped, and a solid at `geometry` is refused, saying to wire it into `of`.
  Giving `of` and `geometry` together is refused. The editor shows the two as one port.

**How a pipe or a sweep samples a curve.** A consumer samples the curve at its own samples, with t from 0 to 1: a
function with `t` in its expressions; a line from + t (to − from); an arc and a circle at the angle a0 + t (a1 − a0)
in degrees from the plane's x axis towards its y axis (a circle runs once round, t = 1 where t = 0); a NURBS curve at
u = k[p] + t (k[m − p] − k[p]) over its knots, by the basis functions of the knot span that holds u (weighted sum over
the sum of weights times basis). A closed sweep takes t = i / samples, the first not repeated. So a curve shared by two
nodes equals the same curve written inline in each (to 1e-12, tested).

**Names.** A value is named by the id of the node that gives it, and behind a transform by the transform's id first:
`rail`, then `moved/rail` after a move, `turned/moved/rail` after another. A name never holds an index, so an edit
upstream (a radius, a length) changes the value and keeps its name (tested across three builds). A face's persistent
name keeps the rules of [A face name per triangle](#a-face-name-per-triangle).

**Values.** `Graph.values( doc, options )` gives every value a document's nodes give, apart from numbers and solids,
as `{ node, port, type, kind?, name, value?, error?, preview? }`, with `value` in the JSON form above and numbers
resolved: a plane `{ origin, x, y, z }` with unit axes at right angles; a curve as its exact NURBS (a line, an arc, a
circle and a NURBS curve) or `{ variable, x, y, z }` for a function curve; a mesh as `{ triangles }`, its count. A value that
cannot be evaluated has its own `error` and the others are still given. `view.preview` (a list of node ids, free-form
editor state like the rest of `view`) names the values to draw; an entry then holds `preview`, the data to draw it
(a curve's polyline, a surface's or a mesh's triangles, as typed arrays), within `tolerance` of the exact value
(default 0.1 mm, never below 0.001 mm). A preview is bounded: 20 levels and 65 536 vertices for a curve, 256 cells a
side for a surface, and the deviation it measured is reported. Display only: no node reads a preview.

**Failures.** A wire that cannot be taken, a value of the wrong form and a conversion that fails all throw a
`GraphError` of stage `"node"`, with the node and port, and a message that names the node, the port and both types
and says what to do next:

* `Graph: "id.port" takes a number, but "src.out" is a solid, and a solid cannot become a number; connect a number
  output instead`
* `Graph: "id.port" takes a mesh, but "src.out" is a solid; turning one into the other loses information, use a
  "mesh/from-solid" node`
* `Graph: "id.port" takes a plane, but the value is not one: a plane needs "y"; correct the value at "id.port"`
* `Graph: "id.port" takes a vector; converting "src.out" from a point failed: ...; change the value at "src.out" or
  connect another vector output`

**Limits.**

* **A pipe or a sweep follows a wired curve through its samples, not the exact NURBS.** The rail it builds is the
  cubic spline through the samples, as for a rail written as functions, and equals the inline form to 1e-12; it is
  not the curve itself. Following the exact curve is [#217](https://github.com/smor/nurbs-ts/issues/217): an option to
  be added to `freeform/pipe`, `profile/sweep` and `profile/sweep2`, with the sampled behaviour as its default, so
  every version 2 document builds the same. Its name must be one free on all three: `rail` already means open or closed
  on the sweeps, so it cannot carry the choice. Nothing in this version takes that name.
* **Revolve outlines and the sweeps' sections keep their JSON outline.** `profile/revolve` and the sections of
  `profile/sweep` and `profile/sweep2` take no curve wire, since an outline holds numbers; and `outer` of
  `profile/extrude` takes no holes. Curve outlines for them need lists and lacing: [#176](https://github.com/smor/nurbs-ts/issues/176).
* **Make component takes numbers only from outside.** Inside a component every typed literal works (a point, a vector,
  a plane, a curve, a surface, a colour, an integer, a boolean). From outside, a component takes numbers (an integer is
  copied in as a number), and a point, a vector, a plane, a curve or any other value that is neither a number nor an
  integer, wired into a component from outside, is refused: `Make component takes numbers only from outside, but "{node}"
  takes {a type} from "{source}", which is not selected: select it too, or leave "{node}" out`. A component's
  outputs are solids. Typed component inputs are [#218](https://github.com/smor/nurbs-ts/issues/218).
* **Text travels on wires only to a node's readout.** Text is one of the 15 types, with a value node and a readout;
  no port takes a text wire. The ports that hold text (`finish/round` `edges`, `finish/shell` `open` faces, the
  `expression` node's `expr`) keep their inline text, unchanged.
  Text has no consumer yet; [#219](https://github.com/smor/nurbs-ts/issues/219) gives it one.
* **Other limits.** A document's outputs are solids only. A reference `"@m"` to a transform is its solid output; write
  `"@m.geometry"` for the other. An arc that runs more than 360° apart has no exact NURBS: its value carries an `error`
  and its preview is still drawn. The report volume of a solid under a transform feature is that of its analysis mesh,
  not of its exact shell: read `Graph.massProperties` for the exact one.

### Outputs

`outputs` maps names to wires from solid nodes: `{ "flywheel": "@flywheel", "connecting-rod": "@connectingRod" }`.
Output names may also hold `-`, to match part names elsewhere, since they never appear in expressions. The first
output is the default. Every output is checked whichever one is evaluated, so a broken output is noticed even when
nobody asks for it.

### Evaluating

```js
import { Graph } from "nurbs-ts";

const g = new Graph();                                    // keeps its cache between calls
g.evaluate( doc );                                        // the first output
g.evaluate( doc, { output : "connecting-rod" } );         // another
g.evaluate( doc, { output : "connecting-rod", set : { rod : 90 } } );  // a number node set from outside
g.evaluate( doc, { output : "@bar" } );                   // any solid node, to preview it
g.evaluate( doc, { mesh : "print" } );                    // with an export mesh within 0.02 mm (r.export)
Graph.compile( doc, { output : "flywheel" } );            // the model document, without building it
```

`set` replaces the value of `number` nodes by id (any other node is refused) without changing the document. It is how
a project passes its own parameters (a 507 movement's `crank`, `rod`) into a part. Because evaluation is cached by
content, a part that does not read the parameter that changed is not rebuilt, and evaluating several outputs of one
document shares every feature they have in common.

`mesh` asks for an export mesh besides the result, tessellated from the result's exact shell within a tolerance
([booleans.md, Export mesh](booleans.md#export-mesh)): `"print"` (0.02 mm), `"view"` (0.1 mm, normals within 20°),
`{ chordal, angle?, maxEdge? }`, or `"analysis"` for the Boolean's own dense mesh as it is. It is an evaluation option,
not part of the document, so one document gives a print mesh and a viewer mesh. `r.export` holds the `mesh` (a closed
2-manifold), `faceNames` (the persistent name of each triangle's face), `faceOf` (the index of that face in
`r.result.faces`, which `Inspect.brep( r.result, title, { mesh : r.export } )` draws on), the `tolerance` and the
`deviation` measured.
An open result (its Booleans' mesh has open edges, as where a folded sweep cuts) has no exact shell: its export is
its own mesh, as it is (`tolerance` and `deviation` null), and the `export mesh` check fails, so the result is visual
with its checks and defects rather than an exception (#162).
The graph keeps each result's shell and meshes, so asking again, or for another tolerance, does not rebuild the shell.
A result that is one solid made from an exact shell (an extrusion), with nothing cut or rounded, uses that
shell itself, and reports its exact volume (#117).
A lattice output has no exact shell: its export is the lattice mesh itself (`r.lattice.mesh`, at the lattice's own
grid step), with every triangle named `lattice` and no deviation, whatever `mesh` asks for.

#### A face name per triangle

Every triangle a graph evaluation returns has the persistent name of the face it lies on. This is a contract: 507
colours, selects and reports parts by these names, so they are tested on every fixture (`test/testFaceNames.cjs`).

* **Where.** For the export mesh, `r.export.faceNames[t]` is the name of triangle `t` of `r.export.mesh`. For the
  analysis mesh, it is `r.faceNames[r.result.faceOf[t]]`. `r.faceIndex[name]` is the face a name stands for. No two
  faces of a result share a name.
* **What.** The grammar is [docs/model.md, "Persistent names"](model.md): `<feature>.<face>` for a primitive's face,
  behind transforms `<transform>/.../<feature>.<face>`, `round(<face>|<face>)` for a fillet,
  `corner(<face>|<face>|<face>)` for a corner, and `#1`, `#2`, ... for the pieces of one face a Boolean split.
* **Through components.** Every feature id of an instance carries the instance's id first ([Components](#components)):
  the connecting rod's bar in `crank2`, moved by `rod2`, is `rod2/crank2/bar/crank2/barShape.+x`. Two instances of one
  component never share a name.
* **Stable.** A name comes from the feature history, not from indices: changing a parameter keeps every name that still
  stands for a face. A lattice output's triangles are all named `lattice`.

Evaluation is deterministic: the same document, `set` and `mesh` give the same bytes (every vertex to the last bit,
the triangles and the face names) in every run, whatever the graph evaluated before, on every machine and supported Node
version. Nothing in the library draws random numbers: where an algorithm only needs to avoid a symmetric split, it
takes a value hashed from its inputs (`src/core/Jitter.ts`). Nothing calls the engine's `Math.sin`, `Math.exp`, `Math.pow` and the
other transcendental functions either, which ECMAScript leaves to each engine to approximate (V8's `Math.pow(x, 6)`
changed in its last bit between Node 22.15 and Node 24, and moved a vase's mesh, #270): they come from `src/core/Fdlibm.ts`,
ports of fdlibm (Sun Microsystems, 1993) built only from + − × ÷ and `Math.sqrt`, which IEEE 754 rounds correctly, so
they give the same bits everywhere, within 1 ulp of the exact value. Integer powers, `^` and `pow` in expressions
included, take fdlibm's pow like any other exponent (the owner's decision on #270). ESLint refuses those `Math` functions and `**` in `src/`. `test/testDeterminism.cjs` builds ~92's crank and rod and
507's slotted block in two processes and compares them with hashes checked in (`test/fixtures/mesh-hashes.json`); a
change that moves a mesh on purpose regenerates them with `node test/support/meshHash.cjs`.

#### Failures

A document that cannot be evaluated throws a `GraphError` (exported with `Graph`), whose message is written for a
person and whose fields say where, for a caller to report (`test/testGraphErrors.cjs`):

| Field | |
|---|---|
| `stage` | `"document"`: the document as a whole (its version, a top-level key, an output, a `set`); `"node"`: a node's own definition (its type, a port, a wire, an expression); `"build"`: building the solid failed |
| `node` | the node at fault, as a path of ids through component instances: `crank1/disc` is the node `disc` inside the instance `crank1`; an instance itself, for its own inputs or a component pinned at another hash |
| `type` | the node's type (`primitive/cylinder`, `component`) |
| `port` | the port at fault, for a node's failure about one |
| `output` | the output at fault, for a document's failure about one |
| `cause` | for a build, the error from inside the kernel |

```js
try { g.evaluate( doc, { resolve } ); }
catch (e) { if (e instanceof GraphError) report( e.node, e.type, e.message ); }
```

A model document's own failures are `ModelError`s, with the `feature` at fault and its `type`.

### Components

Any graph document is a component: another document uses it through a node of type `component`, one instance per
node.

```json
"nodes": {
  "throw":  { "type": "number", "in": { "value": 25 } },
  "crank1": { "type": "component", "use": "crank.graph.json", "hash": "ab48366aa4f650ee" },
  "crank2": { "type": "component", "use": "crank.graph.json", "hash": "ab48366aa4f650ee",
              "in": { "crank": "@throw", "rod": "throw * 3" } },
  "rod2":   { "type": "transform/move", "in": { "of": "@crank2.connecting-rod", "y": 60 } }
},
"outputs": { "flywheel-1": "@crank1.flywheel", "rod-2": "@rod2" }
```

(`test/fixtures/formats/crank-pair.graph.json`.)

* **`use`** names the component's document. The library never reads files itself: the caller passes
  `resolve( use, from )` in the options, which returns the document (`from` is the `use` of the document the node is
  in, `null` at the top, so relative paths can be resolved). The same document may be used by any number of instances.
* **The document's own components.** `use: "#name"` is an instance of `components.name`, a graph document kept in
  the using document's top-level `components`. A file, a shared link or a browser's copy then carries its components
  with it, and nothing needs resolving. A component of the library has no library of its own: its own `"#name"`
  instances are of the same one, so components can use each other (not themselves). `Graph.hash` covers the library
  (each entry's hash, so moving a node inside a component does not change it); a document without one keeps the hash
  it had.

  ```json
  { "version": 2,
    "nodes": { "w": { "type": "number", "in": { "value": 40 } },
               "p": { "type": "component", "use": "#Plate", "in": { "w": "@w" } } },
    "outputs": { "plate": "@p.body" },
    "components": { "Plate": { "version": 2, "nodes": { "w": { "type": "number", "in": { "value": 10 } }, "...": {} },
                               "outputs": { "body": "@d" } } } }
  ```
* **`hash`** (optional, recommended for anything shared) pins the component's content: `Graph.hash( doc )`, which
  leaves out `meta` and `view`. If the component changed since, the instance is refused with both hashes in the
  message, so a change is noticed and accepted on purpose (update the hash), never picked up silently.
* **Inputs are the component's parameters**: its `number` nodes, by id. An instance sets them in `in` like any number
  input (a literal, an expression over its own document's number nodes, or a wire); those it leaves out keep the
  component's values.
* **Outputs are the component's outputs**, by name: `"@crank2.connecting-rod"` is a solid wire like any other, and can
  be an output of the using document (`"flywheel-1": "@crank1.flywheel"`).
* **Names nest.** Each feature of an instance is named after the instance first: `crank1/disc`, so its faces are
  `crank1/disc.top`, and through a transform every feature id on the path carries it (`part/cone/part/coneShape.side`).
  Edge and face patterns inside the component are renamed the same way, so a component's own fillets select the same
  edges in every instance. The instance's parameters become `crank1__crank` in the compiled model document.
* **What is refused:** a component that uses itself (directly or not), a `use` with nothing to resolve it, a
  `"#name"` the document's components do not have, a component of the library with a library of its own, a pinned
  hash that does not match, an input or an output the component does not have, `use` or `hash` on another node, and
  a number node whose id is already an instance's compiled parameter name (`crank1__rod`).
* **Limits.** A component whose output is a round can be moved, rotated and uniformly scaled, but not yet combined
  in a further Boolean, since a round is the last feature of a model (docs/model.md, "Limits", says why and what
  it would take); a lattice cannot be moved either. The node editor makes, edits and unpacks the document's own
  components (docs/visual-programming.md); an instance of a file (`use` a path) shows as a broken node there.

## Model document, version 1

The compiled form, and the format of `docs/model.md`, which explains each feature type. In short:

| Key | Required | Meaning |
|---|---|---|
| `version` | yes | `1` |
| `parameters` | no | named numbers or expressions over each other |
| `features` | yes | features by id: `box`, `cylinder`, `pipe`, `revolve`, `extrude`, `primitive`, `transform`, `union`, `intersection`, `difference`, `round`, `shell`, `lattice` |
| `output` | yes | the feature the model's solid is |
| `machine` | no | as in a graph |
| `certify` | no | prove every Boolean intersection complete (slower) |

A graph compiles to it this way: number nodes become parameters with the node's id; solid nodes become features with
the node's id; `primitive/box` and `primitive/cylinder` become the native `box` and `cylinder` features (placed on
z = 0, centred on the z axis), the other primitives `primitive` features; an expression input is kept in parentheses
(`"(h + 10)"`). The checked-in `*.models.json` fixtures lock this down: a change to the compiled form fails a test,
because it changes what saved files build.

## Stability

These rules let another project depend on the formats by path or by version and know what may break.

* **Within a version, changes only add.** A new node type, a new optional port, a new optional top-level key, a new
  option in a choice, a new output kind: allowed. Removing or renaming a node type or port, changing a port's kind,
  a default value, an option, or what a node builds: not allowed. Such a change needs a new version.
* **Defaults are part of the format.** A port left out takes its default, so changing a default changes saved
  files. That includes the catalogue's parameter defaults (`Catalog.ENTRIES`), which the primitive nodes take as
  theirs.
* **The ratchet.** `schema/graph.v2.schema.json` is generated from the registry (`npm run build && npm run schema`)
  and checked in. A test requires it to match the registry, and another requires every type, port, kind, option and
  default in it to be unchanged, so the file can only grow. Editing it by hand to get past that test is the same as
  lowering a gate (AGENTS.md).
* **A new version comes with an upgrade.** `Graph.evaluate` keeps reading the older versions it supports (model
  documents version 1 today), and a version 3 would come with a function that rewrites version 2 documents into it.
  A reader refuses a version it does not know rather than guessing.
* **Reading is strict.** Unknown keys at the top level, unknown node types and unknown ports are refused, not
  ignored, so a typo never builds something else silently. `meta` and `view` are the places for free-form data.

## Using the formats from another project

* Validate files without the kernel with any JSON Schema (draft 2020-12) validator. The schemas ship in the package
  (`nurbs-ts/schema/graph.v2.schema.json`). With Ajv, use `ajv/dist/2020` with `allowUnionTypes`.
* Validate and build with the kernel through `Graph` as above. Linking the repository by path works while both move
  together; the fixtures and schema tests here are what keeps that link safe.
* A `Graph` keeps everything it has built for as long as it lives, which is what makes switching outputs and
  parameters cheap. A batch build over many documents should use a new `Graph` per document, or per few, to bound
  memory.
* Motion, assemblies, bills of materials and hardware stay with the project: a graph describes the parts, and a
  project places them. Parts are built once and moved, never rebuilt per frame.

## Not yet in the format

These will be added without breaking version 2 documents:

* placements on outputs, and assemblies of placed instances, with a fit check;
* variants (named sets of a component's parameter values);
* imported parts (meshes pinned by hash);
* coloured or multi-material regions of a part (likely face-name patterns per output);
* patterns (circular and linear), revolving and twisting profiles, and surfaces made from curves;
* lists and lacing ([#176](https://github.com/smor/nurbs-ts/issues/176));
* pipes and sweeps that follow a wired curve exactly instead of through its samples
  ([#217](https://github.com/smor/nurbs-ts/issues/217));
* outputs of a type other than a solid;
* a port that takes text on a wire ([#219](https://github.com/smor/nurbs-ts/issues/219)) and a component input that
  takes a point, a curve or another typed value ([#218](https://github.com/smor/nurbs-ts/issues/218)).
