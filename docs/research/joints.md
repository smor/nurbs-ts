# Joints: what the literature and practice say

Research for #152, so that the proposal that follows it ([joints-proposal.md](joints-proposal.md)) can be judged
against it. The first version was written on 2026-11-28 (commit 80d5c49). This version, of 2026-12-14, takes the
recent constraints work into account first (the owner's words, 2026-12-14: "it's a bit old, so maybe we should take
recent research we did for constraints into account first") and reads the standards from their specifications. The
study is a research document with no kernel code (the owner's decision, 2026-12-14). Building anything from it needs a
new issue that links #152.

**What was not read in full.** The owner's decision of 2026-12-11 asks for the whole literature read before anything
is designed. This version does **not** meet it yet. Read in full: the project's constraints work, and the joint parts
of the standards (`KHR_physics_rigid_bodies`, `OMI_physics_joint`, `KHR_animation_pointer`, USD Physics' joints, URDF).
Read in part, as the Sources list marks each: glTF 2.0 core (its animation chapter), `KHR_interactivity`,
`KHR_collision_shapes`, the B-rep proposals (`KHR_brep`, `KITTYCAD_boundary_representation`, `UsdSolid`), the rest of
USD Physics, SDFormat 1.12 (through a reading tool), MJCF, the PhysX USD schema, ISO 10303-105 (its published schema
index only), the CAx-IF practice, and the Onshape and JoinABLe dataset papers. Cited only, not read in this version:
ISO 10303-242 itself; the classic theory and the CAD and engine documentation of sections 2 and 3 (Reuleaux, Grübler
and Kutzbach, Bennett, Gogu, Ball and Hunt, Denavit and Hartenberg, Gosselin and Angeles, Allgower and Georg, Keller,
Pfeiffer and Glocker, Flores, Kramer, Hoffmann et al., Otter et al.); and the newer works cited for a single point
(Breiding and Timme, Müller 2009, Wohlhart 1996, Nocedal and Wright, Madsen et al., and the others the Sources list
marks "cited"). Whether to read them before the proposal is built on is the open question of this PR for the owner.

Sources are cited inline (author, title, venue, year, or a specification's name, organisation, version and date). The
list at the end says, for each one, whether it was read in full, in part, or only cited, and why. 507's practice is a
test case here, not a source: what it does is listed at the end of #152.

## What changed since 2026-11-28

* **A new section 1, "Joints on the constraints solver".** `packages/constraints` (#320, #321) now exists and was
  built to serve joints too. The section says what joints reuse as it is, what they add (rigid-body unknowns, angles,
  continuation through dead centres as decided in D2 for #331, one-sided constraints as the guards of #383), and one
  finding the first version could not see: the core's expressions have no sine or cosine, on purpose, and joints with
  angles as unknowns need them in every loop row, as gear, belt, rack and screw couplings do (section 1.3).
* **The branch rule is now the owner's.** The first version and the proposal said "stop at a toggle and report". The
  owner's decision D2 of 2026-12-12 (on #197, for #331) says a driven mechanism continues through a dead centre or a
  toggle and logs each passage. The study now follows D2, and the proposal is corrected (section 7).
* **The standards were read from their specifications** (section 4), with the five hypotheses of the 2026-12-11
  comment answered one by one (section 5). The main corrections: `KHR_physics_rigid_bodies` moved from PR 2257 to PR
  2424 and is a review draft, not ratified; it has no joint types at all, only limits on axes, so it is not "the same
  vocabulary" as USD Physics; it cannot express a screw pair; the tested route for STEP kinematics is AP242 Domain
  Model XML, not entities added to our Part 21 file; `KHR_interactivity` is ratified and could run a closed-form
  mechanism live in a viewer.
* **STEP kinematics is richer than the first version said.** ISO 10303-105:2019 has pairs with motion coupling
  (gear, rack and pinion, screw, and a linear flexible element on a pinion for belts and cables) and actuated pairs; the
  CAx-IF AP242 XML practice adds two- and three-joint couplers. The first version named only gears and racks: it missed
  the screw pair and the flexible element.
* **SDFormat has `mimic`** (since version 1.11), and its screw pitch is `screw_thread_pitch` in metres per turn
  (since 1.10); the old `thread_pitch` is deprecated.
* **Recent data on what people really join.** Two studies of large CAD datasets (Onshape mates, Fusion 360 joints)
  confirm the port as a frame read from B-rep entities, and say that 62 % of mates are fixed ones (section 3).
* **The proposal is changed only where the study contradicts it** (section 7 lists each change).

## Summary

1. **Joints build on the constraints core; they do not need a second solver.** The system of named unknowns and
   constraints, the exact elimination, Levenberg–Marquardt with minimum-norm steps, the soft constraint of dragging,
   the SVD diagnosis with free directions, fundamental circuits and rigid parts are what joints need (section 1).
2. **Three things must be added**, each already planned or decided elsewhere: (a) unknowns for rigid motions and
   angles, which need sine and cosine in the expressions, in every loop row when the angles are the unknowns (a change
   to the shared core, so a decision for the owner);
   (b) continuation along a motion, through dead centres and toggles, logged, as D2 decided and #331 builds for
   sketches; (c) one-sided constraints (limits, stops, cords, contacts) as the guards of #383: checked while editing,
   walls while dragging, and active constraints carried from step to step along a motion.
3. **No exchange standard carries what the kernel adds**: ports tied to named faces, play, retention, one-sided
   joints, contacts on exact faces. Each standard carries a part of the rest, and the mapping is a table per format,
   not one shared vocabulary.
4. **For exact exchange with CAD, STEP kinematics (ISO 10303-105, AP242) is the only candidate.** It carries lower and
   higher pairs, couplings, ranges, actuation and motions, tied to the parts' shapes. Its tested route is AP242 Domain
   Model XML pointing at exact geometry, and readers support only some pairs.
5. **For showing a mechanism, glTF is right**: core animation replays a solved motion exactly enough (a revolute turns
   exactly between keyframes when the node's origin is on its axis), `KHR_physics_rigid_bodies` can carry the lower
   pairs and their ranges for a physics viewer once it is ratified, and `KHR_interactivity` could drive a closed-form
   mechanism live. Couplings, screws and contacts stay baked into the animation.

## The five hypotheses of 2026-12-11

| # | hypothesis | verdict | the passage that decides it (section 5, one subsection per hypothesis) |
|---|---|---|---|
| [1](#hypothesis-1-khr_physics_rigid_bodies-expresses-our-lower-pairs-and-limits-without-loss) | `KHR_physics_rigid_bodies` joints (limits, drives) express our lower pairs and limits without loss | **overturned in part.** Revolute, prismatic, cylindrical, spherical, planar, universal and fixed can be composed from its limits; a screw pair cannot, a signed range past half a turn has no clear meaning, and the joint is a force model for a physics engine. Status on 2026-12-14: review draft (PR 2424), not ratified | "Rather than defining explicit types of connections, joints are composed of simple primitive limits"; the registry lists it as "Review Draft" |
| [2](#hypothesis-2-usd-physics-and-khr_physics-share-joint-types-and-parameters) | USD Physics and `KHR_physics` use the same joint types and parameters | **overturned as stated; a mapping exists.** Both join two bodies through two local frames and have per-axis drives with the same law, but USD has typed joints in degrees and `KHR_physics` has no types, in radians | USD: `PhysicsRevoluteJoint` … "Units: degrees"; `KHR_physics`: "joints are composed of simple primitive limits" |
| [3](#hypothesis-3-higher-pairs-and-couplings-have-no-standard-gltf-form-and-go-as-baked-motion) | higher pairs and couplings have no standard glTF form, so they go as baked motion | **confirmed** for glTF (neither `KHR_physics_rigid_bodies` nor `OMI_physics_joint` has a coupling or a contact pair), with one way out: `KHR_interactivity` can compute a coupling live | `KHR_physics` joint object: limits and drives only; no other property |
| [4](#hypothesis-4-step-ap242-kinematics-beats-gltf-for-exact-exchange-of-mechanisms) | STEP AP242 kinematics fits our STEP export better than glTF for exact exchange of mechanisms | **confirmed in part**: it is the only standard that carries pairs, couplings and ranges tied to shapes, but the tested route is AP242 XML (not our AP214 Part 21 file), the pair frames lose the face they came from, and readers support only some pairs | CAx-IF, *Recommended Practices for AP242 XML Kinematics* 1.3 (2025): pair frames written as absolute positions; per-system support notes (read through a reading tool, so paraphrased) |
| [5](#hypothesis-5-khr_interactivity-and-khr_animation_pointer-can-drive-a-mechanism-live) | `KHR_interactivity` and `KHR_animation_pointer` could drive a mechanism live | **confirmed for closed-form mechanisms, open for general ones.** `KHR_interactivity` is ratified, has trigonometry, quaternions, a tick event and writes to node transforms; a loop solver would have to be rewritten as a behaviour graph. `KHR_animation_pointer` still replays keyframes | `KHR_interactivity`: "Complete, Ratified"; `event/onTick`, `pointer/set`; `KHR_animation_pointer`: "animating arbitrary glTF properties" from keyframes |

## 1. Joints on the constraints solver

The sketch track (#197) built the solver core as `packages/constraints` on purpose for sketches, joints (#152) and
rigging (#313) ([sketches-proposal.md](sketches-proposal.md) §3.8 and §4; [constraints.md](../constraints.md)). The
first version of this study was written before it. This section says how joints build on it. It was read from the
code (`packages/constraints/src`, all nine files), its documentation, its tests' titles, the plan and literature notes
of #197 (`plans/sketches/` in the project files, in French: `sketches-plan.md`, `sketches-literature.md`,
`github-plan.md`), `docs/research/sketches.md` and `sketches-proposal.md`, and issues #197, #320, #321, #331 and #383
with their comments.

### 1.1 What joints use as it is

* **A system of named unknowns and named constraints, in document order** (`System`). A joint's equations, a
  coupling, a driver and a limit are named constraints of one system, so every line of the report names a joint the
  user wrote. Document order decides which constraint of a redundant group is "the one too many" (the later one), as
  for sketches.
* **Expressions with exact derivatives** (`Expr`, after SolveSpace's): the Jacobian is exact, with no finite
  differences. The proposal's §5 wanted Jacobian columns written by hand as joint twists; the expression trees give
  the same exact columns with no hand-written derivative, so the proposal now uses them (section 7).
* **Exact elimination with its register** (`Elimination`). A fixed joint value (a driver at one instant), a coupling of
  ratio 1 that makes two values one unknown, a part welded to ground: merges and fixes, eliminated with no equation
  and no tolerance, and their redundancies (a value fixed twice) named in the register.
* **One numerical method**: Levenberg–Marquardt with minimum-norm steps from the recorded start, QR on the augmented
  matrix, no fallback, every residual reported. For joints the start is the previous pose along a motion, or the
  document's `start` hint (proposal §4). The minimum-norm step is what an under-determined inverse kinematics needs:
  a solution near where the mechanism was. Each damped linearised step is the least-norm one; the total motion is not
  guaranteed to be the least possible (Lynch and Park, *Modern Robotics*, 2017, §6.2, describe the same least-norm
  step for redundant arms).
* **The soft constraint of dragging** (`drag`): pulling a part of a mechanism with the mouse is the same weighted
  minimum-norm step, never stored. Its test already drags a four-bar's crank pin out of reach: the pin stops on its
  circle.
* **The diagnosis at the solved point** (`diagnose`, #321): the rank of the full Jacobian by SVD with a named relative
  threshold, the freedom, free directions split into displacements and flexions (Foufou and Michelucci 2012), dependent
  groups as fundamental circuits in document order, redundant or in conflict, returned whole, never a chosen culprit.
  This is exactly the mobility and redundancy report the first version asked for (section 2, "Mobility": mobility as
  the nullity of the constraint Jacobian). A planar four-bar built in space has three redundant rows; they come out as
  redundant groups, which is normal and is not an error. Bennett's linkage would come out with freedom 1 where the
  Grübler–Kutzbach count says −2.
* **Rigidity questions** (`fixedRelative`, `rigidParts`): "are these two parts fixed relative to each other?" is the
  question "do these parts form one body?" that an assembly asks, and the maximal rigid parts are the bodies a
  mechanism really has. The four-bar test already gives its four bars.
* **Determinism**: only correctly rounded operations, fixed loop orders, the same bits on every run, nothing random.

### 1.2 What joints add

1. **Rigid-body unknowns.** A sketch has points in a plane; a mechanism has parts in space, each a rigid motion
   (SE(3), six freedoms). Two writings are possible:
   * **reduced coordinates**: the unknowns are the joint values (an angle per revolute, a travel per prismatic), and a
     part's pose is the product of its tree joints' motions from ground (the proposal's §5). A tree needs no solve at
     all; only loops give equations. A free direction then reads directly as joint motions ("j3 turns, j4 slides").
   * **maximal coordinates**: the unknowns are each part's position and orientation (a unit quaternion and a point, as
     SolveSpace writes its 3D entities), and every joint is a set of polynomial rows between two frames. Every joint is
     then a row group of the report, so a circuit can name tree joints too, and rigid parts are directly parts.
   Both fit the core. The study recommends reduced coordinates, as the proposal does: fewer unknowns, exact trees, and
   readable free directions; a circuit always contains at least one loop joint, coupling or driver, which is what the
   user needs to look at. Maximal coordinates stay the fallback if the build finds the reduced diagnosis harder to
   explain. This is for the build issue to confirm on its test cases.
2. **Angles in the expressions** (section 1.3).
3. **Motions to give the diagnosis.** The package knows no geometry: the client gives the infinitesimal motions of the
   whole (for a sketch, two slides and a turn). For a mechanism with ground there are none; a floating mechanism gives
   the six motions of SE(3), written in the reduced coordinates of its root.
4. **Continuation through dead centres** (section 1.4).
5. **One-sided constraints** (section 1.5).
6. **Units in one matrix.** A joint system mixes radians and millimetres in its columns. The diagnosis scales rows to
   unit length but not columns, so a rank threshold can depend on the unit of length when angles and travels mix. The
   build must scale angle columns by a named characteristic length (for example the mechanism's size) and test that
   the rank does not change when the model is scaled by a million, as #321's test already does for sketches.

### 1.3 A finding: the core has no sine or cosine

The core allows only +, −, ×, ÷ and square root, on purpose: IEEE 754 rounds them correctly, so every engine gives the
same bits, and every equation stays a polynomial or a square root of one, which the exact witness of #333 will evaluate
in a finite field. "An angle enters an equation through its cosine and sine, computed by the caller"
(`packages/constraints/src/Expr.ts`). That is enough for sketches, whose angles are given values.

It is not enough for joints, and the choice of unknowns decides how far it falls short:

* **Angles as the unknowns** (the reduced coordinates recommended in section 1.2). A part's pose is a product of
  rotations and translations, so every loop row is built from the sines and cosines of every revolute in the loop:
  trigonometry in every row, not only in couplings.
* **A pair (c, s) per revolute, with c² + s² = 1** (the usual writing of algebraic kinematics: C. W. Wampler and A. J.
  Sommese, "Numerical algebraic geometry and algebraic kinematics", *Acta Numerica* 20, 2011). Every loop row is then
  polynomial and the core suffices for it. But each revolute adds an unknown and a unit-circle row, so the counts and
  the free directions change: a free direction is a tangent to the circle, which must be turned back into "j3 turns"
  for the report, and the circle rows join the circuits.
* Either way, a **coupling** is linear in angles (a gear θ₂ = −(z₁/z₂) θ₁, a belt, a rack x = r θ, a screw's travel =
  lead · θ / 2π), which is not algebraic in (c, s) for a general ratio, and a **driver past one turn** (a crank turned
  ten times, a screw driven through many turns) needs θ itself.

**The study recommends angles as unknowns, with sine and cosine as expression nodes** of the core, evaluated with the
library's deterministic port of fdlibm (#270) so that the same bits come out on every engine. Reasons: couplings and
multi-turn drivers need the angles anyway, so (c, s) would only add a second writing beside them; the report stays in
joint values, which is what the user wrote; and the row and unknown counts stay those of the mechanism. The cost: loop
rows leave the exact witness's polynomial domain (#333), which then says so for those rows. Residuals are written as
coincidences of frames (a point on a point, an axis along an axis), polynomial in the sines and cosines, never through
the logarithm of SE(3), which would need an inverse cosine or an arctangent (proposal §5, step 2, changed). The (c, s)
writing stays the fallback if the witness must cover mechanisms.

**It changes shared code** (`packages/constraints`, used by sketches), so it is an owner's decision for the build
issue (decision 7 of the proposal), not something this study decides.

### 1.4 Branches: continuation through dead centres (D2, #331)

**The owner's decision D2, 2026-12-12** (on #197): "a mechanism driven through a dead centre or a toggle continues,
following its configuration curve, and each passage is logged with the branch taken (#331)". Typed dimensions keep the
drawn side (D1); motion does not. #331 builds this for skeleton sketches and is "shared with the joints work".

For joints this means:

* Along a motion, the solve is a **continuation**: predict the next pose from the tangent of the solution curve (the
  kernel of the Jacobian with the driver free, which the diagnosis already computes), correct it by the core's
  Levenberg–Marquardt, and keep the step small enough to stay on the same branch (E. L. Allgower and K. Georg,
  *Introduction to Numerical Continuation Methods*, SIAM, 2003). Where the driver itself turns back (a rocker driven
  by its angle at its extreme), pseudo-arclength steps along the curve pass the turning point (H. B. Keller, "Numerical
  solution of bifurcation and nonlinear eigenvalue problems", in *Applications of Bifurcation Theory*, Academic Press,
  1977).
* A **dead centre or a toggle** needs two tests (C. Gosselin and J. Angeles, "Singularity analysis of closed-loop
  kinematic chains", *IEEE Transactions on Robotics and Automation* 6(3), 1990, types I and II): the Jacobian with
  respect to the solved values (the driver's column removed) losing rank, where the driver can no longer move the
  mechanism; and the rate of an output with respect to the driver passing through zero, where the output stops and
  turns back. The first alone misses the second: a slider-crank driven by its crank keeps a full-rank loop Jacobian at
  the aligned pose while its slider stops. Under D2 the mechanism passes it as the real one would, and the report
  logs the pose, the type and the branch taken (the orientation signs before and after). The first version and the
  proposal said "stop and report"; that contradicted D2 and is corrected.
* A **bifurcation**, where two branches really cross (a parallelogram linkage folding into an antiparallelogram), is
  not a dead centre: there the continuation must choose. D2 says the passage is logged with the branch taken; the rule
  for which one (the branch whose tangent is closest to the incoming one is the usual choice) is for #331 to fix and
  for joints to share. A document can still name the branch it wants, per loop (proposal §5.6).
* For a one-freedom planar linkage decomposable into a tree, the Handbook of Geometric Constraint Systems Principles
  (M. Sitharam, A. St. John, J. Sidman (eds.), CRC, 2018, chapter 10) gives the exact structure of the configuration
  curve when the driver is a distance between two points not joined by a bar: closed intervals whose ends are the
  aligned positions, where orientations can change and only there. #331 uses it; joints can use it for their planar
  loops.

### 1.5 One-sided constraints: the guards of #383

**The owner's decision, 2026-12-13** (on #383): agreement with the whole proposal of guards, "a new kind of constraint
that limits instead of fixing". A guard removes no freedom; while editing it is checked after the solve and a violated
guard is a named error; while dragging it becomes a wall, active at its bound and released when the drag pulls away.
#383 routes "rolling, cam follower, no collision over a motion" to #331 and to joints.

Every one-sided joint of this study is a guard:

* a **joint limit** (a range on a joint value) and a **stop**;
* a **cord or a belt** that cannot push (a distance at most its length) and a **band** that must stay taut (the
  elastic-band addition on #383, 2026-12-13: length above its rest length, stretch under its safe maximum);
* a **contact** that can open (a follower on its cam, a pin against a slot's end): the gap stays at least zero.

What joints add to guards is **history**. Along a motion, a guard reached by a passive freedom becomes active (an
equality for the next steps, the active-set rule of Pfeiffer and Glocker 1996, section 2) and is released when its
multiplier would pull; the active set is carried from step to step, which is how lost motion in a slotted rod works. A
guard reached by a **driven** freedom (the driver asks for more than the limit allows) cannot be passed: the motion
stops there with a named event, never a silent clamp. The margin of each guard along the motion, and the tightest
one, are the report #383 asks for ("severity and margins").

### 1.6 What stays out of the core

The core stays without geometry. Ports (frames read from named faces), the realised-joint checks (fit, bearing length,
retention, friction circle), contacts evaluated on exact NURBS faces and the clearance along a motion belong to the
kernel's geometric layers, which give the core expressions and motions, as `packages/sketch` does for sketches.

## 2. Theory

Kept from the first version, re-checked against the sources where noted, with the constraints work and recent
work added. The classic references of this section were not re-read in full this time (see Sources); the claims kept
are the standard ones of the field.

### Kinematic pairs (Reuleaux)

F. Reuleaux, *Theoretische Kinematik* (1875; *The Kinematics of Machinery*, trans. A. B. W. Kennedy, Macmillan,
1876) treats a machine as a chain of links joined by **pairs**: two elements, one on each link, that keep each other
in contact and so allow only some relative motions. The classification still used:

* **Lower pairs** touch over a surface, and the two elements are the same surface seen from both sides. There are
  exactly six, because only six surfaces can slide on themselves (the surfaces invariant under a subgroup of the
  rigid motions):

  | pair | surface | freedoms | motion subgroup |
  |---|---|---|---|
  | revolute (turning) | surface of revolution | 1 (turn) | rotations about a fixed axis |
  | prismatic (sliding) | general prism | 1 (slide) | translations along a fixed direction |
  | screw (helical) | helicoid | 1 (turn and slide tied by the lead) | screw motions of one pitch |
  | cylindrical | circular cylinder | 2 (turn, slide) | rotations and translations along one axis |
  | spherical | sphere | 3 (turns) | rotations about a fixed point |
  | planar | plane | 3 (two slides, one turn) | the planar motions |

  The surface fixes the motion. A revolute pair's elements can be any surface of revolution about the axis: a pin in
  a bore, a cone in a cone. A spherical pair's can be a ball in a socket. That is why a lower pair can be **realised
  by named faces**: a cylinder and its bore, a plane on a plane.
  J. M. Hervé, "Analyse structurelle des mécanismes par groupe des déplacements", *Mechanism and Machine Theory* 13
  (1978), recasts the six pairs as the subgroups of the displacement group SE(3) that are generated by one surface,
  and builds mobility on that group structure.
* **Higher pairs** touch at points or along lines: a cam and its follower, gear teeth, a wheel rolling on a rail, a
  ball between two plates, a pin in a slot. Their relative motion is not a subgroup: it depends on the shapes in
  contact, and the contact can be lost. Reuleaux pairs the elements so that contact is kept by form (a closed pair:
  a pin in a slot of its width) or by force (an open pair: a follower held on its cam by a spring or by gravity).
* **Tension and compression organs** (Reuleaux's *Zugorgane* and *Druckorgane*): belts, cords, ropes and chains carry
  only tension; fluids in a cylinder carry only compression. They are one-sided by nature (see below).

Two refinements matter for a kernel. First, the **universal (Hooke) joint**, the **constant-velocity joint** and the
**gear pair** are not Reuleaux pairs but are offered by every CAD and multibody tool as single joints: they are
assemblies of pairs (two revolutes for the universal joint) or a coupling between two revolutes (a gear pair). Second,
a pair is a contact between two **elements**, not between two parts: one part has as many elements as it has places
where it meets others. That is what CAD now calls a mate connector or a port.

### Mobility

The **Chebychev–Grübler–Kutzbach** count (M. Grübler, "Allgemeine Eigenschaften der zwangläufigen ebenen
kinematischen Ketten", *Civilingenieur* 29, 1883; K. Kutzbach, "Mechanische Leitungsverzweigung", *Maschinenbau* 8,
1929) gives the degrees of freedom of a mechanism of n links (ground included) and j joints, joint i with f_i
freedoms:

  M = 6 (n − 1 − j) + Σ f_i in space, and M = 3 (n − 1 − j) + Σ f_i in the plane.

507's planar formula, M = 3(n − 1) − 2·lower − higher, is the plane case with f = 1 for a lower pair and f = 2 for a
higher pair.

The count assumes every constraint independent. It fails both ways:

* **Overconstrained mechanisms** move although the count says they cannot. G. T. Bennett, "A new mechanism",
  *Engineering* 76 (1903): a spatial four-bar of revolutes with skew axes and the right proportions has M = 1, though
  the count gives −2. P. F. Sarrus (1853): two hinged chains of three parallel revolutes, in two planes, guide a plate
  in a straight line, M = 1 against a count of 0. Any planar linkage built in space is overconstrained: a planar
  four-bar of revolutes counts as −2 in space, though it moves. So does a parallelogram linkage with a redundant
  bar, which the count gives as rigid even in the plane.
* **Redundant and singular configurations** lose or gain freedoms at particular poses: a four-bar in its folded
  position, a slider–crank at a dead point.

The remedy in the literature is to replace counting by **rank**: the mobility at a pose is the dimension of the kernel
of the constraint Jacobian (the velocities the constraints allow), and the number of redundant constraints is the
number of rows less its rank. G. Gogu, "Mobility of mechanisms: a critical review", *Mechanism and Machine Theory* 40
(2005), reviews the published counting formulas and their failures; G. Gogu, "Chebychev–Grübler–Kutzbach's criterion
for mobility calculation of multi-loop mechanisms revisited via theory of linear transformations", *European Journal
of Mechanics A/Solids* 24 (2005), restates mobility through the ranks of the joints' twist spaces; J. Angeles,
*Fundamentals of Robotic Mechanical Systems* (Springer, 4th ed. 2014), presents it as the nullity of the loop-closure
Jacobian. Rank at one pose is local: it can be higher at a singular pose than nearby, so the rank must be taken at a
generic pose (or at several), and a drop in rank along a motion is itself a finding (a dead point, a branch point).

The practical form, used by SolveSpace, FreeCAD's PlaneGCS and Simscape (below): build the residuals of all
constraints, take their Jacobian at the current pose, and report the rank, the free directions (the kernel) and the
redundant rows (found by a rank-revealing QR or SVD). This is now built: `packages/constraints` computes the rank by
SVD at the solved point and returns the redundant rows as fundamental circuits in document order (#321, section 1).

Two refinements from the constraints work and later literature. First, the sketch research found the same lesson for
sketches ("counting is not enough, the rank decides", [sketches.md](sketches.md), "Structural and geometric states
differ"), and the Handbook's chapter 23 (A. St. John) gives a structural count for bodies joined by CAD constraints, a
[3,3] count checked by a pebble game, with two written gaps (point–point coincidences between bodies, and blocks rigid
only in context); it can explain a redundancy structurally, but the rank stays the authority. Second, some mechanisms
change mobility from one branch to another (kinematotropic mechanisms, K. Wohlhart, "Kinematotropic linkages", in
*Recent Advances in Robot Kinematics*, Kluwer, 1996), so mobility is a property of a pose and a branch, not of the
mechanism; A. Müller, "Generic mobility of rigid body mechanisms", *Mechanism and Machine Theory* 44(6), 2009, defines
the mobility that holds at almost every pose. The report must therefore give the rank where the mechanism is, and
log where it changes.

### Screw theory

R. S. Ball, *A Treatise on the Theory of Screws* (Cambridge, 1900): every rigid motion is, at any instant, a turn
about an axis with a slide along it, a **twist** (a screw with a pitch and an amplitude); every system of forces on
a body reduces to a force along an axis with a couple about it, a **wrench**. A twist and a wrench are **reciprocal**
when the wrench does no work on the twist. K. H. Hunt, *Kinematic Geometry of Mechanisms* (Oxford, 1978), and J. K.
Davidson and K. H. Hunt, *Robots and Screw Theory* (Oxford, 2004), give the uses:

* A joint allows a **twist system** (a revolute: the one twist of pitch 0 on its axis; a screw: the twist of pitch
  equal to the lead over 2π; a cylindrical: two twists), and transmits the **reciprocal wrench system** (a revolute
  carries every force through its axis and every couple square to it).
* The twists a chain of joints allows are the span of its joints' twists; the motions a closed loop allows are the
  intersection of its two branches' spans. Mobility and its loss at singular poses come out as dimensions of these
  spans: this is the rank method above in geometric form.
* Statics falls out of the same algebra: the wrench a joint must carry, the friction couple it can resist, the
  direction a contact can push (a one-sided wrench).

In matrix form a twist is an element of the Lie algebra se(3), a 6-vector (ω, v), and a motion is its exponential:
R. W. Brockett, "Robotic manipulators and the product of exponentials formula", *Mathematical Theory of Networks and
Systems* (1984); R. M. Murray, Z. Li, S. S. Sastry, *A Mathematical Introduction to Robotic Manipulation* (CRC,
1994); K. M. Lynch and F. C. Park, *Modern Robotics* (Cambridge, 2017).

### Joint frames: Denavit–Hartenberg and product of exponentials

* **Denavit–Hartenberg** (J. Denavit and R. S. Hartenberg, "A kinematic notation for lower-pair mechanisms based on
  matrices", *Journal of Applied Mechanics* 22, 1955) attaches a frame to each link so that each joint is four
  numbers (two offsets, two angles) between consecutive z axes. It is compact, but the frame placement is forced by
  the axes, it is ill-conditioned for parallel axes (the common normal is undefined), and it assumes a serial chain.
  The "modified" convention (J. J. Craig, *Introduction to Robotics*, 1986) moves the frames but keeps the limits.
* **Product of exponentials**: each joint is a twist in a reference pose, and the pose of the chain is
  e^{ξ1 θ1} ··· e^{ξn θn} M. Any frames, any axes, no special cases; joints of any pitch (screws) fit the same
  form. Lynch and Park make it the default; it is what a solver differentiates, since the Jacobian columns are the
  joint twists carried to the current pose.
* **What CAD does instead**: frames on features. A mate connector in Onshape, a joint origin in Fusion 360, a `Joint`
  location in build123d, an anchor in BOSL2 is a full frame (origin and three axes) placed on a part's face, edge,
  vertex or axis, with a convention for which axis a joint turns about (z in all four). A joint is then "make frame A
  of part 1 coincide with frame B of part 2, up to the joint's motion". This is DH's purpose without its
  restrictions, and it is what lets a joint follow the geometry it is placed on.

### Branches, singularities, dead points and toggles

A closed loop's constraint equations have, for a given driver value, several solutions: the **assembly modes** or
**branches** (a four-bar's open and crossed forms, a slider–crank's two elbow positions). C. W. Wampler and A. J.
Sommese, "Numerical algebraic geometry and algebraic kinematics", *Acta Numerica* 20 (2011), show how to find all of
them (a planar four-bar has two; the general Stewart platform forward problem has 40, M. Raghavan, *Journal of
Mechanical Design* 115, 1993). C. Gosselin and J. Angeles, "Singularity analysis of closed-loop kinematic chains",
*IEEE Transactions on Robotics and Automation* 6 (1990), classify the poses where a loop changes character by the
two Jacobians of its input–output relation:

* **Type I (dead point)**: the output cannot move for some input velocity (a slider–crank with the crank and rod in
  line: the crank turns, the slider does not).
* **Type II (toggle)**: the input cannot move although the output can, and a small input force holds a large output
  load (a toggle clamp, a knee press); at such a pose the mechanism can switch branches.
* **Type III**: both at once, for special proportions.

Tracking one branch through a motion is **continuation** (E. L. Allgower and K. Georg, *Numerical Continuation
Methods*, Springer, 1990; *Introduction to Numerical Continuation Methods*, SIAM, 2003): step the driver, predict the
pose from the tangent of the solution curve, correct by Newton, and keep the step small enough that the corrector
stays in the same basin. A branch point is where the Jacobian drops rank; there the predictor must choose, and a
solver that only re-solves from the last pose may jump. 507's slot at ~203 that let a pin toggle onto a second branch
is this case. Pseudo-arclength continuation (H. B. Keller, 1977) steps along the curve's arc length instead of the
driver, so it passes turning points of the driver (a crank–rocker's rocker reverses) without failing.

**What a mechanism does at a dead point or a toggle is now the owner's decision D2** (2026-12-12, on #197): it
continues along its configuration curve, as the real mechanism does, and each passage is logged with the branch taken.
The first version proposed stopping instead; section 1.4 says how joints follow D2.

**All the assembly modes at once.** Continuation follows one branch. To list every assembly mode of a loop (to show the
user the other ways the mechanism can be put together, or to check that a document's branch exists), homotopy
continuation finds all isolated solutions of the polynomial loop equations (Wampler and Sommese 2011; P. Breiding and
S. Timme, "HomotopyContinuation.jl: a package for homotopy continuation in Julia", *International Congress on
Mathematical Software*, 2018). Written in Study's kinematic mapping, a rigid motion is a point of a quadric in seven
dimensions and the constraints of lower pairs are polynomial (M. L. Husty and H.-P. Schröcker, "Algebraic geometry and
kinematics", in *Nonlinear Computational Geometry*, Springer, 2010). This is a later tool for the editor, not a need of
the first build: the sketch research reached the same conclusion for sketches (the locus method shows a mechanism's
other positions, [sketches-proposal.md](sketches-proposal.md) §3.8).

### One-sided constraints and complementarity

A contact pushes and never pulls; a cord pulls and never pushes; a stop stops one way. Each is an inequality on a
gap g(q) ≥ 0 with a force λ ≥ 0 that acts only when the gap is closed, λ g = 0: a **complementarity** condition.
F. Pfeiffer and C. Glocker, *Multibody Dynamics with Unilateral Contacts* (Wiley, 1996); R. W. Cottle, J.-S. Pang
and R. E. Stone, *The Linear Complementarity Problem* (Academic Press, 1992). In time-stepping dynamics:
D. E. Stewart and J. C. Trinkle, "An implicit time-stepping scheme for rigid body dynamics with inelastic collisions
and Coulomb friction", *International Journal for Numerical Methods in Engineering* 39 (1996); M. Anitescu and F. A.
Potra, "Formulating dynamic multi-rigid-body contact problems with friction as solvable linear complementarity
problems", *Nonlinear Dynamics* 14 (1997).

For kinematics (no forces, no time), the same idea gives **active sets**: a one-sided constraint is either active
(an equality) or not (ignored), and the solver switches it on when its gap would go negative and off when its
multiplier would go negative. A follower settled "by least motion" on its cam (507's `settle`) is a minimisation
with the contact as an inequality, which is this. History-dependent lost motion (a slotted rod that only moves once
the pin reaches the slot's end) is the same with the active set carried from the previous pose. Since 2026-12-13 these
inequalities have a name in this project: the **guards** of #383 (section 1.5). Active-set handling of bounds in least
squares is textbook (J. Nocedal and S. J. Wright, *Numerical Optimization*, 2nd ed., Springer, 2006, chapter 16).

### Clearance (play), friction at joints, compliance

* **Play.** A real revolute is a pin in a bore with a radial clearance c: the pin's centre moves within a disc of
  radius c, and the joint has two small extra freedoms (and, if the bore is short, tipping freedoms). P. Flores,
  J. Ambrósio, J. C. P. Claro and H. M. Lankarani, *Kinematics and Dynamics of Multibody Systems with Imperfect
  Joints* (Springer, 2008), model it either as a massless link of length c (the pin on the bore's wall, kinematics)
  or as contact with a penetration law (dynamics). The tilt within the play of a bore of length L is about 2c / L
  radians, which is what tips a pawl in 507's ~80.
* **Fits.** ISO 286-1:2010 and 286-2:2010 give the tolerance grades (IT) and fundamental deviations that define a
  fit (H7/g6 for a running fit, H7/p6 for a press fit) and so the least and largest clearance of a pin in its bore.
  A kernel that knows the pin's and the bore's exact radii knows the nominal clearance; the fit adds the band.
* **Friction at a revolute.** With friction coefficient μ and journal radius r, the reaction can be anywhere on a
  line tangent to the **friction circle** of radius ≈ μ r about the pin's centre (classic: J. J. Uicker, G. R.
  Pennock and J. E. Shigley, *Theory of Machines and Mechanisms*, Oxford, 5th ed. 2017). A load whose line passes
  inside the friction circle cannot turn the joint: this is self-locking, and it is how a lever on a bare screw shank
  clamps (507's ~78).
* **Friction at a prismatic pair** gives the **tipping couple**: a slider of length L with a load offset by e jams
  when e / L exceeds about 1 / (2μ) (the "drawer rule" of guide design).
* **Compliance**: a joint as a stiff spring (a bushing in vehicle models, a flexure in precision mechanisms). It
  turns an overconstrained mechanism into a solvable one, at the price of a stiffness parameter. Flexure joints
  (S. T. Smith, *Flexures*, Gordon and Breach, 2000; L. L. Howell, *Compliant Mechanisms*, Wiley, 2001) are joints
  whose motion is bending: a printed living hinge is one.

## 3. CAD practice

### SolidWorks

Mates constrain one part's entity to another's (a face, edge, vertex, axis or plane) and are solved together.
Three families (SolidWorks help, "Mates"):

* **Standard**: coincident, parallel, perpendicular, tangent, concentric, lock, distance, angle.
* **Advanced**: profile center, symmetric, width, path (a point of one part along a curve), linear/linear coupler,
  and **limit** distance and angle (a range rather than a value).
* **Mechanical**: cam (a face along a cam's closed loop of tangent faces), slot (a pin or a slot in a slot), hinge
  (concentric plus coincident, with an angle limit), gear (a ratio between two rotations), rack and pinion, screw
  (revolutions per length), universal joint.

A hinge is two standard mates bundled. A gear mate couples rotations without touching teeth: the geometry is not
checked, only the ratio. Motion is a separate add-in (Motion Study: animation, basic motion with contact and
springs, and Motion Analysis, a multibody solver). Redundant and conflicting mates are reported ("over defined").

### Onshape

A **mate connector** is a frame (origin and axes) on a part, placed explicitly or inferred implicitly from a face, an
edge or a vertex (the centre of a circular edge, the centroid of a face). Every mate is between two mate connectors,
which makes the connector the unit of reuse: the same connector serves several mates, and a connector can be
defined in the part's own Part Studio, so it travels with the part (Onshape help, "Mate connectors").

Mates: fastened, revolute, slider, planar, cylindrical, pin slot, ball, parallel, tangent, width. Each has the degrees
of freedom it leaves (revolute: rotate about the connector's z), and optional **limits** on them. **Relations** couple
two mates: gear, rack and pinion, screw, linear. Mates can be **solved** in the assembly (drag) and **animated** (one
degree of freedom, or a relation chain). A "mate value" is a named variable that can be driven, which is how a
configuration sets a pose.

### Fusion 360

**Joints** between two joint origins (frames snapped to geometry, or placed between two pieces of geometry): rigid,
revolute, slider, cylindrical, pin-slot, planar, ball. **As-built joints** take the parts where they already are and
only declare the motion; ordinary joints move one part to meet the other. **Joint limits** (min, max, rest) on each
freedom. **Motion links** couple two joints' values (a ratio, for gears and rack and pinion). **Contact sets**
declare which bodies stop each other when dragged (collision as a one-sided constraint, computed on the fly).
**Motion study** drives joints over time.

### Creo and CATIA

* **Creo Mechanism** (PTC help, "Connections"): connections pin, slider, cylinder, planar, ball, weld, bearing (a
  ball sliding along a line), general (any constraint set), 6DOF, gimbal and slot; then cam–follower connections,
  gear pairs, belts and 3D contacts as separate entities; servo motors as drivers. A connection is a predefined
  constraint set placed on named references, the same idea as a mate connector.
* **CATIA DMU Kinematics** (Dassault documentation): joints revolute, prismatic, cylindrical, screw, spherical,
  planar, rigid, point–curve, slide–curve, roll–curve, point–surface, universal, constant-velocity, gear, rack and
  cable; a mechanism is "simulable" when its degrees of freedom are all driven by commands. Every Reuleaux pair, and
  most higher pairs, as a named joint type.

### Open tools

* **FreeCAD Assembly** (the built-in workbench since FreeCAD 1.0, 2024, with the Ondsel solver, OndselSolver): joints
  fixed, revolute, cylindrical, slider, ball, distance, parallel, perpendicular, angle, rack and pinion, screw,
  gears and belt, between **joint connector** frames placed on features. Before it, three workbenches showed three
  approaches: **A2plus** (constraints between features, its own iterative solver), **Assembly3** (constraints solved
  by SolveSpace's solver), **Assembly4** (no solver at all: each part is placed by attaching its local coordinate
  system to another's, an explicit tree of frames).
* **SolveSpace** (J. Westhues): a parametric 2D/3D CAD whose solver is Newton's method on all constraint residuals
  with a least-squares step for under-constrained systems, after a symbolic pass that eliminates trivial equations.
  It reports the remaining degrees of freedom and, when a system is inconsistent or redundant, which constraints are
  at fault, from the rank of the Jacobian. Its solver is a reusable C library (libslvs), used by Assembly3.
* **PlaneGCS** (FreeCAD's sketcher solver): residuals of 2D constraints minimised by DogLeg, Levenberg–Marquardt or
  BFGS; a QR decomposition of the Jacobian finds redundant and conflicting constraints and the free parameters.

### Code-CAD, closest to how this project works

* **build123d** (`Joint` classes, build123d documentation "Joints"): `RigidJoint`, `RevoluteJoint`, `LinearJoint`,
  `CylindricalJoint` and `BallJoint`, each a named frame attached to a part (`part.joints["name"]`), with ranges
  (`angular_range`, `linear_range`). `joint_a.connect_to(joint_b, angle=...)` moves the second part so that the
  joints meet, at a joint value. Placement is explicit and directional (no solver): an assembly is a tree of
  `connect_to` calls. Joint types are restricted to which pairs can connect (a revolute connects to a rigid joint).
* **CadQuery assemblies** (CadQuery documentation, "Assemblies"): constraints `Point`, `Axis`, `Plane`,
  `PointInPlane`, `PointOnLine`, `Fixed`, `FixedPoint`, `FixedAxis`, `FixedRotation`, between named features of
  named parts (`"part@faces@>Z"` selectors), solved together as a least-squares problem (it uses CasADi with IPOPT).
  There are no joints with freedoms: constraints fix the assembly; motion is changing a parameter and re-solving.
* **OpenSCAD BOSL2** (`attachable()`, anchors, `attach()`, `position()`, `orient`, `spin`): each shape declares named
  anchors (a point, a direction and a spin, so a frame) on its own geometry, and children are placed by anchor:
  `attach(TOP) cyl(...)`. Pure placement, no motion, no solver; the anchors are the ports.

### What people really join: two studies of CAD data

Two recent studies read large sets of real assemblies, and both bear on ports.

* B. Jones, D. Hildreth, D. Chen, I. Baran, V. G. Kim and A. Schulz, "AutoMate: a dataset and learning approach for
  automatic mating of CAD assemblies", *ACM Transactions on Graphics* 40(6), 2021: 92,529 unique Onshape assemblies with
  541,635 unique mates. Fastened mates are 62.1 %, revolute 12.7 %, planar 11.8 %, slider 5.3 %, cylindrical 5.1 %,
  parallel 1.8 %, ball 0.6 %, pin slot 0.5 %. Every mate is between two "mating coordinate frames", each defined by two
  B-rep entities of the part: one gives the origin (a centre, a centroid, a mid point, a point at the top, middle or
  bottom of an axis), the other the z axis (a plane's normal, a cylinder's axis), and the frames are referenced to the
  topology, not stored as coordinates.
* K. D. D. Willis et al., "JoinABLe: learning bottom-up assembly of parametric CAD joints", *CVPR* 2022: a joint dataset of
  19,156 joint sets holding 32,148 joints between 23,029 Fusion 360 parts (its separate assembly dataset has 8,251
  assemblies), each joint axis defined by B-rep faces and edges of each part (a circle's
  centre and normal, for example), between faces and edges of any kind.

What they confirm: a port is a frame read from the part's own B-rep entities, often from two of them (one for the
origin, one for the axis), and the frame follows the topology. What they add: most joints are fixed ones (placement,
not motion), and a few joint kinds cover nearly every real mate. Their limit: both learn to guess joints; they say
nothing about solving or checking them.

### Geometric constraint solving

* **Degrees-of-freedom analysis**: G. A. Kramer, *Solving Geometric Constraint Systems: A Case Study in Kinematics*
  (MIT Press, 1992). Each body has 6 freedoms; each constraint removes some; an action table says, for each kind of
  constraint on partly fixed bodies, how to satisfy it in closed form. Mechanisms are solved by a plan of such
  actions, not by global iteration, which is fast, exact and explains itself; it fails on systems with no such
  plan (they need a numerical step).
* **Decomposition and DR-planning**: C. M. Hoffmann, A. Lomonosov and M. Sitharam, "Decomposition plans for
  geometric constraint systems, part I: performance measures for CAD" and "part II: new algorithms", *Journal of
  Symbolic Computation* 31 (2001). Split the constraint graph into rigid clusters solved separately and assembled,
  recursively; the plan (the DR-plan) also locates under- and over-constrained parts. J. Owen, "Algebraic solution
  for geometry from dimensional constraints", *ACM Symposium on Solid Modeling* (1991), is the 2D precursor
  (D-Cubed's DCM, the solver inside several commercial CAD systems, descends from it).
* **Newton–Raphson on residuals**: the general method, used by SolveSpace, PlaneGCS, CadQuery and Simscape. It needs
  a start close to the answer (the current pose, which an interactive tool always has), and gives the Jacobian for
  rank analysis for free. Its weaknesses are the ones above: no control of the branch, and slow or failed
  convergence near singular poses. Levenberg–Marquardt and DogLeg damp it.

Every system above that offers motion combines the three: closed-form steps where a joint fixes a part outright, a
numerical solve for loops, and a rank check to say what is free and what is redundant.

The sketch research (#197, [sketches.md](sketches.md)) read this literature in full for 2D, and two of its conclusions
carry over to joints. Owen's top-down decomposition and Fudos and Hoffmann's bottom-up reduction solve the same class
of problems, and their plans do not depend on the dimensions, so they can be computed once and replayed; and in 3D
there is no small set of constructive patterns (Hoffmann and Joan-Arinyo count hundreds, some of degree 12 or 16), so
a 3D mechanism stays numerical with the rank deciding, and closed forms are kept for sequential placements (a tree of
joints, which needs no solve) and for loops that a document writes in closed form
([sketches-proposal.md](sketches-proposal.md) §3.8).

## 4. Formats and standards

Each specification below was read from its own text on 2026-12-14 (the Sources list says how much of each). Where a
passage decides something, it is quoted.

### glTF 2.0 core animation

The glTF 2.0 specification (Khronos, §3.11 "Animations") animates node properties by keyframes: "glTF 2.0 supports
animating node properties, such as transforms and morph target weights", with channels whose `path` is
`"translation"`, `"rotation"`, `"scale"` or `"weights"`, and samplers that interpolate keyframes (linear, with
spherical linear interpolation for rotations, step, or cubic spline). It "defines only storage of animation keyframes",
no runtime behaviour, and nothing about joints or constraints.

What this means for a mechanism:

* One node per part, nested as the mechanism's tree (each part under the part it is jointed to), with each node's
  origin on its joint's axis. Then a revolute's motion between two keyframes is a rotation about the node's origin, and
  spherical linear interpolation between two rotations about the same axis turns about that axis at a constant rate:
  the interpolated motion is exactly a revolute's, as long as two keyframes are less than half a turn apart. A
  prismatic joint is exact the same way (linear translation along its axis).
* A part that closes a loop (a four-bar's coupler) moves by a general rigid motion; linear translation with spherical
  rotation between keyframes only approximates it, so the export must sample the motion finely enough for a stated
  error. The solver's residuals bound the error only at the sampled poses: interpolating the joint values of two valid
  poses can open a closed loop between them. A bound between keyframes is unresolved; the exporter will have to
  measure the loop's closure at the midpoints and refine until it is under the stated error.
* Couplings, contacts and drivers do not exist in the file: only the solved trajectory.

### `KHR_physics_rigid_bodies` and `KHR_implicit_shapes` / `KHR_collision_shapes`

**Status on 2026-12-14.** The extension registry (`extensions/README.md` on glTF's main branch) lists
`KHR_physics_rigid_bodies` as **"Review Draft"**, at **PR 2424**, with `KHR_collision_shapes` as a review draft at PR
2370. PR 2424 says it obsoletes PR 2257, the one the 2026-12-11 comment named. The README at PR 2424's head still
says "Status: Draft" and still depends on `KHR_implicit_shapes` (sphere, box, cylinder, capsule, plane), which its
author says was split out so that other future extensions can reuse the shapes. It is **not ratified**. Its
contributors come from Microsoft, Godot, Meta and Cesium.

**What a joint is.** "A `node` may have a `joint` property, which describes a physical connection to another object …
Rather than defining explicit types of connections, joints are composed of simple primitive limits, which can be
composed to build complex joints." A joint has:

* **two attachment frames**: the joint's own node and a `connectedNode`, each placed relative to its rigid body;
* **limits**, each on a set of `linearAxes` or `angularAxes` (0, 1, 2 for the frame's x, y, z) with `min`, `max` and
  optional `stiffness` and `damping` (infinite stiffness by default: a hard limit). The number of axes decides the
  meaning: one linear axis keeps a signed distance from a plane, two keep a distance from a line, three a distance from
  a point; one angular axis limits the twist about it, two keep the rotation inside a cone about the remaining axis;
* **drives**, each on one axis, linear or angular, in `force` or `acceleration` mode, with "force … proportional to
  `stiffness * (positionTarget - positionCurrent) + damping * (velocityTarget - velocityCurrent)`", and a `maxForce`.

Its own example: "a hinged door can be constructed by … a 3D linear limit with zero maximum distance, a 1D angular limit
with `min`/`max` describing the swing of the door …, and a 2D angular limit with zero limits about the remaining two
axes." Units are metres and radians. The appendix gives the measure of each limit; the twist limit is
2 arccos of the twist part of the relative quaternion, which is not signed in an obvious way and cannot count turns.

**What it is for.** "This extension defines a set of properties which may be added to glTF nodes, making them suitable
for rigid body dynamics simulation", and "the same asset is very likely to behave differently in different simulation
engines". Bodies have masses (or are kinematic), drives are springs, limits can be soft. It is a physics description,
not an exact kinematic one.

**Interaction with the object model.** Limits' `min`, `max` and drives' targets are mutable properties, so
`KHR_animation_pointer` can animate them and `KHR_interactivity` can set them; it also adds behaviour-graph nodes for
impulses, ray casts and trigger events.

### `OMI_physics_joint`

The Open Metaverse Interoperability Group's extension (stage 1 proposal, by the author who also contributes to
`KHR_physics_rigid_bodies`; known implementation: a Godot add-on) has the same shape: a joint node, a `connectedNode`,
document-level joint settings made of `limits` (`linearAxes`, `angularAxes`, `min`, `max`, `stiffness`, `damping`) and
`drives` with the same force law. It names "special cases" (weld, pin, hinge, slider) for converting to an engine's optimised joints
or as a friendly name to show a user. It differs from the Khronos draft in one point of meaning, not only of detail:
its two- and three-axis limits restrict each axis separately ("restrict the translation … on two axes"), while
`KHR_physics_rigid_bodies` limits a distance from a line or a point and an angle within a cone; an exporter writing
both must convert, not copy. Otherwise (defaults of ±infinity, a hinge written as an angular limit with equal min and
max) it is a predecessor and a sibling of the Khronos draft.

### `KHR_animation_pointer` and `KHR_interactivity`

* **`KHR_animation_pointer`** is "Complete, Ratified by the Khronos Group". It "provides a standardized way of
  animating arbitrary glTF properties according to the glTF 2.0 Asset Object Model": a channel targets a JSON pointer
  instead of a node path. It is still keyframes: a motion computed in advance, replayed. It can animate a physics
  drive's `positionTarget`, so a physics viewer could be driven along a precomputed curve.
* **`KHR_interactivity`** is "Complete, Ratified by the Khronos Group". It adds behaviour graphs: events
  (`event/onStart`, `event/onTick` "at most one tick per rendered frame"), custom variables, control flow with loops
  (it states it is Turing-complete), math on double-precision floats including sine, cosine, arctangent 2, vectors,
  matrices and quaternions, and `pointer/get` and `pointer/set` on object-model properties such as
  `/nodes/1/rotation`. Implementations "MAY restrict the size and complexity of behavior graphs" and no precision is
  required of its math functions: `math/sin` is defined simply as sin(a), and the word "an approximation" is used for
  others (arctangent, hypot, the matrix inverse).

### USD Physics (`UsdPhysics`)

Read from OpenUSD's `pxr/usd/usdPhysics/schema.usda` and its overview. A `PhysicsJoint` "constrains the movement of rigid
bodies"; by default it is "a D6 joint where all degrees of freedom are free". It has `body0` and `body1`, and two local
frames `localPos0`, `localRot0`, `localPos1`, `localRot1` (a point and a quaternion each, no scale). Typed joints:
`PhysicsRevoluteJoint` and `PhysicsPrismaticJoint` (an `axis` token X, Y or Z, `lowerLimit` and `upperLimit`, "Units:
degrees" for the revolute), `PhysicsSphericalJoint` (two cone angles, a circular or an elliptic cone),
`PhysicsDistanceJoint` (`minDistance`, `maxDistance`) and `PhysicsFixedJoint`. Any joint can instead be composed with the
multiple-apply `PhysicsLimitAPI` per degree of freedom ("transX", "transY", "transZ", "rotX", "rotY", "rotZ",
"distance"; low above high means locked) and `PhysicsDriveAPI` per degree of freedom, with "Force or acceleration =
stiffness * (targetPosition - position) + damping * (targetVelocity - velocity)". `PhysicsArticulationRootAPI` asks
for reduced coordinates. The overview: "a baseline initial extension … the minimum set of common concepts required to
represent rigid body physics". There is no screw, gear or coupling in the core schema; NVIDIA's PhysX schema adds a
`PhysxPhysicsGearJoint` (two revolute joints and a `gearRatio`) and a `PhysxMimicJointAPI` (jointPosition + gearing ·
referenceJointPosition + offset = 0). The roadmap's decisions of 2026-11-29 and 30 include "No OpenUSD export"
(docs/roadmap.md), so USD matters here as a vocabulary to align with, not as a target.

### URDF, SDFormat, MJCF

* **URDF** (the `urdf.xsd` of ros/urdfdom): joint types `revolute`, `continuous`, `prismatic`, `fixed`, `floating`,
  `planar`; `limit` (lower, upper, effort, velocity); `mimic` (joint, multiplier, offset), the only coupling. Links form
  a tree (each link has one parent joint), so closed loops must be cut.
* **SDFormat 1.12** (sdformat.org): joint types `continuous`, `revolute`, `gearbox`, `revolute2`, `prismatic`, `ball`,
  `screw`, `universal`, `fixed`. `gearbox_ratio` with θ₂ = −gearbox_ratio · θ₁ about a
  `gearbox_reference_body`; `screw_thread_pitch` in metres per turn (the older `thread_pitch`, in radians per metre, is
  deprecated); and now `mimic`: follower = multiplier · (leader − reference) + offset. Poses are
  given `relative_to` named frames, which models can declare: ports again.
* **MJCF** (MuJoCo's XML reference): joints `free`, `ball`, `slide`, `hinge` on a kinematic tree; loops and couplings
  are equality constraints: `connect` ("a ball joint outside the kinematic tree"), `weld`, `joint` ("the position or
  angle of one joint to be a quartic polynomial of another joint"), `tendon`, `flex`. Tendons have one-sided limits.

### STEP: ISO 10303-105 and AP242

* **The resource.** ISO 10303-105:2019, *Integrated application resource: Kinematics* (index read from STEP Tools'
  published copy), has six schemas: kinematic property, topology, structure, state, motion representation, and
  analysis control and result. Pairs:
  * low order: revolute, prismatic, cylindrical, planar, spherical, universal (with its constant-velocity subtype,
    homokinetic), spherical with pin, unconstrained, fully constrained;
  * high order: surface pair, planar curve pair, sliding and rolling curve pairs, sliding and rolling surface pairs,
    point on surface, point on planar curve, and a linear flexible element on a planar curve;
  * **with motion coupling** (the abstract `low_order_kinematic_pair_with_motion_coupling`, of exactly four subtypes):
    gear, rack and pinion, screw, and a linear flexible element on a pinion (a belt or a cable). The resource has no
    coupler entity: the two- and three-joint couplers belong to the CAx-IF XML practice below;
  * most with a `_with_range` form, and an `actuated_kinematic_pair` that says which freedoms are driven.
  Topology: `kinematic_link`, `kinematic_joint`, `kinematic_loop`, tree and network structures. State: a `pair_value`
  per pair kind. Motion: `kinematic_path`s and link motions along them. Links are tied to shape:
  `kinematic_link_representation`, `rigid_link_representation`, `representation_of_link`. In EXPRESS, a
  `kinematic_pair` carries its `joint` and two `rigid_placement`s, one per link, and is used in AP214, AP238 and AP242.
* **The practice.** The CAx Implementor Forum's *Recommended Practices for STEP AP242 Edition 4 Domain Model XML
  Kinematics*, release 1.3 (20 October 2025), scopes the kinematic mechanism and kinematic motion (this practice was
  read through a reading tool: the passages below are paraphrased, not quoted). It lists the low-order, high-order and
  motion-coupled pairs above (with two- and three-joint couplers whose ratios tie pairs in sequence), ranges per axis
  with several turns allowed (its example is [−360, 1080] degrees), motion paths and positioning. The format is
  **AP242 Domain Model XML**, with exact geometry referenced in Part 21 files by UUID; tessellated geometry is out of
  scope. Two limits matter: a pair's frames (AxisPlacements) are absolute positions computed from the assembly, and
  the face or edge they came from is lost, so the receiving system must recreate them; and support differs by system
  (for example universal pairs are not supported in NX, spherical pairs with pin in neither CATIA nor NX). Out of
  scope: mechanism hierarchies, flexible parts, and geometric constraints.
* **Our export.** `Step.write` writes Part 21 under the AP214 schema `AUTOMOTIVE_DESIGN` (docs/step.md). The kinematic
  entities exist in AP214's schema too, but the tested exchange route is the XML one.

### B-rep in glTF and USD

* **`KHR_brep`** (PR 2763, draft; with `KHR_brep_surface_nurbs` and `KHR_brep_curve_nurbs`): a
  radial-edge B-rep in glTF buffers, "BrepArrays are instantiated by nodes, and inherit the transform of the referencing
  node"; a mesh on the same node "SHOULD be considered to be an approximate representation". Faces, edges and loops are
  array entries with no names. Its requirements section is still a TODO.
* **`KITTYCAD_boundary_representation`** (PR 2343, draft since 2023): a solid per node, as a supplement to or a
  replacement of the mesh.
* **Solid Models in USD** (OpenUSD-proposals PR 109, draft, from the AOUSD Geometry Working Group): a `UsdSolid` B-rep
  on the radial edge model; out of scope (as a reading tool reported it): "Constraint systems for assembly simulation
  — mates, joints, kinematic constraints; identified as open".

So an exact solid in glTF lives on a node, and moves with whatever moves the node: an animation, a physics joint or a
behaviour graph. None of the three carries face names, so a port tied to a named face has no standard home; it can
travel only in `extras` or in our own document.

### Multibody tools and physics engines

Kept from the first version (not re-read this time; see Sources):

* **Modelica MultiBody** (M. Otter, H. Elmqvist and S. E. Mattsson, "The new Modelica MultiBody library", *Modelica
  Conference* 2003): frame connectors carrying position, orientation, force and torque; joints connect frames; loops
  are cut by the compiler or solved analytically by joint aggregations (`JointRRR`, `JointSSP`) with a flag that picks
  the branch. Lessons: the port as a typed connector, and an explicit branch choice.
* **Simscape Multibody** (MathWorks): frame ports; joint blocks from weld to six freedoms, including screw, universal,
  bearing and bushing; constraint blocks (gear, rack and pinion, belt and cable, point on curve); joint state targets
  with a priority to pick the assembly configuration; the assembly is computed first and reported.
* **Physics engines.** Jolt (fixed, point, distance, hinge, slider, cone, swing-twist, six-freedom, path, gear, rack and
  pinion, pulley), PhysX 5 (fixed, distance, spherical, revolute, prismatic, D6, gear, rack and pinion; articulations in
  reduced coordinates), Bullet (point-to-point, hinge, slider, cone-twist, generic six-freedom, gear; `btMultiBody` with
  Featherstone's algorithm, R. Featherstone, *Rigid Body Dynamics Algorithms*, Springer, 2008). They solve forces over
  time, to a stabilisation error. Their lesson for a kernel is the vocabulary of couplings and of per-freedom limits and
  drives, which the glTF and USD physics schemas took from them.

## 5. The five hypotheses, one by one

### Hypothesis 1: `KHR_physics_rigid_bodies` expresses our lower pairs and limits without loss

**Overturned in part.** Its limits compose most of our lower pairs exactly in geometry:

| our joint | composed in `KHR_physics_rigid_bodies` |
|---|---|
| fixed | linear [0, 1, 2] and angular [0, 1, 2], min = max = 0 |
| revolute about z | linear [0, 1, 2] at 0; angular [0, 1] at 0 (cone of zero about z); optional angular [2] with the range |
| prismatic along z | linear [0, 1] at 0 (distance 0 from the z line); angular [0, 1, 2] at 0; optional linear [2] with the range |
| cylindrical | linear [0, 1] at 0; angular [0, 1] at 0 |
| spherical | linear [0, 1, 2] at 0; optional cone (angular [0, 1]) |
| planar (normal z) | linear [2] at 0; angular [0, 1] at 0 |
| universal | linear [0, 1, 2] at 0; angular [2] at 0 (the twist), "as in a universal joint"; this gives two rotational freedoms but not a Hooke joint's exact motion: Rx(a)·Ry(b) has a twist about axis 2 when both angles move (about 19.5° at 45° and 45°), so an exact universal joint is not expressible with these limits |
| **screw** | **not expressible**: no limit ties a translation to a rotation |

What is lost:

1. **The screw pair** (a lead), and every coupling (hypothesis 3).
2. **Signed ranges and several turns.** "These values represent a distance in meters for a linear limit, or an angle in
   radians for an angular limit", and the twist measure in the appendix is 2 arccos of a quaternion component. A range
   like [−30°, 120°] or a crank limited to three turns has no clear meaning; URDF's `continuous`, SDFormat's and STEP's
   multi-turn ranges have one.
3. **The joint kind.** A reader sees limits, not "a revolute"; the kind must be recognised from the pattern (OMI
   lists such special cases for display).
4. **The semantics.** Bodies need a mass (or `isKinematic`), limits can be soft, and drives are springs, not exact
   positions: "the same asset is very likely to behave differently in different simulation engines".

**Status:** review draft at PR 2424 (which obsoletes PR 2257), not ratified on 2026-12-14; its collision shapes are being
moved to `KHR_collision_shapes` (PR 2370).

### Hypothesis 2: USD Physics and `KHR_physics` share joint types and parameters

**Overturned as stated; a table maps one onto the other.** What they share: a joint between two bodies through two local
frames (USD's `localPos0`/`localRot0` and `localPos1`/`localRot1`; glTF's joint node and `connectedNode`), collisions
between jointed bodies off by default, and per-axis drives with the same force law, `force` or `acceleration` mode and
a maximum force. What differs:

* USD has **typed joints** (`PhysicsRevoluteJoint` with an `axis` token, `PhysicsPrismaticJoint`,
  `PhysicsSphericalJoint`, `PhysicsDistanceJoint`, `PhysicsFixedJoint`) and a generic one limited **per degree of
  freedom** ("rotX" … "distance"); `KHR_physics` has no types and limits **sets of axes** (a 2D angular limit is a
  cone, not two ranges).
* **Units**: USD's revolute limits are "Units: degrees"; `KHR_physics` uses radians and metres.
* USD's spherical cone may be elliptic (two angles); `KHR_physics`'s is circular. USD has `breakForce`, `jointEnabled`
  and articulations; `KHR_physics` has collision filters and triggers.
* Neither has a screw or a coupling in its core; USD's PhysX schema has a gear joint and a mimic API, glTF has nothing.

So "use the same joint types and parameters as both" is not possible literally. What is possible, and what the study
recommends: our own joint kinds (proposal §4), each with a written mapping to USD's typed joint and to `KHR_physics`'s
limit pattern, as section 7 records.

### Hypothesis 3: higher pairs and couplings have no standard glTF form and go as baked motion

**Confirmed for glTF.** `KHR_physics_rigid_bodies`'s joint object has only `connectedNode`, `joint` (limits and drives)
and `enableCollision`; `OMI_physics_joint` the same. No gear, rack, belt, screw, mimic, cam or contact pair. Outside
glTF the picture is different: URDF and SDFormat have `mimic`, SDFormat `gearbox` and `screw`, MJCF polynomial joint
equalities, USD's PhysX schema a gear joint and mimic, and STEP gear, rack and pinion and screw pairs (couplers through the AP242 XML practice) and every
higher pair. In glTF, a coupled or contact mechanism is exported as its solved motion; the one alternative is a
behaviour graph that computes a closed-form coupling live (hypothesis 5).

### Hypothesis 4: STEP AP242 kinematics beats glTF for exact exchange of mechanisms

**Confirmed in part, with three corrections** (the part about "our STEP export" is not confirmed: our writer is AP214
Part 21, and the tested route is AP242 XML). It is the only standard read here that carries the pairs (lower, higher and
coupled), their ranges with several turns, actuation, poses and motions, with links tied to the parts' shapes and exact
geometry. glTF carries no exact mechanism at all; even with `KHR_brep` it carries exact solids that move by animation or
physics. The corrections:

1. **The tested route is AP242 Domain Model XML** (CAx-IF recommended practices, release 1.3, 2025), with geometry in
   Part 21 files referenced by UUID. Our writer produces Part 21 under AP214. The kinematic entities exist in the Part 21
   schemas too (STEP Tools' pages mark `kinematic_pair` as used in AP214, AP238 and AP242), but the forum's
   recommended practice, and so what receiving systems are tested on, is the XML form.
2. **Ports are lost.** AxisPlacements are absolute positions, which the receiving system must recreate in the part's
   geometry. STEP does not keep that a revolute's axis is the axis of face `pin.tube`.
3. **Readers support only part of it**, per the practice's own notes (universal pairs not in NX; spherical pairs with pin
   in neither CATIA nor NX; CATIA supports only bidirectional actuation). Play, retention and one-sided joints are in
   no part of it.

### Hypothesis 5: `KHR_interactivity` and `KHR_animation_pointer` can drive a mechanism live

**Confirmed for closed-form mechanisms; open for general ones.** `KHR_interactivity` is ratified, runs a graph every
tick, has the math (sine, cosine, arctangent 2, quaternions, matrices) and writes node rotations and translations with
`pointer/set`. A gear train, a slider–crank or a four-bar on a chosen branch, written in closed form, can therefore
turn live in any conforming viewer, from a slider or a click (with `KHR_node_selectability`, also ratified). A general
mechanism with loops would need its solver rewritten as a behaviour graph: possible in principle (the graph is
Turing-complete), not reasonable in practice, not exact (no precision is required of its math functions, implementations may
cap graph size), and with no standard to share it. `KHR_animation_pointer` only replays keyframes, though it can
replay them onto any mutable property, including a physics drive's target. So: precomputed motion stays the default
export, and a live behaviour graph is an option for mechanisms whose motion the kernel can write in closed form.

## 6. Answers to #152's questions

The answers of the first version, kept where they hold, corrected where the reading above changed them.

### Ports: how a part declares where joints may attach

Every current system converges on the same answer: **a port is a frame on a part, tied to the part's own geometry**,
named, and defined where the part is defined.

* The frame is a point and three axes. A joint's motion is expressed in it, conventionally about or along its z
  axis (Onshape, Fusion, build123d, USD, STEP).
* It is **inferred from a feature** when the feature has one obvious frame: the axis of a cylindrical face (origin on
  the axis, at the face's end or middle), the centre and normal of a circular edge, a planar face's centroid and
  normal, a vertex. It is **explicit** otherwise, as an offset from such a frame. Onshape's data shows the common
  general case: one entity gives the origin and another the axis (AutoMate, section 3).
* It belongs to the part, not to the assembly (Onshape's Part Studio connectors, SDFormat model frames, BOSL2
  anchors, build123d joints, Modelica connectors), so the part carries its ports wherever it is used, and two
  copies of a part carry the same ports.
* **Limits** live on the joint, per freedom: a range (lower, upper), optionally a rest value (Fusion), and whether
  the freedom is unlimited (URDF's `continuous`); STEP allows several turns. Hard **stops** as geometry are contacts
  (Fusion's contact sets), not limits. **Play** is in no CAD tool and no exchange standard as such; only multibody
  tools model it, as a compliant or a contact joint. In this project, limits and stops are guards (#383, section 1.5).
* **No exchange standard keeps the link from a joint frame to the face it came from**: glTF and USD physics place
  frames on nodes, STEP's practice writes absolute placements, and the B-rep proposals for glTF and USD have no face
  names (section 4).

For this kernel, ports can be **derived from named faces and edges**, which no system above can do as exactly: a
cylindrical face named `pin.tube` has an exact axis and radius, so its port is exact and follows the parameters.

### Couplings and drivers

* **Couplings** are linear (or affine) relations between joint values: gear ratio (Onshape gear relation,
  SolidWorks gear mate, Fusion motion link, URDF mimic, SDFormat gearbox, MJCF joint equality), screw lead (a
  revolute tied to a prismatic: CAD screw mates, STEP and SDFormat screw pairs, where it is one joint), rack and
  pinion (a revolute's angle times the pitch radius gives a prismatic's travel), belt (two revolutes, ratio of the
  pulleys' radii, a sign for crossed belts). MJCF allows a polynomial, which covers non-circular gears to first
  order; a cam is not a coupling but a contact (its law is the shape). STEP carries gear, rack and pinion, screw and a
  flexible element on a pinion (ISO 10303-105), and the CAx-IF AP242 XML practice adds two- and three-joint couplers; SDFormat 1.12 has `mimic` with a reference value;
  glTF has none. In the constraints core a coupling needs the angle as an unknown, so sine and cosine in the
  expressions (section 1.3).
* **Drivers** are a joint's value as a function of time or of a parameter (Onshape animation, Creo servo motors,
  Simscape motion inputs, 507's `t`). A mechanism is "simulable" (CATIA) when its free degrees of freedom are all
  driven. **Passive** joints are solved; driven ones are given. STEP marks driven freedoms with
  `actuated_kinematic_pair`; physics formats have drives, which are springs toward a target, not exact values.

### One-way joints: ratchet, clutch, cord

None of the CAD tools models them as joints. Multibody and physics tools do, as **one-sided constraints**: a cord is
a distance with only an upper limit (MJCF tendon limit, Jolt and PhysX distance joints with a max distance only); a
ratchet is a revolute with a one-sided limit that moves with the history (a rotating stop); a clutch is a coupling
active one way. The literature's form is complementarity (section 2): the constraint acts only when its gap closes.
In this project they are guards (#383): checked while editing, walls while dragging, and along a motion an active set
carried from step to step (section 1.5). No exchange standard read here carries a one-sided joint except as a distance
limit in physics formats (USD's `PhysicsDistanceJoint` with only `maxDistance`, a `KHR_physics` linear limit with only
`max`).
For kinematics without forces, a one-sided joint makes the motion **history-dependent** and the solver must keep an
active set from step to step.

### Realised joints: tying a joint to the features that make it

This is where a geometric kernel can do what CAD does not:

* **The pair's elements are faces**: a revolute is realised by a cylindrical face of one part (a pin) inside a
  cylindrical face of another (a bore) with the same axis; a prismatic by planar faces sliding on planar faces; a
  spherical by a sphere in a spherical socket. The joint's axis is then not typed in but read from the faces, and
  the joint can be **checked**: the axes coincide, the radii differ by a clearance, the faces overlap along the axis
  for a length (the bearing length).
* **The fit and its clearance** follow from the radii: nominal clearance = bore radius − pin radius, and an ISO 286
  fit adds a band. From clearance and bearing length follow the tilt in play (2c / L) and the friction circle.
* **Axial retention**: what stops the pin leaving its bore along the axis (a head, a collar, a circlip groove, a
  shoulder): a pair of faces normal to the axis on each side, within a gap. A joint whose retention is missing on one
  side has a free direction, which is 507's "lift" check.
* **Keys and slots, splines**: a rigid joint realised by faces that stop a rotation.

CAD mates are placed on such faces (concentric on two cylinders) but do not keep them as a joint's realisation:
the mate is satisfied even if the radii make the pin larger than the bore. No standard carries the realisation either
(STEP's pairs are tied to links, not to faces).

### Solving: placement, forward motion, inverse kinematics, closed loops, one branch

* **Placement and motion are the same problem**: all constraints as residuals in the parts' poses, solved by Newton
  (damped) from the current or previous pose; placement is a solve from the parts' defined poses, motion is a
  sequence of solves as drivers change, and inverse kinematics is a solve with a target constraint added (a frame of
  one part at a given place) and some drivers freed. In this project that solve is `packages/constraints`: elimination,
  Levenberg–Marquardt with minimum-norm steps (each step the least-norm one, so the solution found is near the
  previous pose, which is what an under-determined inverse kinematics wants; not a guaranteed least total motion), and the diagnosis at the solved pose (section 1).
* **Trees first**: a part attached by a single joint chain to ground needs no solve: its pose is the product of the
  joints' motions (build123d's `connect_to`, Assembly4, URDF). Only loops need iteration; a decomposition (Kramer's
  plan, a DR-plan, Modelica's loop cutting) keeps the iteration small and local.
* **Branch keeping**: by continuation from the previous pose with small steps, plus detection of rank drops (dead
  points, toggles). Under the owner's D2 the mechanism passes a dead point or a toggle and the passage is logged with
  the branch taken; it does not stop (section 1.4). Simscape's state targets and Modelica's joint aggregation flags
  show the two ways of naming a branch: a preferred value, or a discrete choice. Editing a typed value is different: it
  keeps the drawn side (D1).
* **Rank** reports mobility, what is free, and redundant constraints at each pose; overconstrained mechanisms (every
  planar mechanism in space) are normal, so redundancy must be accepted, not refused, as long as it is consistent.
  The core already returns redundant and conflicting groups whole, as fundamental circuits (#321).

### Which joint types a general kernel should offer

* **In the kernel**: the six lower pairs (revolute, prismatic, screw, cylindrical, spherical, planar), fixed, and
  universal (two revolutes, offered as one because it is common and its frame convention matters); couplings as
  affine relations between joint values (covering gear, rack and pinion, belt, screw-as-coupling and mimic); range
  limits per freedom; one-sided distance (cord) and one-sided limits (stops); higher pairs as **contact between
  named faces** (point on a surface, curve on a surface), which covers cams, pins in slots and rolling, solved from
  the exact faces. Unchanged by this reading, and consistent with the data: fixed, revolute, planar, slider and
  cylindrical cover 97 % of Onshape's mates (AutoMate, section 3); every exchange format has these lower pairs.
* **In applications**: gear trains as families (a gearbox), specific mechanisms (a Geneva drive, a ratchet's
  pawl-and-wheel as a unit, a slider–crank), dynamics (masses, springs, motors' torques), friction models beyond the
  friction circle, and tolerance stack-up. The kernel provides the measurements they need (clearance along a motion,
  mass properties, contacts) on exact geometry.


## 7. What this means for the proposal

The first version ended on five things that the systems read do not offer and that a kernel which names its faces can
add. The reading of 2026-12-14 confirms all five, and sharpens them:

1. **Joints realised by, and checked against, the faces that make them.** No CAD tool keeps it, and now it is clear
   that no exchange standard can carry it either: frames go on nodes (glTF, USD) or as absolute placements (STEP).
2. **Play and retention as properties of a joint.** In no standard.
3. **One-sided joints in kinematics.** Now with a home in this project: the guards of #383, with history along a motion.
4. **Branch tracking through dead centres and toggles, logged.** Now decided (D2) and shared with #331.
5. **Posed exact solids as the output**, usable by Booleans and clearance queries. The glTF and USD B-rep proposals put
   an exact solid on a node, so a posed solid can be exported as an exact solid under an animated node, once
   `KHR_brep` settles (#293).

### Joint kinds and their written forms

The 2026-12-11 recommendation was to "use the same joint types and parameters (axis, limits, drives) as USD Physics and
`KHR_physics` wherever they cover our case". Since the two do not share types (hypothesis 2), the study recommends our
own kinds, each with its form in every format, as this table records. It is a mapping for export, not an API.

| our kind | USD Physics | `KHR_physics_rigid_bodies` (draft) | URDF / SDFormat | STEP (ISO 10303-105) |
|---|---|---|---|---|
| fixed | `PhysicsFixedJoint` | all axes limited at 0 | `fixed` | `fully_constrained_pair` |
| revolute | `PhysicsRevoluteJoint` (degrees) | linear [0,1,2] and angular [0,1] at 0, angular [2] range | `revolute` / `continuous` | `revolute_pair(_with_range)` |
| prismatic | `PhysicsPrismaticJoint` | linear [0,1] and angular [0,1,2] at 0, linear [2] range | `prismatic` | `prismatic_pair(_with_range)` |
| cylindrical | generic joint with `LimitAPI` | linear [0,1] and angular [0,1] at 0 | none / none (two joints) | `cylindrical_pair` |
| spherical | `PhysicsSphericalJoint` | linear [0,1,2] at 0, optional cone | none / `ball` | `spherical_pair` |
| planar | generic joint with `LimitAPI` | linear [2] and angular [0,1] at 0 | `planar` / none | `planar_pair` |
| universal | generic joint with `LimitAPI` | linear [0,1,2] and angular [2] at 0 (approximate: two rotational freedoms, not a Hooke joint's exact motion; see the KHR row of section 5) | none / `universal` | `universal_pair` |
| screw | none | none | none / `screw` (`screw_thread_pitch`) | `screw_pair` |
| couplings (gear, rack, belt, mimic) | PhysX schema only (gear joint, mimic API) | none | `mimic` / `gearbox`, `mimic` | `gear_pair`, `rack_and_pinion_pair`, `linear_flexible_and_pinion_pair`; couplers in the AP242 XML practice only |
| contact on faces | none | none | none | high-order pairs (surface, curve, rolling, sliding) |
| cord, limit, stop (guards) | `PhysicsDistanceJoint` max only; limits | one-sided limit | limits only | ranges only |

Wherever a cell says "none", the export writes the solved motion (glTF animation) or lists what it could not carry, as
the proposal's phase 5 already says; it never drops it silently.

### Changes made to joints-proposal.md

Only where the study contradicts it, each marked in the proposal with "(changed 2026-12-14, joints.md §7)":

* **§2, what the kernel already has**: the solving core `packages/constraints` (#320, #321) is added.
* **§4, limits and stops**: they are guards (#383); a driven freedom that reaches its guard ends the motion with a
  named event.
* **§4, couplings**: a coupling needs the angle as an unknown, so sine and cosine in the core's expressions (section
  1.3); this becomes decision 7, which now states the real choice (angles as unknowns, trigonometry in every loop row,
  or (c, s) pairs, polynomial rows) and recommends the first.
* **§5, step 2, residuals**: written as frame coincidences polynomial in the sines and cosines, not in twist
  coordinates through the logarithm of SE(3), which the core cannot write.
* **Section numbers**: the proposal's references to sections of this research (its lines naming "section 2", "section
  6" and "section 7 of the research") follow this version's numbering; those are renumberings only, not marked.
* **§5, solving**: it runs on `packages/constraints`, with exact derivatives from expression trees instead of
  hand-written twist columns; step 6 follows D2 (continue through dead centres and toggles, log each passage), instead
  of stopping.
* **§8, phase 2**: shared with #331; **phase 5**: STEP through AP242 XML, glTF with the solved animation and, once
  ratified, `KHR_physics_rigid_bodies` for the lower pairs; no USD export (roadmap decision).
* **§9, decision 5** (branch policy at a toggle) is no longer open: D2 decided it; **decision 7** (sine and cosine in
  the shared core) is new.

What the study does not change: ports from named features (§3, with one addition, an origin and an axis from two
features), the joint kinds of §4, the realised-joint checks of §6, the checks along a motion of §7, the phases' order,
and decisions 1 to 4 and 6.

## Sources

Every source of this document, with what was read. "Read in full" means the whole text was read; "in part" says which
part; "cited only" means it was not read for this version, with the reason. Specifications fetched as raw text from
their repositories were read directly; those marked "through a reading tool" were read as answers of a web-reading
tool to precise questions, not as the whole text, and are counted as read in part.

### The project's own constraints work (read in full, 2026-12-14)

* `plans/sketches/sketches-plan.md`, `sketches-literature.md`, `github-plan.md` (project files, in French, 2026-12-12).
* `docs/research/sketches.md` and `docs/research/sketches-proposal.md` (#318): read in full for the decisions and
  sections 3.3 and 3.8; the literature notes compared with the French original.
* `packages/constraints/src` (Dense, Diagnose, Elimination, Expr, Solve, Svd, System, Tolerances, index),
  `docs/constraints.md`, `docs/sketch.md` (orientations and flips), the titles of `packages/constraints/test`.
* Issues #152, #197, #293, #320, #321, #331, #383 with all their comments (#383's fourth round partly, through its
  summary).

### Specifications

* glTF 2.0 Specification, Khronos Group, §3.11 "Animations" (`specification/2.0/Specification.adoc`, main branch,
  read 2026-12-14). In part: the animation chapter. https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
* glTF extension registry, Khronos Group (`extensions/README.md`, main branch, 2026-12-14). In full: the source of
  every status above.
* `KHR_physics_rigid_bodies`, Khronos Group, draft, PR 2424 head (2026-12-14). In full (README and top-level schema).
  https://github.com/KhronosGroup/glTF/pull/2424. PR 2257's page: in part, through a reading tool (it is the
  superseded proposal).
* `KHR_collision_shapes` (formerly `KHR_implicit_shapes`), Khronos Group, draft, PR 2370 head. In part (overview and shape types): only collision shapes.
* `KHR_animation_pointer`, Khronos Group, ratified. In full.
* `KHR_interactivity`, Khronos Group, ratified (`Specification.adoc`, about 250 kB). In part: status, motivation,
  limits, math and quaternion operation lists, object model access, `pointer/set`, `event/onTick`, runtime limits. The
  remaining operation definitions were not needed for the hypothesis.
* `OMI_physics_joint`, Open Metaverse Interoperability Group, stage 1 proposal (omigroup/gltf-extensions, main). In full.
* `KHR_brep`, `KHR_brep_surface_nurbs`, `KHR_brep_curve_nurbs`, Khronos Group, draft, PR 2763 head.
  In part: overview, concepts, node instancing and validation of `KHR_brep`; the two companion files only checked to
  exist. Enough for joints (how a solid attaches to a node); #293 owns the full reading.
* `KITTYCAD_boundary_representation`, KittyCAD, draft, PR 2343 head. In part (overview and usage).
* Solid Models in USD (`UsdSolid`), AOUSD Geometry Working Group, OpenUSD-proposals PR 109, draft. In part, through a
  reading tool (scope and out-of-scope list).
* USD Physics (`UsdPhysics`), Pixar / OpenUSD, `pxr/usd/usdPhysics/schema.usda` and its overview (release branch,
  2026-12-14). In full for joints, limits, drives and articulations; the rest of the overview (scenes, materials,
  collision) in part.
* NVIDIA PhysX USD schema: `PhysxPhysicsGearJoint` and `PhysxMimicJointAPI` (Omniverse documentation). In part, through a
  reading tool. A rack and pinion joint in the same schema is known only from search results: cited only.
* URDF, ROS (`xsd/urdf.xsd` of ros/urdfdom). In full for joints. The ROS wiki page on joints refused automated access:
  not read.
* SDFormat 1.12, Open Robotics, joint element (sdformat.org). In part, through a reading tool.
* MuJoCo XML reference (MJCF), Google DeepMind (`doc/XMLreference.rst`). In part: joint types and the equality
  section.
* ISO 10303-105:2019, *Integrated application resource: Kinematics*, ISO/TC 184/SC 4. In part: its index, from STEP
  Tools' published copy, and the `kinematic_pair` entity from the merged AP schema pages (STEP Tools, 2020). The
  standard itself is sold by ISO and was not read.
* CAx-IF and JT-IF, *Recommended Practices for STEP AP242 Edition 4 Domain Model XML Kinematics*, release 1.3, 20 October
  2025. In part, through a reading tool (the first 100,000 of 120,000 characters; the container's network refuses the
  host for direct download).
* ISO 10303-242 (AP242) itself: cited only (sold by ISO).

### Recent research added in this version

* B. Jones, D. Hildreth, D. Chen, I. Baran, V. G. Kim, A. Schulz, "AutoMate: a dataset and learning approach for
  automatic mating of CAD assemblies", *ACM Transactions on Graphics* 40(6), 2021. In part, through a reading tool
  (dataset, mate statistics, mating frames, limits).
* K. D. D. Willis et al., "JoinABLe: learning bottom-up assembly of parametric CAD joints", *CVPR* 2022. In part,
  through a reading tool (the first 100,000 of 120,000 characters of the HTML version).
* P. Breiding, S. Timme, "HomotopyContinuation.jl", *International Congress on Mathematical Software*, 2018. Cited only:
  a tool for listing assembly modes, not needed to decide.
* M. L. Husty, H.-P. Schröcker, "Algebraic geometry and kinematics", in *Nonlinear Computational Geometry*, Springer,
  2010. Cited only (known through Wampler and Sommese and the kinematics literature).
* A. Müller, "Generic mobility of rigid body mechanisms", *Mechanism and Machine Theory* 44(6), 2009. Cited only.
* K. Wohlhart, "Kinematotropic linkages", in *Recent Advances in Robot Kinematics*, Kluwer, 1996. Cited only.
* M. Sitharam, A. St. John, J. Sidman (eds.), *Handbook of Geometric Constraint Systems Principles*, CRC, 2018,
  chapters 10 and 23: read for #197 (see sketches.md); here through that reading.
* S. Foufou, D. Michelucci, "Interrogating witnesses for geometric constraint solving", *Information and Computation*
  216, 2012: read in full for #197; here through that reading and the code of #321.
* J. Nocedal, S. J. Wright, *Numerical Optimization*, 2nd ed., Springer, 2006. Cited only (textbook active sets).
* K. Madsen, H. B. Nielsen, O. Tingleff, "Methods for non-linear least squares problems", DTU, 2004. Cited only here
  (the core's damping follows it, per its code).

### Kept from the first version (cited only in this version)

These were cited on 2026-11-28 from the standard literature and from product documentation. They were not re-read for
this version: the reading went to the constraints work and to the standards, as the owner asked, and none of the
claims kept from them is one the hypotheses depend on. They should be read before a build issue relies on a detail.

* F. Reuleaux, *Theoretische Kinematik*, 1875 (*The Kinematics of Machinery*, trans. A. B. W. Kennedy, Macmillan, 1876).
* J. M. Hervé, "Analyse structurelle des mécanismes par groupe des déplacements", *Mechanism and Machine Theory* 13,
  1978.
* M. Grübler, "Allgemeine Eigenschaften der zwangläufigen ebenen kinematischen Ketten", *Civilingenieur* 29, 1883;
  K. Kutzbach, "Mechanische Leitungsverzweigung", *Maschinenbau* 8, 1929.
* G. T. Bennett, "A new mechanism", *Engineering* 76, 1903; P. F. Sarrus, 1853.
* G. Gogu, "Mobility of mechanisms: a critical review", *Mechanism and Machine Theory* 40, 2005; G. Gogu,
  "Chebychev–Grübler–Kutzbach's criterion … revisited via theory of linear transformations", *European Journal of
  Mechanics A/Solids* 24, 2005.
* J. Angeles, *Fundamentals of Robotic Mechanical Systems*, Springer, 4th ed., 2014.
* R. S. Ball, *A Treatise on the Theory of Screws*, Cambridge, 1900; K. H. Hunt, *Kinematic Geometry of Mechanisms*,
  Oxford, 1978; J. K. Davidson, K. H. Hunt, *Robots and Screw Theory*, Oxford, 2004.
* R. W. Brockett, "Robotic manipulators and the product of exponentials formula", *Mathematical Theory of Networks and
  Systems*, 1984; R. M. Murray, Z. Li, S. S. Sastry, *A Mathematical Introduction to Robotic Manipulation*, CRC, 1994;
  K. M. Lynch, F. C. Park, *Modern Robotics*, Cambridge, 2017.
* J. Denavit, R. S. Hartenberg, "A kinematic notation for lower-pair mechanisms based on matrices", *Journal of Applied
  Mechanics* 22, 1955; J. J. Craig, *Introduction to Robotics*, 1986.
* C. W. Wampler, A. J. Sommese, "Numerical algebraic geometry and algebraic kinematics", *Acta Numerica* 20, 2011.
* M. Raghavan, "The Stewart platform of general geometry has 40 configurations", *Journal of Mechanical Design* 115,
  1993.
* C. Gosselin, J. Angeles, "Singularity analysis of closed-loop kinematic chains", *IEEE Transactions on Robotics and
  Automation* 6(3), 1990.
* E. L. Allgower, K. Georg, *Numerical Continuation Methods*, Springer, 1990, and *Introduction to Numerical
  Continuation Methods*, SIAM, 2003; H. B. Keller, "Numerical solution of bifurcation and nonlinear eigenvalue
  problems", in *Applications of Bifurcation Theory*, Academic Press, 1977.
* F. Pfeiffer, C. Glocker, *Multibody Dynamics with Unilateral Contacts*, Wiley, 1996; R. W. Cottle, J.-S. Pang, R. E.
  Stone, *The Linear Complementarity Problem*, Academic Press, 1992; D. E. Stewart, J. C. Trinkle, *International
  Journal for Numerical Methods in Engineering* 39, 1996; M. Anitescu, F. A. Potra, *Nonlinear Dynamics* 14, 1997.
* P. Flores, J. Ambrósio, J. C. P. Claro, H. M. Lankarani, *Kinematics and Dynamics of Multibody Systems with Imperfect
  Joints*, Springer, 2008; ISO 286-1:2010 and 286-2:2010; J. J. Uicker, G. R. Pennock, J. E. Shigley, *Theory of
  Machines and Mechanisms*, Oxford, 5th ed., 2017; S. T. Smith, *Flexures*, Gordon and Breach, 2000; L. L. Howell,
  *Compliant Mechanisms*, Wiley, 2001.
* G. A. Kramer, *Solving Geometric Constraint Systems*, MIT Press, 1992; C. M. Hoffmann, A. Lomonosov, M. Sitharam,
  "Decomposition plans for geometric constraint systems", parts I and II, *Journal of Symbolic Computation* 31, 2001;
  J. C. Owen, "Algebraic solution for geometry from dimensional constraints", *ACM Symposium on Solid Modeling*, 1991
  (read in full for #197).
* M. Otter, H. Elmqvist, S. E. Mattsson, "The new Modelica MultiBody library", *Modelica Conference*, 2003;
  R. Featherstone, *Rigid Body Dynamics Algorithms*, Springer, 2008.
* Product documentation as of 2026 (not re-checked): SolidWorks ("Mates"), Onshape ("Mate connectors"), Fusion 360
  (joints, motion links, contact sets), Creo Mechanism ("Connections"), CATIA DMU Kinematics, FreeCAD Assembly and the
  Ondsel solver, SolveSpace (its `system.cpp` was read in full for #197), PlaneGCS (read closely for #197), build123d
  ("Joints"), CadQuery ("Assemblies"), BOSL2 (attachments), Simscape Multibody, Jolt Physics, PhysX 5, Bullet.

### Not reached

* The ROS wiki page on URDF joints (refused automated access; the XML schema was read instead).
* The CAx-IF PDF by direct download (host refused by the container's network; read through a reading tool instead).
* ISO 10303-105 and ISO 10303-242 themselves (sold by ISO).
* GitHub's API for KhronosGroup repositories (not enabled for this session), so the PRs' dates, review comments and
  last commits were not read; the files at the PRs' heads were.
