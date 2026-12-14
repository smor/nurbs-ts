# Joints in the kernel: a proposal

The proposal asked for in #152, built on the research in [joints.md](joints.md). Nothing here is implemented. It is
for reading and discussion first, as #152 asks. Section 9 lists the decisions it needs.

Written on 2026-11-28. The study was updated on 2026-12-14 (the constraints core of #320 and #321, the owner's decision
D2 on #197, the guards of #383, and the standards read from their specifications). This proposal was changed only where
the study contradicts it; each change is marked (changed 2026-12-14, [joints.md](joints.md) §7).

## 1. What it is for

A mechanism is parts joined at ports. The kernel should answer four questions about one, exactly, on the parts'
exact faces:

* **Placement**: where each part is, given how it is joined to the others.
* **Motion**: where each part is as the drivers change, along one branch, with dead points and toggles passed and
  logged (the owner's D2, 2026-12-12).
* **Inverse kinematics**: where the drivers must be for a part to be at a given place, with closed loops solved
  rather than written by hand.
* **Checks**: whether the joints are realised by the geometry (a pin fits its bore and is retained), and whether the
  posed parts stay clear of one another over a motion.

It should serve robots, furniture, toys and mechanisms alike. 507 is a test case.

It should **not** be a dynamics engine (no masses, forces over time or integrators), a tolerance-analysis tool or a
gear designer. Those are applications that use what the kernel provides.

## 2. What the kernel already has

* **Faces, edges and axes by name.** Every triangle of a result has a face name (`gear.outer.12`, `pin.tube`), and
  the exact shell has each face's surface and loops (docs/formats.md, "A face name per triangle"; `Graph.shellOf`).
* **Exact rigid transforms of shells.** A transform feature moves a shell exactly: affine maps keep its trims and
  edges exact (docs/model.md).
* **Queries on posed solids.** `Graph.clearance` measures the clearance and contact between two posed solids, and
  `Graph.closestApproach` gives the least distance over a motion with a guaranteed bound (docs/mechanics.md).
* **Mass properties** on exact shells.
* **Components.** One graph document can be used inside another, its names nested under the instance's id.
* **A solving core** (changed 2026-12-14, [joints.md](joints.md) §7): `packages/constraints` (#320, #321), built for
  sketches, joints and rigging: named unknowns and constraints, expressions with exact derivatives, exact elimination,
  Levenberg–Marquardt with minimum-norm steps, the soft constraint of dragging, and the diagnosis by SVD (freedom,
  free directions, dependent groups as fundamental circuits, rigid parts). Section 5 runs on it.

What is missing is a frame read from a named feature and a joint, and, in the core, angles and continuation (section 5).

## 3. Ports

A **port** is a frame (origin, z axis, x axis) on a part, read from one of the part's named features. Where a feature
has one obvious frame it gives that frame; an explicit offset handles the rest. The rules follow the research's
practice (Onshape's implicit mate connectors, build123d joints and BOSL2 anchors), made exact:

| feature | origin | z | x |
|---|---|---|---|
| cylindrical or conical face | on the axis, at the face's start, middle or end (`at`) | the axis | toward the face's seam |
| spherical face | the centre | `z` given, or the part's z | given, or the part's x |
| circular edge | the circle's centre | the circle's normal | toward the edge's start |
| planar face | its loop's centroid, or a named vertex | the outward normal | along its longest straight edge |
| straight edge | its start, middle or end | along the edge | from the edge's first face |
| vertex | the vertex | given | given |
| helical face (a thread) | on the axis | the axis | toward the helix's start |

A port may also take its origin from one feature and its z axis from another (the centre of a circular edge and the
normal of a face), which is how Onshape's mates are built in practice (changed 2026-12-14, [joints.md](joints.md) §7).

Each is computed from the exact surface or curve: a cylinder's axis comes from its NURBS form, not from a mesh fit.
It is therefore exact, and it follows the part's parameters (a bore that moves carries its port with it). A port is
declared on the part, where the part is defined, so every instance of a component carries the same ports.

In a graph document, ports are a new top-level block, keyed by the node they belong to:

```json
"ports" : {
  "crank.pin"  : { "on" : "crank.pin.tube", "at" : "start" },
  "crank.bore" : { "on" : "crank.hole0.0", "at" : "middle" },
  "rod.eye"    : { "on" : "rod.hole1.0", "at" : "middle", "offset" : { "rotate" : { "axis" : [0, 0, 1], "degrees" : 90 } } }
}
```

A port whose feature disappears (a switch turns the hole off) is an error that names the port. Shapes are never
guessed.

## 4. Joints, couplings, drivers

### Joints

A **joint** ties two ports, `a` and `b`. Its kind says which relative motions of b's frame within a's frame it allows.
Each motion is expressed in a's frame and has a named value:

| kind | values | allowed motion of b in a |
|---|---|---|
| `fixed` | none | identity |
| `revolute` | `angle` | rotation about z |
| `prismatic` | `travel` | translation along z |
| `screw` | `angle` (travel = lead · angle / 360) | rotation about z with translation along it |
| `cylindrical` | `angle`, `travel` | rotation about and translation along z |
| `spherical` | three angles (a rotation vector) | rotation about the origin |
| `planar` | `x`, `y`, `angle` | translation in the xy plane, rotation about z |
| `universal` | `angle1`, `angle2` | rotation about a's x, then about b's y |
| `contact` | the contact point's parameters on both faces | a named face of one part touching a named face of the other (section 5) |
| `cord` | none | the distance between two ports stays at most `length` (one-sided) |

These are the six lower pairs, fixed and universal, plus higher pairs as contact and the one-sided cord: the "in the
kernel" set from the research (section 6, "Which joint types"; section numbers of the 2026-12-14 version). Every joint
can carry:

* **`limits`**, per value: `[lower, upper]`, either end open, and optionally one-sided `stops` that act only once
  reached (a ratchet's tooth is a stop that moves with history; see History, below). Limits, stops and `cord` are
  **guards** in the sense of #383 (changed 2026-12-14, [joints.md](joints.md) §7): checked while editing, walls while
  dragging, active constraints along a motion when a passive freedom reaches them; a driven freedom that reaches one
  ends the motion with a named event, never a silent clamp;
* **`play`**: a radial and an axial clearance, given or read from the realising faces (section 6), for the checks.
  It is never solved as extra freedom (section 9, decision 4).

### Couplings

A **coupling** is an affine relation between joint values: `value(j2) = ratio · value(j1) + offset`. It is named by
what it models, which also tells the checks what to look for:

* `gear`: ratio = −z1 / z2 for external gears, +z1 / z2 for internal ones;
* `rack`: travel = pitch radius · angle (in radians);
* `belt`: ratio = r1 / r2, negated for a crossed belt;
* `mimic`: any affine relation.

A screw with its nut is a `screw` joint, not a coupling, because its lead belongs to the pair (as in STEP and
SDFormat).

A coupling, a screw's lead and a driver past one turn need the angle itself as an unknown (and, with angles as
unknowns, every loop row needs them too), and so sine and cosine in the core's expressions, which today allow only +, −, ×, ÷ and square root (decision 7) (changed 2026-12-14,
[joints.md](joints.md) §7).

### Drivers and ground

One part is `ground`. A **driver** gives a joint value as an expression of the document's numbers and of `t`, so a
motion is a document evaluated over `t`. Every other value is solved. The mechanism is **determined** when the drivers
fix all the freedoms that the solver finds. Otherwise the result says which freedoms are left free, the way CATIA
reports a mechanism that is not "simulable".

```json
"mechanism" : {
  "ground" : "frame",
  "joints" : {
    "j1" : { "kind" : "revolute", "a" : "frame.crank", "b" : "crank.bore" },
    "j2" : { "kind" : "revolute", "a" : "crank.pin", "b" : "rod.eye" },
    "j3" : { "kind" : "prismatic", "a" : "frame.guide", "b" : "slider.face", "limits" : { "travel" : [0, 40] } },
    "j4" : { "kind" : "revolute", "a" : "rod.small", "b" : "slider.pin" }
  },
  "couplings" : {},
  "drivers" : { "j1.angle" : "360 * t" },
  "start" : { "j3.travel" : 10 }
}
```

`start` gives a value near the wanted branch for the first solve (section 5). It is a hint, not a constraint.

### History

One-sided joints (cords, stops, contacts that can open) make a motion depend on its past: a slotted rod moves only
once the pin reaches the slot's end. The solver therefore runs a motion as a sequence in `t`, carrying from step to
step the active set (which one-sided constraints are closed) and the branch. A pose at one `t` alone is solved from
`start`. A pose along a motion is solved from the previous step's pose.

## 5. Solving

The method is the one the research found common to SolveSpace, Simscape and Modelica, with branch tracking added. It
runs on `packages/constraints`, the core the sketches use, with the additions of [joints.md](joints.md) §1.2
(changed 2026-12-14, [joints.md](joints.md) §7).

1. **Tree and loops.** The joints form a graph on the parts, with ground as the root. A spanning tree is taken that
   prefers lower pairs. Every part's pose is then the product of the tree joints' motions from ground: product of
   exponentials, exact, with no iteration (Brockett, 1984; Lynch and Park, 2017). The joints left over close
   **loops**.
2. **Residuals.** Each loop joint gives a residual: the relative transform of its two ports, mapped into the joint's
   allowed motion, should be the identity. That is 6 minus the joint's freedoms equations, written as coincidences of
   frames (a point on a point, an axis along an axis), polynomial in the sines and cosines of the joint values, not
   through the logarithm of SE(3), which needs an inverse cosine or an arctangent that the core does not have (changed
   2026-12-14, [joints.md](joints.md) §1.3 and §7). Each coupling gives one linear equation, each driver fixes a value, and each
   closed one-sided constraint gives one equation. The unknowns are the tree joints' values only (reduced
   coordinates), so a mechanism with no loop needs no solve at all.
3. **Newton, damped.** Levenberg–Marquardt on the residuals, starting from the previous pose (or from `start`), with
   the core's exact derivatives of expression trees (the same columns as the joint twists carried to the current pose,
   with no hand-written derivative and no finite differences) (changed 2026-12-14, [joints.md](joints.md) §7).
4. **Rank.** At each solved pose, an SVD of the Jacobian gives the **mobility** (the size of its null space less the
   drivers), the **free directions** (its null space, as joint-value directions), and the **redundant constraints**
   (rows beyond its rank). Redundancy is accepted when consistent, because every planar mechanism is
   overconstrained in space. An inconsistent system (residuals that do not vanish) is reported with the constraints
   at fault, named.
5. **Continuation.** Along a motion, each step predicts the next pose from the tangent of the solution curve (the
   null space of the Jacobian with the driver free), then corrects it by Newton. The step is halved when the
   corrector needs more than a few iterations or the pose moves too far. Keller's pseudo-arclength form (1977)
   follows the curve past a turning point of the driver (a rocker at its extreme) when the motion is not tied to a
   prescribed driver value (dragging, or running the mechanism along its curve). A prescribed driver value beyond its
   feasible range cannot be met: the motion stops there with a named event (the driver, its last feasible value, the
   pose), never a silent reversal.
6. **Branches** (changed 2026-12-14, [joints.md](joints.md) §7). A branch is identified by the sign of each loop's
   orientation determinant, carried from step to step. Two tests run at each step (Gosselin and Angeles, 1990): the
   Jacobian with respect to the solved values (the driver's column removed) losing rank marks a **dead point** (their
   type II), where the driver can no longer move the mechanism; the rate of an output with respect to the driver passing
   through zero marks a **toggle** or limit position (their type I), where the output stops and turns back (names
   corrected 2026-12-14, second reading pass, [joints.md](joints.md) §2). The first alone misses the second (a
   slider-crank driven by its crank keeps a full-rank loop Jacobian at alignment while its slider stops). The type
   depends on which joint drives. Following the owner's decision D2 (2026-12-12, on #197), the mechanism **continues**
   along its configuration curve, as the real one does, and the report **logs** each passage with its pose, its driver,
   its type and the branch taken; nothing is chosen silently. Where two branches really cross (a bifurcation), the rule
   for which one to follow is the one #331 fixes for sketches, and a document can name the branch it wants per loop
   (`"through" : "crossed"`). Typing a value while editing keeps the drawn side instead (D1).
7. **Inverse kinematics.** IK is the same solve with a **target** added (a port of one part at a given frame, or a
   point on a given point or line) and named drivers freed. An underdetermined IK takes the least-norm step from the
   current pose (Levenberg–Marquardt does this naturally) and reports the freedoms left over.
8. **Contacts.** A `contact` joint between faces F (part a) and G (part b) adds the contact point's parameters
   (u, v on F, s, w on G) as unknowns. The residuals say the two points coincide and the normals are opposite. These
   are evaluated on the exact NURBS faces, the same alternating projections that `Clearance` uses. A contact is
   one-sided: it is active while the solve would make the parts penetrate, and released when its multiplier would
   pull (the active-set rule of section 2 of the research, from Pfeiffer and Glocker, 1996). A pin in a slot is a
   pin face in contact with either slot wall. A cam follower is the follower's face in contact with the cam's.

The output at each solved pose is a transform per part, plus a report: mobility, free directions, redundant
constraints, active one-sided constraints, the smallest singular value per loop, and the branch signs.

## 6. Realised joints

This is where the kernel adds what CAD does not (section 7 of the research). A joint can say which faces realise it,
or the kernel can infer them from its ports: a revolute between a port on `pin.tube` (a cylinder) and a port on
`crank.hole0.0` (a bore). From those faces the kernel checks, at the solved pose, exactly:

* **Alignment.** The faces' axes coincide (for a revolute or cylindrical joint) or the planes coincide (for planar
  and prismatic joints), to the joint's tolerance.
