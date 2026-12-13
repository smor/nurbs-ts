# The constraint solver's core (`@nurbs-ts/constraints`)

The numeric core that sketches (#322), joints (#152) and rigging (#313) share: unknowns, equations, exact elimination,
one numerical method and a result that names every constraint. It knows nothing of geometry and imports nothing
([packages.md](packages.md)). The plan is [research/sketches-proposal.md](research/sketches-proposal.md), §3.3; this page
says what is built (#320 the solver, #321 the diagnosis) and its limits.

## A system

```js
import { System, solve } from "@nurbs-ts/constraints";
const s = new System();
const ax = s.variable("A.x", 0), ay = s.variable("A.y", 0);
const bx = s.variable("B.x", 5.2), by = s.variable("B.y", 0.3);
s.fix("A.x = 0", ax, 0);
s.fix("A.y = 0", ay, 0);
s.merge("A.y = B.y", ay, by);                       // horizontal AB: one unknown, no equation
s.equation("|AB| = 5", bx.expr.minus(ax.expr).square().plus(by.expr.minus(ay.expr).square()).sqrt().minus(5));
const r = solve(s);                                 // r.value("B.x") === 5
```

* **Variables** have a unique name and a start value: the positions the document recorded. Solving never changes them;
  the values are in the result.
* **Equations** are expression trees (`Expr`) of constants, variables, `+ - * /` and `sqrt`, after SolveSpace's `Expr`.
  Their derivatives are trees too, so the Jacobian is exact, evaluated in floating point. Only these five operations,
  because IEEE 754 rounds them correctly and every engine gives the same bits (#270); an angle enters through its cosine
  and sine, computed by the caller. Every equation is then a polynomial or a square root of one, which the exact witness
  (#333) can evaluate in a finite field.
* **Merges** (two variables are one unknown) and **fixes** (a known value) are not equations: they are eliminated.

## Solving, in order

1. **Exact elimination.** A union-find over the merges; a fix gives its class a value. Read in document order, a merge
   or fix that adds nothing is one too many, is not applied, and goes in the **register** with its whole group, by
   name and in document order: a cycle of merges (redundant), or a value fixed twice, directly or through merges
   (redundant when the two numbers are equal, compared with `===`, a conflict otherwise). The later constraint in
   document order is always the one named too many.
2. **Components.** Equations that share no unknown are solved apart.
3. **Levenberg–Marquardt, minimum-norm steps.** Each step solves min ‖J D^½ s + r‖² + λ‖s‖² and moves by D^½ s; as λ
   goes to 0 it is the shortest step that solves the linearised equations (SolveSpace's), so an under-constrained
   system moves as little as it can from its start. The step is computed by Householder QR of [J D^½; √λ I], never by
   the normal equations (which square the condition number of a nearly flexible system). λ follows Nielsen's update
   (Madsen, Nielsen and Tingleff 2004, §3.2). It is the only method; a solve that does not converge says so.
4. **Polish.** Once every residual is within `RESIDUAL_TOLERANCE` (1e-10, in the unit of the equations), the solve keeps
   stepping while ‖r‖² falls, so results lie at the floating-point floor (about 1e-14 on the tests' 100 mm figures).

**Dragging** is an option of `solve`, never part of the system: each dragged variable starts at the mouse's value and
weighs `DRAG_WEIGHT` (1000) times more in the minimum-norm step, so the rest of the system moves instead (SolveSpace does
the same with a weight of 400). The hard constraints win: a crank pin dragged out of reach stops on its circle. A target outside an equation's domain
(the square root of a negative number) is reported as that equation not held, with no automatic retry.

Every number compared against is named in `packages/constraints/src/Tolerances.ts`, with what it measures.

## The result

`solve` returns `status` ("solved", "conflict", "not-converged"), the values, and for **each constraint** in document
order: how it holds (`by`: "elimination" or "residual"), its `status` ("held", "redundant", "conflict", "not-held") and
its residual at the returned values. Also the register, the components (their equations, unknowns and steps), the
drags and the largest residual. The same system gives the same bits on every run, in every process (the tests check a second run and a child process of the same Node; other engines are expected to agree because only correctly rounded operations are used, not yet tested).

## The diagnosis (#321)

```js
import { solve, diagnose, rigidParts, fixedRelative } from "@nurbs-ts/constraints";
const r = solve(s);
const d = diagnose(s, r.values, { motions });       // motions: from the client, see below
d.freedom;                                          // free directions left: displacements + flexions
d.groups;                                           // [{ kind: "redundant" | "conflict", constraint, group: [names] }]
```

`diagnose` reads the **full Jacobian** at a point, usually the solved one: one row per constraint, in document order.
An equation gives its gradient; a merge of a and b the row e_a − e_b; a fix of v the row e_v. The merges and fixes that
the solve eliminated are put back as the linear rows they are, so a group can mix an eliminated horizontal with a
dimension. Each row is scaled to unit length (its scale is only its equation's unit).

* **Rank and freedom.** One-sided Jacobi SVD (Hestenes 1958; accurate for tiny singular values, Demmel and Veselić 1992).
  A singular value counts as zero at most `RANK_TOLERANCE` (1e-9) times the largest. `freedom` = variables − rank.
* **Displacements and flexions** (Foufou and Michelucci 2012). The package knows no geometry, so the client gives
  `motions`: the velocity of every variable under each motion of the whole (a sketch: slide along x, slide along y, turn
  about the origin; a point (x, y) moves at (1, 0), (0, 1), (−y, x)). The combinations of motions that the constraints
  allow are the **displacements**, each led by one motion: a rigid triangle pinned by one corner at (1, 2) has one,
  "slide along x − ½ slide along y + ½ turn about the origin", which is the turn about (1, 2). Combinations that move
  nothing (the turn of a point at the origin, the two slides of parallel lines) are dropped, so displacements and
  flexions always add up to the freedom. The rest of the free directions are
  **flexions**, the shape changing. They are written with the displacements held still: the variables that pin the
  displacements (A.x, A.y and B.x for a sketch whose first points are A and B, unless AB is horizontal) do not move in a flexion, so a floating
  four-bar's flexion reads "with A and B where they are, C and D move". Each direction has a `lead` variable (rate
  exactly 1), the variables that move with their rates, and its vector. Directions are given by variables; the sketch
  (#322) groups them into its entities ("p3 slides along a"). Without motions, every free direction is a flexion.
* **Dependent groups.** The rows are read in document order; a row is independent when it lies farther than
  `RANK_TOLERANCE` from the span of the independent rows before it. Every other row is a unique combination of those, and
  that combination's rows with the row itself are its **fundamental circuit**: a minimal group. It depends on the order
  of the system's constraints, which the client makes the document's (stable), not the order of edits; a single
  dependency gives the same group in any order. The group is **redundant** when its constraints can all hold: each
  holds at the point (an equation within `RESIDUAL_TOLERANCE`, a merge or a fix exactly, as in the elimination),
  or else the group alone, solved from the point by the same solver, holds every one. It is **in
  conflict** otherwise. Judged alone, two equal widths stay redundant beside a wrong diagonal, even where the
  least-squares point spreads the diagonal's error onto the first width; so does C at (3, 4) from two distances and
  C.x = 3 beside a C.y that does not fit. It is returned whole,
  named by its latest constraint; nothing is picked as the culprit. A rectangle fixed at A, with two horizontals, two
  verticals, a width of 10, a height of 5 and a diagonal gives one group: DC horizontal, BC vertical, width, height,
  diagonal (redundant for √125, a conflict for 12). The elimination's register is found again this way (a cycle of
  merges, a value fixed twice).
* **Rigidity.** `fixedRelative(d, a, b)`: are two elements (their variables) fixed relative to each other? A part is
  rigid when every free direction, restricted to it, is the restriction of a motion. `rigidParts(d, elements)`: the
  maximal rigid parts, each grown from an anchor (one or two elements that see every motion: two points at a fixed
  distance, a line and a point off it), adding elements while the part stays rigid. An element in no anchored part (a
  lone free point) is listed in none. Rigid pairs no anchor reaches (two coincident points, which do not see the turn
  about themselves) then grow the same way, in the order given. Motions are scaled to unit length for these tests, so the answer does not depend
  on the unit of the coordinates, and a fixed element is rigid even without motions. A four-bar with fixed ground pivots
  has four: the crank AB, the coupler BC, the rocker CD and the ground AD.

## What the tests show (`npm test -w packages/constraints`)

* A triangle from three distances matches its closed form to 1e-12 (four triangles).
* A four-bar linkage driven by its crank over a full turn, 72 steps: every constraint held, the coupler point on the
  closed-form intersection to 1e-12, on the continuous branch. Dragged by its crank pin out of reach: the pin stops on
  its circle, at the mouse's angle to 1e-4 rad.
* The register: cycles of merges, values fixed twice (equal or not), fixes meeting through merges, each group named.
* The same bits on a second run and in a child process.
* **Against PlaneGCS** (FreeCAD's solver, LGPL, a dev dependency of this package only, never shipped: decision D12 on
  #197): 200 Henneberg graphs of 6 to 60 points, from seeds in `test/fixtures/henneberg-seeds.json`, drawn as minimally
  rigid frameworks with both Henneberg moves. Ours solves all 200, each distance held within 1e-10 (measured from the
  points), each on the solution the case was drawn from to 1e-9; where PlaneGCS lands on that solution too (199 cases)
  the two agree to 1e-9. On one seed PlaneGCS lands on another, valid, solution; the fixture lists it and the test
  checks the list is exact.

* **The diagnosis** (`testDiagnose.cjs`): the rectangle above, consistent and inconsistent, gives its group in 30 orders
  of declaration; with a second width it gives two groups, each minimal (without any one constraint the rest is
  independent). Free directions of a triangle, a point turning about (1, 2), a four-bar fixed and floating, each in the
  kernel to 1e-12. On 300 sketches of points and lines with generic values, the rank keeps and drops exactly the
  constraints that Jackson and Owen's count does (Handbook of Geometric Constraint Systems Principles, 2018, ch. 22; the
  count, by brute force, is in `test/support/sketch2d.cjs`); three lines tied by three angles are one group. Free
  points, lines, merged points and parallel lines: displacements and flexions add up to the freedom. Rigidity without
  motions and at a million times the scale; 1200 random sketches from 1e-3 to 1e6 whose counts add up. A redundant
  group sharing a constraint with a conflict stays redundant, with widths and with distances.

## Limits

* **Nearly flexible systems.** Near a singular solution (a framework close to flexing) Newton's method converges slowly
  and its basin shrinks. QR and Nielsen's damping were chosen because they solve the corpus's worst cases (smallest
  singular value of the rigidity matrix about 6e-6 of the largest), where Cholesky on the normal equations and a fixed
  damping factor stalled. A worse case can still stop at `MAX_STEPS`; it is then reported "not-converged" with each
  residual, never as solved. The diagnosis (#321) shows such a point by its smallest singular values.
* **Which solution.** The solver goes to a solution near the start (minimum-norm steps, a first damping of 0.1), but it
  does not check orientation signs: a flip to the mirror solution is the sketch's check ([sketch.md](sketch.md), D1 on #197).
* **Zero length and other geometric cases** (horizontal and vertical on one segment) are the sketch's checks
  ([sketch.md](sketch.md)): at this level they are two merges like any others.
* **Points that start at the same place.** A distance written sqrt(dx² + dy²) has no derivative when its two points
  coincide; a solve that starts there stops at once, "not-converged". The sketch writes distances squared, so that
  they have one ([sketch.md](sketch.md)); a tangency of two circles whose centres are drawn at one place still has no
  gradient with respect to the centres.
* **A drag to a dead start.** A drag starts its variable at the target. Where an equation has no finite value there (a
  square root of a negative number, a division by zero, at any node of its tree), or where the whole Jacobian of a
  component with an unsatisfied equation is zero (x² − 1 = 0 alone, dragged to x = 0), the solve cannot step and reports
  "not-converged", with the equation not held (a zero row alone does not stop it: the component's other equations can
  still move the shared unknowns). It does not retry from the recorded values (one method); the caller drops the
  preview.
* **Residuals through an infinity.** A residual is computed with `Expr.residual`, which gives NaN as soon as any node of
  the tree is not finite, so `1/(1/x) − x` at x = 0 is not held even though plain `evaluate` gives 0.
* **A zero folded away hides a domain.** The builders fold `e * 0` and `0 / e` to the constant 0, so an equation written
  `0 / x` (or `sqrt(x) * 0`) loses the domain of `x`: dragged to x = 0 it reports held, where the tree as written would
  have no value. The folding keeps derivative trees small; keeping such a node only when its operand contains a division
  or a square root would remove the gap, at the price of larger derivatives. The sketch never writes such equations.
* **Within the tolerance.** Two equations that contradict each other by less than 2 × `RESIDUAL_TOLERANCE` both count as
  held; the diagnosis finds them as one dependent group, but calls it redundant, since both residuals are within the
  tolerance.
* **The diagnosis's two tests of rank.** The SVD gives the rank; the groups come from distances to a span. Both use
  `RANK_TOLERANCE`, but on a nearly singular system they can disagree by one; `rankGap` then says so, and the SVD rank
  is the authority. A singular value below 1e-9 of the largest that is not a true zero (a sketch stiff to one part in a
  billion) is reported as free.
* **A gradient that is not finite** (a distance between coincident points) leaves its equation out of the diagnosis,
  named in `notFinite`.
* **A group's verdict away from a solution** comes from solving the group alone; a group whose own solve fails to
  converge (a hard, nearly flexible one) would be called a conflict.
* **Rigid parts without a full anchor** (grown from a pair that sees fewer motions than the whole) follow the order of
  the elements, and need not be unique.
* **Rigid parts cost** O(e²) small rank tests for e elements; fine for a sketch. A part can be rigid only through the
  context (rigid in the whole, flexible alone): it is found as rigid, which is what the question asks.
* **Motions of wildly different sizes.** A displacement's weights are written in the client's own motions; when two
  motions differ in size by more than a double's range (1e300 beside 1e-300), a weight cannot be written and `diagnose`
  throws, naming the two motions. Motions scaled alike (a slide by 1, a turn by the distance to the origin) never do.
* **Jackson and Owen's count** covers points and lines only, for generic values; with special values (right angles,
  zeros) it may differ from the rank, which is not a failure. It lives in the tests, as a second opinion.
* **An index belongs to its system.** `System.equation` checks that an expression's variables are in range, not that
  they were made by the same system.
* **Dense algebra.** The QR is dense, (m + n) × n per step: fine for a few hundred unknowns, the size of a sketch.
* The tolerances live in the package (`src/Tolerances.ts`) because it imports nothing; the library's tolerances module
  is #296.
