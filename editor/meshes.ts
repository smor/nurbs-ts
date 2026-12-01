// The mesh packing for the 3D view lives in src/engine/Meshes.ts (#193), and the editor's worker runs it through the
// engine. This file stays so that test/testEditorMeshes.cjs, which bundles it, keeps running unchanged.
import { Meshes } from "../src/index.js";
export type { CornerNormal as Normal } from "../src/index.js";

export const DISPLAY = Meshes.DISPLAY;
export const ON_FACE = Meshes.ON_FACE;
export const pack = Meshes.pack;
export const analysis = Meshes.analysis;
export const view = Meshes.view;
export const stl = Meshes.stl;
export const printStl = Meshes.printStl;
