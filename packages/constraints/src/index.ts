// @nurbs-ts/constraints: the numeric core of the constraint solver (#197). It knows equations, unknowns, residuals and
// Jacobians, and nothing of geometry, so that sketches, joints and rigs can share it. It imports nothing: no file of the
// library and no package (`npm run layers`, docs/packages.md), only its own files.
//
// #320 brings the solver: expressions with exact derivatives (Expr), a system of named variables and constraints
// (System), exact elimination of merges and fixes with its register (Elimination), Levenberg–Marquardt with minimum-norm
// steps and the soft constraint of dragging (Solve), and the named tolerances (Tolerances). #321 brings the diagnosis
// (Diagnose): the rank of the full Jacobian by SVD (Svd), the free directions split into displacements and flexions,
// the dependent groups as fundamental circuits in document order, and the rigid parts.

/** The name of this package. */
export const PACKAGE_NAME = "@nurbs-ts/constraints";

export { Expr, num, type ExprKind } from "./Expr.js";
export { System, type Variable, type Constraint, type Equation, type Merge, type Fix } from "./System.js";
export { eliminate, type Elimination, type EliminatedClass, type RegisterEntry, type RegisterReason } from "./Elimination.js";
export { solve, type Drag, type SolveOptions, type SolveResult, type ConstraintResult, type ComponentResult, type DragResult } from "./Solve.js";
export { diagnose, fixedRelative, rigidParts, type Diagnosis, type DiagnoseOptions, type Motion, type Direction, type Displacement,
    type Rate, type DependentGroup, type Element, type RigidPart } from "./Diagnose.js";
export { RESIDUAL_TOLERANCE, MAX_STEPS, INITIAL_DAMPING, MIN_DAMPING, MAX_DAMPING, DRAG_WEIGHT, RANK_TOLERANCE, MAX_SWEEPS } from "./Tolerances.js";
