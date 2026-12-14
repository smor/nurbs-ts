# Joints: what the literature and practice say

Research for #152, so that the proposal that follows it ([joints-proposal.md](joints-proposal.md)) can be judged
against it. The first version was written on 2026-11-28 (commit 80d5c49). This version, of 2026-12-14, takes the
recent constraints work into account first (the owner's words, 2026-12-14: "it's a bit old, so maybe we should take
recent research we did for constraints into account first") and reads the standards from their specifications. The
study is a research document with no kernel code (the owner's decision, 2026-12-14). Building anything from it needs a
new issue that links #152.

**What was read, and what was not.** The owner's decision of 2026-12-11 asks for the whole literature read before
anything is designed. On 2026-12-14, on the owner's request in the project's chat ("#443: lis la recherche"), a second
reading pass read the sources this study had only cited or read in part, and this version is corrected from it. No
pirate copy was used: where a text is sold or paywalled, its abstract, table of contents, the author's own free text or
a faithful secondary source was read instead, and the claims that rest on such a source say so.

* **Read in full**: the project's constraints work; the glTF registry and the core specification's chapters on nodes,
  transforms, accessors and animation; `KHR_physics_rigid_bodies`, `KHR_implicit_shapes`, `KHR_animation_pointer`,
  `KHR_interactivity` (all but the operations off topic), `OMI_physics_joint`, the `KHR_brep` and
  `KITTYCAD_boundary_representation` READMEs, `AGI_articulations`; USD Physics, `UsdSolid`, SDFormat 1.12's joint and
  frame files, URDF's schema; AP214's kinematic entities (raw EXPRESS); SolveSpace's solver, build123d's joint
  documentation, CadQuery's assembly solver; the AutoMate and JoinABLe papers, Kramer's AAAI-90 paper, Hoffmann,
  Lomonosov and Sitharam's two papers, Otter et al. 2003, Madsen et al. 2004, Flores and Ambrósio 2004, Breiding and
  Timme 2018.
* **Read in part**, mostly because the reading tool stops at about 120,000 characters and the hosts that serve the whole
  text refuse this container: Reuleaux (to §3: the chapters on pairs were not reached), Ball (to chapter IV), Murray, Li
  and Sastry (chapter 2), Lynch and Park (chapter 2), Wampler and Sommese (Part I), Keller's 1987 lectures (to §4.11),
  the CAx-IF practice (to §4.5), ISO 10303-105's six schemas (second edition, through a reading tool: the entity lists,
  and the attributes and rules of the pair, value, mechanism and motion entities), FreeCAD's Assembly workbench
  (`JointObject.py` to line 1000, the solve, redundancy and limits parts of `AssemblyObject.cpp`), build123d's
  `joints.py`, BOSL2 (the documentation, not the implementation), A2plus's solver, Assembly4 (its GitHub page), the
  Wichita State CATIA training manual (in place of Dassault's guide), MJCF (joints, equalities, tendons, contacts,
  actuators), the PhysX schema's class pages, PlaneGCS, OndselSolver, the Onshape, Fusion, Creo and Simscape help, the
  engines' headers, Pfeiffer and Glocker (the publisher's sample: contents and chapter 1).
* **Abstract, contents or metadata only** (paywalled or sold, no legal free copy; Hervé not even its abstract,
  only secondary literature): Hervé, both Gogu papers, Müller,
  Gosselin and Angeles, Raghavan, Denavit and Hartenberg, Husty and Schröcker, Wohlhart, Brockett, Dietmaier, Stewart
  and Trinkle, Anitescu and Potra, Cottle, Pang and Stone, Allgower and Georg, Angeles, Flores et al. 2008, Smith,
  Howell.
* **Not read**: ISO 10303-105, ISO 10303-242 and ISO 286 as documents (sold by ISO); Hunt, Davidson and Hunt, Craig,
  Keller 1977, Nocedal and Wright, Uicker et al., Kramer 1992, Featherstone 2008 (sold books); Sarrus 1853, Bennett
  1903, Grübler 1883, Kutzbach 1929 (no copy found online); the SolidWorks help (its pages need JavaScript, which the
  reading tool does not run) and Dassault's CATIA guide (customer login).

Whether this is enough before the proposal is built on remains the owner's question.

