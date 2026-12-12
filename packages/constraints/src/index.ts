// @nurbs-ts/constraints: the numeric core of the constraint solver (#197). It knows equations, unknowns, residuals and
// Jacobians, and nothing of geometry, so that sketches, joints and rigs can share it. It imports nothing: no file of the
// library and no package (`npm run layers`, docs/packages.md). The solver arrives with #320; for now the package is
// empty but for its name, which its smoke test reads (#319).

/** The name of this package. */
export const PACKAGE_NAME = "@nurbs-ts/constraints";
