# Phase 3: Drawing adapter - Pattern Map

**Mapped:** 2026-12-13
**Source read:** worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/195-plan` (all paths repo-relative; every analog is git-tracked source, none is a gitignored mirror)
**Files analyzed:** 16 new or modified
**Analogs found:** 14 / 16 (no analog: a mocha spec that drives a real Chrome; frame-time-while-turning measuring)

Nothing was built, run or installed to make this map (read-only). Line numbers are the worktree's today.

> **Narrowed on 2026-12-14** (the owner, #195 issuecomment-7689785186; 03-CONTEXT.md D-27 to D-35): the adapter keeps
> today's `WebGLRenderer` and today's shaders, moved as they are, behind a plain-data interface. The rows and sections
> below about the WebGPU build, TSL, `BatchedMesh`, the GPU id pass, the headless WebGPU probe, `?gpu=` and the
> registration call are kept for #389 and #390 and marked "moved". The frozen legacy reference now lives inside the
> package, at `packages/draw-three/test/legacy-reference.mjs` (D-35), and picking keeps three's `Raycaster` (D-32).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match |
|---|---|---|---|---|
| `packages/draw-three/package.json`, `tsconfig.json` (D-25, the builder's decision) | config | n/a | `packages/sketch/package.json`, `tsconfig.json` | exact |
| `packages/draw-three/src/*.ts` (adapter) | service (browser, GPU) | request-response / event-driven | `packages/sketch/src/index.ts` (package shell only); drawing code itself: `editor/main.tsx`, `viewer/main.ts`, `editor/looks.ts` | partial |
| `packages/draw-three/test/*.cjs` (Chrome spec) | test | request-response | `packages/sketch/test/testSketchPackage.cjs` (shape); `test/testScreens.cjs` (png checks) | role-match |
| `scripts/check-layers.mjs` (third walk: apps, scripts, test; bare-name rule narrowed; PACKAGES row `draw-three`) | config (gate) | batch | itself (`PACKAGES`, `PACKAGE_USERS`, `files()`, `specifiers()`) | exact |
| `test/testLayers.cjs` (new cases) | test | batch (temp tree) | itself | exact |
| `scripts/gate-fast.mjs` (drawing paths pull the Chrome specs) | config (gate) | batch | itself, `caseOf()` and the @slow loop | exact |
| `scripts/check-page/png.mjs` (`compareRule`) | utility | transform | itself (`diff`) | exact |
| `test/testScreens.cjs` (tests of `compareRule`) | test | transform | itself (hand-built PNGs) | exact |
| `scripts/check-page/screens.mjs` (first picture, frame time; the WebGPU flags and `?gpu=` moved to #389) | utility | request-response (CDP) | itself (`launch`, `openApp`, `shoot`, `watcher`) | exact |
| `scripts/check-page/gpu-probe.mjs` (new; moved to #389, not built in phase 3) | utility | request-response (CDP) | `scripts/check-page/screens.mjs` `launch()` + `openApp()` | role-match |
| `docs/research/headless-render.md` (#169 answer), `docs/packages.md`, `docs/check-pages.md` | doc | n/a | existing `docs/packages.md` table and "Changes to the table, recorded" | exact |
| `editor/build.mjs`, `viewer/build.mjs`, `playground/build.mjs` (esbuild alias of `three` to the WebGPU build: moved to #389; in phase 3 they bundle plain `three` through the package, unchanged) | config | batch | themselves | exact |
| `editor/main.tsx`, `viewer/main.ts`, `playground/main.ts` (switch to adapter: 03-03 the editor, 03-04 the viewer and the playground) | component | request-response | themselves | exact |
| `package.json` (`build`, `typecheck` list the new package; `coverage` `--include`; `apps`) | config | n/a | the `build` / `typecheck` scripts today | exact |
| `knip.jsonc`, `eslint.config.js` | config | n/a | `packages/*` entries | exact |
| `packages/draw-three/test/legacy-reference.mjs` (frozen pre-adapter drawing; inside the package since the narrowing, D-35) | utility | transform | `scripts/check-page/scene-viewer.mjs` (a stand-alone three page, named in the layer check) | role-match |
| Chrome-launching spec helper under `test/support/` | test util | request-response | none (`launch` from `screens.mjs` is the engine; `budget.cjs` for timeouts) | none |

## Pattern Assignments

### How a workspace package is laid out (`packages/draw-three`, D-25)

**Analog:** `packages/sketch` (tracked files: `package.json`, `tsconfig.json`, `src/index.ts`, `src/*.ts`, `test/*.cjs`, `test/support/*.cjs`). `packages/constraints` is the leaf with no dependency. There is no `dist/` in git; `tsc -b` writes it.

**`package.json`** (`packages/sketch/package.json` 1-26): private, `"type": "module"`, `main`/`types` in `dist/`, one `exports` entry, `"build": "tsc -b"`, `"test": "tsc -b && mocha --no-config --forbid-only 'test/*.cjs'"`, `"sideEffects": false`. Dependencies by name with `0.0.0`.
```json
"exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
"scripts": { "build": "tsc -b", "test": "tsc -b && mocha --no-config --forbid-only 'test/*.cjs'" },
"sideEffects": false,
"dependencies": { "@nurbs-ts/constraints": "0.0.0" }
```
For the adapter: replace `dependencies` with `"three": "0.187.0"` (move it from the root devDependencies; "adding a runtime dependency needs a reason in the PR", AGENTS.md). The root `package.json` lines 57-59 already have `"workspaces": ["packages/*"]`, so `npm install` links `node_modules/@nurbs-ts/draw-three`; no root workspace edit is needed.

**`tsconfig.json`** (`packages/sketch/tsconfig.json` 1-21): extends the root, `composite`, `rootDir: src`, `outDir: dist`, own `tsBuildInfoFile`, and the three strict flags that `scripts/check-ratchets.mjs` (lines 144-147, "each workspace package's: a strict flag that was on stays on") keeps on.
```json
"extends": "../../tsconfig.json",
"compilerOptions": { "composite": true, "rootDir": "src", "outDir": "dist", "tsBuildInfoFile": "dist/tsconfig.tsbuildinfo",
  "noUncheckedIndexedAccess": true, "exactOptionalPropertyTypes": true, "strictPropertyInitialization": true },
"include": ["src"],
"references": [ { "path": "../constraints" }, { "path": "../../tsconfig.nurbs.json" } ]
```
The adapter needs no `references` (it imports no kernel code, only a scene as plain data: if it must read the scene's types, that is a `src/scene` import by path through `dist/` and a `library: ["scene"]` row, which is a widening to note in `docs/packages.md`). The root `tsconfig.json` has no `DOM` lib decision visible here: the adapter needs `"lib": ["ES2020","DOM"]` in its own `compilerOptions`; `editor/tsconfig.json` (lines 4-13) shows the set the apps use (`lib: ["ES2020","DOM","DOM.Iterable"]`, `moduleResolution: "Bundler"`, `skipLibCheck: true`). Check the root's `lib` before copying.

**Index shell** (`packages/sketch/src/index.ts` 1-22): a header comment stating what it may import and the issue, a `PACKAGE_NAME` constant, then `export { ... } from "./X.js"` with `.js` suffixes and `type` re-exports. 4-space indent, spaces inside parentheses, `==` not `===` in `src/`-style code (the packages follow `src/`), TSDoc on public API.

**Package smoke test** (`packages/sketch/test/testSketchPackage.cjs` 1-25): the spec requires the package by name and checks it loads from its own `dist/`:
```js
var sketch = require('@nurbs-ts/sketch');
sketch.PACKAGE_NAME.should.equal('@nurbs-ts/sketch');
path.dirname(require.resolve('@nurbs-ts/sketch')).should.equal(path.join(__dirname, '..', 'dist'));
```
A browser-only adapter cannot `require` three at Node load (it needs `self`/DOM at some paths): the smoke spec for `draw-three` must only check the name and the `dist` path if `src/index.ts` imports nothing at load, or bundle the module with esbuild as `test/testEditorPreviews.cjs` lines 14-20 does (below).

**How specs run, and what counts them:**
- `.mocharc.cjs` lines 7-14: `spec: ['test/*.cjs', 'packages/*/test/*.cjs']`, `timeout: budget(20000)`, `parallel: true`, `forbid-only`, root hooks `./test/support/gateHooks.cjs`. A new `packages/draw-three/test/*.cjs` is picked up with no config change.
- `scripts/specs.mjs` lists the same files for the gates (read, not shown here).
- Slow tests: titles end ` @slow` (3 s or more); time budgets from `test/support/budget.cjs` (lines 7-17: `budget(ms)` multiplies by 5 under `NODE_V8_COVERAGE`).
- One spec: `npm run build && npx mocha --no-config --timeout 60000 packages/draw-three/test/<file>.cjs -g "<name>"`.

**Where the package joins the ratchets (Pitfall 8 of the research, verified):**
- `package.json` line 12-13: `"build": "tsc -p . && tsc -b packages/constraints packages/sketch"` and `"typecheck"` list packages by name: add `packages/draw-three`. (Same list in `apps` through `npm run build`.)
- `package.json` line 18 `coverage`: `--include 'packages/*/src/**'` already counts the new package at 95/89/91. Browser code run in Chrome is not instrumented by c8, so the adapter's `src` would show uncovered. Do not lower or exclude (AGENTS.md). Settled with the package (D-25): 03-03-PLAN.md's coverage plan hands Chrome's precise V8 coverage of the adapter's bundles to c8 through test/support/chrome.cjs, with the bundles' source maps, so `npm run coverage` counts packages/draw-three/src at the unchanged thresholds; the parts that need no GPU are unit-tested in Node.
- `eslint.config.js` lines 14-15, 17, 30: `packages/*/src/**/*.ts` gets `strictTypeChecked` with `projectService`, and the app-lint block covers `viewer/**`, `playground/**`, `editor/**`. The package starts with no suppression (`eslint-suppressions.json` exists; new code must be clean). `maxLintWarnings` is 50 (`package.json` line 104; may go down only).
- `scripts/check-ratchets.mjs` 144-166 and `scripts/audit-strictness.mjs` 29-30, 122-128: strict flags per package, tolerance files `packages/<name>/src/Tolerances.ts` (no magic epsilons: name any tolerance there).
- `knip.jsonc` 29-32: `"packages/*": { entry: ["test/**/*.cjs"], project: ["src/**/*.ts", "test/**/*.cjs"] }` covers a new package with no edit.
- `scripts/check-layers.mjs` 63-66: a folder under `packages/` with no `PACKAGES` row is refused (lines 157-162); add the row (below).

