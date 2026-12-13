---
phase: 04-wire-types
plan: 05
subsystem: editor
tags: [wires, editor, css, families, transforms, drag, refusal, d-18]
requires: [04-01, 04-02, 04-03, 04-04]
provides:
  - editor/wires.ts - FAMILIES, tag, handleTitle, connectText, wiredText, wiredTextOf, nodeName, rowsOf, wantOf, route, inputLook, outputLook, lookFor, edgesOf (with data for Plan 06), classify, judge, dragType, dragClass, refusalText, conversionCard (and Plan 02's portWire, verdict, edgeClass, ref, connect)
  - CSS - tokens --w-placement and --w-text (with --w-curve) in the three theme blocks; 14 handle rules, 15 edge rules; .drag-exact, .drag-converted, .drag-refused; .wire-card
  - every port drawn in its family colour with its type in words; a transform's two ports drawn as one input row and one output row that show what is wired (D-12, D-18); the refusal card and the 8-second note
affects: [04-06, 04-07]
tech-stack:
  added: []
  patterns: ["every rule and sentence lives in editor/wires.ts (no React), bundled by esbuild in the spec, main.tsx only wires it into React Flow", "the editor judges a wire from the library's own table (Graph.accepts, Wires.accepts, Wires.CONVERSIONS, the registry) and holds no rule or sentence of its own", "a merged port is a view: the document keeps the wire in of or geometry, and edgesOf, route and the node view translate"]
key-files:
  created: []
  modified:
    - editor/index.html
    - editor/wires.ts
    - editor/main.tsx
    - test/testEditorWires.cjs
key-decisions:
  - "Followed D-04, D-06, D-07, D-12, D-14 and D-18 as the plan records them; no new decision of the owner was needed"
  - "A transform's output row is labelled \"solid\" when of is wired (as at origin/main) and \"geometry\" otherwise, with the dot and tag of what it gives; Show and Make output stay on it only while it gives a solid or nothing is wired"
  - "A document whose of is wired in the compiler's sense but is not a reference the editor can read keeps the released row exactly as origin/main drew it (see Deviations 1)"
requirements-completed: [WIRE-02]
duration: about 1 h 50 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 20400
  tasks: 2
  commits: 2
plan_head_before: a749db1385a2d3979057ed04d2a84ff59e0aee7c
plan_head_after: 0d0e3341759d0f8e9242f5f8dcccf236509eba2a
---

# Phase 4 Plan 05: Wire types in the editor Summary

Every port and wire is drawn in its family colour with its type in words (13 types and geometry: 14 handle rules and 15 edge rules, number and solid byte for byte as before, no wire dashed), each transform shows one input row and one output row that show what is wired (a solid in `of` draws the released row exactly, a curve, a surface or a mesh in `geometry` the type's own dot and tag, the generic port only while nothing is wired), a drop is routed into `of` or `geometry` in one undo step, and a wire dragged over a port it cannot reach is refused with the spec's sentences, in a card and in an 8-second note.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `c5264fd` The editor shows every wire type in its family colour, and a transform's two ports as one (#175). Task 1.
- `0d0e334` Dragging a wire shows what fits, what converts, and why the rest is refused (#175). Task 2, the plan's last commit. Carries `Tested-Affected: pass, npm run check (1064 passing, 0 pending) vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b` and `Tested-Tree: 2fca5e211fec2219b0102a3feb48e44c73eba244`, equal to `git rev-parse HEAD^{tree}`; `git branch -r --contains HEAD` was empty before the amend. The plan's verification line prints that tree id.

## What was built

Task 1:
- `editor/index.html`: `--w-placement` (`#3d24a8` light, `#6a58d6` dark) and `--w-text` (`#a81f6e`, `#e83381`) next to `--w-curve` in all three theme blocks; one handle rule per type (11 new, background only) and one edge rule per type (11 new: `.e-integer` ... `.e-colour`, `.e-geometry` in `--ink`, `.e-failed` in `--bad`; 3px for surface, solid, mesh and failed, 2px for the rest); `.row .wired` cuts a long text with an ellipsis (nothing changes until a node is narrower than its text). `.e-number`, `.e-solid`, `.h-number`, `.h-solid` and `.react-flow__edge.selected path` are untouched.
- `editor/wires.ts`: the words (`tag`, `handleTitle`, `connectText`, `wiredText`, `wiredTextOf`, `nodeName`), `FAMILIES` (token and width per type), `rowsOf` and `wantOf` (the merged rows), `inputLook` and `outputLook` (D-18), `route` (a drop on the one input goes to `of` for a solid and to `geometry` for the rest, deleting the other; a drag from the one output is written `@id` or `@id.geometry` by what it gives now), `edgesOf` (merged handles, class from the resolved type, `data : { src, dst, kind?, verdict, port }` for Plan 06), `classify`, `judge`.
- `editor/main.tsx`: the node view draws `rowsOf`; every handle has `title` and `aria-label` (number and solid included); the tag follows every label but number and solid; `GeometryInput` is the transform's input; `NumberInput`, `SolidInput` and `WireInput` take their wired text from `wiredTextOf` (`(as vector)` through a conversion); `isValidConnection` asks `judge`; `onConnect` calls `route`; `onEdgesDelete` deletes the port the document holds (`data.port`), so removing the wire drawn on `of` removes a wire held by `geometry`.

Task 2:
- `editor/wires.ts`: `refusalText` (the spec's five templates), `conversionCard`, `dragType`, `dragClass`, and `judge` now carries the sentence.
- `editor/main.tsx`: `onConnectStart` and `onConnectEnd` (the dragged end in a ref too, because React Flow keeps the handlers of the moment the drag began), a class on every handle while dragging, `DragCard` (one card, role tooltip, near the pointer, from `useConnection`), `connectionLineStyle` in the source family's colour and width, `tell( text, ms = 4000 )` with a timer so a new note replaces the last (a refusal holds 8 s).
- `editor/index.html`: `.drag-exact` (2px accent outline, offset 2px), `.drag-converted` (1px), `.drag-refused` (opacity .35, not-allowed), `.wire-card` and `.toolbar .note` wrapping.

## Measured results

- Contrast, computed by the test with the WCAG 2.x formula (ratio on `--bg` / on `--panel`), each within 0.01 of the spec's table and at least 3:1:
  - light: placement 9.12 / 10.42, curve 3.42 / 3.90, text 5.96 / 6.80
  - dark (the two dark blocks give the same values): placement 3.44 / 3.11, curve 9.64 / 8.70, text 4.52 / 4.08
- `test/testEditorWires.cjs`: 22 passing before, 78 after Task 1 (56 more), 93 after Task 2 (15 more); with the editor's own four spec files 116 passing, 0 failing (the four files alone: 23 passing, unedited). `-g "refusal"`: 7 passing. `-g "transform input row shows what is wired"` and `-g "existing transforms keep their input row"`: 1 passing each.
- The editor/compiler invariant: for each of the 13 source types and every port of the registry that takes a wire (more than 100 ports), `verdict` is `refused` exactly when `Graph.compile` throws a `GraphError` at that port in a two-node document (the destination's other required wire ports wired to exact sources), and `classify` equals `verdict`; for each of the four transforms and each source type, the one input is refused exactly when `of` and `geometry` both refuse (26 tests).
- D-18 test "existing transforms keep their input row": 52 transform nodes checked in the 19 baseline documents, 50 in `nodes` and 2 in the component `Screw_holes` of wall-bracket; each has `inputLook` = `{ h-solid, "solid", null }` and `outputLook` = `{ h-solid, "solid", null }`, and the text `← {label or id}` (see Deviations 1 for the one row whose text is "connect a solid"). Mutation, run once and restored: `inputLook` made to give the generic look whatever is wired: the test failed with 52 rows named (104 lines in the diff: actual and expected).
- Guard mutations, each restored: `.e-number` width 3: 3 specs fail; `.e-solid` colour changed: 3 fail; `stroke-dasharray` on `.e-curve`: 3 fail; `verdict` always exact: 18 fail; the merged input taking no solid: 4 fail; `--w-text` made a pale colour: 2 fail (contrast).
- Headless Chrome against the built editor (software GL, DevTools protocol), `types.graph.json`: dragging the point's output over the vector's input gives the handle `h-vector drag-converted` and the card `point → vector: the vector from the origin to the point`, and the dragged line is indigo; over `box.width` and `box.height` `h-number drag-refused` with the card `Point (p) gives a point, but Box (box) takes a number at "width". A point cannot become a number. Connect a number output instead.`; the release leaves the same sentence in the note (role status). `geometry.graph.json`: the node `mb` (a box moved) reads `solid ← box` and the output `solid`, as before; Rotate, Scale and Place of an arc read `geometry  curve  ← a` and the output `geometry  curve` in the curve colour; dropping the line `l` on `mb` turns its row into `geometry  curve  ← l` and its output into `geometry  curve`; dragging `l` over `u.a` gives `drag-refused` and the sentence for a curve at a solid port.

## Gate results

- `npm run check` on the committed tree (`git status --porcelain` empty): typecheck, layers, lint (50 warnings, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: 1064 passing, 0 failing, 0 pending (993 of Plan 04 plus 71 here), about 2 min.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2416 KB).
- `node test/support/wireBaseline.cjs | cmp - test/fixtures/wire-baseline.json` exits 0.
- `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs scripts/check-layers.mjs` exits 0; `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing (only test/testEditorWires.cjs, created by Plan 02, was extended); no line mentioning `innerHTML` or `dangerouslySetInnerHTML` was added to editor/main.tsx or editor/wires.ts (a test also reads the text of the refusals for a label `<img src=x onerror=1>`: it comes back as the same plain string).
- Grep acceptances: `w-placement` 9, `w-text` 7, `h-geometry` 1, `e-failed` 1, `drag-refused` 1 in editor/index.html; the two number and solid edge rules match once each; no `stroke-dasharray` outside comments; `edgesOf` 2, `rowsOf` 3, `inputLook` 2, `onConnectStart` 2 in editor/main.tsx; `refusalText` 5 in editor/wires.ts.
- Human check (both themes, the vision-deficiency emulation of the UI spec, a 60-character label made by hand, the rings at normal zoom): not done, left to the owner. What was looked at is the headless run above, light theme only; the rings were confirmed by their classes, not by eye.

## Deviations from Plan

**1. [Plan assumption found false - Rule 1] One of the 52 existing transforms did not read "← node" at origin/main.** The plan says every one of the 52 draws `← {node}`. crank-pair's `rod2` holds `"@crank2.connecting-rod"`, and the editor's reference reading (`ref`, the same regexp as at origin/main) takes no `-` in an output name, so at origin/main its row reads `connect a solid` and no wire is drawn (the compiler's own reading does accept the `-`, so the document builds). D-18 says every existing document looks exactly as before, so I left the reading alone: `inputLook` treats `of` as wired by the compiler's own test (a non-empty value), draws the released row, and reads `connect a solid` when the value is not a reference. The test reproduces origin/main's regexp, expects `← label` for 51 rows and `connect a solid` for exactly that one (`rod2`), and still counts 52. The editor's reference reading lacking `-` is a pre-existing bug the owner may want fixed in its own change (it would make a wire appear in crank-pair); it is not fixed here because that would change how an existing document looks.

**2. [Plan wording] `edgesOf( doc, typeOf, library? )`, not `( doc, library )`.** Plan 02's signature takes the node-type function (the editor's knows components) and its tests call it that way; `library` is a third, optional parameter used by `Graph.resolvedType`. The editor passes `LIB()`.

**3. [Plan wording] `connect` and `route` are two functions.** `connect` stays Plan 02's writer of one wire into the document's own ports (it now also deletes the ports a `geometry` port replaces, as it did for a `curve` port); `route` finds the document's ports for the merged handles and calls it. The editor calls `route`.

**4. [Structure] Some Task 2 code is in Task 1's commit.** `classify`, `gives`, `takes` and a class-only `judge` are in `c5264fd` because Task 1's `isValidConnection` and the invariant test need the merged row's verdict. The sentences, the cards and the drag handlers are in `0d0e334`.

**5. [Interpretation of the spec] Details the spec leaves open.**
- A transform's output row is labelled `solid` when `of` is wired and `geometry` otherwise (the spec gives the dot and tag, not the label); an unwired one reads `geometry  geometry`, as the spec's own `target geometry` example does.
- Show and Make output stay on a transform's output row only while it gives a solid or nothing is wired; a moved curve is not a solid to show (previews are Plan 07).
- The refusal sentence for a merged port names the port by the label the row shows (`solid` with a solid wired, `geometry` otherwise).
- While a wire is dragged from an output, the other outputs are faded too (the spec's refused class says "cannot be reached"; the same-side card reads the "output to output" sentence); the dragged handle itself takes no class.
- Every output row's tag follows the spec's "every type but number and solid", so a curve node's output reads `curve  curve`; the handles of number and solid ports now carry a `title` (a tooltip), which the spec asks for and which changes no look.
- `tell` clears the previous timer, so a refusal told twice is not cut short by the first timeout.
- `.wired` gets an ellipsis, and a `title` with the whole text when it is longer than 28 characters; nothing changes for a node that is not narrower than its text.

## Known Stubs

None.

## Threat Flags

None. T-04-07: every text is rendered by React as text; the refusals keep a label such as `<img src=x onerror=1>` as the same plain string (tested), and no `innerHTML` line was added. T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds.

## Deferred Issues

- The editor's reference reading (`ref` in editor/wires.ts, the regexp that was in main.tsx at origin/main) takes no `-` in an output name, so crank-pair's `rod2` is wired in the document and not on the canvas (Deviations 1). One-line fix to the regexp; it changes how that document looks, so it needs the owner's word.
- Chips on converted and failed wires and the failed row text are Plan 06; `edgesOf` already carries `data : { src, dst, kind?, verdict, port }` for them.
- The unwired text row for a text port (`connect some text`) stays in `connectText` for #219; no port takes text in phase 4 (D-16).

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: editor/index.html, editor/wires.ts, editor/main.tsx, test/testEditorWires.cjs.
- Commits `c5264fd` and `0d0e334` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed. `git rev-list --count a749db1..HEAD` prints 2.
