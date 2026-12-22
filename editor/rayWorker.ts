// The worker the rays draw in (#650 slice 7b, D-09, the owner's decision of 2026-12-22): the ray view on an OffscreenCanvas
// (packages/draw-three, RayWorker.ts), so that a program's compile at its first draw holds this worker, not the page. This
// file is what editor/build.mjs bundles as RAY_WORKER_SOURCE.
import { serveRayView } from "@nurbs-ts/draw-three";

serveRayView( self as unknown as Parameters<typeof serveRayView>[0] );