* **Fit.** The clearance is bore radius minus pin radius. Negative is interference, zero is a press fit. It can be
  compared with an ISO 286 fit if one is named (`"fit" : "H7/g6"`), with a grade and nominal size from the radii.
* **Bearing length.** The overlap of the two faces along the axis. It gives the tilt in play, about 2c / L radians,
  and a short bearing is reported against its diameter.
* **Retention.** For each direction along the axis, the faces that stop the pin (a head, collar, shoulder or
  circlip) and the gap to them. A direction with none is a free **lift**, which is reported. This is 507's lift check,
  now read from the faces.
* **Friction.** Given μ, the friction circle's radius μ r. The pressure-angle check (section 7) reports a load line
  through a joint that passes inside its friction circle: self-locking, as with 507's lever on a bare screw shank.

A joint with no realising faces is still solved; these checks then say "not realised".

## 7. Posed solids and checks along a motion

* **Posed solids out.** For each part, at a pose, the kernel returns the part's exact shell under its transform.
  This is the same exact transform as the `transform` feature, so posed parts are operands of Booleans (a part cut by
  another at its extreme position) and of the clearance queries.
* **Interference over a cycle.** `Graph.closestApproach` needs a motion and a rate bound for each solid. A
  mechanism's motions come from the solver as transforms over `t`, and a rate bound comes from the Jacobian: the
  joint rates times the twists' reach over the part's box, bounded over each step by the solver's own step control.
  Every pair of parts that no joint relates is then checked over the cycle, and the least clearance and its time are
  reported, each with its guarantee.
