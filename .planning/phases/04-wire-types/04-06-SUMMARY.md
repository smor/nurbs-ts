---
phase: 04-wire-types
plan: 06
subsystem: editor
tags: [wires, editor, literals, components, chips, legend, d-15, d-18]
requires: [04-01, 04-02, 04-03, 04-04, 04-05]
provides:
  - editor/wires.ts - literalText, literalHint, parseLiteral, writeLiteral (values written in a port); chipOf, chipText, chipAlways, edgeAria, failedText, conversionNote, LEGEND, Failure, Chip, LegendRow; edgesOf( doc, typeOf, library?, failure? ) marks failed edges and gives each edge type "wire" and an ariaLabel; EdgeData gains failed
  - editor/components.ts - uses and renameIn read typed literals through Graph.portType; Make component takes numbers only from outside (D-15)
  - editor/main.tsx - the literal controls (LiteralInput, BooleanInput, IntegerInput, ColourInput, ValueInput), the custom edge WireEdge (BaseEdge, EdgeLabelRenderer), Result.failure?, the failed rows and pills, LegendButton
  - CSS - .wire-chip, .wire-chip.failed, .wire-chip i, .wired.bad, .row input.lit.bad, .legend and its rows
  - test/fixtures/wires/refused.graph.json, test/testEditorWireComponents.cjs
affects: [04-07, 04-10]
tech-stack:
  added: []
  patterns: ["every sentence, chip text, label and legend row is built in editor/wires.ts from the library's tables (Wires.check, Wires.accepts, Wires.CONVERSIONS, FAMILIES), main.tsx only draws them", "a written value is checked by Wires.check before it reaches the document, and written as a copy", "a failed wire is a view of the document: the edge is drawn failed and kept, the document is never changed by it"]
key-files:
  created:
    - test/testEditorWireComponents.cjs
    - test/fixtures/wires/refused.graph.json
  modified:
    - editor/wires.ts
    - editor/components.ts
    - editor/main.tsx
    - editor/index.html
    - test/testEditorWires.cjs
key-decisions:
  - "Followed D-04, D-06, D-07, D-14, D-15 and D-18 as the plan records them; no new decision of the owner was needed"
  - "Make component's refusal of a value from outside is the sentence of D-15, built from the type the document gives the source (Graph.resolvedType), the node and source labels of the released message, and Wires.article; it carries no issue number and no hedge"
requirements-completed: [WIRE-02, WIRE-04]
duration: about 2 h 40 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 26000
  tasks: 2
  commits: 2
plan_head_before: 0d0e3341759d0f8e9242f5f8dcccf236509eba2a
plan_head_after: 3bf18b470dfbd9e25bdc99a62da6f999511c89c1
---

# Phase 4 Plan 06: Values, conversions and failures on the canvas Summary

