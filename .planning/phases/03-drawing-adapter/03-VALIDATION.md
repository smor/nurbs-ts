---
phase: "3"
slug: "drawing-adapter"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-13"
updated: "2026-12-14"
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: 03-RESEARCH.md, "Validation Architecture", narrowed on 2026-12-14 (03-CONTEXT.md D-27 to D-35: today's WebGLRenderer, a plain-data interface, 0 differing pixels as the target).

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | mocha ^10.6 with should ^13 (`test/*.cjs`, `packages/*/test/*.cjs`); headless Google Chrome over the DevTools protocol (`scripts/check-page/screens.mjs`'s `launch`), no browser test package |
| **Config file** | `.mocharc.cjs` |
| **Quick run command** | `npm run build && npx mocha --no-config --timeout 120000 <spec> -g "<name>"` |
| **Full suite command** | `npm run gate:fast` before a push; `npm run gate:full` nightly |
| **Estimated runtime** | quick: under 60 s per spec; gate:fast: under 2 minutes |

---

## Sampling Rate

- **After every task commit:** the one spec being built, filtered with `-g`
- **After every plan (PR):** `npm run gate:fast`, plus the check page's comparison (`screens.mjs --before`) and speed rows when drawing is touched
- **Before `/gsd-verify-work`:** full suite green; `gate:full` green on main the following night
- **Max feedback latency:** 120 seconds

---

## Per-Requirement Verification Map

| Requirement | Behaviour | Test Type | Automated Command | File Exists |
|-------------|-----------|-----------|-------------------|-------------|
| DRW-01 | three.js imported only by `packages/draw-three`, the scene viewer and the named test oracle (D-35); an import elsewhere, in an app, a tool or any test folder, is refused; the list of apps not yet moved only shrinks | layer spec on a temp tree + real tree; ratchet spec | `npm run layers && npx mocha --no-config test/testLayers.cjs`; `npx mocha --no-config test/testGates.cjs -g "three"` | extend: W0 (03-02) |
| DRW-02 | put a scene, update parts, camera, pick, render to an image (03-03), sections (03-04), each checked numerically on the picture or the pick; the public interface names no three.js type (D-30) | Chrome spec + Node declaration check | `npx mocha --no-config packages/draw-three/test/testDrawThree.cjs packages/draw-three/test/testDrawEditor.cjs` (03-03); `packages/draw-three/test/testDrawViewer.cjs`, `testDrawPlayground.cjs`, `testDrawSections.cjs` (03-04); `npx mocha --no-config packages/draw-three/test/testDrawNode.cjs -g "plain data"` | ❌ W0 (03-03, 03-04) |
| DRW-03 | *moved to #389 (D-28)* | | | |
| DRW-04 | *moved to #389 (D-32); picking keeps today's Raycaster: the adapter's pick equals the frozen copy of today's pick at every tested pixel* | Chrome spec | `npx mocha --no-config packages/draw-three/test/testDrawEditor.cjs` (the pick grids), `packages/draw-three/test/testDrawViewer.cjs` (03-04); the check page's `--picks 16` | ❌ W0 (03-03, 03-04) |
| DRW-05 | *moved to #390 (D-29)* | | | |
| DRW-06 | every editor sample and fixture, viewer example (with its shadings and fields) and playground sample, old against new: rule (a) passes, the target is 0 differing pixels, any differing pixel explained (D-31); in the gate, each app's real build against the frozen legacy reference | `screens.mjs --before` with `compareRule` and `build.mjs --require-explained`; the gate spec | check page command; `npx mocha --no-config test/testAppsDraw.cjs` | ❌ W0 (03-01 rule, 03-03, 03-04) |
| DRW-07 | *moved to #389 (D-28)* | | | |
| DRW-08 | #169 answered from what ran (the same pixels twice, time per picture), headless Chrome with SwiftShader on WebGL 2 chosen | doc + run evidence | `npx mocha --no-config --timeout 120000 test/testScreens.cjs -g "playground"`; the same-twice run's screens.json (all three apps, every pair at 0 differing pixels, 03-01 Task 2's check); docs/research/headless-render.md answering the five questions | ❌ W0 (03-01) |
| DRW-09 | the WebGL 2 half runs headless in `npm run check` and in gate:fast when drawing changes; the docs say so; the WebGPU half is #389's | gate selection spec + docs | `npx mocha --no-config test/testGates.cjs -g "draws"`; `npm run gate:fast` | ❌ W0 (03-02) |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `scripts/check-page/png.mjs` `compareRule` and its tests in `test/testScreens.cjs`; `build.mjs --require-explained` (D-31)
- [ ] the #169 answer document, from the same-pixels-twice run on SwiftShader WebGL 2 (no WebGPU probe: #389)
- [ ] a Chrome-driving mocha helper in `test/support/` that fails plainly when Chrome is missing (never skips)
- [ ] `scripts/check-layers.mjs` reads the apps, scripts, `test/` and every package's `test/` folder with named exceptions, and its tests
- [ ] `scripts/gate-fast.mjs`: drawing paths pull the drawing specs
- [ ] `screens.mjs`: time to the first picture and frame time while turning, with a self-test

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Open the editor, the viewer and the playground and see nothing changed; click a face of the wall bracket and see the same name | DRW-06, D-02, D-06 | the owner checks behaviour (AGENTS.md); the gate and the page carry the numbers | one command per app, given on each PR's check page |

(The two-tab WebGPU check and the WebGPU half on the Mac's GPU moved to #389 with D-04 and DRW-09's WebGPU half, D-28.)

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
