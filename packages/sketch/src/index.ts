// @nurbs-ts/sketch: constrained 2D sketches (#197). It may import @nurbs-ts/constraints by its name, and the library's
// src/core and src/eval by path, nothing else (`npm run layers`, docs/packages.md). The kernel is read from its build:
// `../../../dist/core/…` from this folder, which is also the path from this package's own dist/, so the import works
// at run time; tsconfig.nurbs.json builds those two folders first (a project reference), and the library's build
// writes the same files, so there is one copy of each. No file of the library imports this package but src/model.
//
// #322 brings sketch v0, written in code or JSON: the document (Document), and solving it with its report (Sketch):
// points, segments, circles and arcs with stable ids, the constraints and dimensions of the word table, recorded
// orientations (a flip is a named error), checks after solving, and the missing dimensions of a partial sketch
// (docs/sketch.md).
//
// #323 adds what the sketch node needs: the closed regions of a solved sketch (Regions) and what a document publishes.
import { PACKAGE_NAME as CONSTRAINTS } from "@nurbs-ts/constraints";
import { Vec } from "../../../dist/core/Vec.js";

/** The name of this package. */
export const PACKAGE_NAME = "@nurbs-ts/sketch";

/**
 * What the smoke test reads to see that both roads into this package work at run time: the name of the constraints
 * package, reached through the workspace link, and the kernel's `Vec`, reached by path.
 */
export const REACHES = { constraints : CONSTRAINTS, Vec };

export { SKETCH_FORMAT, SketchError, ID_PATTERN, constraintId, isDimension, type SketchDocument, type Entity, type PointEntity,
    type SegmentEntity, type CircleEntity, type ArcEntity, type SplineEntity, type ConstraintSpec, type DimensionSpec, type ConstraintKind,
    type DimensionKind, type SketchErrorReason, type Uv } from "./Document.js";
export { solveSketch, type SketchResult, type SolveSketchOptions, type SketchState, type ConstraintReport, type GroupReport,
    type FreeDirection, type EntityMove, type SignReport, type Check, type MissingDimension } from "./Sketch.js";
export { sketchRegions, publishedOf, arcMiddle, winding, type SketchRegions, type Region, type Loop, type LoopPiece, type Published } from "./Regions.js";
export { splineCurve, type SplineShape } from "./Spline.js";
export { SIGN_TOLERANCE, ZERO_LENGTH, CONTACT_TOLERANCE, ALIGNED_TOLERANCE, EXPLAINED_TOLERANCE } from "./Tolerances.js";