* **Pressure angle at a contact,** exactly: the angle between the contact normal (from the faces) and the driven
  part's velocity at the contact point (from the solver's tangent). No nudging is needed.
* **Dead points and toggles** met on the cycle, from step 6 of section 5.
* **Mobility against intent.** The document can state the mobility it expects (`"mobility" : 1`), and a different
  rank is reported. This replaces hand-declared exceptions (a riding pawl's 2 freedoms, a redundant gear train's 0)
  with a measured value.

These checks are the shape's own. They fit the idea, raised in the thread, of checks carried with the shape.

## 8. Phases

Each phase is usable on its own and comes with tests, docs and a 507 case.

1. **Ports and tree placement.** Ports from named features, then the joints `fixed`, `revolute`, `prismatic`, `screw`,
   `cylindrical`, `spherical`, `planar` and `universal` in a tree, with drivers. Parts are posed by product of
   exponentials, and posed solids come out. This needs no solver. Test: a hinge, a lead screw with its nut, a robot
   arm.
2. **Loops.** Residuals, damped Newton, rank (mobility, free directions, redundancy), couplings, limits as guards,
   and continuation with branch signs and logged dead points and toggles, on `packages/constraints` and shared with
   #331 (changed 2026-12-14, [joints.md](joints.md) §7). Test: a slider–crank (both branches), a
   slot whose pin can switch branch (507's ~203), Bennett's linkage (rank finds M = 1 where the count says −2), and a
   gear train with an idler.
3. **Contacts and one-sided constraints.** `contact` on exact faces, `cord`, stops, active sets carried along a
   motion, and pressure angles. Test: a cam and follower, a pin in a slot with lost motion, a ratchet's pawl, and a
   cord that cannot push (507's ~159).
4. **Realised joints.** Alignment, fit, bearing length, retention, friction circle, and interference over a cycle.
   Test: a pawl tipping within its bore's play (507's ~80), and a lever clamping on a bare shank (507's ~78).
5. **Exchange.** Export of the mechanism to STEP AP242 kinematics (ISO 10303-105 pairs with ranges, links tied to the
   parts' shapes, and a pose as pair values), and to URDF or SDFormat where the mechanism is a tree or has loops
   SDFormat allows. Couplings and one-sided joints that a format cannot carry are listed as such, not dropped
   silently. (changed 2026-12-14, [joints.md](joints.md) §7): STEP through AP242 Domain Model XML, the form the
   CAx-IF's recommended practice tests, with the exact geometry in Part 21; glTF with the solved motion as core
   animation, and, once `KHR_physics_rigid_bodies` is ratified, its limits for the lower pairs (the mapping table of
   [joints.md](joints.md) §7). Screws, couplings and contacts go to glTF as solved motion only. No USD export (the
   roadmap's decision).

## 9. Decisions to take

1. **Where the mechanism lives.** In the graph document (`ports` and `mechanism` blocks, with `t` as a document
   number), or in a document of its own that refers to a graph document's outputs. The first keeps one file. The
   second keeps the solid graph free of motion. I recommend the first, with the solids unchanged by the mechanism: the
   mechanism only poses them.
2. **Ports from names only, or from feature selectors too.** Names follow the parameters, so ports stay put;
   CadQuery's selectors (`>Z`) are shorter but can jump when a parameter changes. I recommend names only.
3. **Higher pairs as contact only, or with special kinds** (a cam, gear-teeth contact). I recommend contact only in
   the kernel: a cam is its shape. Gear teeth are checked by clearance over the cycle, while the gear coupling gives
   the motion.
4. **Play: a check only, or solved freedom.** Solving play makes every revolute a small planar joint and the system
   much larger. I recommend reading play for the checks (tilt, lift, clearance band) in phase 4, and solving it only
   if a case needs it.
5. **Branch policy at a toggle:** decided (changed 2026-12-14, [joints.md](joints.md) §7). The owner's decision D2
   (2026-12-12, on #197): a driven mechanism continues through a dead centre or a toggle and logs each passage with
   the branch taken; section 5, step 6, follows it.
6. **Graph nodes.** A `mechanism/pose` node (a part at a `t`) that other nodes can use, so posed parts can feed a
   Boolean (a cutter at its end positions). This is useful, but it ties the solid graph to the mechanism, so its
   inputs would need care to avoid cycles.
7. **Sine and cosine in the shared core** (changed 2026-12-14, [joints.md](joints.md) §1.3 and §7). The real choice:
   **angles as unknowns** (the reduced coordinates of step 1), with sine and cosine as expression nodes of
   `packages/constraints`, needed in every loop row and not only in couplings (evaluated with the library's
   deterministic fdlibm port, #270, so the same bits come out everywhere; those rows then fall outside the exact
   witness's polynomial domain, #333, which says so); or **a pair (c, s) per revolute** with c² + s² = 1, which keeps
   loop rows polynomial but adds an unknown and a row per revolute, changes the diagnosis's free directions, and still
   cannot write a coupling of general ratio or a driver past one turn. The study recommends the first: couplings need
   the angles anyway, and the report stays in joint values. It changes code that sketches share, so it is the owner's
   decision.
