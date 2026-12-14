---
phase: 04-wire-types
plan: 08
subsystem: editor
tags: [wires, readouts, preview, view-preview, editor, wire-02, d-10, d-07]
requires: [04-01, 04-02, 04-03, 04-04, 04-05, 04-06, 04-07]
provides:
  - editor/values.ts: readout, valueKey, PREVIEWABLE, isPreviewable, previewToggle, previewing, togglePreview, hoverCard (and types Readout, PreviewToggle, HoverCard)
  - readouts (.out-value) on the output rows of domain, integer, boolean, text and colour values
  - a Preview toggle on every output of type point, vector, plane, curve, surface or mesh, kept in the document's view.preview
affects: [04-09, 04-10]
tech-stack:
  added: []
  patterns: ["texts of readouts, toggles and cards live in a pure module (no React, no three.js) that a Node test bundles with esbuild", "a preview's state is the document's view.preview, read and written only through previewing and togglePreview"]
key-files:
  created:
    - editor/values.ts
    - test/testEditorValues.cjs
  modified:
    - editor/main.tsx
    - editor/index.html
key-decisions:
  - "Followed D-10 (readouts versus drawings), D-07 (additive Preview toggles, on for a new node, stored in view.preview) and D-16 (text ends in a node's readout); no new decision of the owner was needed"
requirements-completed: [WIRE-02]
duration: about 1 h 15 min
completed: 2026-12-01
status: complete
actuals:
  tokens: 14000
  tasks: 2
  commits: 2
plan_head_before: 053b90ec0bfb39943209951ee2d2d8b1780176c7
plan_head_after: 72db3fa84836cdf33a4934700b73baffccbac86e
---

# Phase 4 Plan 08: Readouts and Preview toggles Summary

A domain, integer, boolean, text or colour now reads out on its node's output row (never a 3D object), and every point, vector, plane, curve, surface or mesh output has a Preview toggle whose state is the document's `view.preview`; `editor/values.ts` holds all the words, `test/testEditorValues.cjs` (39 tests) checks them, and the real page was opened in headless Chrome to see them.

## Commits (code worktree `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`, branch `claude/175-wire-types`, not pushed)