### `scripts/check-layers.mjs` (gate: three.js only in the adapter; DRW-01, D-16)

**Analog:** itself. Tracked; 199 lines.

**The shape to extend.** The script has two walks today: `files( SRC )` over `src/` (lines 122-154) and `PACKAGES` over `packages/<dir>/src` (155-192). Add a third walk over `editor/`, `viewer/`, `playground/`, `scripts/`, `test/` that only applies the three.js rule.

**`files()` reads only TypeScript kinds** (lines 76-82): `/\.(ts|tsx|mts|cts)$/`. The apps are `.ts`/`.tsx` (fine); `scripts/check-page/scene-viewer.mjs`, `test/*.cjs` and the build scripts are `.mjs`/`.cjs`, so the third walk needs `mjs|cjs|js` too. `specifiers()` (lines 93-113) parses with `ts.createSourceFile(file, src, Latest, true, .tsx ? TSX : TS)`; it finds static imports, exports with `from`, `import = require`, dynamic `import()`, `require()` calls and import types. Parsing a `.cjs` as TS is fine (`require()` calls are read). A `require( "three" )` inside a string (the specs' esbuild `stdin` contents) is a string, not a call, so it is correctly not counted (test case at `test/testLayers.cjs` 110-114).

**Package-name test to copy** (lines 115-119):
```js
function packageOf( spec ) {
    const parts = spec.split( "/" );
    return spec.startsWith( "@" ) ? parts.slice( 0, 2 ).join( "/" ) : parts[0];
}
```
`packageOf( "three/webgpu" )`, `"three/tsl"` and `"three/addons/..."` all give `three`: the rule is "a module imports `three` (any sub-path) only if it is the adapter or a named exception".

**Pitfall 7 (verified in the text).** Line 174: `else if (spec != pkg) errors.push( ... "a workspace package is imported by its bare name" )` runs for every package in `rules.packages`, not only workspace names. The adapter's own row lists `three`, so `three/webgpu` would be refused. Narrow it: apply the bare-name rule only when `WORKSPACE.includes( pkg )`, as line 130 already does for `src/` (`if (WORKSPACE.includes( pkg ) && spec != pkg)`). That is a narrowing; note it in `docs/packages.md` anyway.

**Where the adapter's row goes** (lines 63-66, `PACKAGES`, and 68-71, `PACKAGE_USERS`):
```js
const PACKAGES = {
    constraints : { name : "@nurbs-ts/constraints", packages : [], library : [] },
    sketch : { name : "@nurbs-ts/sketch", packages : ["@nurbs-ts/constraints"], library : ["core", "eval"] },
    // new: drawThree : ... the key is the FOLDER name ("draw-three"), name "@nurbs-ts/draw-three", packages : ["three"], library : []
};
const PACKAGE_USERS = { "@nurbs-ts/constraints" : [], "@nurbs-ts/sketch" : ["model"] };   // new: "@nurbs-ts/draw-three" : []
```
`WORKSPACE` (line 72) is derived from `PACKAGES`, and the apps (not in `src/`) import the adapter by its bare name: `PACKAGE_USERS` governs `src/` folders only, so it gets `[]` and the apps are not checked by it. The new third walk must allow `@nurbs-ts/draw-three` by bare name for the apps and refuse any `src/` folder (already done by `PACKAGE_USERS: []`, line 132-133).

**Library `DEPENDENCIES` rule** (line 85, 136): `src/` may name only a runtime `dependencies` package. If `three` moves from devDependencies to the adapter package's own manifest, the root `dependencies` must NOT gain `three` (that would let `src/` import it). Moving it to the package keeps `src/` refused: line 136 gives "not a runtime dependency in package.json".

**Staging, from the research (Layer check section, lines 467-477):** an explicit "not yet moved" list (`editor/`, `viewer/`, `playground/`) that each switching PR shrinks, with a check that a listed file no longer importing three fails. Named exceptions, with the reason written beside each: `scripts/check-page/scene-viewer.mjs` (phase 2 D-04: loads no nurbs-ts code; imports at its lines 10-12) and `test/support/editorSplit.cjs` (phase 2's oracle, D-35). Since the narrowing the legacy reference lives at `packages/draw-three/test/legacy-reference.mjs`, inside the folder that may import three.js, so it needs no entry (03-02-PLAN.md).

**Error/exit style to copy** (lines 121, 194-199): collect into `errors`, print `\n${errors.length} layering violation(s).`, `process.exit( 1 )`; the success line `Layering: every import in src/ and packages/ follows docs/packages.md.` is asserted by the real-tree test (`test/testLayers.cjs` 229-232): widen the sentence to name the apps and update that assertion.

### `test/testLayers.cjs` (temp-tree tests of the gate)

**Analog:** itself. Tracked; 233 lines. Copy its harness exactly.

**Harness** (lines 5-45): the real script is copied into a `fs.mkdtempSync( os.tmpdir() + 'nurbs-layers-' )` folder, `node_modules` is symlinked in so the script finds `typescript`, a stub `package.json` with `dependencies: pkg.dependencies` is written, and the script is run by `child.spawnSync( process.execPath, [ .../check-layers.mjs ], { cwd : dir, encoding : 'utf8', env : env } )` with `GIT_*` variables stripped (hook safety).
```js
beforeEach(function(){
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-layers-'));
	fs.mkdirSync(path.join(dir, 'scripts'));
	fs.copyFileSync(script, path.join(dir, 'scripts', 'check-layers.mjs'));
	fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies : pkg.dependencies }));
	fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
});
afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });
```
Helpers: `write( file, text )` writes under `<dir>/src/`; `writeAt( file, text )` (line 128-131) writes anywhere under `<dir>` (use it for `editor/x.ts`, `viewer/y.ts`, `scripts/z.mjs`, `test/w.cjs`, `packages/draw-three/src/index.ts`); `check()` returns `{ status, out }`; `refused( files, mention )` (36-42) writes `src/` files, runs, asserts `status 1` with the output and every mention, and `/\d+ layering violation\(s\)/`.

**Case style to copy** (lines 112-123 and 169-180): `refused({}, [ 'file:line', '"three"', 'N layering violation(s)' ])`. New cases per the research: an app/script/test file importing `three`, `three/webgpu`, `three/addons/...` (refused, with file:line); the adapter's own `three/webgpu` import (accepted, after the bare-name narrowing); the two named exceptions (accepted); a listed "not yet moved" file that no longer imports three (refused); a `require( "three" )` inside a string (not counted); `.mjs` and `.cjs` read.

**Committed fixture pattern** (lines 152-170): `test/fixtures/layers/forbidden/{src,packages}` copied by `fs.cpSync` into the temp dir, with a README. If the new rules need a fixture tree, add `apps/` beside it and extend the expected violation count (`'7 layering violation(s)'`, line 167). `packages/joints` in that fixture is the "no rules" case; a `draw-three` row must not make the fixture's count change.

### `scripts/gate-fast.mjs` (spec selection; Pitfall 9)

**Analog:** itself. Tracked; 170 lines.

**What it does** (lines 8-19): a changed file falls in one case: a spec file (that spec), docs (only specs that name its path in quotes), a `packages/<p>/**` file (the specs of `<p>` and its dependents; or every spec when `src/` imports `<p>`), and anything else = every spec. So a change in `editor/`, `viewer/`, `playground/`, `scripts/` or `test/support/` runs every untagged spec through the `'everything'` case (line 112), but no @slow spec unless the spec itself changed.

**The @slow selection to extend** (lines 128-138):
```js
const slow = new Set();
for (const f of changed) {
	if (source.has(f) && hasSlow(f)) slow.add(f);
	const m = /^(?:packages\/([^/]+)\/)?src\/(?:.*\/)?([A-Za-z0-9_]+)\.ts$/.exec(f);
	if (m === null) continue;
	const word = new RegExp('\\b' + m[2] + '\\b');
	const reaches = s => m[1] === undefined || s.startsWith(path.join('packages', m[1], 'test')) || source.get(s).includes(`@nurbs-ts/${m[1]}`);
	for (const s of specs) if (hasSlow(s) && reaches(s) && word.test(source.get(s))) slow.add(s);
}
```
It matches only `src/**/X.ts` and `packages/<p>/src/**/X.ts`. An edit to `editor/main.tsx` or `scripts/check-page/screens.mjs` pulls no @slow Chrome spec. D-10 wants the WebGL 2 half in the gate "whenever the change can reach drawing code": add a branch that reads a marker from the spec's own text (the file already reads spec text into `source`; the "read from the files, no table to maintain" principle is stated at line 21-22). Example shape: a spec carries a comment `// gate:fast draws: editor/ viewer/ playground/ scripts/check-page/ packages/draw-three/` and the script adds every @slow spec whose marker prefix matches a changed path. Keep `--list` output and the `wb-summary:` line (169) unchanged in format. This is a gate change: its own PR or task, reported to the owner (AGENTS.md "Do not change a gate ... as a side effect").

**Run mechanics to reuse** (lines 146-166): mocha is run through `scripts/mocha-watchdog.mjs` `runWatched` (stops a run that is silent for `IDLE_LIMIT_MS`), `--grep @slow` for the slow set, `--parallel`, config settings copied from `.mocharc.cjs` (`own`, line 150). A Chrome spec that hangs is stopped by the watchdog; a failing should.js assertion under `--parallel` hangs the gate (#272, #273): run a failing spec alone with `--no-parallel`.

### `scripts/check-page/png.mjs` (`compareRule`) and `test/testScreens.cjs`

**Analog:** `scripts/check-page/png.mjs` `diff` (lines 91-111) and the spec that proves it.

**API style:** pure functions on `{ width, height, rgba }`, `diff( a, b )` refuses different sizes with a message naming both:
```js
export function diff(a, b) {
	if (a.width !== b.width || a.height !== b.height) throw new Error(`the pictures differ in size: ${a.width} by ${a.height} and ${b.width} by ${b.height}`);
	const rgba = new Uint8Array(a.rgba.length);
	let count = 0;
	for (let i = 0; i < rgba.length; i += 4) { ... if (same) { for (let k = 0; k < 3; k++) rgba[i + k] = 191 + (b.rgba[i + k] >> 2); } else { count++; rgba[i] = 220; rgba[i + 1] = 0; rgba[i + 2] = 0; } rgba[i + 3] = 255; }
	return { count, image: { width: a.width, height: a.height, rgba } };
}
```
`compareRule( before, after, { levels : 4 } )` follows it: same size check, tab indentation, JSDoc on the export, named constants for the thresholds (`LEVELS = 4`, `EDGE_STEP`), returning `{ over, faint, edgeOnly, interior, image }` where `image` is the circled picture in the same faded-on-white style. `diff` counts any channel (including alpha) different; rule (a) is on the largest channel difference per pixel. File header cites the PNG spec; cite the source for the edge definition if it comes from the literature.

**Test pattern** (`test/testScreens.cjs` 1-40): load the ESM module from CJS through `import( url.pathToFileURL( path.join( root, 'scripts/check-page', f ) ).href )` (`mod`, line 12); build inputs by hand (the file builds PNG bytes from the spec, one per filter type, so the decoder is "checked against the format and not against its own encoder"). For `compareRule`, build tiny RGBA pictures by hand: a known 1-pixel edge, a 2-pixel-wide difference, a pixel at exactly 4 and one at 5 levels, a flat faint region, and state the rule in the test's own title text. Never retype the rule's constants from the code (AGENTS.md): write the numbers in the test as the owner's rule reads (4 levels of 255).

### `scripts/check-page/screens.mjs` (headless Chrome driver)

**Analog:** itself. Tracked; 1004 lines; read in ranges 40-176, 385-492. Exports: `GPU_FLAGS`, `WINDOW`, `DEFAULT_TIMEOUT`, `Cdp`, `launch`, `watcher`, `openApp`, `shoot`, `diagnose`, `timeRow`, `run`, ...

**GPU flags** (line 47): `export const GPU_FLAGS = [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ];` With these, `navigator.gpu` exists but `requestAdapter()` returns null (research probe), so three falls back to WebGL 2: that IS the "WebGPU off" headless configuration. The headless WebGPU half adds `--enable-unsafe-webgpu` (SwiftShader-Vulkan adapter) or uses `--headless=new` alone (Metal). `run()` already accepts `--flags` (line 841, 943: `opt.flags.split(/\s+/)`), so a WebGPU run needs no code change in `launch`.

**Launch** (lines 120-170):
```js
export async function launch(chrome, flags = GPU_FLAGS) {
	const profile = mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-screens-'));
	const args = [ `--user-data-dir=${profile}`, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', '--headless=new',
		'--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-component-update', '--disable-sync',
		'--disable-extensions', '--mute-audio', '--hide-scrollbars', `--window-size=${WINDOW.width},${WINDOW.height}`, '--force-device-scale-factor=1',
		...flags, 'about:blank' ];
	const child = spawn(chrome, args, { stdio: [ 'ignore', 'ignore', 'pipe' ] });
	...
	return { cdp, child, profile, close: () => close(cdp) };
```
Fresh profile per launch; port 0 and the port read from `DevToolsActivePort` (30 s bound); `close()` sends `Browser.close`, then SIGTERM, SIGKILL, destroys the stderr pipe (helpers hold it) and removes the profile; `process.on('exit', kill)`. A Chrome-driving spec calls `launch( chrome )` and `await b.close()` in `finally`. Chrome path: `process.env.CHROME || DEFAULT_CHROME` (line 841); `/Applications/Google Chrome.app` default. A missing Chrome must fail with the instruction, never skip (AGENTS.md; Pitfall 10).

**Open a page, wait for the app** (`openApp`, lines 389-428): attach with `Target.attachToTarget { flatten: true }`; collect `Runtime.exceptionThrown`, `console.error`/`warning` into `logs`; `Fetch.enable` for `http://*` and `https://*` and fail them `BlockedByClient` (network off, only `file://` pages); `Emulation.setDeviceMetricsOverride` 1024 by 768 scale 1; `setEmulatedMedia` light + reduced motion; `Page.addScriptToEvaluateOnNewDocument { source: watcher( shot.storage ) }`; `Page.navigate { url: shot.url }`; then `settled(...)`. A fixture page for the adapter can reuse this with its own `ready` flag on `window.__shots` (the app contract: `shot.ready`).

**Picture** (`shoot`, lines 449-482): clip to the 3D view element's rect (`APPS`, lines 62-65: `editor: { view: '.view3d', status: '.readout' }`, `viewer: { view: '#stage', status: '#status' }`; no `playground` entry yet: add one for D-02's playground pictures), `hideOverlaps`, then `Page.captureScreenshot { format: 'png', clip, captureBeyondViewport: false }` repeated until two shots two frames apart are byte-equal (`MAX_RESHOTS` = 20), and returns `{ png, width, height, ms, reshots, blocked, chrome, notes, markup, window, hidden }`. It also returns the 3D view's `innerHTML` as `markup` "to tell, when two pictures differ, whether the page differed or only its drawing". Add the renderer label's text to `notes`/`markup` so a silent WebGL 2 fallback is visible (Q-1).

**The watcher times WebGL draws** (line 178; docs "The time of an edit in the browser"). It wraps WebGL 1 and 2 draw calls and `finish()`; the WebGPU backend makes none (Pitfall 6). The WebGL 2 backend of `WebGPURenderer` should be among the wrapped calls (assumption A5: check first). Existing timing: `--time N` (`times`, line 629; `timeRow`, line 564; `quickest`, 670), Thue-Morse order, self-test on the quickest sample; speed method for Node edits in `scripts/check-page/speed.mjs` (`thueMorse`, `balanced`, `SELF_TEST_TOL` 3 percent). First picture and frame time while turning do not exist: add beside `timeOne` (757) with `Input.dispatchMouseEvent` drags, recording `requestAnimationFrame` intervals; the research describes it (Speed section).

**`scripts/check-page/gpu-probe.mjs` (new):** analog is `openApp`/`launch`: launch with a flag set, attach, evaluate `navigator.gpu.requestAdapter()` and a small readback, print the adapter fields and a pixel hash, close. The probe table at the research lines 87-97 is its expected output and should be kept as the committed record.

### How the apps are bundled and type-checked

**Analogs:** `editor/build.mjs` (19 lines), `viewer/build.mjs` (14), `playground/build.mjs` (14). Each bundles with esbuild into ONE self-contained HTML file.

`editor/build.mjs` 4-18:
```js
import { build } from "esbuild";
const common = { bundle: true, minify: true, write: false, target: "es2020", logLevel: "error" };
const worker = await build({ ...common, entryPoints: [here + "worker.ts"], format: "iife" });
const main = await build({ ...common, entryPoints: [here + "main.tsx"], format: "iife", jsx: "automatic", loader: { ".css": "text" },
  define: { WORKER_SOURCE: JSON.stringify(worker.outputFiles[0].text), "process.env.NODE_ENV": '"production"', START_DOC: JSON.stringify(...) } });
const js = main.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
const html = readFileSync(here + "index.html", "utf8").replace("<!--BUNDLE-->", () => "<script>" + js + "</script>");
const out = process.env.EDITOR_OUT ?? here + "dist/index.html";   // viewer, playground: here + "dist/index.html"
```
The worker is bundled first and inlined as the string `WORKER_SOURCE` (so the engine runs in a Worker with no second file); the main bundle is minified IIFE, then pasted into `index.html` at `<!--BUNDLE-->` with `</script` escaped. No `external`, no `alias`, no `plugins` today.

**What the adapter changes here (moved to #389 with the WebGPU build; in phase 3 the build files keep bundling plain `three`).** Imports of `three/webgpu` and the addons that import bare `"three"` must resolve to ONE copy of three.js. The research (Code Examples, lines 336-341; verified by running) uses an esbuild plugin on the apps' main build:
```js
const toWebgpu = { name : "three-is-webgpu", setup( b ) { b.onResolve( { filter : /^three$/ }, () => ( { path : require.resolve( "three/build/three.webgpu.js" ) } ) ); } };
```
In `.mjs` build files use `createRequire( import.meta.url ).resolve( "three/build/three.webgpu.js" )` (the build files are ESM; `require` does not exist there). Add `plugins : [ toWebgpu ]` to the `main` build only (the worker never draws). Because esbuild resolves `@nurbs-ts/draw-three` through its `exports` to `dist/index.js`, `tsc -b packages/draw-three` must run before an app build: `npm run build` (package.json line 12) is that step, and `npm run apps` (line 25) already starts with `npm run build`. Bundle grows about 360 KB minified (research, measured on the experiment's page); the build scripts print the size (`editor/build.mjs` 19), keep the line for the PR's speed rows.

**Type-checking.** `npm run typecheck` (package.json line 13) checks `src` and the packages only: `tsc --noEmit -p . && tsc -b packages/constraints packages/sketch`. The apps have `editor/tsconfig.json` (`noEmit`, `moduleResolution: Bundler`, `jsx: react-jsx`, `include: ["*.ts","*.tsx","../src/types/*.d.ts"]`; editor top level only, no sub-folders in `include`). Previous phases' plans run it explicitly: `npx tsc -p editor/tsconfig.json && npm run lint && npm run editor` (e.g. `.planning/phases/04-wire-types/04-06-PLAN.md` line 199: `npm run typecheck && npx tsc -p editor/tsconfig.json && npm run lint && npm run editor`). `viewer/` and `playground/` have no tsconfig of their own (`ls` shows `build.mjs index.html main.ts worker.ts [examples.ts]`); they are linted (`eslint.config.js` line 17) and bundled by esbuild (which does not type-check). The plans' acceptance commands for an app-moving PR: `npm run typecheck`, `npx tsc -p editor/tsconfig.json`, `npm run lint`, `npm run editor viewer playground` (each `node <app>/build.mjs`). `editor/tsconfig.json` has no `paths`; the adapter resolves through `node_modules/@nurbs-ts/draw-three` after `tsc -b`.

### How three.js is imported today (what the adapter replaces)

| File | Imports (verified) | Note |
|---|---|---|
| `scripts/check-page/scene-viewer.mjs` lines 10-12 | `three` (Box3, Color, DirectionalLight, ..., WebGLRenderer), `three/addons/loaders/GLTFLoader.js`, `three/addons/controls/OrbitControls.js` | stays; named exception in the layer check; `test/testScenePage.cjs` 61-64 asserts its bundle holds only three.js and itself |
| `editor/*.ts(x)`, `viewer/main.ts`, `playground/main.ts` | per the research's inventory table (lines 252-270) | move inside the adapter |
| `test/testEditorPreviews.cjs` lines 14-20 | `esbuild.buildSync({ stdin : { contents : 'export * from "./previews.ts"; export * as THREE from "three";', resolveDir : path.join(root, 'editor'), loader : 'ts' }, bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' })` then `new Function( 'module', 'exports', 'require', out.outputFiles[0].text )( m, m.exports, require )` | the pattern for loading a browser module in a Node spec; the three-importing specs (`testSceneShelf.cjs`, `testEditorPreviews.cjs`, `testEditorScene.cjs`) test the OLD modules and are replaced by the switching PR |

### `scripts/check-page/scene-viewer.mjs` and the frozen legacy reference

**Analog for `packages/draw-three/test/legacy-reference.mjs` (first planned at `test/fixtures/draw/`):** `scripts/check-page/scene-viewer.mjs`: a stand-alone page that imports three directly and loads no nurbs-ts code, bundled with its own esbuild step in `scripts/check-page/build.mjs` (which refuses any non-three import), and whose independence a spec asserts (`test/testScenePage.cjs` 61-64). Copy that arrangement: a ~100-line reference drawing the plain studio look with `WebGLRenderer` + `MeshStandardMaterial` using the editor's exact settings (the editor's setup is `editor/main.tsx` 571-575; research Inventory row 1), bundled by the spec itself, named in the layer check with its reason.

### Spec that drives a real Chrome (no analog)

Nothing in `test/` launches Chrome today (`test/testScreens.cjs` and `testScenePage.cjs` use stand-ins; Pitfall 10). Build from the parts above and these rules:
- import `launch` (and `openApp`/`shoot`) from `scripts/check-page/screens.mjs` through a dynamic `import()` as `testScreens.cjs` line 12 does (`mod( 'screens.mjs' )`);
- Chrome path `process.env.CHROME`, else the default; a missing Chrome fails with the instruction (never skip);
- timeout `this.timeout( budget( ms ) )` from `test/support/budget.cjs`; title ends ` @slow` when 3 s or more; close the browser in `finally`/`afterEach`;
- bundle the fixture page with esbuild in the spec (as `testEditorPreviews.cjs`), write to `os.tmpdir()`, open by `file://` URL;
- no time assertions in specs (CPU contention from parallel workers), only pixels, names and counts;
- tests read the real output (the rendered image, the picked name), never constants retyped from code (AGENTS.md);
- a Node-side triangle oracle for picking: compute the nearest triangle under a pixel from the same arrays and camera matrices, compare face names at every tested pixel (Pattern 2 of the research). *(Moved to #389 with the GPU id pass; phase 3 compares the adapter's Raycaster pick with the frozen copy of today's pick at the same pixels, D-32.)*

## Shared Patterns

### Gate commands and acceptance (every PR)
**Source:** `package.json` lines 12-22, `test/README.md`, AGENTS.md "Definition of done".
- `npm run gate:fast` = `npm run layers && npm run lint && npm run ratchets && npm run audit:tools && npm run build && node scripts/gate-fast.mjs`.
- Everyday spec run: `npm run build && npx mocha --no-config --timeout 60000 <spec> -g "<name>"`.
- Failing spec under `--parallel` can hang the gate: rerun alone with `--no-parallel` (#272, #273).
- Ratchets move one way: do not add `eslint-disable`, `@ts-ignore`, `as any`, `.only`, `.skip`; do not lower coverage or raise the lint cap.

### Code style by tree
**`src/` and `packages/*/src`** (`check-layers.mjs`, `packages/sketch/src/index.ts`): 4 spaces, spaces inside parentheses, `==`, relative `.js` suffix imports, TSDoc on public API, no `Math.random`, `T | null` not bare null, tolerances named (in `Tolerances.ts` for packages).
**`scripts/check-page/*.mjs`** (`png.mjs`, `screens.mjs`): tabs, single quotes, `===`, JSDoc, a header comment stating the decision and the reference; ES modules, no packages (Node's built-in `WebSocket`, `zlib`).
**`test/*.cjs`**: `var`, tabs, `require('should')`, `describe`/`it`, ESM scripts reached through `import()`.
**`editor/`, `viewer/`, `playground/` and their `build.mjs`**: 2-space indent, double quotes (`editor/build.mjs`).

### Determinism of pictures
**Source:** `scripts/check-page/screens.mjs` (shoot loop 463-482) and the research table (lines 109-112): the same Chrome and flags give 0 differing pixels run to run. Compare builds in the SAME run (`screens.mjs --before <root>`), not against stored PNGs (a Chrome update would break stored ones).

### Error and refusal style in the check tools
**Source:** `screens.mjs` `settled`/`shoot`: throw `new Error( \`refused: ${app} "${shot.title}" ...\` )` with the sample named; `png.mjs` `decode` throws with a message naming what the file is. Copy for `compareRule` and the probe.

## No Analog Found

| File | Role | Data Flow | Reason |
|---|---|---|---|
| The adapter's own drawing code (`Parts.ts`, `Looks.ts` in TSL, `Pick.ts`, `Features.ts`; since the narrowing: today's editor, viewer and playground drawing moved as it is, so the apps' own files are the analogs and TSL, `BatchedMesh` and `Features.ts` are #389's and #390's) | service | event-driven / request-response | No `three.webgpu.js`, TSL, `BatchedMesh` or id-pass code exists; the closest are the old WebGL files (`editor/looks.ts` `onBeforeCompile` GLSL, `viewer/main.ts` 129-200 zebra and isophote `ShaderMaterial`, `editor/previews.ts` `Line2`), which are the things to port, not patterns to copy. Use RESEARCH.md Patterns 1-4 |
| Mocha spec driving real Chrome | test | request-response | No precedent (Pitfall 10); compose from `launch`, `openApp`, `budget.cjs`, `testEditorPreviews.cjs` esbuild-in-spec |
| Frame time while turning, time to first picture | utility | event-driven | `--time` times an edit's redraw only (`timeOne`, line 757); extend, per the research's Speed section |
| Registration call `drawing.use( addOn )`, add-ons as plain data (D-26; moved to #390, D-29) | service | event-driven | No plug-in registry exists in the repo; Pattern 3 of the research as changed by D-26: plain-data types (`AddOnMaterial`, `AddOnOverlay`, `AddOnTool`, `AddOnHit`, `EffectId`) translated to three.js inside the adapter; three.js only through the labelled `ThreeException`, off by default |

## Metadata

**Analog search scope:** `packages/`, `scripts/`, `scripts/check-page/`, `editor/`, `viewer/`, `playground/`, `test/`, `test/support/`, `test/fixtures/layers/`, root config (`package.json`, `.mocharc.cjs`, `eslint.config.js`, `knip.jsonc`, `tsconfig.nurbs.json`).
**Files read:** 03-CONTEXT.md, 03-RESEARCH.md, 02-PATTERNS.md (head), `packages/sketch/{package.json,tsconfig.json,src/index.ts,test/testSketchPackage.cjs}`, `packages/constraints/package.json`, `scripts/check-layers.mjs`, `scripts/gate-fast.mjs`, `scripts/check-page/png.mjs`, `scripts/check-page/screens.mjs` (ranges), `editor|viewer|playground/build.mjs`, `editor/tsconfig.json`, `test/testLayers.cjs`, `test/testScreens.cjs` (head), `test/testEditorPreviews.cjs` (14-40), `test/support/budget.cjs`, `.mocharc.cjs`, `knip.jsonc`.
**Pattern extraction date:** 2026-12-13
