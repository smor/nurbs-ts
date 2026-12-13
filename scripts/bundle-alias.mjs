// What the apps' bundles (editor, playground, viewer) take for the library's self-references (#323): the bundled copies
// of the workspace packages whose kernel is src/ (build/lib/<name>, written by scripts/bundle-packages.mjs), so that a
// bundle holds one copy of the kernel. tsconfig.json's `paths` name those copies' declarations, for tsc; esbuild would
// take the declarations too, so the bundles give it the modules by `alias`, which comes before tsconfig paths.
import { resolve, dirname } from "node:path";

const ROOT = resolve( dirname( new URL( import.meta.url ).pathname ), ".." );
export const PACKAGE_ALIAS = {
    "nurbs-ts/sketch" : resolve( ROOT, "build/lib/sketch/index.js" ),
    "nurbs-ts/constraints" : resolve( ROOT, "build/lib/constraints/index.js" ),
};
