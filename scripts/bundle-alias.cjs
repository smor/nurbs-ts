// What every bundle (the apps: editor, playground, viewer; the tests and check pages that bundle editor or viewer
// modules) takes for the library's self-references (#323): the bundled copies of the workspace packages whose kernel is
// src/ (build/lib/<name>, written by scripts/bundle-packages.mjs during `npm run build`), so that a bundle holds one copy
// of the kernel. tsconfig.json's `paths` name the packages' sources, for TypeScript (the owner's decision of 2026-12-14
// on #351); esbuild would take those sources too, whose kernel imports name dist/, and the bundle would then carry the
// kernel twice. `alias` comes before tsconfig paths in esbuild's resolution, so passing it is enough.
"use strict";
const path = require( "node:path" );

const ROOT = path.resolve( __dirname, ".." );
exports.PACKAGE_ALIAS = {
    "nurbs-ts/sketch" : path.resolve( ROOT, "build/lib/sketch/index.js" ),
    "nurbs-ts/constraints" : path.resolve( ROOT, "build/lib/constraints/index.js" ),
    // the drawing adapter (#195), bundled from its sources: it imports nothing of the library, so it carries no kernel
    "@nurbs-ts/draw-three" : path.resolve( ROOT, "packages/draw-three/src/index.ts" ),
};
