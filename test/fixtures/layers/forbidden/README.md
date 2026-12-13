# A tree that `npm run layers` refuses (#319)

`test/testLayers.cjs` copies this tree next to a copy of `scripts/check-layers.mjs` and runs it. Each file breaks one rule
of the workspace packages (docs/packages.md), and the check must name every one of them:

| File | Line | Rule it breaks |
|---|---|---|
| `src/geom/Uses.ts` | 1 | only `src/model` may import `@nurbs-ts/sketch` (and it is not a runtime dependency either) |
| `src/model/Reach.ts` | 1 | a file of `src/` reaches no package by path |
| `packages/constraints/src/index.ts` | 2 | `constraints` imports nothing: here the kernel's core |
| `packages/sketch/src/index.ts` | 1 | `sketch` may read `core` and `eval`, not `solid` |
| `packages/sketch/src/index.ts` | 2 | `sketch` reads the kernel from its build (`dist/`), not from `src/` |
| `packages/sketch/src/index.ts` | 3 | `sketch` imports no package but `@nurbs-ts/constraints` |
| `packages/joints/` | | a package with no rules in the script |

`src/model/Sketched.ts` is allowed: the model may import the sketch by its name (it is in this tree's package.json).
