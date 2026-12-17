// The solver's named tolerances and limits (#320). Every number the solver compares against is here, with what it
// measures. The library's own tolerances module is planned in #296; this package imports nothing (docs/packages.md), so
// it keeps its own, and the library will re-export them from there once it exists.

/**
 * The largest absolute residual for which an equation counts as held, in the unit of the equations (millimetres for a
 * sketch). It is about 7000 units in the last place at 100 mm, so a solve that converges always reaches it; once it is
 * reached, the solver keeps taking steps while each one lowers the residuals, so the result usually lies at the
 * floating-point floor, far below it (the report gives each residual).
 */
export const RESIDUAL_TOLERANCE = 1e-10;

/**
 * The most trial steps one solve of one component may take, accepted or refused. Started near a solution, the
 * Levenberg–Marquardt iteration converges quadratically in a handful of steps; this bound only stops a solve that does
 * not converge, which then reports each residual.
 */
export const MAX_STEPS = 200;

/**
 * The Levenberg–Marquardt damping at the first step, relative to the largest squared column norm of J D^½ (D the inverse
 * weights of the unknowns). Madsen, Nielsen and Tingleff ("Methods for non-linear least squares problems", DTU, 2004,
 * §3.2) suggest 1e-6 for a start known to be good and up to 1 otherwise. 0.1 is chosen on the corpus of #320: with
 * 1e-3, the first steps of one nearly flexible framework out of 200 are long enough to jump to another solution than the
 * one nearest the start; with 0.1 every case lands on the solution it was drawn from, for at most 69 steps.
 */
export const INITIAL_DAMPING = 0.1;

/**
 * The smallest damping, relative as above. It keeps the least-squares matrix [J D^½; √λ I] of full column rank when the
 * system is under-constrained or redundant, so the QR factorisation never meets a zero pivot, while a step stays a
 * Newton step of minimum norm to about 1e-12 relative, below what the residuals can show.
 */
export const MIN_DAMPING = 1e-12;

/**
 * The largest damping, relative as above. Past it, a step is a tiny gradient step that cannot lower the residuals any
 * more: the solve stops and reports that it did not converge, with each residual.
 */
export const MAX_DAMPING = 1e12;

/**
 * How much more a dragged unknown weighs than another in the minimum-norm step (the soft constraint of dragging): a step
 * moves the other unknowns about this many times more, so the dragged point stays near the mouse and the rest of the
 * sketch follows. SolveSpace does the same in `System::SolveLeastSquares` (solvespace/src/system.cpp), where a dragged
 * parameter's column is scaled by 1/20, a weight of 400.
 */
export const DRAG_WEIGHT = 1e3;

/**
 * The diagnosis's rank threshold (#321), relative: a singular value of the full Jacobian, its rows scaled to unit length,
 * counts as zero when it is at most RANK_TOLERANCE times the largest. The same relative size decides, in the dependent
 * groups, that a row lies in the span of earlier rows (its distance to that span, the row being of length 1), and that
 * an entry of a free direction or of a group's combination is zero. At a point solved to the floating-point floor
 * (residuals near 1e-13 at 100 mm, a relative error near 1e-15), the Jacobian is exact to about 1e-14 relative, so a
 * true zero lands far below the threshold; a singular value below it that is not a true zero belongs to a sketch so
 * nearly flexible (a relative stiffness under one part in a billion) that it is reported as free.
 */
export const RANK_TOLERANCE = 1e-9;

/**
 * The most sweeps of the one-sided Jacobi SVD (Svd.ts). It converges quadratically once the columns are nearly
 * orthogonal, in 6 to 10 sweeps for the sizes of a sketch (Demmel and Veselić, "Jacobi's method is more accurate than
 * QR", SIAM J. Matrix Anal. Appl. 13(4), 1992); the bound only stops a run that would not converge, which then throws.
 */
export const MAX_SWEEPS = 60;

/**
 * How orthogonal two columns must be, relative to their lengths, for the Jacobi SVD (Svd.ts) to leave them alone:
 * √m · ε for a matrix of m rows. An inner product of m terms carries a rounding error near √m · ε relative to the
 * lengths, so a test at ε alone can never pass for a pair that is orthogonal to the working precision: a 129-row
 * Jacobian of a vessel's section (#416) rotated one such pair back and forth for ever, its relative inner product
 * 2.35e-16 against ε = 2.22e-16. LAPACK's one-sided Jacobi (dgesvj) uses the same √m · ε (Drmač and Veselić, "New fast
 * and accurate Jacobi SVD algorithm I", SIAM J. Matrix Anal. Appl. 29(4), 2008, §2.3).
 */
export function orthogonalEnough( rows : number ) : number { return Math.sqrt( Math.max( rows, 1 ) ) * Number.EPSILON; }
