---
phase: 04-wire-types
plan: 02
subsystem: editor
tags: [wires, editor, curve, baseline, css]
requires: [04-01]
provides:
  - test/testWireFixtures.cjs (the 32-key baseline checked by the suite)
  - editor/wires.ts (portWire, verdict, edgeClass, ref, edgesOf, connect)
  - the typed curve port row, the curve colour and the "Curves" palette category
affects: [04-03, 04-04, 04-05]
tech-stack:
  added: []
  patterns: ["the editor asks Graph.accepts and holds no rule of its own", "editor logic that must be tested in Node lives in editor/wires.ts, bundled by esbuild in the spec"]
key-files:
  created:
    - test/testWireFixtures.cjs
    - editor/wires.ts
    - test/testEditorWires.cjs
  modified:
    - editor/main.tsx
    - editor/index.html
key-decisions:
  - "Followed D-06, D-07, D-14 and PD-1 of Plan 01 as the plan says; no decision of the owner was needed"
requirements-completed: [WIRE-02, WIRE-05, WIRE-06]
duration: about 50 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 9000
  tasks: 3
  commits: 3
plan_head_before: 52f15d6
plan_head_after: 6682bb4
---

# Phase 4 Plan 02: Curves in the editor Summary

The editor now refuses a wrong wire by asking the compiler's own table, draws a curve port and a curve wire in the curve colour with its type in words, and writes a curve wired into a pipe's `path` as one undo step that removes `x`, `y` and `z`; the 32-key fixture baseline of Plan 01 is a spec in the suite.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `98a2ac3` Check every fixture against its recorded baseline (#175). Only `test/testWireFixtures.cjs`. The recorder takes about 25 s (the test reports 24.9 s), so the budget of 240 s (ten times) is kept as the plan wrote it.
- `8ea5179` The editor refuses a wrong wire from the compiler's own table (#175). `editor/wires.ts` (`portWire`, `verdict`, `edgeClass`), `isValidConnection` returns `verdict( out, inp ).verdict != "refused"`, `test/testEditorWires.cjs` (8 tests at this point).
- `6682bb4` The editor draws curve ports and wires in their own colour, with their type in words (#175). The last commit of the plan; carries `Tested-Affected: pass, npm run check (900 passing, 0 pending) vs origin/main 8dda6a0...` and `Tested-Tree: eb641bd813b6d3aa2b2301de8267098d2768944f`, equal to `git rev-parse HEAD^{tree}` (the plan's verification line prints that tree id; `git branch -r --contains HEAD` was empty before the amend).

## What was built

- Task 1: one spec, `fixtures keep what they build (#175)`, recomputes `record( lib )` of `test/support/wireBaseline.cjs` and compares the key set and every key with `should.eql` against `test/fixtures/wire-baseline.json`. The JSON was committed once (`git rev-list --count HEAD -- test/fixtures/wire-baseline.json` prints 1).
- Task 2: `verdict( have, port )` is `Graph.accepts( port, have )`; the old `inp.kind == out` comparison is gone from `isValidConnection` (`grep -c` = 0). Specs: curve into `freeform/pipe.path` exact; curve into `boolean/union.a` and solid into `freeform/pipe.path` refused; number into `primitive/box.width` exact; `portWire` and `edgeClass`; and, for every curve, solid and number port of the registry and each source type curve, solid and number (three tests), the verdict is `refused` exactly when `Graph.compile` throws a `GraphError` at the node whose message names the port (and an exact verdict never gives a "takes a ..." refusal).
- Task 3:
  - `editor/index.html`: `--w-curve` `#0a9275` in `:root` and `#00d6a3` in both dark blocks; `.react-flow__handle.h-curve{background:var(--w-curve)}`; `.react-flow__edge.e-curve path{stroke:var(--w-curve);stroke-width:2}`; `.ty`. The number and solid rules and tokens are byte for byte; no `stroke-dasharray` anywhere.
  - `editor/main.tsx`: a `WireInput` row (handle `h-curve` with `title` and `aria-label` `path: curve`, label, `.ty` tag, `← {node}` / `nothing` / `connect a curve`); the rows of a wired port's `replaces` are not drawn; the curve output handle has `title` and `aria-label` too; `CATEGORIES` has `["curve", "Curves"]` right after `["math", "Math"]`; `toEdges` is `edgesOf( G(), T )`; `onConnect` is `connect( G(), c, T )` inside the one `changed()`; `ref` now comes from `editor/wires.ts` (the same regexp, moved).
  - `editor/wires.ts`: `ref`, `edgesOf`, `connect`. `connect` writes `@node` for the first output and `@node.output` otherwise, and deletes only the target port's `replaces`.
  - Specs (22 in `test/testEditorWires.cjs` in all): `connect` node by node (pipe path, the second rail's `path2` takes only `x2, y2, z2`, equals the shared fixture's inputs and its compiled model, deleting the wire gives the defaults, `@groove.start_x` for a non-first output, a number port that replaces nothing deletes nothing); `edgesOf` on `curve-shared.graph.json` gives two `e-curve` edges from the one handle `curve` of `rail`, and keeps `e-number` and `e-solid`; the CSS read from `editor/index.html` (the three theme blocks, the curve rules, no dash, the number and solid rules, `.ty`, the palette order).
- Guards mutation-checked: adding `stroke-dasharray` to `.e-curve` fails 2 specs, the number wire at 3px fails 3, `verdict` always exact fails 8, no replaced-port deletion fails 14 (each restored afterwards).

## Gate results

- `npm run check` on the committed tree (`git status --porcelain` empty): typecheck, layers, lint (50 warnings, cap 50), ratchets ("no gate loosened relative to origin/main"), build, mocha: 900 passing, 0 failing, 0 pending (877 of Plan 01 + 1 baseline + 22 editor wires), about 1 min 42 s wall.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2348 KB).
- The editor's own four spec files (Controls, History, Meshes, Storage): 23 passing, 0 failing, unedited. With `testEditorWires.cjs`: 45 passing.
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json` exits 0.
- `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing (no existing test edited); `package.json`, `package-lock.json`, hooks, CI, tsconfig, eslint config, mocharc and `check-layers.mjs` untouched.
- Human check (open `curve-shared.graph.json` in the editor and look at the teal wires, the path rows and the refused drag onto a Union): not done, left to the owner. The rules behind it are covered by the specs; the rendered canvas was not looked at.

## Deviations from Plan

**1. [Rule 3 - Blocking] Minimal curve row in Task 2's commit.** Since Plan 01 added the `curve` port kind, `npx tsc -p editor/tsconfig.json` failed (the node view's text row did not accept it), and Task 2's verify needs that command to pass. Commit `8ea5179` therefore draws a plain row with a handle for a curve port; `6682bb4` replaces it with the full `WireInput` row. No behaviour change beyond the plan.