Every port that holds a written value has its control (text for a point, a vector and a domain, JSON for a plane, a curve and a surface, a switch, the number control in steps of 1, a text field with the swatch), Make component reads the names inside those values and takes numbers only from outside (D-15), a converted wire says `point -> vector` at rest, a type wire names itself on hover, focus and selection, a refused or failed wire is red with a `x` chip, a red row and a BAD pill and is never dropped, and a Port types legend lists the 14 types.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `7b9e18a` A control for each value, and Make component reads typed literals (#175). Task 1.
- `3bf18b4` Wires show their conversion, their type and their failure; a Port types legend (#175). Task 2, the plan's last commit. Carries `Tested-Affected: pass, npm run check (1118 passing, 0 pending) vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b` and `Tested-Tree: f31ccbf9b5b32f68e509d28245bd7474fa5c22c5`, equal to `git rev-parse HEAD^{tree}`; `git branch -r --contains HEAD` was empty (after `git fetch origin`) before the amend. The plan's verification line prints that tree id.

## What was built

Task 1:
- `editor/wires.ts`: `literalText` and `parseLiteral( type, text )` giving `{ ok : true, value }` or `{ ok : false, reason }` where the reason is `Wires.check`'s (a point, a vector and a domain split at the commas outside brackets, a number where written as one and an expression otherwise; a plane, a curve and a surface by `JSON.parse`; a boolean from `true` / `false`; an integer from a whole number or an expression; a colour as written). A parsed object is returned as parsed and never spread. `writeLiteral( node, port, value )` writes a copy (the document never shares an object with a control; no cast). `literalHint` is the tooltip.
- `editor/main.tsx`: `ValueInput` decides by the port: wired or without a written default it is the `WireInput` row (`<- node`); with one, `LiteralInput` (point, vector, domain, plane, curve, surface: a text field, kept as typed until it is a value of the type, marked bad with the reason in its title and name, `aria-invalid`), `BooleanInput` (the `ToggleField`), `IntegerInput` (`ParamControl` with a whole-number port of step 1) and `ColourInput` (text and the swatch picker). One edit is one `changed()`; a bad text writes nothing.
- `editor/components.ts`: `uses` and `renameIn` decide by `Graph.portType( port )`: a string reference is a wire whatever the port; inside the literal of an integer, point, vector, domain, plane, curve or surface port every string is an expression whose names are used and renamed as for a number input, walking lists and the known keys `origin`, `x`, `y`, `points` of objects (no other key is read, so a `__proto__` key is never touched). `makeComponent` refuses a wire from outside whose source type (as `Graph.resolvedType` gives it, else as the node type declares it) is neither number, integer nor solid with exactly `Make component takes numbers only from outside, but "{node}" takes {a type} from "{source}", which is not selected: select it too, or leave "{node}" out`; an integer from outside is copied in as a number (and an integer named in an expression too); a solid keeps the released message. The TSDoc states the limit and says it is written in docs/formats.md.

Task 2:
- `editor/wires.ts`: `chipOf` / `chipText` (`point -> vector`, `curve`, `curve . arc`, `x point -> curve`, none for number and solid), `chipAlways`, `edgeAria`, `failedText` (`x Point (p) gives a point`), `conversionNote` (the library's note), `LEGEND` (14 rows, family from `FAMILIES`, `from {type}` from the lossless entries of `Wires.CONVERSIONS`, frozen), `Failure`; `edgesOf` marks an edge failed (class `e-failed`, `data.failed`) when the table refuses a wire whose ends are both known, or when the `failure` names the node and the port the wire goes into; it adds `type : "wire"` and `ariaLabel` to each edge.
- `editor/main.tsx`: the custom edge `WireEdge` (`BaseEdge`, then `EdgeLabelRenderer` for the chip at the midpoint; a `<title>` with the note on a converted wire), hover through `onEdgeMouseEnter` / `onEdgeMouseLeave`, focus through the page's `focusin` on `.react-flow__edge`, selection through `selected`; `Result.failure?`; `FAILURE` (module level, set when a result changes it, so selection is not reset on every result); `failedRows` and a `bad` status for the node a failed edge goes into; `LegendButton` (`aria-expanded`, `aria-controls`, Escape returns focus to the button, a `pointerdown` outside closes).
- `editor/index.html`: `.wire-chip` (16px, `padding:0 8px`, gap 4px, radius 8px, `--panel`, `--ink`, 500 11.5px mono, `pointer-events:none`), `.wire-chip.failed`, the 8px dot, `.wired.bad`, `.row input.lit.bad`, `.legend` (280px, rows of 24px, 14px dots, name in 12px mono, family in `--muted`, `from` text right-aligned).
- `test/fixtures/wires/refused.graph.json`: a point `p` wired into `boolean/union` `u`.a beside a valid box, one output; it also holds a `view` with three positions so the wire reads on the canvas.

## Measured results

- Tests: `test/testEditorWireComponents.cjs` 15 passing (new file); `test/testEditorWires.cjs` 132 passing (93 + 39 here: 10 parse and write, 1 control look, 28 chips, labels, failed edges, legend, CSS, wiring); with the editor's four own spec files and `test/testComponents.cjs`: 179 passing, 0 failing; the four own files alone: 23 passing, unedited; `test/testComponents.cjs`: 9 passing, unedited (`git diff --quiet origin/main...HEAD -- test/testComponents.cjs` holds). `-g "numbers only from outside"`: 8 passing (a curve, a point, a vector, a plane, a domain, a boolean, a colour, a surface and a mesh, each compared with the whole sentence).
- Mutations, each restored (diff against the saved copy equal): `uses` and `renameIn` made to read no typed literal: 5 fail; the refusal's first clause ended with the two words the owner ruled out: 6 fail and `grep -v '^ *//' editor/components.ts | grep -c -i 'for now'` prints 1; `stroke-dasharray` on a `.wire-chip` svg: 3 fail and the grep prints 1; `chipAlways` made false: 2 fail; a failed edge dropped from `edgesOf`: 6 fail; the chip made interactive (`pointer-events:none` removed): 1 fails.
- Headless Chrome (software GL, DevTools protocol) on the built editor, light theme only:
  - `refused.graph.json`: edges `e-failed` ("Point (p) value (point) to Union (u) a (solid), failed") and `e-solid` for the box; one chip `x point -> solid`; one `.wired.bad` row `x Point (p) gives a point`; the Union's pill `bad`; `.err` reads `Graph: "u.a" takes a solid, but "p.value" is a point, and a point cannot become a solid; connect a solid output instead`; the document keeps both nodes and both wires. The screenshot shows the red 3px wire, the chip on it and the red row.
  - `types.graph.json`: at rest the chips `number -> domain`, `point -> vector`, `integer -> number` and their titles (the table's notes); the legend opens (`aria-expanded` true, 280px wide, 14 rows of 24px, each row's `scrollWidth` equal to its `clientWidth` so none is cut, dots 14x14 in the family colours), closes on Escape, on a pointer press outside and on a second press of the button, and only one popover is ever in the DOM.
  - `curve-shared.graph.json`: no chip at rest; `curve . function` on hover, on focus and when selected; none after leaving or blurring; the chip's computed `pointer-events` is `none`.
  - Controls on `types.graph.json`: a plane missing `y` marks its field bad (class `bad`, `aria-invalid`, title and name `a plane needs "y"`) and writes nothing; a valid plane, a point `4, w * 2, 0`, a colour `#B5653A` are written into the document; `red` is refused; the switch writes `false`; Undo restores the switch.

## Gate results

- `npm run check` on the committed tree (`git status --porcelain` empty): typecheck, layers, lint (50 warnings, cap 50: no new warning), ratchets ("no gate loosened relative to origin/main"), build, mocha: 1118 passing, 0 failing, 0 pending (1064 of Plan 05 plus 54 here), about 2 min.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2429 KB).
- `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs scripts/check-layers.mjs` exits 0; `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing (only files created by this phase were extended); no `innerHTML` or `dangerouslySetInnerHTML` line was added to editor/main.tsx or editor/wires.ts.
- Grep acceptances: `Graph.portType` 2 and `parseLiteral` 3 (editor/components.ts, editor/main.tsx); `Make component takes numbers only from outside, but ` 1; non-comment `for now` 0; `wire-chip` 4, `Port types` 4, `EdgeLabelRenderer` 3; one `boolean/union` in the fixture; no `stroke-dasharray` outside comments.
- Human check (both themes, the held-out visual check of chips over chips or over a node on the three fixtures at real layouts, the vision-deficiency emulation): not done, left to the owner. What was looked at is the headless run above, light theme only. `curve-shared`, `types` and `geometry` have no `view` positions, so the editor's automatic layout stacks some nodes on top of each other (as at origin/main), and a chip over a node there was not judged.

## Deviations from Plan

**1. [Interpretation] A trailing type tag on the integer and boolean rows.** The number control (`NumberField`) and the switch (`ToggleField`) draw their own label, so the tag `integer` / `boolean` follows the control instead of the label. The UI spec says the tag follows the label; the two controls have no slot between label and control. Every other typed row keeps label, tag, control.

**2. [Rule 2 - correctness] A value node that something outside uses stays outside the component.** Make component already kept a selected number node outside when an outside node used it. A selected point, curve or any other non-solid value node used from outside would have been moved in and left that outside reference dangling (a component's outputs are solids), so the rule now covers every value node (a number, an integer, and any node that gives neither a number nor a solid; math nodes keep the old behaviour). The nodes inside that took it then get the D-15 refusal. Also: `solid()` (a node that makes a solid, or whose type is unknown) replaces `!givesNumber` for "at least one solid", for outputs and for the last solids, and `givesNumber` counts an integer node, so a name or a wire from an integer node outside is copied in as a number.

**3. [Plan wording] `edgesOf( doc, typeOf, library?, failure? )`, edges carry `type : "wire"` and `ariaLabel`, `EdgeData` has `failed`, `edgeClass` takes `"failed"`.** The plan says `edgesOf( refused.graph.json )` marks the edge failed and an evaluation failure marks the edge into `u.a`; a fourth parameter carries the failure. The label and the custom edge type are set by `edgesOf` itself so the label is tested in Node.

**4. [Interpretation] When the table marks a wire failed.** Only when both ends are known (the source type is known and the port takes a wire): a transform whose input is not wired yet, or a port that takes a wire as an expression (a function port holding `@param`), is not drawn failed, so nothing already on screen changes look (D-18). The 19 baseline documents, the editor samples and the fixtures draw no failed wire (a test reads each).

**5. [Fixture] `refused.graph.json` has a `view` block.** Without it the automatic layout put the point's node against the Union and hid the wire and its chip; the three positions make it readable. The wire and the nodes are as the plan says.

**6. [Rule 3 - tooling] Mutations and the editor build in `/tmp/p06`.** The DevTools client and the fixture builds (`EDITOR_OUT=/tmp/p06/...`) are outside the repository; nothing there is committed.

## Known Stubs

None.

## Threat Flags

None. T-04-08: an unknown node or port in a `failure` marks nothing (a test names six such failures); the engine message is still shown as text. T-04-16: `parseLiteral` returns what `Wires.check` accepts, reads known keys only and never spreads (a test parses a plane with a `__proto__` key: refused as an unknown key, `Object.prototype` unchanged); `uses` and `renameIn` walk `origin`, `x`, `y` and `points` only (a test puts a `__proto__` key in a point). T-04-07 (from Plan 05) still holds: every chip, label and row is rendered by React as text; no `innerHTML` was added. T-04-SC: `git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds.

## Deferred Issues

- Plan 07 adds `failure` to the worker's replies; until then `Result.failure` is never set and only the static refusal draws a wire failed. The path is covered by the `edgesOf` tests and by the interface, not by a worker reply.
- docs/formats.md does not yet state the limit of D-15 (Plan 10 writes it and links #218).
- The editor's reference reading lacking `-` in an output name (Plan 05, Deferred) is unchanged.
- The overlap of nodes in documents without `view` positions (the automatic layout puts a column every 300px, narrower than some nodes) is pre-existing and not fixed here.

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: editor/wires.ts, editor/components.ts, editor/main.tsx, editor/index.html, test/testEditorWires.cjs, test/testEditorWireComponents.cjs, test/fixtures/wires/refused.graph.json.
- Commits `7b9e18a` and `3bf18b4` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed. `git rev-list --count 0d0e334..HEAD` prints 2.
