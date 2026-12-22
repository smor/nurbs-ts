// The drawing adapter (#195): the only module of nurbs-ts that imports three.js. The apps draw through it with plain
// data (Types.ts); docs/packages.md, "Only the drawing adapter imports three.js".
export { createDrawing } from "./View.js";
export type { Drawing } from "./View.js";
export { createStage, linearColor } from "./Stage.js";
export type { Stage, StageBox, StageCamera, StageHit, StageLayer, StageLight, StageLines, StageMesh, StageOptions, StageShading, StageShadows, StageSurface } from "./Stage.js";
export type { DrawExact, DrawShading } from "./ExactSurface.js";
export type { PatchSurface } from "./Patches.js";
export type { DrawCamera, DrawImage, DrawingOptions, DrawLabel, DrawLook, DrawMaterial, DrawPart, DrawPick, DrawSphere, DrawTokens, DrawValue, DrawVec } from "./Types.js";
export { createPreview } from "./Preview.js";
export type { Preview, PreviewCamera, PreviewData, PreviewLeaf, PreviewMesh, PreviewOptions, PreviewOutput } from "./Preview.js";
export { createRayView, CURVATURE_RANGE, FENCE_WAIT_MS, RAY_OWN_VECTORS } from "./RayView.js";
export type { FrameTime, RayBox, RayData, RayGeneric, RayOutput, RayPick, RayPrograms, RayRole, RayShading, RayView, RayViewOptions, RayVolume } from "./RayView.js";
export { meshAdapter, MESH_CAPABILITIES } from "./MeshAdapter.js";
export { raysAdapter, softwareRenderer, RAYS_CAPABILITIES } from "./RaysAdapter.js";
export { serveRayView } from "./RayWorker.js";
export { createWorkerRayView, workerCanvasSupported } from "./RayViewWorker.js";
export type { WorkerRayView } from "./RayViewWorker.js";
export { createRayViewPair } from "./RayViewPair.js";
export type { RayViewPair } from "./RayViewPair.js";
export type { RaysAdapter, RaysOptions } from "./RaysAdapter.js";
export type { ViewAdapter, ViewCapabilities, ViewPoint } from "./ViewAdapter.js";