**2. [Plan scope] `ref` and `edgesOf` moved into `editor/wires.ts`.** The plan asks for `connect` there so it is tested in Node, and its behaviour line about the edges of `curve-shared.graph.json` needs `toEdges` to run in Node too. `edgesOf` and the `ref` regexp it uses were moved (not changed); `main.tsx` imports them. This touches the top of `main.tsx` (the `REF` and `ref` lines), a small area for Phase 1's rebase.

**3. [Test shape] The compile comparison names the port by message.** The plan says a `GraphError` "naming that port". For a count port (`samples`) the compiler's error carries the previous port in `e.port` (the check does not move the `where` marker), so the spec matches the node in `e.node` and the quoted `"dst.port"` in the message. For `refused` it requires a `GraphError` there (any message, since a count must be written inline, which refuses any wire); for `exact` it requires no "takes a ..." refusal. Noted for Plan 03 or later if the marker is to be fixed: `Graph.count` should set `here(...)`.

## Known Stubs

None.

## Threat Flags

None. T-04-14: `connect` deletes only the ports in the target port's `replaces` (tested node by node, one `changed()`, so one undo step). T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds.

## Deferred Issues

- The type `title` and `aria-label` of number and solid handles (UI spec "Ports") are not added: the plan restricts this plan to curve ports so those rows stay as before; a later plan that does the other rows can add them.
- The curve output row has no `.ty` tag (it would read "curve curve"); only its handle's `title` and `aria-label` say the type.
- The wire-drag colouring, accept/refuse rings and the converted chip are Plan 05's.
- Human check on the rendered canvas is the owner's.

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: test/testWireFixtures.cjs, editor/wires.ts, test/testEditorWires.cjs, editor/main.tsx, editor/index.html.
- Commits `98a2ac3`, `8ea5179` and `6682bb4` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed.