- `8ec9210` Readouts for values without a place in space (#175). Task 1.
- `72db3fa` Preview toggles kept in view.preview (#175). Task 2, the plan's last commit. Carries `Tested-Affected: pass, npm run check (1200 passing, 0 pending) vs origin/main 8dda6a0b20fdbb4714afc4b0119ce21b70171f4b` and `Tested-Tree: b929b846ca4684d9dc0ee3fefb82efb2314c194e`, equal to `git rev-parse HEAD^{tree}`; `git branch -r --contains HEAD` was empty (after `git fetch origin`) before the amend. The plan's verification line prints that tree id. Both commits carry the `Co-Authored-By: Claude Opus 5.5` and `Claude-Session` trailers.

## What was built

- `editor/values.ts` (pure, no DOM): `readout( value )` gives `{ text, title, pill?, swatch? }` or null. Domain `0 → 12.5` (title `domain from 0 to 12.5`), integer its digits, boolean the pill `on`/`off` with `true`/`false`, text its first 24 code points (`Array.from`, never inside a surrogate pair) then `…` with the whole text as title, colour its hex with a swatch only when it matches `^#[0-9a-fA-F]{6}$`; a colour that does not match reads as text only (cut like a text). Null for no value, an `error`, a value of the wrong shape for its type, and every other type. `valueKey( node, port )` (NUL-joined). `PREVIEWABLE` (point, vector, plane, curve, surface, mesh, frozen), `isPreviewable`, `previewToggle( portLabel, type, on, onShelf )` gives `{ text, label, title, pressed, disabled }`, `previewing( doc, id )`, `togglePreview( doc, id )` (mutates the document: creates `view` and `preview` when missing, each id once, in the order turned on, nothing else touched, a hand-written `preview` that is not a list read as empty; returns whether it is now on), `hoverCard( value )` gives `{ kind, name?, detail?, text }` for Plan 09 (`point tip`, `curve rail`, `surface`, `plane`, `mesh · 12 triangles` / `mesh · 1 triangle`, `vector 1, 2, 3`; kind word only without a name, count or components).
- `editor/main.tsx`: `Ctx` carries `values` (the latest result's values by `valueKey`, kept until the next result replaces them) and `shelf`. An output row draws, in the spec's order, `[Show] [Preview] [Make output] readout label tag [dot]`: the Preview toggle (`.show` button, `aria-pressed`, `aria-label`, `title`, `disabled` on the shelf) when the row's resolved type is previewable (a transform's merged output follows its input), and the `.out-value` readout (a swatch span and the text, or the pill) from the value of the row's node and port (a transform's merged port is looked up too). `add()` puts a node whose outputs hold a previewable type into `view.preview`; `onNodesDelete` takes a deleted node out of it so a later node with the same id does not start drawn. Toggling calls `togglePreview( G(), id )` then `changed()` (an undo step and a new evaluation).
- `editor/index.html`: `.out-value` exactly as the plan gives it, `.out-value .swatch` (inline-block, `pointer-events:none`, `cursor:default`), `.show:disabled` (opacity .45, `not-allowed`; no disabled `.show` existed before, so nothing on screen changes).

## Measured results

- `test/testEditorValues.cjs`: 39 passing (18 in Task 1, 21 added in Task 2). With the editor's four own spec files: 62 passing; the four alone: 23 passing, 0 failing, unedited.
- `npm run check` on the committed tree (`git status --porcelain` empty before and after): typecheck, layers, lint (50 warnings, cap 50, none new), ratchets ("no gate loosened relative to origin/main"), build, mocha: 1200 passing, 0 failing, 0 pending (1161 of Plan 07 plus 39 here), about 2 min.
- `npx tsc -p editor/tsconfig.json` and `npm run editor` pass (editor/dist/index.html, 2452 KB).
- Acceptance greps: `out-value` in editor/index.html 3 (at least 1), `readout(` in editor/main.tsx 2, `previewToggle` in editor/main.tsx 2, `Previews are not drawn on the shelf` in editor/values.ts 1. `git diff --name-only --diff-filter=MDR origin/main...HEAD -- test` prints nothing; the guard mutation (one line appended to test/testEditorStorage.cjs, checked with `git diff --name-only --diff-filter=MDR origin/main -- test`) printed `test/testEditorStorage.cjs`, then was restored (`git checkout --`, tree clean). `git diff --quiet origin/main...HEAD -- package.json package-lock.json .githooks .github tsconfig.json eslint.config.js .mocharc.cjs scripts/check-layers.mjs` exits 0.
- Real page: the editor built with `EDITOR_START` on a document of every value type was opened in headless Chrome (SwiftShader WebGL) and screenshotted. Seen: domain `0 → 12.5`, integers `12` and `0`, pills `TRUE` and `FALSE` (the `.pill` look uppercases, as the spec's "existing pill" does), the text cut by the 120 px box with `…`, the colour swatch with `#b5653a`; the integer 2.5 (failed) and the colour `red;background:url(x)` (refused by the library) show no readout; a line with `view.preview: ["ln"]` shows `Previewing` (accent fill), a point and the moved curve show `Preview`; Show and Make output on the box look as before. Scratch files only in /tmp; no browser process left running.

### Mutations (each restored; `cmp` against the saved copy equal, tests green after)

- Task 1, editor/values.ts: cut by UTF-16 units instead of code points: 2 tests fail; swatch without the hex test: 3 fail; the `value` missing test turned to falsy (so 0 and false vanish): 2 fail; the `error` check removed: first run nothing failed (the only error case had an invalid value), a case "a value that would read well beside an error" was added, then 1 fails.
- Task 2, editor/values.ts: toggle always adds (duplicates): 3 fail; shelf not disabled: 1; `mesh` dropped from PREVIEWABLE: 1; id put first instead of last: 1; `view` replaced instead of kept: 2; "triangle" singular dropped: 1; port label dropped from the aria-label: 4.

## Deviations from Plan

**1. [Interpretation] The readout always has a title.** The plan's behaviour list gives a title for the domain, the text and the colour; the truth "a readout wider than 120px is cut ... and its title holds the whole value" needs one on every readout, so an integer and a boolean also carry theirs (their own text). Harmless to the look.

**2. [Interpretation] `hoverCard` returns a structure, not a string.** `{ kind, name?, detail?, text }`, so Plan 09's card can draw the kind word, the bold name (`<b>`) and the detail separately while `text` is the plan's one-line form. A mesh's value is `{ triangles : count }` (Plan 07), which is what the card reads.

**3. [Rule 2 - Missing critical] A deleted node leaves `view.preview`.** Not in the plan: without it a stale id stays in the document and a later node given the same id starts drawn, against "a document without view.preview draws no preview" in spirit. `onNodesDelete` now removes it with `togglePreview`. Undo restores the whole document, so nothing is lost. Not testable in Node (it is in main.tsx); it uses the two tested functions.

**4. [Scope] No React test.** The editor's tests do not render React; the output row's markup in main.tsx is checked by the build, the greps and the headless-Chrome look above, and every word it draws comes from the tested `values.ts`. The plan's "no `.out-value` element before the first evaluation" is the row's `ro != null` guard on `readout()` returning null (tested).

**5. [Process] Branch name.** The pre-commit assertion in the agent definition allows only `agent-*` branches inside a worktree; this run's rules direct commits to `claude/175-wire-types`, as for Plans 01 to 07. No protected branch was touched, nothing was pushed.

## Known Stubs

None. (Previews are switched on and stored here; drawing them in the 3D view is Plan 09's, as the plan says.)

## Threat Flags

None beyond the plan's register. T-04-11: readouts and titles are rendered by React as text; a colour reaches CSS (`style.background`) only through `readout().swatch`, set only after `^#[0-9a-fA-F]{6}$` matches (tests: the text `<img src=x onerror=1>` is returned as itself with no swatch, `red;background:url(x)`, `#fff`, a hex with a trailing `;x`, a leading space, a trailing newline and an 8-digit hex give none). T-04-SC: no package added (`git diff --quiet origin/main...HEAD -- package.json package-lock.json` holds).

## Deferred Issues

- Preview state of a node with several previewable outputs would be shared by their toggles (the state is per node id); no node type of the registry has two, so nothing to do now.
- Plan 09 draws the previews and uses `hoverCard`; Plan 10 documents `view.preview` in docs/formats.md.

## Self-Check: PASSED

- Files found in `/Users/mor/dev/nurbs-ts/.claude/worktrees/175-wire-types`: editor/values.ts, test/testEditorValues.cjs, editor/main.tsx, editor/index.html.
- Commits `8ec9210` and `72db3fa` are ancestors of HEAD on `claude/175-wire-types`; nothing pushed. `git rev-list --count 053b90e..HEAD` prints 2.
