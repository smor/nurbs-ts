# The constraint solver's core (`@nurbs-ts/constraints`)

The numeric core that sketches (#322), joints (#152) and rigging (#313) share: unknowns, equations, exact elimination,
one numerical method and a result that names every constraint. It knows nothing of geometry and imports nothing
([packages.md](packages.md)). The plan is [research/sketches-proposal.md](research/sketches-proposal.md), §3.3; this page
says what is built (#320) and its limits. The diagnosis (rank, degrees of freedom, dependent groups) is #321.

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

## Limits

* **Nearly flexible systems.** Near a singular solution (a framework close to flexing) Newton's method converges slowly
  and its basin shrinks. QR and Nielsen's damping were chosen because they solve the corpus's worst cases (smallest
  singular value of the rigidity matrix about 6e-6 of the largest), where Cholesky on the normal equations and a fixed
  damping factor stalled. A worse case can still stop at `MAX_STEPS`; it is then reported "not-converged" with each
  residual, never as solved. The diagnosis (#321) will name such a solution as singular.
* **Which solution.** The solver goes to a solution near the start (minimum-norm steps, a first damping of 0.1), but it
  does not check orientation signs: a flip to the mirror solution is the sketch's check (#322, D1 on #197).
* **Zero length and other geometric cases** (horizontal and vertical on one segment) are the sketch's register (#322):
  at this level they are two merges like any others.
* **Points that start at the same place.** A distance written sqrt(dx² + dy²) has no derivative when its two points
  coincide; a solve that starts there stops at once, "not-converged". The sketch (#322) writes such distances so that
  they have one (squared, or from a recorded orientation).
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
  or a square root would remove the gap, at the price of larger derivatives. The sketch (#322) never writes such
  equations.
* **Within the tolerance.** Two equations that contradict each other by less than 2 × `RESIDUAL_TOLERANCE` both count as
  held; the diagnosis (#321) tells such a pair apart by rank.
* **An index belongs to its system.** `System.equation` checks that an expression's variables are in range, not that
  they were made by the same system.
* **Dense algebra.** The QR is dense, (m + n) × n per step: fine for a few hundred unknowns, the size of a sketch.
* The tolerances live in the package (`src/Tolerances.ts`) because it imports nothing; the library's tolerances module
  is #296.
