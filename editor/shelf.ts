// The shelf's layout lives in the scene layer, src/scene/Shelf.ts (#194: the apps arrange parts from data the engine
// reports, and the layout writes each part node's translation). This file stays so that test/testCeramics.cjs, which
// bundles it, keeps running unchanged, as editor/meshes.ts stays for the engine's meshes.
export { layout, arrange, GAP } from "../src/scene/Shelf.js";
export type { ShelfSpec, Box, ShelfLayout } from "../src/scene/Shelf.js";
