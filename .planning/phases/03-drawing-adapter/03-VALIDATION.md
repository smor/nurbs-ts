---
phase: "3"
slug: "drawing-adapter"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-13"
---

# Phase 3 — Validation Strategy

> Per-phase validation contract for feedback sampling during execution. Source: 03-RESEARCH.md, "Validation Architecture".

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
| DRW-01 | three.js imported only by the adapter and the named tools; an import elsewhere is refused | layer spec on a temp tree + real tree | `npm run layers && npx mocha --no-config test/testLayers.cjs` | extend: W0 |
| DRW-02 | put a scene, update parts, sections, camera, pick, render to image, each checked numerically on the image or pick | Chrome spec | the adapter's spec (`-g "adapter"`) | ❌ W0 |
| DRW-03 | WebGPURenderer, TSL looks/zebra/curvature/face ids compile with no console error | Chrome spec | `-g "looks"` | ❌ W0 |
| DRW-04 | batching, eye-relative drawing equals the origin drawing within rule (a), every tested face picks to the oracle's name | Chrome spec + Node oracle | `-g "pick"`, `-g "eye"` | ❌ W0 |
| DRW-05 | an add-on of plain data (D-26), from a file with no three.js import, appears in the image with the adapter unchanged; `ThreeException` is named as the exception and refused by default | Chrome spec + source check | `npx mocha --no-config packages/draw-three/test/testDrawAddOns.cjs` and `npm run layers` | ❌ W0 |
| DRW-06 | every editor sample, viewer example and playground sample old vs new under rule (a) | `screens.mjs --before` with `compareRule`, and the gate spec on frozen fixtures | check page command + gate spec | ❌ W0 |
| DRW-07 | the same pages with `?gpu=webgl2` and with no WebGPU adapter pass the same comparison | as DRW-06 | as DRW-06 | ❌ W0 |
| DRW-08 | #169 answered, check chosen | doc + probe output | `node scripts/check-page/gpu-probe.mjs` | ❌ W0 |
| DRW-09 | each half states where it runs; the WebGPU half's command | doc + spec naming flags | `npm run gate:fast`; the WebGPU command | ❌ W0 |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `scripts/check-page/png.mjs` `compareRule` and its tests in `test/testScreens.cjs`
- [ ] `scripts/check-page/gpu-probe.mjs` and the #169 answer document
- [ ] a Chrome-driving mocha helper in `test/support/` that fails plainly when Chrome is missing (never skips)
- [ ] `scripts/check-layers.mjs` reads the apps, scripts and tests with named exceptions, and its tests
- [ ] `scripts/gate-fast.mjs`: drawing paths pull the drawing specs
- [ ] `screens.mjs`: time to the first picture and frame time while turning, with a self-test

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Two tabs, WebGPU and `?gpu=webgl2`, the vase and the bracket look the same; label names the renderer | DRW-07, D-04 | the owner's own GPU and browser (Metal, Safari) | one command opens the editor; open both tabs; turn both parts |
| WebGPU half on the Mac's GPU | DRW-09 | GPU-dependent pixels (SwiftShader and Metal differ by 34-40 levels) | the separate WebGPU command, outside the pre-push hook |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 120s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
