// dependency-cruiser (#296, step 2): import cycles and orphan modules in src/, counted by scripts/audit-tools.mjs.
// The layering itself stays in scripts/check-layers.mjs (docs/packages.md).
module.exports = {
  forbidden: [
    { name: "no-circular", severity: "error", comment: "A cycle makes the load order matter and the modules impossible to understand alone.", from: {}, to: { circular: true } },
    { name: "no-orphans", severity: "error", comment: "A module nothing imports is dead, or missing from src/index.ts.", from: { orphan: true, pathNot: [ "\\.d\\.ts$", "^src/index\\.ts$" ] }, to: {} },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.json" },
  },
};
