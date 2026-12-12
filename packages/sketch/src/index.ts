// @nurbs-ts/sketch: constrained 2D sketches (#197). It may import @nurbs-ts/constraints by its name, and the library's
// src/core and src/eval by path, nothing else (`npm run layers`, docs/packages.md). The kernel is read from its build:
// `../../../dist/core/…` from this folder, which is also the path from this package's own dist/, so the import works
// at run time; tsconfig.nurbs.json builds those two folders first (a project reference), and the library's build
// writes the same files, so there is one copy of each. No file of the library imports this package but src/model.
// The sketch arrives with #322; for now the package is empty but for what its smoke test reads (#319).
import { PACKAGE_NAME as CONSTRAINTS } from "@nurbs-ts/constraints";
import { Vec } from "../../../dist/core/Vec.js";

/** The name of this package. */
export const PACKAGE_NAME = "@nurbs-ts/sketch";

/**
 * What the smoke test reads to see that both roads into this package work at run time: the name of the constraints
 * package, reached through the workspace link, and the kernel's `Vec`, reached by path.
 */
export const REACHES = { constraints : CONSTRAINTS, Vec };