Sources are cited inline (author, title, venue, year, or a specification's name, organisation, version and date). The
list at the end says, for each one, how much was read, how, and what replaced it when it could not be read. 507's
practice is a test case here, not a source: what it does is listed at the end of #152.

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
  (gear, rack and pinion, screw, and a linear flexible element on a pinion for belts and cables) and actuated pairs;
  AP242 Edition 4's Domain Model adds couplings between pairs, including two- and three-joint couplers, which the
  CAx-IF XML practice documents. The first version named only gears and racks: it missed the screw pair and the
  flexible element.
* **SDFormat has `mimic`** (since version 1.11), and its screw pitch is `screw_thread_pitch` in metres per turn
  (since 1.10); the old `thread_pitch` is deprecated.
* **Recent data on what people really join.** Two studies of large CAD datasets (Onshape mates, Fusion 360 joints)
  confirm that a joint's axis is read from B-rep entities, and say that 62 % of mates are fixed ones (section 3).
* **The proposal is changed only where the study contradicts it** (section 7 lists each change).
* **A second reading pass, 2026-12-14, on the owner's request** (in the project's chat, about this PR, #443). The
  sources cited or read in part were read as far as a legal copy allowed (opening note, Sources). It corrected: Gosselin
  and Angeles' types I and II, whose names and statics were swapped (type I is the toggle, type II the dead point, and
  the type depends on the driver); the screw pair, whose constraints are not polynomial; Müller's generic mobility,
  which is generic over the geometry, not over poses; the six lower pairs, which come from work after Reuleaux; Denavit
  and Hartenberg, which is not limited to serial chains; the continuation and branch vocabulary (fold and bifurcation,
  circuits and branches); the ISO fits; the OMI and Khronos limits, which do not differ in meaning after all;
  `KHR_interactivity`, which can drive any precomputed motion live by scrubbing it; the STEP couplers, which are AP242
  Edition 4 entities, while AP214 has only the first-edition kinematics; JoinABLe's axis, a line from one entity;
  CadQuery's solver, an interior-point minimisation; and the claim that no CAD tool has a one-sided joint. It also added
  sign conventions of couplings across formats, `AGI_articulations`, and details of each CAD and open solver.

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
   higher pairs, couplings, ranges, actuation and motions, tied to the parts' shapes. Its tested route is AP242 Edition
   4 Domain Model XML pointing at exact geometry (our AP214 writer's schema has only the first-edition kinematics), and
   readers support only some pairs.
5. **For showing a mechanism, glTF is right**: core animation replays a solved motion exactly enough (a revolute stays
   on its axis between keyframes when the node's origin is on it), `KHR_physics_rigid_bodies` can carry the lower
   pairs for a physics viewer once it is ratified (but not a signed range on a revolute), and `KHR_interactivity` can
   scrub a precomputed motion from a click for any mechanism, or compute a closed-form one live. Couplings, screws
   and contacts stay baked into the animation.

## The five hypotheses of 2026-12-11

| # | hypothesis | verdict | the passage that decides it (section 5, one subsection per hypothesis) |
|---|---|---|---|
| [1](#hypothesis-1-khr_physics_rigid_bodies-expresses-our-lower-pairs-and-limits-without-loss) | `KHR_physics_rigid_bodies` joints (limits, drives) express our lower pairs and limits without loss | **overturned in part.** Revolute, prismatic, cylindrical, spherical, planar, universal and fixed can be composed from its limits; a screw pair cannot, a signed revolute range cannot be written (the twist measure is unsigned, in a non-normative appendix), and the joint is a force model for a physics engine. Status on 2026-12-14: review draft (PR 2424), not ratified | "Rather than defining explicit types of connections, joints are composed of simple primitive limits"; the registry lists it as "Review Draft" |
| [2](#hypothesis-2-usd-physics-and-khr_physics-share-joint-types-and-parameters) | USD Physics and `KHR_physics` use the same joint types and parameters | **overturned as stated; a mapping exists.** Both join two bodies through two local frames and have per-axis drives with the same law, but USD has typed joints in degrees and `KHR_physics` has no types, in radians | USD: `PhysicsRevoluteJoint` … "Units: degrees"; `KHR_physics`: "joints are composed of simple primitive limits" |
| [3](#hypothesis-3-higher-pairs-and-couplings-have-no-standard-gltf-form-and-go-as-baked-motion) | higher pairs and couplings have no standard glTF form, so they go as baked motion | **confirmed** for glTF (neither `KHR_physics_rigid_bodies` nor `OMI_physics_joint` has a coupling or a contact pair), with one way out: `KHR_interactivity` can compute a coupling live | `KHR_physics` joint object: limits and drives only; no other property |
| [4](#hypothesis-4-step-ap242-kinematics-beats-gltf-for-exact-exchange-of-mechanisms) | STEP AP242 kinematics fits our STEP export better than glTF for exact exchange of mechanisms | **confirmed in part**: it is the only standard that carries pairs, couplings and ranges tied to shapes, but the tested route is AP242 Edition 4 XML (our AP214 Part 21 schema has only the first-edition kinematic entities), the pair frames lose the face they came from, and readers support only some pairs | CAx-IF, *Recommended Practices for AP242 XML Kinematics* 1.3 (2025): pair frames written as absolute positions; per-system support notes (read through a reading tool, so paraphrased) |
| [5](#hypothesis-5-khr_interactivity-and-khr_animation_pointer-can-drive-a-mechanism-live) | `KHR_interactivity` and `KHR_animation_pointer` could drive a mechanism live | **confirmed, in two ways; open for a general solver.** Any mechanism: a behaviour graph can scrub its precomputed animation to any time from a click or a host event. Closed-form mechanisms: computed live (trigonometry, quaternions, a tick event, writes to node transforms). A loop solver would have to be rewritten as a behaviour graph. No standard slider input exists. `KHR_animation_pointer` still replays keyframes | `KHR_interactivity`: "Complete, Ratified"; `animation/start` with start time equal to end time applies "the glTF animation state at the timestamp"; `event/onTick`, `pointer/set`; `KHR_animation_pointer`: "animating arbitrary glTF properties" from keyframes |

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
  step for redundant arms; that chapter was not reached in this reading, so the reference is unverified). SolveSpace
  takes the minimum-norm least-squares step at every Newton iteration, and OndselSolver the mass-weighted least change
  from the previous pose (section 3): the same choice, made by both open assembly solvers read.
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
     SolveSpace writes its 3D entities), and every joint other than the screw is a set of polynomial rows between two
     frames (the screw ties a slide to an angle, which is not polynomial, section 2). Every joint is then a row group of
     the report, so a circuit can name tree joints too, and rigid parts are directly parts.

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
  *Introduction to Numerical Continuation Methods*, SIAM, 2003; read through its contents and secondary texts only).
  Allgower and Georg correct by Newton or Gauss–Newton; a damped corrector is compatible, but their convergence theory
  is for Newton-like correctors. Their standard answer to "small enough" is steplength adaptation (their chapter 6:
  halve the step when the corrector fails, grow it when it converges fast), not a fixed small step. Where the driver
  itself turns back (a rocker driven by its angle at its extreme, a **fold** of the driver), pseudo-arclength steps
  along the curve pass the turning point (H. B. Keller, "Numerical solution of bifurcation and nonlinear eigenvalue
  problems", in P. H. Rabinowitz (ed.), *Applications of Bifurcation Theory*, Academic Press, 1977, pp. 359–384; read
  through Keller's own 1987 lectures, §4.5). The step is along the last tangent, and the arclength mixes millimetres
  and radians, so it needs a scaling weight between the pose and the driver, as BifurcationKit.jl's implementation
  has.
* A **dead centre or a toggle** needs two tests (C. Gosselin and J. Angeles, "Singularity analysis of closed-loop
  kinematic chains", *IEEE Transactions on Robotics and Automation* 6(3), 1990; abstract only, the types read through
  Gosselin's 1988 thesis and P. Donelan's 2010 survey): the Jacobian with respect to the solved values (the driver's
  column removed) losing rank, where the output can move with the driver locked and the driver can no longer move the
  mechanism (**type II, a dead point**); and the rate of an output with respect to the driver passing through zero,
  where the output stops and turns back (**type I, a toggle or limit position**). The first alone misses the second:
  a slider-crank driven by its crank keeps a full-rank loop Jacobian at the aligned pose while its slider stops. **The
  type depends on which joint drives**: the same aligned slider-crank pose is type I with the crank driving and type II
  with the slider driving. Under D2 the mechanism passes it as the real one would, and the report logs the pose, the
  driver, the type and the branch taken (the orientation signs before and after). The first version and the proposal
  said "stop and report"; that contradicted D2 and is corrected. Modelica's analytic loops are the contrast: they stop
  with an assert at such a pose (section 4).
* A **bifurcation**, where two branches really cross (a parallelogram linkage folding into an antiparallelogram), is not
  a dead centre: there the full Jacobian, driver column included, drops rank, while at a fold only the Jacobian with
  respect to the solved values does and no choice is needed. At a bifurcation the continuation must choose (Keller's
  branch switching, his §5.26, not reached in this reading). A sign change of a determinant along the curve is a cheap
  detector: of the Jacobian with respect to the solved values along an arc (Keller 1987, §3.17), or of the augmented
  Jacobian along the arclength (Allgower and Georg's chapter 8, known through secondary texts). D2 says the passage is
  logged with the branch taken; the rule for which one (the branch whose tangent is closest to the incoming one is the
  usual choice) is for #331 to fix and for joints to share. A document can still name the branch it wants, per loop
  (proposal §5.6). The log should use the literature's words consistently: the **solutions** for one driver value, the
  **circuits** (real connected pieces of the motion, left only by taking the mechanism apart), and the **branches**
  (pieces of a circuit between singular poses) (Wampler and Sommese 2011).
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
equality for the next steps, section 2) and is released when its multiplier would pull; the active set is carried
from step to step, which is how lost motion in a slotted rod works. Switching one guard at a time is a
simplification: Pfeiffer and Glocker decide all the candidate contacts together, as one linear complementarity
problem, because contacts that close together interact. It is fine for guards that rarely interact, and the build
must say when several close in the same step. OndselSolver handles FreeCAD's joint limits the same simple way: solve,
activate a violated limit, solve again (section 3). A
guard reached by a **driven** freedom (the driver asks for more than the limit allows) cannot be passed: the motion
stops there with a named event, never a silent clamp. The margin of each guard along the motion, and the tightest
one, are the report #383 asks for ("severity and margins").

### 1.6 What stays out of the core

The core stays without geometry. Ports (frames read from named faces), the realised-joint checks (fit, bearing length,
retention, friction circle), contacts evaluated on exact NURBS faces and the clearance along a motion belong to the
kernel's geometric layers, which give the core expressions and motions, as `packages/sketch` does for sketches.

## 2. Theory

Kept from the first version, with the constraints work and recent work added, and corrected on 2026-12-14 by the
second reading pass. Many classic references of this section could be read only in part, by their abstract, or
through a secondary source (opening note and Sources); a claim that rests on a secondary source says so.

### Kinematic pairs (Reuleaux)

F. Reuleaux, *Theoretische Kinematik* (1875; *The Kinematics of Machinery*, trans. A. B. W. Kennedy, Macmillan,
1876) treats a machine as a chain of links joined by **pairs**: two elements, one on each link, whose forms allow each
only one definite motion relative to the other (§3 and the preface; the chapters on pairs, III to V, were not reached).
His "closed" chain means a constrained one (one freedom, *zwangläufig*), not a loop. The classification still used:

* **Lower pairs** touch over a surface, and the two elements are the same surface seen from both sides, one solid and
  one hollow. Reuleaux's own constrained lower pairs are the turning, sliding and screw pairs (as an early textbook that
  follows him puts it, "the three classes of lower pairs"). The list of six below, and the argument that only six
  surfaces can slide on themselves (the surfaces invariant under a subgroup of the rigid motions), come from later work:
  Hervé's group view (1978), Hunt (1978) and Waldron, known here through the secondary literature and not verified in
  their own texts. Until Reuleaux's chapter III is read, whether he names the sphere and the plane as pairs stays open:

  | pair | surface | freedoms | motion subgroup |
  |---|---|---|---|
  | revolute (turning) | surface of revolution | 1 (turn) | rotations about a fixed axis |
  | prismatic (sliding) | general prism | 1 (slide) | translations along a fixed direction |
  | screw (helical) | helicoid | 1 (turn and slide tied by the lead) | screw motions of one pitch |
  | cylindrical | circular cylinder | 2 (turn, slide) | rotations and translations along one axis |
  | spherical | sphere | 3 (turns) | rotations about a fixed point |
  | planar | plane | 3 (two slides, one turn) | the planar motions |

  The surface fixes the motion. A revolute pair's elements can be any surface of revolution about the axis: a pin in a
  bore, a cone in a cone. A spherical pair's can be a ball in a socket. That is why a lower pair can be **realised by
  named faces**: a cylinder and its bore, a plane on a plane. J. M. Hervé, "Analyse structurelle des mécanismes par
  groupe des déplacements", *Mechanism and Machine Theory* 13(4) (1978), pp. 437–450 (paywalled, no abstract reached;
  known only through the secondary literature, unverified), works with the twelve subgroups of the displacement group
  SE(3), of which the lower pairs are those a surface contact realises, and builds mobility on that group structure. It
  classes mechanisms as **trivial**, **exceptional** (overconstrained for a group reason: planar, spherical and Sarrus
  chains) and **paradoxical** (overconstrained by special proportions: Bennett's linkage). That is a distinction a joint
  report could use.
* **Higher pairs** touch at points or along lines: a cam and its follower, gear teeth, a wheel rolling on a rail, a
  ball between two plates, a pin in a slot. Their relative motion is not a subgroup: it depends on the shapes in
  contact, and the contact can be lost. Reuleaux keeps the elements in contact by **pair-closure** (by form: a pin in
  a slot of its width), by **force-closure** (a follower held on its cam by a spring or by gravity) or by
  **chain-closure** (links added to carry a chain over a dead point, like the coupled cranks of a locomotive). These
  are Kennedy's terms, from the contents of chapter IV, which was not reached. Chain-closure is a modelling choice a
  kernel meets too: continue through the dead point (D2) or add the link. Reuleaux's chapter V treats the dead points
  of incomplete chains, the historical origin of the dead points below.
* **Tension and compression organs** (Reuleaux's *Zugorgane* and *Druckorgane*, Kennedy's "tension-organs" and
  "pressure-organs"): belts, cords, ropes and chains carry only tension; fluids in a cylinder carry only compression.
  They are one-sided by nature (see below). Reuleaux's chapter on them was not reached, so the attribution is
  unverified.

Two refinements matter for a kernel. First, the **universal (Hooke) joint**, the **constant-velocity joint** and the
**gear pair** are not Reuleaux pairs but are offered by every CAD and multibody tool as single joints: they are
assemblies of pairs (two revolutes for the universal joint) or a coupling between two revolutes (a gear pair). Second,
a pair is a contact between two **elements**, not between two parts: one part has as many elements as it has places
where it meets others. That is what CAD now calls a mate connector or a port.

### Mobility

The **Chebychev–Grübler–Kutzbach** count (P. L. Chebyshev, 1869; M. Grübler, "Allgemeine Eigenschaften der
zwangläufigen ebenen kinematischen Ketten", *Der Civilingenieur* 29, 1883, the planar criterion; K. Kutzbach,
"Mechanische Leitungsverzweigung, ihre Gesetze und Anwendungen", *Maschinenbau* 8(21), 1929, pp. 710–716, to whom the
spatial form is usually credited; none of the three found online, the formulas checked against Lynch and Park's
Proposition 2.2) gives the degrees of freedom of a mechanism of n links (ground included) and j joints, joint i with
f_i freedoms:

  M = 6 (n − 1 − j) + Σ f_i in space, and M = 3 (n − 1 − j) + Σ f_i in the plane.

507's planar formula, M = 3(n − 1) − 2·lower − higher, is the plane case with f = 1 for a lower pair and f = 2 for a
higher pair.

The count assumes every constraint independent. It fails both ways:

* **Overconstrained mechanisms** move although the count says they cannot. G. T. Bennett, "A new mechanism",
  *Engineering* 76 (1903), pp. 777–778 (not found online; the conditions known from secondary sources: opposite links
  equal in length and twist, a / sin α = b / sin β): a spatial four-bar of revolutes with skew axes and the right
  proportions has M = 1, though the count gives −2. It is the only mobile loop of four revolutes that is neither
  planar nor spherical (J. Schicho 2020). P. F. Sarrus, *Comptes rendus* 36 (1853), p. 1036 (read through Bennett's
  1905 description): two chains of three parallel hinges, the two hinge directions not parallel, guide a plate in a
  straight line, M = 1 against a count of 0. Any planar linkage built in space is overconstrained: a planar
  four-bar of revolutes counts as −2 in space, though it moves. So does a parallelogram linkage with a redundant
  bar, which the count gives as rigid even in the plane.
* **Redundant and singular configurations** lose or gain freedoms at particular poses: a four-bar in its folded
  position, a slider–crank at a dead point.

The remedy in the literature is to replace counting by **rank**: the instantaneous (differential) mobility at a pose is
the dimension of the kernel of the constraint Jacobian (the velocities the constraints allow), and the number of
redundant constraints is the number of rows less its rank. G. Gogu, "Mobility of mechanisms: a critical review",
*Mechanism and Machine Theory* 40(9) (2005), pp. 1068–1097, reviews the published formulas and their failures; G. Gogu,
"Chebychev–Grübler–Kutzbach's criterion for mobility calculation of multi-loop mechanisms revisited via theory of
linear transformations", *European Journal of Mechanics A/Solids* 24(3) (2005), pp. 427–441, restates mobility
through the ranks of the chains' velocity spaces (their "spatiality", in his word); both are paywalled and known only
by their metadata and a companion abstract. J. Angeles, *Fundamentals of Robotic Mechanical Systems* (Springer, 4th
ed. 2014), was cited for mobility as the nullity of the loop-closure Jacobian; the book is sold, its contents do not
show it, and the attribution is unverified. Rank at one pose is pointwise: the Jacobian's nullity can be higher at a
singular pose than nearby, so the rank must be taken at a generic pose (or at several), and a drop in rank along a
motion is itself a finding (a dead point, a branch point). Wampler, Larson and Erdman (2007) put it as a mechanism
having fewer finite freedoms than infinitesimal ones.

The practical form, used by SolveSpace (a sparse QR of the Jacobian) and FreeCAD's PlaneGCS (a QR of its transpose)
(section 3; Simscape's method could not be verified): build the residuals of all constraints, take their Jacobian at the
current pose, and report the rank, the free directions (the kernel) and the redundant rows. This is now built:
`packages/constraints` computes the rank by SVD at the solved point and returns the redundant rows as fundamental
circuits in document order (#321, section 1).

Two refinements from the constraints work and later literature. First, the sketch research found the same lesson for
sketches ("counting is not enough, the rank decides", [sketches.md](sketches.md), "Structural and geometric states
differ"), and the Handbook's chapter 23 (A. St. John) gives a structural count for bodies joined by CAD constraints, a
[3,3] count checked by a pebble game, with two written gaps (point–point coincidences between bodies, and blocks rigid
only in context); it can explain a redundancy structurally, but the rank stays the authority. Second, some mechanisms
change mobility from one branch to another (kinematotropic mechanisms, K. Wohlhart, "Kinematotropic linkages", in
*Recent Advances in Robot Kinematics*, Kluwer, 1996, abstract only: passing a singularity, the mobility changes
"permanently", until it passes back), so mobility is a property of a pose and a branch, not of the mechanism.
A. Müller, "Generic mobility of rigid body mechanisms", *Mechanism and Machine Theory* 44(6), 2009, pp. 1240–1255
(abstract only), defines **generic** mobility, the mobility that almost every mechanism of a given topology and joint
types has, for almost all link dimensions: generic over the geometry, not over poses. At a pose he separates the
**local** mobility (the dimension of the configuration space near the pose) from the **differential** mobility (the
nullity of the constraint Jacobian), which can be larger. The rank the core computes is the differential one; it
equals the local one at regular poses. The report must therefore give the rank where the mechanism is, say which
mobility it is, and log where it changes.

### Screw theory

R. S. Ball, *A Treatise on the Theory of Screws* (Cambridge, 1900; read to chapter IV): every rigid motion is, at any
instant, a turn about an axis with a slide along it, a **twist** (a screw with a pitch, the translation per radian of
turn, and an amplitude, §1–3); every system of forces on a body reduces to a force along an axis with a couple about
it, a **wrench** (§7). A twist and a wrench are **reciprocal** when the wrench does no work on the twist (§20: their
"virtual coefficient is zero"). His chapters X to XVIII (not reached) treat the freedom of the n-th order: a body that
can twist about every screw of an n-system is unmoved by every wrench of the reciprocal (6 − n)-system, the exact
statement behind the first bullet below. K. H. Hunt, *Kinematic Geometry of Mechanisms* (Oxford, 1978), and J. K.
Davidson and K. H. Hunt, *Robots and Screw Theory* (Oxford, 2004), both sold and not read, are the usual references for
the uses, which agree with Ball's chapters read:

* A joint allows a **twist system** (a revolute: the one twist of pitch 0 on its axis; a screw: the twist of pitch
  equal to the lead over 2π; a cylindrical: two twists), and transmits the **reciprocal wrench system** (a revolute
  carries every force through its axis and every couple square to it).
* The twists a chain of joints allows are the span of its joints' twists; the motions a closed loop allows are, at a
  pose and to first order, the intersection of its two branches' spans. Mobility and its loss at singular poses come
  out as dimensions of these spans: this is the rank method above in geometric form, with the same limit (finite
  mobility needs the group or higher-order analysis of Hervé and Müller).
* Statics falls out of the same algebra: the wrench a joint must carry, the friction couple it can resist, the
  direction a contact can push (a one-sided wrench).

In matrix form a twist is an element of the Lie algebra se(3), a 6-vector, and a motion is its exponential:
R. W. Brockett, "Robotic manipulators and the product of exponentials formula", in P. A. Fuhrmann (ed.), *Mathematical
Theory of Networks and Systems*, LNCIS 58, Springer, 1984, pp. 120–129 (paywalled; credited by Murray, Li and Sastry);
R. M. Murray, Z. Li, S. S. Sastry, *A Mathematical Introduction to Robotic Manipulation* (CRC, 1994; now open access,
read to chapter 2); K. M. Lynch and F. C. Park, *Modern Robotics* (Cambridge, 2017). The order of the coordinates
differs: Lynch and Park write (ω, v), Murray, Li and Sastry (v, ω). The kernel must say which it uses.

### Joint frames: Denavit–Hartenberg and product of exponentials

* **Denavit–Hartenberg** (J. Denavit and R. S. Hartenberg, "A kinematic notation for lower-pair mechanisms based on
  matrices", *Journal of Applied Mechanics* 22(2), 1955, pp. 215–221; abstract only) attaches a frame to each link so
  that each joint is four numbers (two offsets, two angles) between consecutive z axes. It was written for all
  lower-pair mechanisms, closed loops included (its examples are spatial closed mechanisms); what it assumes is that
  each link joins exactly two joints (a simple chain or one loop), so trees and multi-loop mechanisms need extensions.
  It is compact, but the frame placement is forced by the axes: for parallel axes the common normal is not unique,
  and for nearly parallel axes the parameters are ill-conditioned, a tiny change of direction moving the common
  normal's foot far away (S. Hayati, "Robot arm geometric link parameter estimation", IEEE CDC 1983, known through
  Hayes and O'Leary 2001, adds a fifth parameter for that case). The "modified" convention (J. J. Craig,
  *Introduction to Robotics*, 1986, not read) moves the frames but keeps the limits.
* **Product of exponentials**: each joint is a twist in a reference pose, and the pose of the chain is
  e^{ξ1 θ1} ··· e^{ξn θn} M. Any frames, any axes, no special cases; joints of any pitch (screws) fit the same
  form. Lynch and Park make it the default; it is what a solver differentiates, since the Jacobian columns are the
  joint twists carried to the current pose (standard; their chapters 4 and 5 were not reached in this reading).
* **What CAD does instead**: frames on features. A mate connector in Onshape, a joint origin in Fusion 360, a `Joint`
  location in build123d, an anchor in BOSL2 is a frame placed on a part's face, edge, vertex or axis, with a
  convention for which axis a joint moves about. Onshape, FreeCAD and BOSL2 use z (BOSL2's anchor direction), and
  Simscape the base frame's z; Fusion lets the user pick the motion axis per joint; build123d's revolute, linear and
  cylindrical joints take the axis as an argument, with an angle reference; PhysX uses x. A joint is then "make
  frame A of part 1 coincide with frame B of part 2, up to the joint's motion". This is DH's purpose without its
  restrictions, and it is what lets a joint follow the geometry it is placed on.

### Branches, singularities, dead points and toggles

A closed loop's constraint equations have, for a given driver value, several **solutions** (a four-bar's open and
crossed forms, a slider–crank's two elbow positions). C. W. Wampler and A. J. Sommese, "Numerical algebraic geometry
and algebraic kinematics", *Acta Numerica* 20 (2011), pp. 469–567 (the authors' preprint, Part I read), show how to
find all of them. A planar four-bar has two for one input angle; but in their sense the **assembly modes** are the
irreducible components of the whole motion, and a generic four-bar's motion is one irreducible curve that can have one
or two real **circuits** (real connected pieces, left only by taking the mechanism apart), each cut into **branches**
by its singular poses. The general Stewart platform's forward problem has 40 solutions, counted in complex numbers for
generic parameters (M. Raghavan, "The Stewart platform of general geometry has 40 configurations", *Journal of
Mechanical Design* 115(2), 1993, pp. 277–282, abstract only); that all 40 can be real was shown later (P. Dietmaier,
"The Stewart-Gough platform of general geometry can have 40 real postures", *Advances in Robot Kinematics*, Kluwer,
1998, abstract only). C. Gosselin and J. Angeles, "Singularity analysis of closed-loop kinematic chains", *IEEE
Transactions on Robotics and Automation* 6(3) (1990), pp. 281–290 (abstract only; the types read through Gosselin's
1988 thesis and Donelan's survey, *Advances in Robot Manipulators*, InTech, 2010), classify the poses where a loop
changes character by the two Jacobians J_q (input) and J_x (output) of its relation J_q q̇ + J_x ẋ = 0:

* **Type I (toggle, limit position)**: J_q loses rank; an input velocity gives no output velocity, the output is at
  an extreme, and a small input effort holds a large output load (a toggle clamp, a knee press, a crank–rocker at the
  rocker's reversal, a slider–crank driven by its crank with crank and rod in line: the crank turns, the slider does
  not).
* **Type II (dead point)**: J_x loses rank; the output can move with the input locked, so the input can neither drive
  the output nor hold a load in that direction (a crank driven by its piston or treadle at dead centre); branches can
  switch here.
* **Type III**: both at once, for special proportions.

The type of a pose **depends on which joint is the input**: the same aligned slider–crank pose is type I with the crank
driving and type II with the slider driving. Names are not uniform in the literature (Gosselin and Angeles do not use
"dead point" or "toggle"; Wampler and Sommese speak of input and output singularities), so the kernel's report should
define each type by what moves. A second split matters as much: a **configuration-space singularity**, where the
configuration space itself is not smooth (a bifurcation), does not depend on the choice of driver, while Gosselin and
Angeles' types do (Lynch and Park's chapter 7 names configuration-space, actuator and end-effector singularities, after
F. C. Park and J. W. Kim, *Journal of Mechanical Design* 121, 1999, not read; known through the book's video page).

Tracking one branch through a motion is **continuation** (E. L. Allgower and K. Georg, *Numerical Continuation
Methods*, Springer, 1990; *Introduction to Numerical Continuation Methods*, SIAM, 2003; not read beyond the contents
and secondary texts). Stepping the driver and correcting from the last pose is **natural-parameter** continuation: it
fails at a fold of the driver, where the steps shrink as the Jacobian with respect to the solved values becomes
singular. Allgower and Georg instead make the driver one more unknown, predict along the tangent of the solution curve
(the kernel of the full Jacobian, driver column included), correct by Newton, and adapt the step so that the corrector
stays in the same basin. **Pseudo-arclength** continuation (H. B. Keller, 1977) steps along an approximate arclength
(along the last tangent) instead of the driver, so it passes simple folds of the driver (a crank–rocker's rocker
reverses) without failing. A **bifurcation** is different: there the full Jacobian drops rank, the predictor must
choose, a branch switch is needed, and a solver that only re-solves from the last pose may jump. 507's slot at ~203
that let a pin toggle onto a second branch is this case.

**What a mechanism does at a dead point or a toggle is now the owner's decision D2** (2026-12-12, on #197): it
continues along its configuration curve, as the real mechanism does, and each passage is logged with the branch taken.
The first version proposed stopping instead; section 1.4 says how joints follow D2.

**All the assembly modes at once.** Continuation follows one branch. To list every assembly mode of a loop (to show the
user the other ways the mechanism can be put together, or to check that a document's branch exists), homotopy
continuation finds, with probability one and barring path failures, all isolated complex solutions of the polynomial
loop equations, and the real ones are kept afterwards (Wampler and Sommese 2011; P. Breiding and S. Timme,
"HomotopyContinuation.jl: a package for homotopy continuation in Julia", *Mathematical Software – ICMS 2018*, LNCS
10931, pp. 458–465). Written in Study's kinematic mapping, a rigid motion is a point of the Study quadric, a
six-dimensional quadric in the projective space P^7 (its exceptional 3-space removed), and the constraints of the lower
pairs other than the screw pair are polynomial. **The screw pair's are not**: its rotation and translation are tied by
a transcendental relation, so this route does not cover screw joints directly (M. L. Husty and H.-P. Schröcker,
"Algebraic geometry and kinematics", in *Nonlinear Computational Geometry*, IMA Volumes 151, Springer, 2010, pp.
85–107, abstract only, read through Husty and Walter's lecture chapter; H. Abban, Z. Li, J. Schicho, "An algebraic
study of linkages with helical joints", 2014). This is a later tool for the editor, not a need of
the first build: the sketch research reached the same conclusion for sketches (the locus method shows a mechanism's
other positions, [sketches-proposal.md](sketches-proposal.md) §3.8).

### One-sided constraints and complementarity

A contact pushes and never pulls; a cord pulls and never pushes; a stop stops one way. Each is an inequality on a
gap g(q) ≥ 0 with a force λ ≥ 0 that acts only when the gap is closed, λ g = 0: a **complementarity** condition.
F. Pfeiffer and C. Glocker, *Multibody Dynamics with Unilateral Contacts* (Wiley, 1996; chapter 1 read): the product
of a contact's relative kinematics and its force is always zero, "a basic law of unilateral dynamics"; a contact
starts when its distance reaches zero and ends when its force would change sign, each event flagged by an indicator
function, and the active set of all contacts is found by solving one linear complementarity problem (LCP) rather than
by trying combinations. R. W. Cottle, J.-S. Pang and R. E. Stone, *The Linear Complementarity Problem* (Academic Press,
1992; contents only) is the standard reference for the LCP. In time-stepping dynamics: D. E. Stewart and J. C.
Trinkle, "An implicit time-stepping scheme for rigid body dynamics with inelastic collisions and Coulomb friction",
*International Journal for Numerical Methods in Engineering* 39(15) (1996), pp. 2673–2691; M. Anitescu and F. A.
Potra, "Formulating dynamic multi-rigid-body contact problems with friction as solvable linear complementarity
problems", *Nonlinear Dynamics* 14 (1997), pp. 231–247 (both abstract only; their common form read through Anitescu
and Hart 2004). In this family joints and contacts sit in one system, joints as equality rows and contacts as
complementarity rows, which is the mixed system the guards make; and Anitescu and Potra's point is that the
velocity-level form always has a solution, where older acceleration-level forms can have none, so the velocity or
position level is the one to copy.

For kinematics (no forces, no time), the same idea gives **active sets**: a one-sided constraint is either active (an
equality) or not (ignored), and the solver switches it on when its gap would go negative and off when its multiplier
would go negative. A follower settled "by least motion" on its cam (507's `settle`) is a minimisation with the contact
as an inequality, which is this. History-dependent lost motion (a slotted rod that only moves once the pin reaches the
slot's end) is the same with the active set carried from the previous pose. Since 2026-12-13 these inequalities have a
name in this project: the **guards** of #383 (section 1.5). The add-and-drop rule is the active-set rule of quadratic
programming (J. Nocedal and S. J. Wright, *Numerical Optimization*, 2nd ed., Springer, 2006, chapter 16; sold, not read,
the rule read through D. Bindel's Cornell lecture). Guards between NURBS faces make a nonlinear least-squares problem
with nonlinear inequalities, whose textbook treatment is sequential quadratic programming (their chapter 18, chapter
number unverified) or an active-set Gauss–Newton, with chapter 16's rule applied at each Levenberg–Marquardt step.

### Clearance (play), friction at joints, compliance

* **Play.** A real revolute is a pin in a bore with a radial clearance c: the pin's centre moves within a disc of
  radius c = R_bore − R_pin, and the joint has two small extra freedoms (and, if the bore is short, tipping freedoms).
  P. Flores, J. Ambrósio, J. C. P. Claro and H. M. Lankarani, *Kinematics and Dynamics of Multibody Systems with
  Imperfect Joints* (Springer, 2008; sold, read through P. Flores and J. Ambrósio, "Revolute joints with clearance in
  multibody systems", *Computers and Structures* 82, 2004, pp. 1359–1369), review three families of models: the
  **massless link** of length c (from the earlier literature, Wu and Earles 1977, Earles and Seneviratne 1990; it
  assumes the pin always touches the wall), the spring-damper, and momentum exchange; their own is a fourth, two
  colliding bodies with a continuous contact force (Lankarani and Nikravesh's Hertz law with hysteresis damping) and
  Coulomb friction, with free flight, impact and continuous contact as motion modes. The tilt within the play of a
  bore of length L is about 2c / L radians (diametral play 2c over the length L, for small angles: elementary
  geometry, not from Flores), which is what tips a pawl in 507's ~80.
* **Fits.** ISO 286-1:2010 and 286-2:2010 (sold by ISO; part 1's preview read) give the tolerance grades (IT) and
  fundamental deviations that define a fit, and so the least and largest clearance of a pin in its bore; part 2
  tabulates the limit deviations. The named preferred fits come from preferred-fit tables (ANSI B4.2-1978 and
  handbooks drawing on ISO 286): H8/f7 close running, H9/d9 free running and H11/c11 loose running for a pin that
  must turn freely; H7/g6 sliding (accurate guiding with little play: 0.009 to 0.050 mm at 40 mm); H7/h6 locational
  clearance; H7/p6 locational interference (a light press fit), with H7/s6 and H7/u6 for medium and force drives.
  A kernel that knows the pin's and the bore's exact radii knows the nominal clearance; the fit adds the band.
* **Friction at a revolute.** With friction coefficient μ = tan φ and journal radius r, the **friction circle** about
  the pin's centre has radius r sin φ ≈ μ r. When the joint slips, the reaction's line is tangent to it, on the side
  that makes its moment oppose the relative rotation; when it does not slip, the line passes within it (classic:
  J. J. Uicker, G. R. Pennock and J. E. Shigley, *Theory of Machines and Mechanisms*, Oxford, 5th ed. 2017; sold, not
  verified on this edition, read through E. Söylemez's METU lecture notes). A load whose line passes inside the
  friction circle cannot turn the joint: this is self-locking, and it is how a lever on a bare screw shank clamps
  (507's ~78).
* **Friction at a prismatic pair** gives the **tipping couple**: a slider bearing on its guide at two points L apart,
  pushed by a force parallel to the guide at offset e, presses the guide with two opposite forces F e / L, whose
  friction 2 μ F e / L exceeds F when e / L ≥ 1 / (2μ): it jams, whatever the load and the clearance (the "2:1 rule"
  of linear-bearing makers for μ ≈ 0.25). A load across the guide, such as a weight, changes the condition.
* **Compliance**: a joint as a stiff spring (a bushing in vehicle models, a flexure in precision mechanisms). It
  turns an overconstrained mechanism into a solvable one, at the price of a stiffness parameter. Flexure joints
  (S. T. Smith, *Flexures: Elements of Elastic Mechanisms*, Gordon and Breach, 2000; L. L. Howell, *Compliant
  Mechanisms*, Wiley, 2001; both sold, contents only) are joints whose motion is bending: a printed living hinge is
  one. Howell's **pseudo-rigid-body model** gives a kinematic kernel its form: a revolute at the flexure's
  characteristic pivot, a torsional spring for its stiffness, and a range limit from the strain allowed. A compliant
  link cannot turn continuously like a pin joint.

## 3. CAD practice

The vendors' help pages were read through a reading tool, which paraphrases; the open tools were read from their
source.

### SolidWorks

**Unverified.** The SolidWorks help is rendered by JavaScript, which the reading tool does not run, and no page could
be read on 2026-12-14; what follows is kept from the first version and needs a person to check it in a browser.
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

A connector has an **owner entity** and is reused "on every instance of that part in every assembly"; implicit
connectors come from inferred points (centroids, midpoints, vertices, circle centres) and "follow the geometry, so
changing the part moves the Mate" (Onshape help, "Mates").

Mates: fastened, revolute, slider, planar, cylindrical, pin slot, ball, parallel, tangent (which has no connectors),
width, and **group** (instances fixed together without mates). Each has the degrees of freedom it leaves (revolute:
rotate about the connector's z; pin slot: z and x), and optional **limits** on them, a minimum and a maximum
"measured from the second connector selected to the first". **Relations**: gear and rack and pinion couple two mates,
linear couples two mates' motions at a constant ratio, and **screw** ties the rotation of a single cylindrical mate to
its own translation ("distance per revolution"). Mates are solved simultaneously, can be **solved** in the assembly
(drag) and **animated** one degree of freedom at a time (a "relation chain" animation was not seen on the pages read).
**Named positions** store the mates' degree-of-freedom values, and fail when a value falls outside its limit; the
first version's link between a "mate value" and configurations was not found.

### Fusion 360

**Joints** between two joint origins (frames snapped to a point, centred between two faces, or at the intersection of
two edges): rigid, revolute, slider, cylindrical, pin-slot, planar, ball. The motion axis is chosen per open freedom
(X, Y, Z or a custom axis), not fixed to z, and a joint creates a parameter that can be changed. **As-built joints**
take the parts where they already are and only declare the motion; ordinary joints move one part to meet the other.
**Joint limits** (min, max, rest) on each freedom. **Motion links** relate two joints' freedoms by a value per joint
and a reverse flag (the ratio is their quotient; the page names neither gears nor racks). **Contact sets** "use
physical contact between components to limit movement" (collision as a one-sided constraint, computed on the fly).
**Motion study** drives chosen joints through points and values (Autodesk Fusion help, "Joint types", "Joint Motion
Limits", "Motion Link reference", "Contact sets", "Motion studies").

### Creo and CATIA

* **Creo Mechanism** (PTC help, "About Predefined Constraint Sets" and the mechanism pages): connections rigid, pin,
  slider, cylinder, planar, ball, weld, bearing (a ball sliding along a line), general (one or two configurable
  constraints), 6DOF, gimbal and slot; then cam–follower connections, gear pairs, belts and 3D contacts as separate
  entities; servo motors as drivers. A cam–follower with **Enable Liftoff** may separate "during a drag or analysis
  run": a one-sided contact in a CAD tool. A connection is a predefined constraint set placed on picked references
  (axes, planes, points), close to a mate connector but not a stored frame.
* **CATIA DMU Kinematics**: Dassault's guide needs a customer login and was not read; read instead, a Wichita State
  University (NIAR) training manual, *CATIA Kinematics, CATIA V5R30*. Joints revolute, prismatic, cylindrical, screw,
  spherical, planar, rigid, point–curve, slide–curve, roll–curve, point–surface, universal, constant-velocity, gear,
  rack and cable; to simulate, "you must have commands assigned to it, giving it 0 degrees of freedom". All six lower
  pairs and four curve and surface joints as named joint types; no surface-on-surface (cam) joint in the list read.

### Open tools

* **FreeCAD Assembly** (the built-in workbench since FreeCAD 1.0, 2024, with the Ondsel solver, OndselSolver; read
  from `src/Mod/Assembly` and the wiki's mirror): thirteen joints, fixed, revolute, cylindrical, slider, ball,
  distance, parallel, perpendicular, angle, rack and pinion, screw, gears and belt (a gear joint with one radius
  negated). Each joint holds two joint coordinate systems, each recomputed on every recompute from a referenced face,
  edge or vertex plus a chosen vertex, with an offset, or detached to a fixed placement: they follow the topology,
  but live on the joint, not on the part. Distance is a family of about twenty surface-pair cases (point on plane,
  line in plane, cylinder on sphere and so on), FreeCAD's form of the simpler higher pairs. Limits (a minimum and a
  maximum length on slider and cylindrical, angle on revolute and cylindrical, each enabled separately) are sent to
  the solver only when no simulation runs. A pre-solve flips a part's frame "in the current closest direction" before
  the numerical solve: the branch is chosen by that heuristic and the start pose (the wiki advises dragging the parts
  "into an easier to compute position"). Drivers came with the Simulation object of FreeCAD 1.1: motions as formulas of
  time on a joint. **OndselSolver** is a full multibody dynamics code; its assembly step is a Newton solve of the
  mass-weighted least change from the previous pose, on bodies with quaternions; redundancy is found by full-pivot
  elimination, and the redundant constraints are removed and reported per joint, not as circuits; limits are an
  active set (solve, activate a violated limit, solve again). Before it, three workbenches showed three approaches:
  **A2plus** (constraints between features, solved by a damped per-part relaxation of moves and spins, with no rank
  or freedom diagnosis), **Assembly3** (constraints solved by SolveSpace's solver), **Assembly4** (no solver at all:
  each part is placed by attaching its local coordinate system to another's with FreeCAD's attacher, an explicit tree
  of frames, read only through a reading tool's summary).
* **SolveSpace** (J. Westhues; `src/system.cpp` read in full): a parametric 2D/3D CAD whose solver is a "modified
  Newton's method" on all constraint residuals. A symbolic pass first substitutes the equations of the form a − b = 0
  between two parameters, then solves the equations in a single unknown on their own. Every Newton step is then the
  minimum-norm least-squares step (by a sparse QR of the transposed Jacobian; normal equations when there are more
  equations than unknowns), with a backtracking line search, and dragged parameters are scaled so the others move
  less. It reports the remaining degrees of freedom (unknowns less the rank of a sparse QR). When a system is
  inconsistent or redundant it finds the constraints at fault by removing each in turn and testing the rank again,
  under a timeout; when Newton does not converge it lists the unsatisfied constraints instead. Its library's
  documentation says the initial guess "determines which solution gets chosen". Its solver is a reusable C library
  (libslvs), used by Assembly3.
* **PlaneGCS** (FreeCAD's sketcher solver; `GCS.h` in full, `GCS.cpp` in part): residuals of 2D constraints minimised
  by DogLeg (the default), Levenberg–Marquardt or BFGS, plus a sequential quadratic programming mode that minimises the
  temporary constraints (a drag target) subject to the others. It first splits the system into connected components
  and eliminates equalities. Its diagnosis is a QR of the transposed Jacobian (dense with full pivoting below about 200
  parameters, sparse above); each group it finds is one dependent constraint with those it depends on, a fundamental
  circuit, as in `packages/constraints`. A popularity heuristic then picks one constraint per group to drop, and a
  re-solve without them tells redundant from conflicting. Its free-parameter list is partial, by its own comment.

### Code-CAD, closest to how this project works

* **build123d** (`Joint` classes; `docs/how_to/joints.rst`, `docs/reference/joints.rst`, `joints.py`): `RigidJoint`,
  `RevoluteJoint`, `LinearJoint`, `CylindricalJoint` and `BallJoint`, each bound to a part under a label
  (`part.joints["name"]`). A rigid joint is a full `Location`; revolute, linear and cylindrical joints are an axis
  (default Z) plus an angle reference; a ball joint has a range per axis. Ranges (`angular_range`, `linear_range`) are
  checked, not solved: a value outside raises `ValueError`. `joint_a.attach(joint_b, ...)` moves the second part so
  that the joints coincide (the older `connect_to` is deprecated); it "places the part once and does not tie the two
  together", so the tree exists only in the order of the user's calls, not as a stored structure. Joint types are
  restricted to which pairs can connect (a revolute connects to a rigid joint; a linear joint to a rigid or a revolute
  one, for a pin in a slot). The joint's location is made from geometry at build time, not kept as a link to a face;
  moving or mirroring a part moves its joints, with written rules for handedness.
* **CadQuery assemblies** (`doc/assy.rst` and `occ_impl/solver.py` read in full): constraints `Point`, `Axis`,
  `Plane`, `PointInPlane`, `PointOnLine`, `Fixed`, `FixedPoint`, `FixedAxis`, `FixedRotation`, between named features
  of named parts (`"part@faces@>Z"` selectors); `Point` uses a shape's centre of mass. Each constraint is a squared
  cost, and the sum is minimised as a general unconstrained nonlinear program by CasADi with IPOPT (an interior-point
  solver, exact Hessian), with a tiny regulariser that prefers the smallest move: not a Newton or
  Levenberg–Marquardt least-squares solve. It reports no freedom count and no redundancy, only IPOPT's status, and its
  documentation says the initial locations decide which of several solutions is found. There are no joints with
  freedoms: constraints fix the assembly; motion is changing a parameter and re-solving.
* **OpenSCAD BOSL2** (`attachments.scad`, the documentation comments): each shape declares anchors (a point, a
  direction and a spin, so a frame), most computed by direction vectors on a declared proxy geometry (a box, cylinder,
  sphere or polyhedron), others named explicitly (`named_anchor`), and children are placed by anchor:
  `attach(TOP,BOT) cyl(...)` (the two-argument form the documentation now recommends). Pure placement, no motion, no
  solver; the anchors are the ports, read from the proxy, not from the true faces.

### What people really join: two studies of CAD data

Two recent studies read large sets of real assemblies, and both bear on ports.

* B. Jones, D. Hildreth, D. Chen, I. Baran, V. G. Kim and A. Schulz, "AutoMate: a dataset and learning approach for
  automatic mating of CAD assemblies", *ACM Transactions on Graphics* 40(6), article 227, 2021: 92,529 unique top-level
  Onshape assemblies with 541,635 unique mates (deduplicated from 255,213 scraped assemblies and 3,989,164 mates).
  Fastened mates are 62.1 %, revolute 12.7 %, planar 11.8 %, slider 5.3 %, cylindrical 5.1 %, parallel 1.8 %, ball
  0.6 %, pin slot 0.5 %. Every mate is between two "mating coordinate frames", each defined as a tuple of two B-rep
  entities of the part: one gives the origin (a centre, a loop centre, a centroid, a mid point, a point, a point at the
  top, middle or bottom of an axis), the other the z axis (a plane's normal, the axis of a cylinder, cone or torus, a
  line's direction). Only the origin and z come from the topology: x and y come from the frame the part was modelled
  in, so the frame's spin about z is not topological. Mates with offsets and most range limits were dropped from the
  data, so it says nothing about limits; and experts agreed on the mate type in only 70 of 96 cases, so a joint's
  kind is often not readable from the geometry alone.
* K. D. D. Willis et al., "JoinABLe: learning bottom-up assembly of parametric CAD joints", *CVPR* 2022: a joint
  dataset of 19,156 joint sets holding 32,148 joints between 23,029 Fusion 360 parts (its separate assembly dataset has
  8,251 assemblies and 154,468 parts). The joint data keeps only joints where the user selected **one** B-rep entity on
  each part (the 9 % with several were dropped). Each entity gives an **axis line**, an origin and a direction, not a
  frame: a planar face its centroid and normal; a cylinder, cone or torus its axis; a line its direction; a circle,
  arc or ellipse its centre and normal. NURBS faces and curves are discarded. The offset along the axis, the rotation
  about it and a flip are separate joint parameters. The learning task predicts a rigid rest pose; motion is out of
  scope.

What they confirm: a joint's axis is read from the part's own B-rep entities (two of them in Onshape, one for the
origin and one for z; one in Fusion, giving a line), and follows the topology. In both, the spin about the axis
comes from elsewhere (the modelling frame in Onshape, an angle parameter in Fusion). What they add: most joints are
fixed ones (placement, not motion), and a few joint kinds cover nearly every real mate. Their limit: both learn to
guess joints; they say nothing about solving or checking them.

### Geometric constraint solving

* **Degrees-of-freedom analysis**: G. A. Kramer, *Solving Geometric Constraint Systems: A Case Study in Kinematics*
  (MIT Press, 1992; sold, read through his paper "Solving geometric constraint systems", *Proceedings AAAI-90*, pp.
  708–714). Each body has 3 translational and 3 rotational freedoms; each constraint removes some; a **plan fragment
  table**, indexed by the freedoms left and the constraint type, says how to satisfy it in closed form (112 valid
  entries). Loops are closed by **locus intersection** (a circle and a sphere meet in at most two points), and where
  two points are possible a **branch variable** q, chosen by the user, picks one. Mechanisms are solved by a plan of
  such actions, not by global iteration, which is fast, exact and explains itself (a sofa-bed linkage of 16 links:
  plan 297 s once, then 0.29 s per run); the plan survives a change of dimensions but not of topology, and fails on
  degenerate cases and on systems with no such plan (they need a numerical step).
* **Decomposition and DR-planning**: C. M. Hoffmann, A. Lomonosov and M. Sitharam, "Decomposition plans for
  geometric constraint systems, part I: performance measures for CAD", *Journal of Symbolic Computation* 31(4) (2001),
  pp. 367–408, and "Decomposition plans for geometric constraint problems, part II: new algorithms", same issue, pp.
  409–427. Recursively replace a minimal **dense** subgraph of the weighted constraint graph (one whose constraints
  remove at least the freedoms of its objects, less 6 in space) by one vertex, until one vertex is left (well
  constrained) or a set of solvable pieces (the under-constrained case). Density is a count: in 3D it can call a
  flexible system rigid (their own figure 6), and over-constrained subgraphs are found only by an extra flow test, in
  planners that otherwise assume there are none. Every planar mechanism built in space is over-constrained by count,
  so a DR-plan by counting would flag it; the rank at the pose must decide, as for sketches. The paper also notes that
  a DR-plan reaches mechanisms only as repeated solves of an under-constrained system: a placement tool, not a motion
  tool. J. Owen, "Algebraic solution for geometry from dimensional constraints", *ACM Symposium on Solid Modeling*
  (1991), is the 2D precursor (D-Cubed's DCM, the solver inside several commercial CAD systems, descends from it).
* **Newton on residuals**: the general method. SolveSpace runs a damped Newton with minimum-norm steps and a line
  search; PlaneGCS runs DogLeg, Levenberg–Marquardt, BFGS or a sequential quadratic program; OndselSolver a Newton
  solve of the least change; CadQuery is the exception, an interior-point minimisation by IPOPT; Simscape's method
  could not be verified. It needs a start close to the answer (the current pose, which an interactive tool always
  has), and gives the Jacobian for rank analysis for free. Its weaknesses are the ones above: no control of the branch,
  and slow or failed convergence near singular poses. Levenberg–Marquardt and DogLeg damp it.

The open solvers read combine the three in different measures: SolveSpace substitutes trivial equations and solves
single unknowns, then runs Newton and a rank check; FreeCAD's Ondsel solver places parts by a closed-form pre-solve,
then runs a Newton solve and finds redundancy by elimination; A2plus has no rank check, and CadQuery neither motion
nor rank. The commercial systems do not publish their solvers. Every open tool read leaves the branch to the start
pose; only Simscape (a state target with a priority), Modelica (a preferred angle) and Kramer (a branch variable) let
the user name one.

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
spherical linear interpolation for rotations, step, or cubic spline). It "defines only storage of animation keyframes"
(an informative note), no runtime behaviour, and nothing about kinematic joints or constraints. The word "joint" in
glTF core means a skin bone (§3.7.3): a node used for skinning a mesh, with no constraint of any kind, not a kinematic
pair.

What this means for a mechanism:

* One node per part, nested as the mechanism's tree (each part under the part it is jointed to), with each node's
  origin on its joint's axis. The tree is required: "The node hierarchy MUST be a set of disjoint strict trees"
  (§3.5.2), so a loop exists only in the animated values. A node with a `matrix` cannot be animated, so the exporter
  writes translation, rotation and scale. Then a revolute's motion between two keyframes is a rotation about the
  node's origin: spherical linear interpolation between two rotations about the same axis keeps that axis, as long as
  two keyframes are less than half a turn apart (it follows the shorter arc). The rate is constant only for true
  spherical interpolation: the specification lets implementations "approximate these equations" and fall back to
  linear interpolation with renormalisation near equal rotations, so some viewers turn at a nearly constant rate;
  the path stays on the axis either way. A prismatic joint is exact in the same way (linear translation along its
  axis).
* Keyframes are 32-bit floats (about 7 significant digits: 0.06 µm on a 1 m mechanism, less far from the origin);
  doubles would need `KHR_accessor_float64`, a review draft (PR 2397).
* A part that closes a loop (a four-bar's coupler) moves by a general rigid motion; linear translation with spherical
  rotation between keyframes only approximates it, so the export must sample the motion finely enough for a stated
  error. The solver's residuals bound the error only at the sampled poses: interpolating the joint values of two valid
  poses can open a closed loop between them. A bound between keyframes is unresolved; the exporter will have to
  measure the loop's closure at the midpoints and refine until it is under the stated error. Cubic-spline keyframes
  with the solver's velocities as tangents are the specification's own tool for fewer keyframes or a smaller error,
  and a rotation about a fixed axis stays on its axis after the renormalisation they apply.
* Couplings, contacts and drivers do not exist in the file: only the solved trajectory.
* Node names "are not guaranteed to be unique" and are "not suitable for deterministic referencing" (§3.4), so not
  even a node name can carry a port reliably.

### `KHR_physics_rigid_bodies` and `KHR_implicit_shapes` / `KHR_collision_shapes`

**Status on 2026-12-14.** The extension registry (`extensions/README.md` on glTF's main branch) lists
`KHR_physics_rigid_bodies` as **"Review Draft"**, at **PR 2424**, with `KHR_collision_shapes` as a review draft at PR
2370. PR 2424 says it obsoletes PR 2257, the one the 2026-12-11 comment named. The README at PR 2424's head still
says "Status: Draft" and still depends on `KHR_implicit_shapes` (sphere, box, cylinder with a cone as a special case,
capsule, plane: convex primitives only), which its author says was split out so that other future extensions can
reuse the shapes. The registry names that extension `KHR_collision_shapes`, but the file at PR 2370's head is still
`KHR_implicit_shapes` and marks itself "Release Candidate"; the author's comment says a rename is in progress. It is
**not ratified**. Its contributors come from Microsoft, Godot, Meta and Cesium. The PR pages were read from a
reading tool's stored copy of 2026-09-27, so their latest comments were not seen.

**What a joint is.** "A `node` may have a `joint` property, which describes a physical connection to another object …
Rather than defining explicit types of connections, joints are composed of simple primitive limits, which can be
composed to build complex joints." A joint has:

* **two attachment frames**: the joint's own node and a `connectedNode`, each placed relative to its rigid body. A
  node has one joint, so a body with several joints needs a child node per joint; a joint that removes every freedom
  makes its two frames coincide;
* **limits**, each on a set of `linearAxes` or `angularAxes` (0, 1, 2 for the frame's x, y, z; one limit never mixes
  the two) with `min`, `max` and optional `stiffness` and `damping` (infinite stiffness and no damping by default: a
  hard limit). The number of axes decides the meaning: one linear axis keeps a signed distance from a plane, two keep
  a distance from a line, three a distance from a point; one angular axis limits the twist about it, two keep the
  rotation inside a cone about the remaining axis;
* **drives**, each on one axis, linear or angular, in `force` or `acceleration` mode, with "force … proportional to
  `stiffness * (positionTarget - positionCurrent) + damping * (velocityTarget - velocityCurrent)`", and a `maxForce`
  (unlimited when absent). How the "signed position" of an angular axis is measured, and over how many turns, is not
  defined.

Its own example: "a hinged door can be constructed by … a 3D linear limit with zero maximum distance, a 1D angular limit
with `min`/`max` describing the swing of the door …, and a 2D angular limit with zero limits about the remaining two
axes." The text calls these "bilateral" joints. Units are metres and radians. The appendix, marked "non-normative",
gives the measure of each limit, inside the open interval (`min`, `max`); the twist limit is 2 arccos of the twist part
of the relative quaternion, an **unsigned** angle (in [0, 2π], or [0, π] for a canonical quaternion) that cannot count
turns, and as written it uses the global basis vectors. So a negative `min` on an angular limit never binds under
that measure, and a signed revolute range such as [−30°, 120°] cannot be written; at best |θ| ≤ θmax. A prismatic
range, on a one-axis linear limit, is signed and exact.

**Animation wins over physics.** "If a rigid body node's transform is animated by animations in the file, those
animations should take priority over the physics simulation." An export can therefore carry both a baked animation and
the joints; a physics viewer plays the animation on the animated bodies.

**What it is for.** "This extension defines a set of properties which may be added to glTF nodes, making them suitable
for rigid body dynamics simulation", and "the same asset is very likely to behave differently in different simulation
engines". Bodies have masses (or are kinematic), drives are springs, limits can be soft. It is a physics description,
not an exact kinematic one.

**Interaction with the object model.** Limits' `min`, `max` and drives' targets are mutable properties, defined by the
draft's own object-model table (not by the ratified Object Model), so `KHR_animation_pointer` can animate them and
`KHR_interactivity` can set them; the axes, the `connectedNode` and a drive's type, axis and mode are not mutable, so
a behaviour graph can retune a joint but not restructure it. It also adds behaviour-graph nodes for impulses, ray casts
and trigger events; no node reads a joint's current value.

### `OMI_physics_joint`

The Open Metaverse Interoperability Group's extension (stage 1 proposal, by the author who also contributes to
`KHR_physics_rigid_bodies`; known implementation: a Godot add-on) has the same shape: a joint node, a `connectedNode`,
document-level joint settings made of `limits` (`linearAxes`, `angularAxes`, `min`, `max`, `stiffness`, `damping`) and
`drives` with the same force law. It names "special cases" (weld, pin, hinge, slider) for converting to an engine's
optimised joints or as a friendly name to show a user; its "pin" leaves every rotation free (our spherical joint), and
its "slider" may also turn about its axis (our cylindrical joint). The first version said OMI's two- and three-axis
limits differ in meaning from the Khronos draft's; that falls on a full reading. OMI's README prose ("restrict the
translation … on two axes") is vague, but OMI's own schema describes them word for word as Khronos does (a distance
from a plane, a line or a point; "e.g. a cone"). For the ranges our lower pairs need (zero on two- and three-axis
limits, a signed range on one one-axis limit) both readings give the same joint, so an exporter can write the same
limits to both; a non-zero two- or three-axis range is ambiguous in OMI. The draft has other inconsistencies (its
schema requires one kind of axes per limit while its weld example mixes both). OMI's defaults are written out (min
−∞, max +∞, stiffness ∞), its hinge is a two-axis angular limit at zero plus a one-axis angular range, and changing an
attachment frame at runtime "is not expected to be supported". Otherwise it is a predecessor and a sibling of the
Khronos draft.

### `KHR_animation_pointer` and `KHR_interactivity`

* **`KHR_animation_pointer`** is "Complete, Ratified by the Khronos Group". It "provides a standardized way of
  animating arbitrary glTF properties according to the glTF 2.0 Asset Object Model": a channel targets a JSON pointer
  instead of a node path; the property "MUST be mutable" in the object model. It is still keyframes: a motion computed
  in advance, replayed. It can animate a physics drive's `positionTarget` (a pointer defined by the physics draft, so
  standard only if that draft is ratified), so a physics viewer could follow a precomputed curve through a spring.
* **`KHR_interactivity`** is "Complete, Ratified by the Khronos Group". It adds behaviour graphs: events
  (`event/onStart`, `event/onTick` "at most one tick per rendered frame"), custom variables, control flow with loops
  (it states it is Turing-complete), math on double-precision floats including sine, cosine, arctangent 2,
  `quatFromAxisAngle` (the natural operation for a revolute), vectors, matrices up to 4 × 4 with an inverse, and
  quaternions, and `pointer/get` and `pointer/set` on object-model properties such as `/nodes/1/rotation`.
  Implementations "MAY restrict the size and complexity of behavior graphs" and no accuracy bound is stated for any
  transcendental function: `math/sin` is defined simply as sin(a), hypot as "an approximation of the square root …"
  and the matrix inverse as "an implementation-defined approximation" (`atan2`, though, is tied to IEEE 754's).
  * **Animation control**: `animation/start` with its start time equal to its end time applies "the glTF animation
    state at the timestamp t", so a graph can **scrub a precomputed animation** to any time from an input, with no
    solver in the graph. When a graph is present, glTF animations "MUST NOT play automatically", so an export with
    both starts its animation from the graph (`event/onStart`, then `animation/start`).
  * **Inputs**: the core has no pointer, drag or slider event. A click comes from `KHR_node_selectability`
    (`event/onSelect`, ratified) and hover from `KHR_node_hoverability`; a slider would be a host-defined custom event,
    whose semantics are "application-specific".

### `AGI_articulations`

A vendor extension of Analytical Graphics, "Status: Complete", listed in the glTF registry (implemented in STK), and
the one **kinematic** joint description there, with no physics. An articulation gives "the names and ranges of
allowable motions (degrees of freedom)" of movable nodes: named **stages**, each "a single degree of freedom" with
"minimum, initial, and maximum values" (`xTranslate` … `zRotate`, rotations "in degrees" about the node's axis),
applied after the node's own transform, which so places the joint frame. Several nodes can share one articulation and
move "in unison" (a coupling of ratio 1), and named **attach points** are a port-like idea. Values are driven from
outside the file. It has no loops, no ratio and no screw. Our revolute and prismatic joints with a range and a rest
value map onto it directly.

### USD Physics (`UsdPhysics`)

Read from OpenUSD's `pxr/usd/usdPhysics/schema.usda` and its `overview.dox` (release branch, 26.08). A `PhysicsJoint`
"constrains the movement of rigid bodies"; by default it is "a D6 joint where all degrees of freedom are free". It has
`body0` and `body1` (a missing one means the world), and two local frames `localPos0`, `localRot0`, `localPos1`,
`localRot1` (a point and a quaternion each, no scale, in single precision: "We chose to use single rather than double
precision floats", so about 7 significant digits on frames and limits). The two frames are redundant with the bodies'
poses: "it is desirable to recompute the joint frames when the connected bodies or their world space transforms have
changed", and no joint value is stored. Typed joints:
`PhysicsRevoluteJoint` and `PhysicsPrismaticJoint` (an `axis` token X, Y or Z, `lowerLimit` and `upperLimit`, "Units:
degrees" for the revolute), `PhysicsSphericalJoint` (two cone angles, a circular or an elliptic cone),
`PhysicsDistanceJoint` (`minDistance`, `maxDistance`) and `PhysicsFixedJoint`. Any joint can instead be composed with the
multiple-apply `PhysicsLimitAPI` per degree of freedom ("transX", "transY", "transZ", "rotX", "rotY", "rotZ",
"distance"; low above high means locked; how three rotational limits together are measured is left to the engine)
and `PhysicsDriveAPI` per degree of freedom, with "Force or acceleration = stiffness * (targetPosition - position) +
damping * (targetVelocity - velocity)". Degrees are the angular unit of the whole schema (limits, drive targets, cone
angles); distances are in the stage's units. `PhysicsArticulationRootAPI` asks for reduced coordinates; a loop "may
be broken at an arbitrary location" unless a joint is marked `excludeFromArticulation`. The overview: "a baseline
initial extension … the minimum set of common concepts required to represent rigid body physics". There is no screw,
gear or coupling in the core schema. NVIDIA's PhysX schema (read through its class pages; its source is not public)
adds a `PhysxPhysicsGearJoint` (two revolute joints and a `gearRatio`), a `PhysxPhysicsRackAndPinionJoint` (a
revolute, a prismatic and a `ratio` in degrees per distance), a `PhysxMimicJointAPI` (jointPosition + gearing ·
referenceJointPosition + offset = 0, so follower = −gearing · reference − offset, the opposite sign to URDF's and
SDFormat's mimic; only between joints of one articulation, and two-way), **fixed tendons** (a length made of a linear
combination of joint positions, with a spring and length limits: a soft coupling of several joints), soft limits, and
a `JointStateAPI` that stores a joint's position, the only stored joint value in the USD family. The roadmap's
decisions of 2026-11-29 and 30 include "No OpenUSD export" (docs/roadmap.md), so USD matters here as a vocabulary to
align with, not as a target.

### URDF, SDFormat, MJCF

* **URDF** (the `urdf.xsd` of ros/urdfdom): joint types `revolute`, `continuous`, `prismatic`, `fixed`, `floating`,
  `planar`; `limit` (lower, upper, effort, velocity); `mimic` (joint, multiplier, offset: follower = multiplier ·
  leader + offset), the only joint coupling (the legacy `transmission` element maps actuators to joints). Links form a
  tree (each link has one parent joint, and the parser refuses two roots), so closed loops must be cut.
* **SDFormat 1.12** (the raw specification files on GitHub): joint types `continuous`, `revolute`, `gearbox`,
  `revolute2`, `prismatic`, `ball`, `screw`, `universal`, `fixed`. `gearbox` is a joint of three bodies: θ₁ is the
  parent's angle from a `gearbox_reference_body` about `axis`, θ₂ the child's about `axis2`, and θ₂ = −gearbox_ratio ·
  θ₁. `screw_thread_pitch` is in metres per turn with a positive value for a right-handed thread; the older
  `thread_pitch`, in radians per metre with a positive value for a left-handed thread, is deprecated, so the sign flips
  with the units. `mimic`: follower = multiplier · (leader − reference) + offset. Limits are soft stops (a stop
  stiffness and dissipation). A joint's pose defaults to the child link's frame. Poses are given `relative_to` named
  frames, but that only sets the initial pose; the port-like notion is a model's `frame` with `attached_to`, which
  "moves jointly" with the link it is attached to.
* **MJCF** (MuJoCo's XML reference and its modelling chapter): joints `free`, `ball`, `slide`, `hinge` on a kinematic
  tree, a composite joint being several of them in one body; `ref` stores the joint value of the model's pose; angles
  are in degrees by default. Loops and couplings are equality constraints: `connect` ("a ball joint outside the
  kinematic tree"), `weld`, `joint` ("the position or angle of one joint to be a quartic polynomial of another joint",
  about the reference values), `tendon`, `flex`, `flexstrain`. Every equality is soft (`solref`, `solimp`), so a closed
  loop is met only to the solver's softness. A tendon has a two-sided `range` of lengths, each bound acting one way; a
  cord is a two-point tendon with range [0, X], "like a cable, applying force only when stretched". Fixed tendons are
  linear combinations of joint positions (a coupling with limits), spatial tendons can pass over pulleys, and an
  actuator can drive through a built-in slider–crank. Its modelling chapter gives the one concrete recipe for
  **backlash** found in a format: two hinges with the same position and axis, the second with a small range, the motor
  on the first, so "the motor can turn for a small angle before the joint turns".

### STEP: ISO 10303-105 and AP242

* **The resource.** ISO 10303-105:2019, *Integrated application resource: Kinematics* (sold by ISO; read instead, the
  EXPRESS of its six second-edition schemas from the STEP Module and Resource Library that STEP Tools publishes,
  through a reading tool that transcribes identifiers but will not copy whole files), has six schemas: kinematic
  property, topology, structure, state, motion representation, and analysis control and result. Pairs:
  * low order: revolute, prismatic, cylindrical, planar, spherical, universal (with its constant-velocity subtype,
    homokinetic, and an optional skew angle between its axes), spherical with pin, unconstrained, fully constrained;
  * high order: surface pair, planar curve pair, sliding and rolling curve pairs, sliding and rolling surface pairs,
    point on surface, point on planar curve, and a linear flexible element on a planar curve; these carry surfaces and
    curves, but not B-rep faces by identity;
  * **with motion coupling** (the abstract `low_order_kinematic_pair_with_motion_coupling`, of exactly four subtypes):
    gear, rack and pinion, screw (`pitch`, a length per turn), and a linear flexible element on a pinion (a belt or a
    cable). The resource has no coupler entity;
  * most with a `_with_range` form, with no bound on the magnitude (several turns allowed), and an
    `actuated_kinematic_pair` that says, per freedom, whether it is driven both ways, in the positive direction only,
    in the negative only, or not at all.
  Topology: `kinematic_link`, `kinematic_joint`, `kinematic_loop`, tree and network structures: loops are first-class.
  State: a `pair_value` for most pair kinds, with gaps: none for the linear flexible pairs, and in this edition the
  rack and pinion value derives its rotation as 0.0, the real formula commented out. Motion: `kinematic_path`s, link
  motions along them, and sequences of mechanism states at parameter values. Links are tied to shape:
  `kinematic_link_representation`, `rigid_link_representation`, `representation_of_link`. In EXPRESS, a
  `kinematic_pair` carries its `joint` and two `rigid_placement`s, one per link.
  **Signs**: the gear value is θ₂ = −gear_ratio · θ₁, the screw's translation pitch · θ / 2π (handedness not stated).
* **The application protocols.** AP242's kinematics comes through the modules Kinematic structure, state, topology and
  motion representation (ISO/TS 10303-1796 to -1799), which map onto those schemas (the AP242 text itself is sold and
  its long form was not found). **AP214** (its edition 3 long form `AUTOMOTIVE_DESIGN`, read raw) carries the
  **first-edition** kinematic entities only: revolute, prismatic, cylindrical, spherical, planar, universal and
  homokinetic, unconstrained, fully constrained, screw, gear, rack and pinion, and the curve and surface pairs; ranges
  as separate `simple_pair_range` entities and actuation as `pair_actuator`; no spherical pair with pin, no linear
  flexible pairs, no `_with_range` subtypes, no `actuated_kinematic_pair`, no loops. Its screw value has the
  first-edition precedence error (pitch · θ · π / 2), which the second edition corrected.
* **The practice.** The CAx Implementor Forum's *Recommended Practices for STEP AP242 Edition 4 Domain Model XML
  Kinematics*, release 1.3 (20 October 2025), scopes the kinematic mechanism and kinematic motion (this practice was
  read through a reading tool to its §4.5: the passages below are paraphrased, not quoted, and its §§4.6 to 6 and
  Annex A were not reached). It lists the low-order and high-order pairs above, ranges per axis with several turns
  allowed (its example is [−360, 1080]), motion paths and positioning. Limits and actuation always apply to the second
  link relative to the first. Couplings are new in **AP242 Edition 4's Domain Model**: a
  `KinematicPairWithMotionCoupling` couples **pairs**, not links: a gear between two revolute pairs (a signed coupling
  ratio, negative when the directions differ, which NX does not support), a rack and pinion, a flexible element and
  pinion, a composed homokinetic pair, and the **two- and three-joint couplers** over revolute, prismatic or
  cylindrical pairs, with the law s1·d1 + s2·d2 = 0 (or s1·d1 + s2·d2 + s3·d3 = 0). The Part 105 pair-level gear, rack
  and flexible pairs are "deprecated" in favour of it; the screw pair stays a pair. The format is **AP242 Domain Model
  XML**, with exact geometry referenced in Part 21 files by UUID; tessellated geometry is out of scope "for the
  moment". Two limits matter: a pair's frames (AxisPlacements) are absolute positions computed from the assembly, and
  "the original shape element from which the AxisPlacement has been computed is lost", so the receiving system must
  recreate them; and support differs by system (universal pairs are not supported in NX, which is advised to map them
  as two revolutes; spherical pairs with pin in neither CATIA nor NX; CATIA supports only bidirectional actuation). Out
  of scope: mechanism hierarchies, flexible parts, and geometric constraints.
* **Our export.** `Step.write` writes Part 21 under the AP214 schema `AUTOMOTIVE_DESIGN` (docs/step.md), with an
  earlier schema id than the edition 3 long form read. AP214's kinematic entities are the first-edition set above: a
  Part 21 route would write a different entity set from the XML route, and a writer using the second edition's names
  would not validate against AP214. The tested exchange route is the XML one.

### B-rep in glTF and USD

* **`KHR_brep`** (PR 2763, opened on 2026-12-08, open, draft; with `KHR_brep_surface_nurbs` and
  `KHR_brep_curve_nurbs`): a radial-edge B-rep in glTF buffers, "BrepArrays are instantiated by nodes, and inherit the
  transform of the referencing node" (a node references one BrepArray, a list of B-reps); a mesh on the same node
  "SHOULD be considered to be an approximate representation". Faces, edges and loops are array entries with no names.
  Surfaces and curves are **NURBS only** for now (planes, cylinders and the others are left to future extensions), so a
  pin's cylinder arrives as a rational NURBS patch and its axis and radius would have to be recovered by fitting. Its
  requirements section is still a TODO.
* **`KITTYCAD_boundary_representation`** (PR 2343, draft; its opening year could not be checked): a solid per node,
  as a supplement to or a replacement of the mesh. It keeps **analytic** surfaces (a cylinder with its radius,
  origin and axes; planes, spheres, tori) beside NURBS, so a revolute's axis could be recovered exactly from an
  exported pin face, by geometry, not by name.
* **Solid Models in USD** (OpenUSD-proposals PR 109, draft, from the AOUSD Geometry Working Group; README and schema
  read in full): a B-rep on the radial edge model, in double precision. The design changed since the first reading:
  one B-rep per prim (`UsdSolidBrep`, a geometric primitive, so it can be a `body0` of a physics joint), the earlier
  array of B-reps per prim dropped. Faces are not prims and have no names, but can be selected by index with a
  `UsdGeomSubset` of element type "face", itself a named prim, not stable under re-export. On joints: "The semantics
  of CAD assembly relationships (mates, joints, kinematic constraints) are intentionally out of scope for this
  proposal", and among its open questions: "Whether constraints belong in UsdSolid, in a separate schema, or in an
  OpenUSD-wide constraint proposal is unresolved."

So an exact solid in glTF lives on a node, and moves with whatever moves the node: an animation, a physics joint or a
behaviour graph. None of the three carries stable face names (UsdSolid's subsets address faces by index), so a port
tied to a named face has no standard home; it can travel only in `extras` or in our own document.

### Multibody tools and physics engines

Re-read on 2026-12-14 (the Modelica paper and library source, the engines' headers, and Simscape's pages in part):

* **Modelica MultiBody** (M. Otter, H. Elmqvist and S. E. Mattsson, "The new Modelica MultiBody library",
  *Proceedings of the 3rd International Modelica Conference*, 2003, read in full, and the Modelica Standard Library's
  `Joints` source): frame connectors carrying position, orientation, force and torque; joints connect frames; loops
  are cut by the compiler into a spanning tree or solved analytically by joint aggregations (`JointRRR`, `JointSSP`,
  `JointUSR` and others). For an analytic loop the user gives a **preferred value**, `phi_guess`: of the two solutions,
  "the one is selected during initialization that is closest to" it, and the derived branch (`positiveBranch`) is then
  frozen for the whole simulation. At a singular pose the simulation **stops** with an assert ("Singular position of
  loop …"), advising to rebuild the loop from basic joints; that is the opposite of D2. The joints have no limits.
  Lessons: the port as a typed connector, and a branch named by a preferred value.
* **Simscape Multibody** (MathWorks help, read in part; several pages refused the reading tool): frame ports; joint
  blocks from weld (no primitive) to bushing (six), including a lead screw and a constant-velocity primitive (whether
  universal and bearing blocks exist could not be verified: the table is an image); constraint blocks (common, bevel
  and worm gears, rack and pinion, point on curve and point on surface; belt and cable not verified); joint **state
  targets** for position and velocity, each with a high or low priority ("which targets are met first when not all
  can be satisfied"); **limits as springs and dampers** with a transition region, so stops are compliant; motion
  "provided by input" per joint as the driver. That the assembly is computed first and reported could not be
  verified.
* **Physics engines.** Jolt (fixed, point, distance, hinge, slider, cone, swing-twist, six-freedom, path, gear, rack and
  pinion, pulley, and a vehicle constraint; soft limits as springs; a gear's hinges only fix its drift), PhysX 5
  (fixed, distance, spherical, revolute, prismatic, D6, gear, rack and pinion; its revolute and prismatic axis is the
  joint frame's **x**, not z; articulations in reduced coordinates with multi-turn "unwrapped" revolutes, mimic joints
  and tendons with length limits), Bullet (point-to-point, hinge, slider, cone-twist, generic six-freedom, gear,
  fixed, universal, hinge2; `btMultiBody` with revolute, prismatic, spherical, planar and fixed joints and
  Featherstone's algorithm, R. Featherstone, *Rigid Body Dynamics Algorithms*, Springer, 2008, sold, read through
  Featherstone and Orin's ICRA 2000 paper, which notes that the loop Jacobian's rank "can vary as a function of q").
  They solve forces over time, to a stabilisation error. Their lesson for a kernel is the vocabulary of couplings and
  of per-freedom limits and drives, which the glTF and USD physics schemas took from them, and the split between hard
  limits (FreeCAD, build123d) and soft ones (Simscape, Jolt, Bullet's stop parameters).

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
   radians for an angular limit", and the twist measure in the non-normative appendix is 2 arccos of a quaternion
   component, unsigned, over an open interval. A revolute range like [−30°, 120°] cannot be written (at best
   |θ| ≤ θmax), and a crank limited to three turns has no meaning; URDF's `continuous`, SDFormat's, MJCF's, PhysX's
   unwrapped and STEP's multi-turn ranges have one. A prismatic range is signed and exact.
3. **The joint kind.** A reader sees limits, not "a revolute"; the kind must be recognised from the pattern (OMI
   lists such special cases for display).
4. **The semantics.** Bodies need a mass (or `isKinematic`), limits can be soft, and drives are springs, not exact
   positions: "the same asset is very likely to behave differently in different simulation engines".

**Status:** review draft at PR 2424 (which obsoletes PR 2257), not ratified on 2026-12-14; its collision shapes are being
moved to `KHR_collision_shapes` (PR 2370, a review draft in the registry, whose file is still named
`KHR_implicit_shapes` and marks itself a release candidate).

Two things it does well: animations take priority over physics on animated bodies, so a baked motion and the joints
can travel together; and a physics viewer's drives can follow a precomputed curve through `KHR_animation_pointer`.
`AGI_articulations`, a completed vendor extension, carries signed ranges with a rest value in degrees on named
freedoms, with no physics: closer to our revolute and prismatic joints, but not a Khronos extension.

### Hypothesis 2: USD Physics and `KHR_physics` share joint types and parameters

**Overturned as stated; a table maps one onto the other.** What they share: a joint between two bodies through two local
frames (USD's `localPos0`/`localRot0` and `localPos1`/`localRot1`; glTF's joint node and `connectedNode`), collisions
between jointed bodies off by default, and per-axis drives with the same force law, `force` or `acceleration` mode and
a maximum force. What differs:

* USD has **typed joints** (`PhysicsRevoluteJoint` with an `axis` token, `PhysicsPrismaticJoint`,
  `PhysicsSphericalJoint`, `PhysicsDistanceJoint`, `PhysicsFixedJoint`) and a generic one limited **per degree of
  freedom** ("rotX" … "distance"); `KHR_physics` has no types and limits **sets of axes** (a 2D angular limit is a
  cone, not two ranges).
* **Units**: USD's revolute limits are "Units: degrees", as is every angle in the schema, and distances are in the
  stage's units, all in single precision; `KHR_physics` uses radians and metres.
* USD's spherical cone may be elliptic (two angles); `KHR_physics`'s is circular. USD has `breakForce`, `breakTorque`,
  `jointEnabled` and articulations; `KHR_physics` has collision filters and triggers.
* Neither has a screw or a coupling in its core; USD's PhysX schema has a gear joint, a rack and pinion joint, a
  mimic API (with the opposite sign to URDF's) and fixed tendons, glTF has nothing.

So "use the same joint types and parameters as both" is not possible literally. What is possible, and what the study
recommends: our own joint kinds (proposal §4), each with a written mapping to USD's typed joint and to `KHR_physics`'s
limit pattern, as section 7 records.

### Hypothesis 3: higher pairs and couplings have no standard glTF form and go as baked motion

**Confirmed for glTF.** `KHR_physics_rigid_bodies`'s joint object has only `connectedNode`, `joint` (limits and drives)
and `enableCollision`; `OMI_physics_joint` the same. No gear, rack, belt, screw, mimic, cam or contact pair. Outside
glTF the picture is different: URDF and SDFormat have `mimic`, SDFormat `gearbox` and `screw`, MJCF polynomial joint
equalities and fixed tendons, USD's PhysX schema a gear joint, a rack and pinion joint, mimic and fixed tendons, and
STEP gear, rack and pinion and screw pairs, couplings between pairs and two- and three-joint couplers in AP242 Edition
4, and every higher pair. Their signs differ (section 7). `AGI_articulations`, a vendor extension, lets several nodes
share one freedom, a coupling of ratio 1 only. In glTF, a coupled or contact mechanism is exported as its solved
motion; a behaviour graph can scrub that motion from an input, or compute a closed-form coupling live (hypothesis 5).

### Hypothesis 4: STEP AP242 kinematics beats glTF for exact exchange of mechanisms

**Confirmed in part, with three corrections** (the part about "our STEP export" is not confirmed: our writer is AP214
Part 21, and the tested route is AP242 XML). It is the only standard read here that carries the pairs (lower, higher and
coupled), their ranges with several turns, actuation, poses and motions, with links tied to the parts' shapes and exact
geometry. glTF carries no exact mechanism at all; even with `KHR_brep` it carries exact solids that move by animation or
physics. The corrections:

1. **The tested route is AP242 Edition 4 Domain Model XML** (CAx-IF recommended practices, release 1.3, 2025), with
   geometry in Part 21 files referenced by UUID; its couplings between pairs and its couplers are Edition 4 entities.
   Our writer produces Part 21 under AP214, whose schema carries only the first-edition kinematic entities (no
   spherical pair with pin, no flexible pairs, no `_with_range` subtypes, no `actuated_kinematic_pair`, no loops, no
   couplers). The forum's recommended practice, and so what receiving systems are tested on, is the XML form.
2. **Ports are lost.** AxisPlacements are absolute positions, which the receiving system must recreate in the part's
   geometry. STEP does not keep that a revolute's axis is the axis of face `pin.tube`.
3. **Readers support only part of it**, per the practice's own notes (universal pairs not in NX; spherical pairs with pin
   in neither CATIA nor NX; CATIA supports only bidirectional actuation; NX no negative gear ratio). Play, retention
   and one-sided joints are in no part of it, though actuation can be one-directional.

### Hypothesis 5: `KHR_interactivity` and `KHR_animation_pointer` can drive a mechanism live

**Confirmed, in two ways; open for a general solver.** `KHR_interactivity` is ratified, runs a graph every tick, has
the math (sine, cosine, arctangent 2, `quatFromAxisAngle`, quaternions, matrices up to 4 × 4 with an inverse) and
writes node rotations and translations with `pointer/set`.

* **Any mechanism, by scrubbing.** `animation/start` with its start time equal to its end time applies the animation
  at that time, so a graph can drive the precomputed motion from an input, with no solver in it: one parameter per
  animation, the motion staying the sampled one. This middle path makes "precomputed motion, interactively driven"
  possible for every mechanism.
* **Closed-form mechanisms, computed live.** A gear train, a slider–crank or a four-bar on a chosen branch, written in
  closed form, can turn live in any conforming viewer.

The input is the limit: a click is standard (`event/onSelect` of `KHR_node_selectability`, ratified), but there is no
standard slider, drag or continuous input; a slider would be a host-defined custom event, whose semantics are
application-specific. A general mechanism with loops would need its solver rewritten as a behaviour graph: possible in
principle (the graph is Turing-complete, and a 4 × 4 inverse allows a Newton step on a small loop inside one tick), not
reasonable in practice, not exact (no accuracy bound is stated for its math functions, implementations may cap graph
size), and with no standard to share it. `KHR_animation_pointer` only replays keyframes, though it can replay them onto
any mutable property, including a physics drive's target (a pointer the physics draft defines). When a graph is
present, animations do not play by themselves, so an export with both starts its animation from the graph. So:
precomputed motion stays the default export, scrubbed from a click when the viewer should be interactive, and a live
behaviour graph is an option for mechanisms whose motion the kernel can write in closed form.

## 6. Answers to #152's questions

The answers of the first version, kept where they hold, corrected where the reading above changed them.

### Ports: how a part declares where joints may attach

Every current system converges on the same answer: **a port is a frame on a part, tied to the part's own geometry**,
named, and defined where the part is defined.

* The frame is a point and three axes. A joint's motion is expressed in it, by a convention most share about or
  along its z axis (Onshape, FreeCAD, BOSL2, Simscape, USD's typed joints by an axis token, STEP's practice with Rz and
  Tz); Fusion lets the user pick the axis per joint, build123d takes it as an argument, and PhysX uses x, which an
  importer must swap.
* It is **inferred from a feature** when the feature has one obvious frame: the axis of a cylindrical face (origin on
  the axis, at the face's end or middle), the centre and normal of a circular edge, a planar face's centroid and
  normal, a vertex. It is **explicit** otherwise, as an offset from such a frame. Onshape's data defines every frame
  from two entities, one for the origin and one for the axis, and takes the spin about the axis from the part's
  modelling frame; Fusion's joints take one entity, which gives an axis line, and the spin is a separate angle
  (AutoMate and JoinABLe, section 3). So the topology gives the axis; the spin needs a rule of its own.
* It belongs to the part, not to the assembly (Onshape's Part Studio connectors, SDFormat model frames, BOSL2
  anchors, build123d joints, Modelica connectors), so the part carries its ports wherever it is used, and two
  copies of a part carry the same ports. FreeCAD is the exception: its joint frames live on the joint.
* **Limits** live on the joint, per freedom: a range (lower, upper), optionally a rest value (Fusion,
  `AGI_articulations`), and whether the freedom is unlimited (URDF's `continuous`); STEP, MJCF and PhysX's unwrapped
  revolutes allow several turns. Some tools make limits hard (FreeCAD's active set, build123d's error) and others soft
  (Simscape's spring and damper, Jolt, Bullet, SDFormat's stop stiffness, MJCF). Hard **stops** as geometry are
  contacts (Fusion's contact sets), not limits. **Play** is in no CAD tool and no exchange standard as such; only
  multibody tools model it, as a compliant or a contact joint, and MJCF's documentation gives a backlash recipe (two
  coincident hinges, one with a small range). In this project, limits and stops are guards (#383, section 1.5).
* **No exchange standard keeps the link from a joint frame to the face it came from**: glTF and USD physics place
  frames on nodes, STEP's practice writes absolute placements and says the original shape element "is lost", and the
  B-rep proposals for glTF and USD have no stable face names (UsdSolid addresses faces by index subsets; `KHR_brep`
  even loses a face's analytic type) (section 4).

For this kernel, ports can be **derived from named faces and edges**, which no system above can do as exactly: a
cylindrical face named `pin.tube` has an exact axis and radius, so its port is exact and follows the parameters.

### Couplings and drivers

* **Couplings** are linear (or affine) relations between joint values: gear ratio (Onshape gear relation, SolidWorks
  gear mate (unverified), Fusion motion link, URDF mimic, SDFormat gearbox, MJCF joint equality, PhysX gear joint),
  screw lead (a revolute tied to a prismatic: Onshape's screw relation on one cylindrical mate, STEP and SDFormat screw
  pairs, where it is one joint), rack and pinion (a revolute's angle times the pitch radius gives a prismatic's travel),
  belt (two revolutes, ratio of the pulleys' radii, a sign for crossed belts: FreeCAD writes a belt as a gear with one
  radius negated). MJCF allows a quartic polynomial about the reference values, which covers a non-circular gear's law
  to fourth order; a cam is not a coupling but a contact (its law is the shape). STEP carries gear, rack and pinion,
  screw and a flexible element on a pinion (ISO 10303-105), and AP242 Edition 4 adds couplings between pairs, including
  two- and three-joint couplers (s1·d1 + s2·d2 (+ s3·d3) = 0); SDFormat 1.12 has `mimic` with a reference value; PhysX
  articulations and MJCF have fixed tendons, linear combinations of several joints; glTF has none. **Signs differ**, so
  the export mapping must state them, not only names: URDF and SDFormat mimic is follower = multiplier · leader +
  offset, PhysX's mimic follower = −gearing · reference − offset; STEP's and SDFormat's gears are θ₂ = −ratio · θ₁ and
  Jolt's θ₁ = −ratio · θ₂, while AP242 XML uses a signed ratio, negative when the directions differ; SDFormat's new
  screw pitch is positive for a right-handed thread, its deprecated one for a left-handed thread. In the constraints
  core a coupling needs the angle as an unknown, so sine and cosine in the expressions (section 1.3).
* **Drivers** are a joint's value as a function of time or of a parameter (Onshape animation, Creo servo motors,
  Simscape motion inputs, FreeCAD 1.1's motions as formulas of time, 507's `t`). A mechanism is "simulable" (CATIA, from
  a training manual, unverified in Dassault's guide) when its free degrees of freedom are all driven. **Passive** joints
  are solved; driven ones are given. STEP marks driven freedoms with `actuated_kinematic_pair`, per direction; physics
  formats have drives, which are springs toward a target, not exact values.

### One-way joints: ratchet, clutch, cord

No CAD tool read has a ratchet, clutch or cord joint, but two have one-sided contacts: Creo's cam–follower with "Enable
Liftoff" and Fusion's contact sets. Multibody and physics tools model one-way joints as **one-sided constraints**: a
cord is a distance with only an upper limit (an MJCF tendon with range [0, X]; Jolt's and PhysX's distance joints,
whose minimum and maximum are each optional, with the minimum off; Jolt's pulley, a cord over a pulley with a ratio;
PhysX's articulation tendons with length limits); a ratchet is a revolute with a one-sided limit that moves with the
history (a rotating stop); a clutch is a coupling active one way. The literature's form is complementarity (section 2):
the constraint acts only when its gap closes. In this project they are guards (#383): checked while editing, walls
while dragging, and along a motion an active set carried from step to step (section 1.5). No exchange standard read
here carries a one-sided joint except as a distance limit in physics formats (USD's `PhysicsDistanceJoint` with only
`maxDistance`, a `KHR_physics` linear limit with only `max`, an MJCF tendon) and STEP's one-directional actuation.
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
  fit adds a band (a running fit such as H8/f7 for a pin that turns, H7/g6 for accurate sliding, section 2). From
  clearance and bearing length follow the tilt in play (2c / L) and the friction circle.
* **Axial retention**: what stops the pin leaving its bore along the axis (a head, a collar, a circlip groove, a
  shoulder): a pair of faces normal to the axis on each side, within a gap. A joint whose retention is missing on one
  side has a free direction, which is 507's "lift" check.
* **Keys and slots, splines**: a rigid joint realised by faces that stop a rotation.

CAD mates are placed on such faces (concentric on two cylinders) but do not keep them as a joint's realisation:
the mate is satisfied even if the radii make the pin larger than the bore. No standard carries the realisation either
(STEP's pairs are tied to links, not to faces).

### Solving: placement, forward motion, inverse kinematics, closed loops, one branch

* **Placement and motion are the same problem**: all constraints as residuals in the parts' poses, solved by Newton
  (damped) from the current or previous pose; placement is a solve from the parts' defined poses, motion is a sequence
  of solves as drivers change, and inverse kinematics is a solve with a target constraint added (a frame of one part at
  a given place) and some drivers freed. In this project that solve is `packages/constraints`: elimination,
  Levenberg–Marquardt with minimum-norm steps (each step the least-norm one, so the solution found is near the previous
  pose, which is what an under-determined inverse kinematics wants; not a guaranteed least total motion), and the
  diagnosis at the solved pose (section 1).
* **Trees first**: a part attached by a single joint chain to ground needs no solve: its pose is the product of the
  joints' motions (build123d's `attach`, Assembly4, URDF). Only loops need iteration; a decomposition (Kramer's
  plan, a DR-plan, Modelica's loop cutting) keeps the iteration small and local, but a DR-plan by counting misjudges
  mechanisms built in space (section 3), so the rank decides.
* **Branch keeping**: by continuation from the previous pose with adapted steps, plus detection of rank drops (dead
  points, folds, bifurcations) and of output reversals (toggles). Under the owner's D2 the mechanism passes a dead point
  or a toggle and the passage is logged with the driver, the type and the branch taken; it does not stop (section 1.4).
  There are two ways of naming a branch: a preferred value (Simscape's state targets with a priority, Modelica's
  `phi_guess`) or a discrete choice (Kramer's branch variable q per loop closure). Every other open tool read leaves the
  branch to the start pose. Editing a typed value is different: it keeps the drawn side (D1).
* **Rank** reports mobility, what is free, and redundant constraints at each pose; overconstrained mechanisms (every
  planar mechanism in space) are normal, so redundancy must be accepted, not refused, as long as it is consistent.
  The core already returns redundant and conflicting groups whole, as fundamental circuits (#321), the same object as
  PlaneGCS's groups; PlaneGCS then re-solves without one constraint per group to tell redundant from conflicting.

### Which joint types a general kernel should offer

* **In the kernel**: the six lower pairs (revolute, prismatic, screw, cylindrical, spherical, planar), fixed, and
  universal (two revolutes, offered as one because it is common and its frame convention matters); couplings as
  affine relations between joint values (covering gear, rack and pinion, belt, screw-as-coupling and mimic); range
  limits per freedom; one-sided distance (cord) and one-sided limits (stops); higher pairs as **contact between
  named faces** (point on a surface, curve on a surface), which covers cams, pins in slots and rolling, solved from
  the exact faces. Unchanged by this reading, and consistent with the data: fixed, revolute, planar, slider and
  cylindrical cover 97 % of Onshape's mates (AutoMate, section 3); most exchange formats have these lower pairs (URDF
  has no cylindrical joint, SDFormat no planar or cylindrical one). A printed living hinge is a revolute with a
  torsional spring and a range, after Howell's pseudo-rigid-body model (section 2).
* **In applications**: gear trains as families (a gearbox), specific mechanisms (a Geneva drive, a ratchet's
  pawl-and-wheel as a unit, a slider–crank), dynamics (masses, springs, motors' torques), friction models beyond the
  friction circle, and tolerance stack-up. The kernel provides the measurements they need (clearance along a motion,
  mass properties, contacts) on exact geometry.


## 7. What this means for the proposal

The first version ended on five things that the systems read do not offer and that a kernel which names its faces can
add. The readings of 2026-12-14 (the standards first, then the second pass) confirm all five, and sharpen them:

1. **Joints realised by, and checked against, the faces that make them.** No CAD tool keeps it, and now it is clear
   that no exchange standard can carry it either: frames go on nodes (glTF, USD) or as absolute placements (STEP),
   and `KHR_brep` loses even a face's analytic type.
2. **Play and retention as properties of a joint.** In no standard; MJCF's backlash recipe is the nearest form.
3. **One-sided joints in kinematics.** Now with a home in this project: the guards of #383, with history along a motion.
   CAD has one-sided contacts (Creo's liftoff, Fusion's contact sets) but no one-way joint, and no tool read keeps
   their history along a motion.
4. **Branch tracking through dead centres and toggles, logged.** Now decided (D2) and shared with #331. Modelica's
   analytic loops stop at such a pose and every open CAD solver read leaves the branch to the start pose; the log
   names the driver, since the type of a pose depends on it.
5. **Posed exact solids as the output**, usable by Booleans and clearance queries. The glTF and USD B-rep proposals put
   an exact solid on a node (a list of B-reps in `KHR_brep`, one B-rep per prim in UsdSolid), so a posed solid can be
   exported as an exact solid under an animated node, once `KHR_brep` settles (#293).

### Joint kinds and their written forms

The 2026-12-11 recommendation was to "use the same joint types and parameters (axis, limits, drives) as USD Physics and
`KHR_physics` wherever they cover our case". Since the two do not share types (hypothesis 2), the study recommends our
own kinds, each with its form in every format, as this table records. It is a mapping for export, not an API.

| our kind | USD Physics | `KHR_physics_rigid_bodies` (draft) | URDF / SDFormat | STEP (ISO 10303-105) |
|---|---|---|---|---|
| fixed | `PhysicsFixedJoint` | all axes limited at 0 | `fixed` | `fully_constrained_pair` |
| revolute | `PhysicsRevoluteJoint` (degrees) | linear [0,1,2] and angular [0,1] at 0, angular [2] range (unsigned: \|θ\| ≤ θmax only, no signed range, no turns) | `revolute` / `continuous` | `revolute_pair(_with_range)` |
| prismatic | `PhysicsPrismaticJoint` | linear [0,1] and angular [0,1,2] at 0, linear [2] range | `prismatic` | `prismatic_pair(_with_range)` |
| cylindrical | generic joint with `LimitAPI` | linear [0,1] and angular [0,1] at 0 | none / none (two joints) | `cylindrical_pair` |
| spherical | `PhysicsSphericalJoint` | linear [0,1,2] at 0, optional cone | none / `ball` | `spherical_pair` |
| planar | generic joint with `LimitAPI` | linear [2] and angular [0,1] at 0 | `planar` / none | `planar_pair` |
| universal | generic joint with `LimitAPI` (approximate in the same way; how the engine measures the angles is not specified) | linear [0,1,2] and angular [2] at 0 (approximate: two rotational freedoms, not a Hooke joint's exact motion; see the KHR row of section 5) | none / `universal` | `universal_pair` |
| screw | none | none | none / `screw` (`screw_thread_pitch`) | `screw_pair` |
| couplings (gear, rack, belt, mimic) | PhysX schema only (gear joint, rack and pinion joint, mimic API, fixed tendons) | none | `mimic` / `gearbox`, `mimic` | `gear_pair`, `rack_and_pinion_pair`, `linear_flexible_and_pinion_pair` (Part 105; deprecated in the AP242 Edition 4 XML for `KinematicPairWithMotionCoupling` between pairs, which adds two- and three-joint couplers) |
| contact on faces | none | none | none | high-order pairs (surface, curve, rolling, sliding) |
| cord, limit, stop (guards) | `PhysicsDistanceJoint` max only; limits | one-sided limit | limits only | ranges only; one-directional actuation |

Wherever a cell says "none", the export writes the solved motion (glTF animation) or lists what it could not carry, as
the proposal's phase 5 already says; it never drops it silently. Three caveats go with the table. **Signs and units**
differ between cells that look alike (section 6, "Couplings"): a mimic's sign in PhysX, a gear's in STEP and SDFormat,
a screw's handedness in SDFormat, degrees in USD and MJCF against radians in URDF and `KHR_physics`. **The STEP column
is Part 105's second edition**; our AP214 writer's schema has only the first-edition entities (no `_with_range`
subtypes, no flexible pairs, no couplers). **USD and `KHR_physics` store frames, not joint values**, in single
precision for USD; MJCF's `ref` and PhysX's `JointStateAPI` are the exceptions. `AGI_articulations` could carry the
revolute and prismatic rows (named freedoms with minimum, initial and maximum values) for a kinematic glTF viewer
that supports it, as a vendor extension.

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
* **§5, step 6, after the second reading pass**: the two tests' names were swapped. The solved-values Jacobian losing
  rank marks a dead point (Gosselin and Angeles' type II), the output's rate through zero a toggle (type I); the type
  depends on the driver, so the log records it. Marked "(names corrected 2026-12-14, second reading pass)".

What the study does not change: ports from named features (§3, with one addition, an origin and an axis from two
features; the datasets add that the spin about the axis needs its own rule, which the build issue should state), the
joint kinds of §4, the realised-joint checks of §6, the checks along a motion of §7, the phases' order,
and decisions 1 to 4 and 6.

## Sources

Every source of this document, with what was read. "Read in full" means the whole text, or the whole of the part named,
was read; "in part" says which part and why; "abstract only" or "contents only" means the text was out of reach and says
what replaced it. Specifications and code fetched as raw files from their repositories were read directly. Pages marked
"through a reading tool" were read as a web-reading tool's answers to questions asked section by section; the tool
paraphrases and stops at about 120,000 characters, so such a reading counts as in full only when it reached the end. The
second reading pass of 2026-12-14 was made on the owner's request in the project's chat, about this PR (#443).
Unauthorised uploads found by search (of Allgower and Georg, Nocedal and Wright's chapter 16, Uicker et al., the CATIA
guide, Brockett) were left unread.

### The project's own constraints work (read in full, 2026-12-14)

* `plans/sketches/sketches-plan.md`, `sketches-literature.md`, `github-plan.md` (project files, in French, 2026-12-12).
* `docs/research/sketches.md` and `docs/research/sketches-proposal.md` (#318): read in full for the decisions and
  sections 3.3 and 3.8; the literature notes compared with the French original.
* `packages/constraints/src` (Dense, Diagnose, Elimination, Expr, Solve, Svd, System, Tolerances, index),
  `docs/constraints.md`, `docs/sketch.md` (orientations and flips), the titles of `packages/constraints/test`.
* Issues #152, #197, #293, #320, #321, #331, #383 with all their comments (#383's fourth round partly, through its
  summary).

### Specifications

* glTF 2.0 Specification, Khronos Group (`specification/2.0/Specification.adoc`, main branch, raw, 2026-12-14; the
  published registry copy is version 2.0.1 of 2021-10-11, with the same section numbers). Read in full: introduction,
  concepts §3.1–3.7 (nodes, transforms, accessors, skins), §3.11 "Animations", §3.12–3.13 (extensions, extras); the
  chapters on textures, materials, cameras and the binary format read for their normative lines only.
  https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html
* *glTF 2.0 Asset Object Model*, Khronos Group (`specification/2.0/ObjectModel.adoc`, main, raw). In full for the core
  and node pointers; the material tables skimmed.
* glTF extension registry, Khronos Group (`extensions/README.md`, main, raw, 2026-12-14). In full. It gives the status
  of the Khronos extensions; `KHR_brep`, `KITTYCAD_boundary_representation` and the OMI extensions are not in it, and
  their status comes from their own files.
* `KHR_physics_rigid_bodies`, Khronos Group, draft, PR 2424 head (2026-12-14). In full: README and all eleven schemas
  it reaches. https://github.com/KhronosGroup/glTF/pull/2424. The PR pages of 2424 and 2257: in part, through a reading
  tool, from a stored copy of 2026-09-27.
* `KHR_implicit_shapes` (registered as `KHR_collision_shapes`, review draft), Khronos Group, PR 2370 head. In full:
  README (which marks itself "Release Candidate") and its seven schemas; the PR page through a reading tool (stored
  copy of 2026-09-27).
* `KHR_animation_pointer`, Khronos Group, ratified. In full (README).
* `KHR_interactivity`, Khronos Group, ratified (`Specification.adoc`, about 250 kB, raw). In full except the integer,
  bitwise, boolean, colour and conversion operations, the log template grammar and the informative validation chapter,
  read only by name. `KHR_node_selectability`'s README checked for its event.
* `AGI_articulations`, Analytical Graphics, vendor extension, "Status: Complete" (main, raw). README in full; its two
  schemas not read.
* `OMI_physics_joint`, Open Metaverse Interoperability Group, stage 1 proposal (omigroup/gltf-extensions, main, raw).
  In full: README, its five schemas and three example assets. `OMI_physics_body`: its four READMEs in full.
* `KHR_brep`, `KHR_brep_surface_nurbs`, `KHR_brep_curve_nurbs`, Khronos Group, draft, PR 2763 head (opened 2026-12-08,
  open). The three READMEs in full; schemas not linked and not read. #293 owns the full reading.
* `KITTYCAD_boundary_representation`, KittyCAD, draft, PR 2343 head. README in full; schemas not read; the PR's
  opening date could not be checked.
* Solid Models in USD (`UsdSolid`), AOUSD Geometry Working Group, OpenUSD-proposals PR 109, draft, head
  `p2-usdsolid-schema`. README in full and `schema.usda` for its classes and attributes (raw); the companion problem
  statement and the PR discussion not read.
* USD Physics (`UsdPhysics`), Pixar / OpenUSD, `pxr/usd/usdPhysics/schema.usda` and `overview.dox` (release branch,
  26.08 of 2026-07-20). In full (raw), with the joint examples and the parser's joint descriptors.
* NVIDIA PhysX USD schema (`PhysxSchema`), Omniverse documentation. In part, through a reading tool: the class list and
  the pages of the gear joint, the rack and pinion joint, the mimic API, the joint, limit, tendon and joint-state APIs.
  Its source is not published (an NVIDIA forum answer says so), so the raw schema could not be read.
* URDF, ROS (`xsd/urdf.xsd` of ros/urdfdom, and the tree builder in urdfdom_headers). In full for joints. The ROS wiki
  page on joints refused automated access: not read.
* SDFormat 1.12, Open Robotics (gazebosim/sdformat, `sdf/1.12/joint.sdf`, `mimic.sdf`, `pose.sdf`, `frame.sdf`,
  `model.sdf`, `link.sdf`, main, raw). In full; the tutorial on pose and frame semantics not read.
* MuJoCo XML reference and modelling chapter (MJCF), Google DeepMind (`doc/XMLreference.rst`, `doc/modeling.rst`,
  main, raw). In part, each part in full: joints, equalities, tendons, contacts, defaults, the actuators' common
  attributes and two shortcuts; "Kinematic tree" and "Backlash". The computation chapter not read.
* ISO 10303-105:2019, *Integrated application resource: Kinematics*, ISO/TC 184/SC 4. **Sold by ISO, not read as a
  document.** Read instead: the EXPRESS of its six second-edition schemas from the STEP Module and Resource Library
  published by STEP Tools, through a reading tool (identifiers transcribed, not byte-checked), and the first 100,000
  characters of its clause 6 page.
* ISO 10303-214 (AP214) edition 3, long form `AUTOMOTIVE_DESIGN` (2009), from the stepcode repository
  (`data/ap214e3/AP214E3_2010.exp`, raw). Its kinematic entities read in full. The edition our writer names was not
  read.
* ISO 10303-242 (AP242): sold by ISO, not read; its long form was not found on GitHub. Its kinematic modules
  (ISO/TS 10303-1796 to -1799) known from the module pages.
* CAx-IF and JT-IF, *Recommended Practices for STEP AP242 Edition 4 Domain Model XML Kinematics*, release 1.3, 20 October
  2025 (contacts J. Boy, G. Hirel, A. Cros). In part, through a reading tool, twice: to §4.5; §§4.6 to 6 and Annex A
  not reached (the tool's limit; the host refuses direct download from this container).
  https://www.mbx-if.org/home/wp-content/uploads/2025/10/rec_prac_ap242xml_kinematics_v1.3.pdf

### Classic theory

* F. Reuleaux, *Theoretische Kinematik*, Vieweg, 1875; *The Kinematics of Machinery*, trans. A. B. W. Kennedy,
  Macmillan, 1876 (public domain). In part, through a reading tool on two scans (HathiTrust OCR, archive.org): title,
  preface, contents, introduction and chapter I to §3. Chapters III to V (pairs, closure, dead points) not reached.
  Secondary for the lower pairs: an early *Kinematics of Machines* textbook (Cornell eCommons OCR, chapter I), and
  Hartenberg and Denavit, *Kinematic Synthesis of Linkages*, 1964, as quoted by Wikipedia.
* P. F. Sarrus, "Note sur la transformation des mouvements rectilignes alternatifs en mouvements circulaires",
  *Comptes rendus* 36, 1853, p. 1036. Not found (the Gallica volume was not located). Read instead: G. T. Bennett, "The
  parallel motion of Sarrut and some allied mechanisms", *Philosophical Magazine* (6) 9, 1905, pp. 803–810 (Zenodo,
  in full), and E. S. Ferguson, *Kinematics of Mechanisms from the Time of Watt*, Smithsonian, 1962 (Project Gutenberg).
* G. T. Bennett, "A new mechanism", *Engineering* 76, 1903, pp. 777–778. Not found online; known through Wikipedia and
  the secondary literature. J. Schicho, "And yet it moves: paradoxically moving linkages in kinematics", arXiv
  2004.12635, 2020: in part.
* P. L. Chebyshev, 1869; M. Grübler, "Allgemeine Eigenschaften der zwangläufigen ebenen kinematischen Ketten", *Der
  Civilingenieur* 29, 1883; K. Kutzbach, "Mechanische Leitungsverzweigung, ihre Gesetze und Anwendungen",
  *Maschinenbau* 8(21), 1929, pp. 710–716. Not found online. Read instead: Lynch and Park §2.2; M. J. D. Hayes and
  A. Colla, "The Chebyshev–Grübler–Kutzbach mobility criterion revisited", Carleton University (in part); C. W.
  Wampler, B. T. Larson, A. G. Erdman, "A new mobility formula for spatial mechanisms", ASME IDETC 2007 (preprint).
* J. M. Hervé, "Analyse structurelle des mécanismes par groupe des déplacements", *Mechanism and Machine Theory* 13(4),
  1978, pp. 437–450. Paywalled, not reached; known through the secondary literature.
* G. Gogu, "Mobility of mechanisms: a critical review", *Mechanism and Machine Theory* 40(9), 2005, pp. 1068–1097;
  G. Gogu, "Chebychev–Grübler–Kutzbach's criterion for mobility calculation of multi-loop mechanisms revisited via
  theory of linear transformations", *European Journal of Mechanics A/Solids* 24(3), 2005, pp. 427–441. Paywalled:
  metadata only, and the abstract of a companion paper (*Eur. J. Mech. A/Solids* 24(4), 2005, pp. 690–711).
* A. Müller, "Generic mobility of rigid body mechanisms", *Mechanism and Machine Theory* 44(6), 2009, pp. 1240–1255.
  Abstract only. A. Müller, D. Zlatanov, "Kinematic singularities of mechanisms revisited", IMA Conference on
  Mathematics of Robotics, 2015: in part.
* K. Wohlhart, "Kinematotropic linkages", in J. Lenarčič, V. Parenti-Castelli (eds.), *Recent Advances in Robot
  Kinematics*, Kluwer, 1996, pp. 359–368. Abstract only.
* J. Angeles, *Fundamentals of Robotic Mechanical Systems*, Springer, 4th ed., 2014. Sold: contents only; the mobility
  attribution is unverified.
* R. S. Ball, *A Treatise on the Theory of Screws*, Cambridge, 1900 (public domain, archive.org). In part, through a
  reading tool: contents, chapters I to III and the start of IV. Chapters X to XVIII and XXIV not reached.
* K. H. Hunt, *Kinematic Geometry of Mechanisms*, Oxford, 1978; J. K. Davidson, K. H. Hunt, *Robots and Screw Theory*,
  Oxford, 2004. Sold: catalogue records only.
* R. W. Brockett, "Robotic manipulators and the product of exponentials formula", in P. A. Fuhrmann (ed.),
  *Mathematical Theory of Networks and Systems*, LNCIS 58, Springer, 1984, pp. 120–129. Paywalled, not reached.
* R. M. Murray, Z. Li, S. S. Sastry, *A Mathematical Introduction to Robotic Manipulation*, CRC, 1994 (now open
  access). In part, through a reading tool: chapter 1 and chapter 2 to its twists and screws; §2.5 (wrenches) and
  chapter 3 not reached.
* K. M. Lynch, F. C. Park, *Modern Robotics*, Cambridge, 2017 (the authors' 2019 preprint). In part, through a reading
  tool: contents, chapters 1 and 2 (Grübler's formula, configuration space). Chapters 3 to 7 not reached (the tool's
  limit; the host refuses this container); the chapter 7 video page read for its singularity types.
* J. Denavit, R. S. Hartenberg, "A kinematic notation for lower-pair mechanisms based on matrices", *Journal of Applied
  Mechanics* 22(2), 1955, pp. 215–221. Abstract only. J. J. Craig, *Introduction to Robotics*, 1986: sold, not read.
  Read instead: Wikipedia "Denavit–Hartenberg parameters"; M. J. D. Hayes, P. L. O'Leary, "Kinematic calibration
  procedure for serial robots with six revolute axes", Montanuniversität Leoben, 2001. S. Hayati, "Robot arm geometric
  link parameter estimation", IEEE CDC 1983: known through Hayes and O'Leary, not read.
* C. Gosselin, J. Angeles, "Singularity analysis of closed-loop kinematic chains", *IEEE Transactions on Robotics and
  Automation* 6(3), 1990, pp. 281–290. Abstract only. Read instead: C. Gosselin, *Kinematic analysis, optimization and
  programming of parallel robotic manipulators*, McGill thesis, 1988 (to §3.3); P. Donelan, "Kinematic singularities
  of robot manipulators", in *Advances in Robot Manipulators*, InTech, 2010 (in full); Y. Zhang, S. Finger, S. Behrens,
  *Introduction to Mechanisms*, CMU, chapter 5; Wikipedia "Toggle mechanism". F. C. Park, J. W. Kim, "Singularity
  analysis of closed kinematic chains", *Journal of Mechanical Design* 121, 1999: not read.
* M. Raghavan, "The Stewart platform of general geometry has 40 configurations", *Journal of Mechanical Design* 115(2),
  1993, pp. 277–282. Abstract only (of its 1991 conference version). P. Dietmaier, "The Stewart-Gough platform of
  general geometry can have 40 real postures", *Advances in Robot Kinematics: Analysis and Control*, Kluwer, 1998,
  pp. 7–16. Abstract only.
* C. W. Wampler, A. J. Sommese, "Numerical algebraic geometry and algebraic kinematics", *Acta Numerica* 20, 2011,
  pp. 469–567 (the authors' preprint). In part, through a reading tool: Part I. Parts II to VI not reached.
* M. L. Husty, H.-P. Schröcker, "Algebraic geometry and kinematics", in I. Z. Emiris, F. Sottile, T. Theobald (eds.),
  *Nonlinear Computational Geometry*, IMA Volumes 151, Springer, 2010, pp. 85–107. Abstract only. Read instead: M. L.
  Husty, D. R. Walter, "Mechanism constraints and singularities: the algebraic formulation", Innsbruck lecture chapter
  (in part); H. Abban, Z. Li, J. Schicho, "An algebraic study of linkages with helical joints", arXiv 1312.1060
  (abstract).
* P. Breiding, S. Timme, "HomotopyContinuation.jl: a package for homotopy continuation in Julia", *Mathematical
  Software – ICMS 2018*, LNCS 10931, Springer, 2018, pp. 458–465 (arXiv 1711.10911). In full.

### Continuation, least squares and one-sided constraints

* E. L. Allgower, K. Georg, *Numerical Continuation Methods: An Introduction*, Springer, 1990; *Introduction to
  Numerical Continuation Methods*, SIAM Classics 45, 2003. Contents only: no legal free copy found. Read instead: D.
  Bindel's Cornell CS 4220 lectures (the 2017 lecture in full, the 2026 one through a reading tool), Keller's lectures
  (below) and BifurcationKit.jl's `Palc.jl` (raw).
* H. B. Keller, "Numerical solution of bifurcation and nonlinear eigenvalue problems", in P. H. Rabinowitz (ed.),
  *Applications of Bifurcation Theory*, Academic Press, 1977, pp. 359–384. Sold, not read. Read instead: H. B. Keller,
  *Lectures on Numerical Methods in Bifurcation Problems*, TIFR Lectures 79, Springer, 1987 (free from TIFR), in part,
  through a reading tool: chapters 1 to 3 and chapter 4 to §4.11; chapter 5 (branch switching) not reached.
* K. Madsen, H. B. Nielsen, O. Tingleff, *Methods for Non-Linear Least Squares Problems*, 2nd ed., DTU, 2004. In full,
  through a reading tool. The core's damping follows it (Nielsen's update, eq. 2.21); the note treats only problems
  with at least as many equations as unknowns.
* J. Nocedal, S. J. Wright, *Numerical Optimization*, 2nd ed., Springer, 2006. Sold, not read; the active-set rule
  read through Bindel's lecture; the chapter contents given here are unverified.
* F. Pfeiffer, C. Glocker, *Multibody Dynamics with Unilateral Contacts*, Wiley, 1996. In part: the publisher's page
  and its reading sample (contents, chapter 1, part of chapter 2). Chapters 4 to 6 not read (sold).
* R. W. Cottle, J.-S. Pang, R. E. Stone, *The Linear Complementarity Problem*, Academic Press, 1992. Contents only.
* D. E. Stewart, J. C. Trinkle, *International Journal for Numerical Methods in Engineering* 39(15), 1996, pp.
  2673–2691; M. Anitescu, F. A. Potra, *Nonlinear Dynamics* 14, 1997, pp. 231–247. Abstracts only. Read instead:
  M. Anitescu, G. D. Hart, "A fixed-point iteration approach for multibody dynamics with contact and small friction",
  *Mathematical Programming B*, 2004 (author copy, §2 and §5).

### Clearance, fits, friction, compliance

* P. Flores, J. Ambrósio, J. C. P. Claro, H. M. Lankarani, *Kinematics and Dynamics of Multibody Systems with Imperfect
  Joints*, LNACM 34, Springer, 2008. Sold: contents only. Read instead: P. Flores, J. Ambrósio, "Revolute joints with
  clearance in multibody systems", *Computers and Structures* 82, 2004, pp. 1359–1369 (open copy), in full.
* ISO 286-1:2010 and ISO 286-2:2010, ISO/TC 213. Sold by ISO, not read. Read instead: ISO's catalogue pages, the
  preview of part 1 (to its clause 5), and the preferred-fit tables of AMES (after ANSI B4.2-1978), Wikipedia
  "Engineering fit" and RoyMech.
* J. J. Uicker, G. R. Pennock, J. E. Shigley, *Theory of Machines and Mechanisms*, Oxford, 5th ed., 2017. Sold, not
  read. Read instead: E. Söylemez, "Systems with resisting force", METU lecture notes (in full).
* The tipping rule for slides: derived here, and checked against PBC Linear, "Cantilevered loads and the 2:1 ratio",
  2012, and S. Ganti, "Predicting lock-up in slide bearings", *Machine Design*, 2002.
* S. T. Smith, *Flexures: Elements of Elastic Mechanisms*, Gordon and Breach, 2000; L. L. Howell, *Compliant
  Mechanisms*, Wiley, 2001. Sold: contents only, and the BYU Compliant Mechanisms group's summary for Howell's
  pseudo-rigid-body model.

### Geometric constraint solving and datasets

* G. A. Kramer, *Solving Geometric Constraint Systems: A Case Study in Kinematics*, MIT Press, 1992. Sold, not read.
  Read instead: G. A. Kramer, "Solving geometric constraint systems", *Proceedings AAAI-90*, pp. 708–714 (free from
  AAAI), in full.
* C. M. Hoffmann, A. Lomonosov, M. Sitharam, "Decomposition plans for geometric constraint systems, part I: performance
  measures for CAD", *Journal of Symbolic Computation* 31(4), 2001, pp. 367–408, and "Decomposition plans for geometric
  constraint problems, part II: new algorithms", same issue, pp. 409–427 (authors' copies). In full, through a reading
  tool (the end of part I's reference list not reached).
* J. C. Owen, "Algebraic solution for geometry from dimensional constraints", *ACM Symposium on Solid Modeling*, 1991:
  read in full for #197.
* M. Sitharam, A. St. John, J. Sidman (eds.), *Handbook of Geometric Constraint Systems Principles*, CRC, 2018,
  chapters 10 and 23: read for #197 (see sketches.md); here through that reading.
* S. Foufou, D. Michelucci, "Interrogating witnesses for geometric constraint solving", *Information and Computation*
  216, 2012: read in full for #197; here through that reading and the code of #321.
* B. Jones, D. Hildreth, D. Chen, I. Baran, V. G. Kim, A. Schulz, "AutoMate: a dataset and learning approach for
  automatic mating of CAD assemblies", *ACM Transactions on Graphics* 40(6), article 227, 2021 (arXiv 2105.12238). In
  full, through a reading tool, and the code's origin types (deGravity/automate, raw).
* K. D. D. Willis, P. K. Jayaraman, H. Chu, Y. Tian, Y. Li, D. Grandi, A. Sanghi, L. Tran, J. G. Lambourne,
  A. Solar-Lezama, W. Matusik, "JoinABLe: learning bottom-up assembly of parametric CAD joints", *CVPR* 2022 (arXiv
  2111.12772). In full, through a reading tool in two passes (all 114,137 characters), with the Fusion 360 Gallery
  dataset's `assembly_joint.md` and JoinABLe's `joint_axis.py` (raw).

### CAD, open tools and engines

* SolidWorks help ("Mates", "Mechanical Mates", Motion Study), Dassault Systèmes. **Not reached**: the pages need
  JavaScript, which the reading tool does not run. Everything said about SolidWorks is unverified.
* Onshape help ("Mates", "Mate Connector", "Relations", "Screw Relation", "Linear Relation", "Named Positions"), PTC.
  In part, through a reading tool; the pages per mate type, the gear and rack relation pages and configurations not
  read.
* Autodesk Fusion help ("Joint types", "Create a joint", "Joint Motion Limits", "Motion Link reference", "Contact
  sets", "Motion studies"). In part, through a reading tool; the as-built joint page not read.
* Creo Parametric help ("About Predefined Constraint Sets", the mechanism tree, cam–follower connections, kinematic
  analysis) and the Creo Toolkit guide (belt, 3D contact), PTC. In part, through a reading tool.
* CATIA V5 DMU Kinematics Simulator guide, Dassault Systèmes: behind a customer login, not read. Read instead: Wichita
  State University (NIAR), *CATIA Kinematics, CATIA V5R30*, training manual (free PDF; author and date not stated), in
  part, through a reading tool.
* FreeCAD Assembly workbench, `src/Mod/Assembly` (FreeCAD main, 2026-12-14): `JointObject.py` (to line 1000) and
  `AssemblyObject.cpp` (the solve, redundancy report, joint mapping and limits) read closely; the task panel by grep.
  The wiki page "Assembly Workbench" in full, from the FreeCAD-documentation mirror (the wiki refused the reading tool).
* OndselSolver (FreeCAD/OndselSolver, 2026-09-19): README, class list, and the position, drag-limit and redundancy
  solvers in full. Its theory repository not read.
* A2plus (README in full, solver in part), Assembly3 (`Readme.md` in full), Assembly4 (README in part, through a
  reading tool: its repository may have moved).
* SolveSpace (solvespace/solvespace, 2026-12-14): `src/system.cpp` in full (it was also read in full for #197);
  libslvs's `exposed/DOC.txt` in part.
* PlaneGCS (FreeCAD main, `src/Mod/Sketcher/App/planegcs`): `GCS.h` in full; `GCS.cpp` in part (setup, solve
  dispatch, the two-subsystem solve, diagnosis); also read closely for #197.
* build123d (gumyr/build123d, 2026-12-14): `docs/how_to/joints.rst` and `docs/reference/joints.rst` in full;
  `joints.py` and the `Joint` class in part.
* CadQuery (CadQuery/cadquery, master): `cadquery/occ_impl/solver.py` and the constraint chapter of `doc/assy.rst` in
  full.
* BOSL2 (BelfrySCAD/BOSL2, `attachments.scad`): the documentation of anchors, `attach()`, parts and `attachable()` in
  full; the implementation not read.
* M. Otter, H. Elmqvist, S. E. Mattsson, "The new Modelica MultiBody library", *Proceedings of the 3rd International
  Modelica Conference*, Linköping, 2003, p. 311 ff. In full, through a reading tool; and the Modelica Standard Library's
  `Mechanics/MultiBody/Joints` (master, raw): the file lists, `RevoluteWithLengthConstraint.mo`, `JointUSR.mo`.
* Simscape Multibody help ("Joints", "Revolute Joint", "Common Gear Constraint", "Point on Curve Constraint"),
  MathWorks. In part, through a reading tool (stored copies); the block list, the guiding-assembly page and the gears
  page refused the tool, and the joint table is an image.
* Jolt Physics (jrouwe/JoltPhysics, 2026-12-14): the constraint sections of `Docs/Architecture.md` in full, and the
  doc comments of five constraint headers.
* PhysX 5 (NVIDIA-Omniverse/PhysX, 2026-11-30): the joint and articulation headers' documentation in part; the user
  guide not read.
* Bullet (bulletphysics/bullet3, 2026-10-09): the constraint and Featherstone header lists in full, four headers in
  part.
* R. Featherstone, *Rigid Body Dynamics Algorithms*, Springer, 2008. Sold, not read. Read instead: R. Featherstone,
  D. E. Orin, "Robot dynamics: equations and algorithms", *Proc. IEEE ICRA* 2000 (author copy).

### Not reached

* The ROS wiki page on URDF joints (refused automated access; the XML schema was read instead).
* The CAx-IF PDF past §4.5 (the reading tool's limit; the host refuses direct download from this container).
* ISO 10303-105, ISO 10303-242 and ISO 286 as documents (sold by ISO).
* The SolidWorks help (JavaScript only) and Dassault's CATIA guide (login).
* Reuleaux's chapters III to V, Ball's chapters IV to XXIV, Lynch and Park's chapters 3 to 7, Murray, Li and Sastry's
  chapter 3, Wampler and Sommese's Parts II to VI, Keller's chapter 5: public or free, but past the reading tool's
  limit, with archive.org and the Modern Robotics host refused to this container.
* Sarrus 1853, Bennett 1903, Grübler 1883, Kutzbach 1929: no copy found online.
* GitHub's API for the KhronosGroup, OpenUSD-proposals and other repositories not attached to this session, so PR
  dates, review threads and directory listings were not read; the files at the PRs' heads were, found from their
  READMEs' links.
