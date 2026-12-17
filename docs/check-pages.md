# Check pages

Every pull request comes with a check page that the owner can open and try (#278). The owner works as a product owner:
the gates and a fresh reviewer agent judge the code, and the owner judges the behaviour. A check page shows that
behaviour in a form the owner can check on a phone: the parts the change affects in 3D, the numbers that matter before
and after, what was not checked, the gate counts and the reviewer's verdict.

The numbers are never typed by hand. `scripts/check-page/` computes them from the built `dist/` and the graph
documents the change touches.

## Before building: "How you'll check it"

Before work starts, the issue gets a section "How you'll check it", in plain words: what to open, what to do, what to
see. The owner approves it on the issue. The check page is then built to show exactly that.

## Making one

1. Commit the change, then build it: `npm run build`. The script refuses a tree with uncommitted changes (untracked
   files included) and a `dist/` older than the sources in `src/`, so the page always describes one commit, which it
   records.
2. For a before-and-after comparison, build main in a temporary detached worktree. These commands work from any
   worktree of the repository: the temporary worktree goes under the main checkout's `.claude/worktrees/`, named
   `check-before`, and borrows the current worktree's `node_modules`.

   ```
   HERE=$(git rev-parse --show-toplevel)
   MAIN=$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")
   BEFORE="$MAIN/.claude/worktrees/check-before"
   git fetch origin && git worktree add --detach "$BEFORE" origin/main
   ln -s "$HERE/node_modules" "$BEFORE/node_modules"
   (cd "$BEFORE" && npm run build)
   ```

   Remove it afterwards with `git worktree remove --force "$BEFORE"` (`--force` because of its ignored `dist/` and
   `node_modules` link).
3. Keep the log of the gate run on the same commit, so the page reads the test counts from it rather than from your
   hand: `npm run gate:fast 2>&1 | tee gate.log`.
4. Write the texts, a small JSON file kept outside the repository (each value is shown as plain text, never as markup):

   ```json
   {
     "title": "What the owner gets, in one line",
     "finding": "What was seen, in two or three plain sentences.",
     "notChecked": [ "Each thing that was not checked, one per item." ],
     "verdict": "The reviewer agent's verdict: pass, or the blocking findings and how they were fixed.",
     "coderabbit": "Optional: why this change deserves CodeRabbit's review, when the builder suggests it.",
     "gate": "What else ran and what did not, for example: gate:full was not run.",
     "howToTry": { "intro": "On your Mac, from the repository:", "commands": "git pull\nnpm run editor", "then": "Open … and you should see …" },
     "labels": { "tube": "Tube on the shared curve" },
     "links": [ { "text": "#409's pictures, rebuilt with masks", "href": "409.html" } ],
     "pr": 486,
     "issues": [ 485 ]
   }
   ```

   `"pr"` and `"issues"` give the page's header links (below); `--pr <n>` and `--issue <n>` (repeatable) on the command
   line win over them.

   `links` (optional, #413) lists other pages published beside this one, in the same artifact: each `href` must be a
   file name ending in `.html` (with an optional `#name`); any other is shown as its text alone, never as a link.

5. Build the page, from the root of the worktree:

   ```
   npm run check-page -- --texts texts.json --out index.html --before "$BEFORE" --gate-log gate.log --pr 486 --issue 485 \
     test/fixtures/wires/curve-shared.graph.json editor/samples/wall-bracket.graph.json
   ```

   `--pr` names the pull request, so open it first (as a draft if need be); see "The header" below.

   Each document (inside the repository; a path outside it is refused) is evaluated with `new Graph().evaluate()`
   for all its outputs, or for the outputs named after a colon (`doc.graph.json:tube,groove`). Per output the page
   records:
   - the volume, closedness and genus (`checkClosedManifold`), the face names and the kernel's verdict;
   - the view mesh (vertices rounded to 1e-3 mm, with each triangle's face), its shape (a SHA-256 of the rounded mesh),
     its bounding box, and its face boundaries (a SHA-256 of each triangle's face).

   With `--before`, the same is measured on that build, and the page names what changed: "volume" (beyond a relative
   1e-9, the round-off of the volume sum; any smaller difference is shown but not highlighted), "shape" (the rounded
   mesh differs), "position" (the bounding box moved), "face boundaries" (triangles passed from one face to another
   over the same mesh), "closed", "holes", "face names", "verdict" or "refused". A part that changed can be turned in
   3D both before and after. When the before build is the same commit as the after, the script and the page warn that
   nothing is compared.

   `--data-out data.json` also keeps the measured data; `--data data.json` builds a page from data measured earlier,
   and refuses it unless it was measured at the current HEAD. `node scripts/check-page/data.mjs` measures alone.

## The header: pull request, issues and contents (#485)

The owner reads a page on a phone and must see at once which pull request and which issue it is about, and reach any
band in one tap.

- **The title ends with "(#N)"**, N the pull request's number, linked to the pull request on GitHub; the browser tab's
  title ends the same way.
- **Just below**, one line per issue: "Fixes #M: <the issue's title>", `#M` linked to the issue.
- **The contents**, right under that line: one chip per band the page shows, in page order (a band dropped by an
  option, or hidden because it has nothing to show, is not listed). Each chip carries the band's `<h2>`, or a shorter
  name where that title is long (the band's `data-toc` in `page.html`), and the full title as its tooltip. A tap scrolls the band's
  title to the top of the screen.
- **Back up**: each band has "↑ Contents" beside its title, so any band is two taps from any other.

The numbers and titles are read from GitHub with `gh api`, in the repository of the checkout's `origin` remote
(`--repo owner/name` names another), when the page is built; they are never typed. A number GitHub does not know there,
or an issue number that is a pull request, is refused. The links are made from the repository's name and the numbers,
never from a text. Without a pull request the title says "(no pull request yet)": fine for a try, not for the page a
pull request links.

So the order is: push the branch and open the pull request (as a draft if the page is not ready), build the page with
`--pr <n> --issue <m>`, publish it, then put its link on the pull request's first line.

A check page is built with `npm run check-page`. When a change needs a band the template lacks, add the band to
`page.html` behind an option (a `<!--name-->` block, with a `data-toc` name) rather than writing a one-off page script:
a one-off page has no header links, no contents and none of the checks the builder makes.

### CodeRabbit, suggested at the top

CodeRabbit reviews only a pull request labelled `coderabbit` (`.coderabbit.yaml`; the owner's decision, 2026-12-17). The
owner sets the label; the builder suggests it when the change deserves a second opinion from another model: kernel
numerics, an intersection, a Boolean or a fillet, a tolerance, a gate, or a change it is unsure of. A suggestion is
given twice, at the top of both places the owner reads: the pull request's second line (the template's 🐇 line), and the
texts' `"coderabbit"` value, which the page shows just below its issue line, framed, with a link to the pull request.
Without a suggestion, the template's line is deleted and the page shows nothing.

## The parts viewer (#427)

The band "Turn the parts" draws one part at a time, picked in one control:

- **The picker.** One menu, grouped by document. The documents with a changed part come first, and in each document its
  changed parts come first; a changed part is marked "●" and says what changed. "Changed only" is on by default when
  anything changed, and then the menu holds exactly the changed parts. "Previous" and "Next" step through the menu's
  order, with "3 of 12" beside them. A part that changed shows "Before" and "After"; a part refused after the change is
  listed too, with its refusal and its part before. With no build before, nothing was compared and "Changed only" is not
  shown.
- **One flat colour per face.** The view mesh shares the vertices along each edge between neighbouring faces. A colour per
  vertex on that mesh blended the two faces across every triangle at the edge, and normals averaged over both faces
  rounded the edge (the flywheel of #414). The viewer now gives each face its own copy of its border vertices, so each
  face is one colour, its label's, its normals smooth inside a curved face and crisp at the edges between faces. The
  lights are white (the hemisphere's ground colour was bluish and tinted the faces turned down), with a weak light from
  below so that those faces are not black.
- **The face names** are folded behind one line ("88 faces ▸"). A tap on a name lights that face up: the other faces turn
  pale grey until the name is tapped again.
- **On a phone** (390 by 844), with the band's title at the top of the screen, the picker and the whole view fit on it.

The configurator band (#411) has its own view, which draws the analysis mesh in one colour: it has no face per triangle,
so its normals are split where neighbouring triangles turn by more than 40° (`creases.mjs`, `CREASE_DEGREES`). A real edge
flatter than that (a shallow chamfer) is drawn smooth there. It runs in the page on each rebuild: 5.3 ms (median of 15) in
Node on the M5 for the batten bracket's 26,212 triangles, whose evaluation takes 3.4 s.

Limits: a face's colour follows its place in the part's list of faces, so when a change renames or reorders faces, the
same face may take another colour before and after. The test's three.js is 0.187, not r128: it converts colours to linear
space and uses other light units, so its pixels are darker than r128's; the hue argument holds for both. The view's height
on a phone is 46vh, measured in Chrome at 390 by 844; inside the claude.ai app, whose bars take part of the screen, it was
not measured.

`test/testCheckPage.cjs` opens a page in Chrome Headless Shell with every request failed but the one for three.js, which
it answers with this checkout's own three (node_modules, bundled by esbuild as the global `THREE`): a stand-in for the r128
the page loads from cdnjs, using only what both have. On the two-face cone (`test/fixtures/poles/cone.graph.json`), turned
to show its bottom and its side, every pixel of the part has the hue of one of the two labels within 12°, but for the
antialiased pixels along the edge where they meet and along the outline; the old viewer gave 18,382 pixels of other hues
on the same view. A tap on the side's label leaves no pixel of the bottom's hue. On a page of the cone and curve-shared,
with a build before whose groove is 1 mm³ larger, "changed only" lists the groove alone; without it the menu lists the
four parts by document, curve-shared first with the groove first, and Previous and Next step through them; at 390 by 844
the picker and the view fit the screen.

## A live configurator (#411): `--configurator`

For a part with parameters, dragging a slider through its range and watching the part stay closed is a stronger check
than a few fixed rows, and it lets the owner print exactly the values chosen. `--configurator <doc.graph.json[:output]>`
(a document inside the repository, its first output when none is named; repeat it for several documents, which share one
band) adds the band "Set the values: the part is built live in your browser":

```
npm run check-page -- --texts texts.json --out index.html --before "$BEFORE" --gate-log gate.log \
  --configurator test/fixtures/check-pages/411/batten-bracket.graph.json
```

The documents named without an option may then be left out: the page has the band alone.

- **Both builds, in the browser.** Each build's library (this one's `dist/`, and the `--before` build's when one is given)
  is bundled by esbuild into the page (`configurator-worker.mjs`, `configuratorBundle` in build.mjs: its import of the
  library is pointed at that root's `dist/index.js`, and a bundle that reads another root's `dist/` is refused).
  In the page each runs in a worker made from a Blob URL, and evaluates the document with `new Graph().evaluate()`,
  measured as `data.mjs` measures it in Node: the volume is the result's report, closed and holes are
  `checkClosedManifold` of the result's mesh. The libraries and documents are in the page, so the parts are built with no
  network; the band's 3D views draw with the three.js r128 that the page already loads from cdnjs for the parts viewer
  (without it the band keeps its readouts and has no 3D view, as in the test, which fails every http(s) request).
- **One slider per number input**: a `number` node whose value is a number (a formula is computed, not set), with the
  document's own range (`view.params[id]`: min, max, step, unit, as the editor keeps them) or, without one, the editor's
  guess around the value (`resolve` of `editor/controls/math.ts`, bundled into the band's script), marked "guessed"; and
  a field for the exact value, which may lie outside the range.
- **A readout per build**, updated on each change: the kernel's verdict, closed or open (with the count of open edges),
  holes (the genus) and volume. Once both builds have built the same values, what differs is highlighted: the verdict,
  closedness and holes exactly, the volume beyond a relative 1e-9 (`VOLUME_RTOL`, as in the parts table). The 3D views
  draw the analysis mesh, which those numbers are measured on, with the open edges in red; they turn together, and "Cut
  in half" clips both at the part's middle to show the inside.
- **"Download STL" per build**: the print mesh of the values shown, as the editor's engine writes it (`Meshes.printStl`:
  within 0.02 mm of the exact faces, the analysis mesh failing that), written in the worker. In claude.ai the page saves it
  through the `downloads` capability, which the published artifact must declare (`declare_capabilities` with
  `{ downloads: true }`); elsewhere through a link to the file.
- **"Building…", and the latest change wins.** While a build runs, its last readout and view stay, dimmed. Each change is sent to every build at once; a change made while a build is
  still running ends that worker and starts a new one, so a slider dragged through its range never queues evaluations.
  A worker kept between changes keeps its `Graph`, whose cache serves the next one.
- **No mesh in the page.** The band's data holds the documents as they are in the repository and each build's commit,
  nothing else: its size is the two bundles (about 670 KB each today), the documents and the band's script (about 13 KB).
  The page states its own size to the byte (the data's placeholder `PAGE_BYTES` is replaced by the size, padded to its
  own length), and the script prints it with the parts.

A document that lives on another branch is copied into a page-only fixture folder, `test/fixtures/check-pages/<issue>/`,
which no spec, baseline recorder or sample list reads, and the pull request says so.

`node scripts/check-page/configurator-drive.mjs page.html [--doc <i>] --set L=140 --set alpha=120 ...` opens a built page
in Chrome Headless Shell with every http(s) request failed, makes each change, and prints each build's readout and the
time from the change to both readouts. `--throttle 4` asks DevTools to slow the CPU four times, as a stand-in for a phone;
Chrome 159 applies it to the page's own thread only (`Emulation.setCPUThrottlingRate` on a worker: "Operation is only
supported for pages, not workers"), so the evaluations in the workers run at full speed, and the tool says so.

`test/testCheckPage.cjs` builds a page on `test/fixtures/check-pages/configurator.graph.json` and opens it there: a slider
set and an exact value typed give the volume, closedness, genus and verdict of `Graph.evaluate` in Node to 1e-9; the
downloaded STL encloses the print mesh's volume to 1e-6; with a build before made to differ (its volume 1 mm³ larger
above a width of 50), the readouts are highlighted there, on the volume alone, and nowhere at the default width; and the
page holds no mesh and states its own size.

Limits: the evaluation takes in the browser what it takes in Node (the batten bracket about 3 s per change on the M5, in
both builds at once): the band does not make the kernel faster, and on a phone it takes several times longer. A phone was
not tested. The 3D view shows the analysis mesh, not the view mesh. Documents with components (`use`) are not supported
by the band: their components are not bundled, so they are refused like any failed evaluation.

## The GPU preview (#497): `--preview-pictures` and `--preview-live`

Two options add the band "The GPU preview: the part drawn before it is computed" (see [scene.md](scene.md), "The GPU
preview"). Either may be given alone.

```
PREVIEW_SPEC_OUT=/tmp/preview npx mocha --no-config --timeout 600000 test/testPreviewDraw.cjs -g "5 settings"
npm run check-page -- --texts texts.json --out index.html --before "$BEFORE" --gate-log gate.log \
  --preview-pictures /tmp/preview --preview-live test/fixtures/check-pages/411/batten-bracket.graph.json \
  test/fixtures/batten-bracket-holes.graph.json:t2,t5,t8,rw2,L60
```

- **`--preview-pictures <dir>`**: the pictures `test/testPreviewDraw.cjs` writes when `PREVIEW_SPEC_OUT` names a folder:
  at each of its settings of the batten bracket fixture, the preview as the owner sees it (dimmed) beside the exact
  part's view mesh from the same camera, with the pixels that differ in red on the exact part, and the counts (the
  part's pixels, those that differ and why, those further than 2 px from an edge). The page shows both pictures cropped
  to the part, with a red ring drawn round each red pixel so that one pixel can be seen on a phone. The counts are the spec's, and the
  page script counts the red pixels again (where `<output>.diff.png` is not `<output>.exact.png`): a folder whose count
  disagrees with its pictures, or whose reasons do not add up, is refused (`previewBand` in build.mjs).
- **`--preview-live <doc.graph.json[:output]>`** (a document inside the repository, its first output when none is
  named): a panel that draws the document's preview in the reader's browser with `createPreview` (WebGL 2), under the
  word "Preview", with one slider per number input (the same inputs and ranges as the configurator's). Each change
  runs `Graph.previewTree` and `PreviewPlans.plan` in the page and hands the plan to the drawing: no solid is built,
  no Boolean is run, and the exact part is never built by this band. Below the picture the panel says what the last
  change sent (numbers alone, an outline's display mesh, or the shader), what it took on the reader's device (the
  operands, the plan, the hand-over to the GPU), and how far apart the frames were while a slider was dragged. The
  picture turns by dragging it. Values the exact part would be refused at show the refusal and keep the last picture.
  This build's library and the drawing adapter (with three.js) are bundled into the band's script (preview-page.mjs),
  so the panel needs no network; the band's data is the document as it is in the repository, and no mesh. A document
  whose tree has no GPU preview is refused when the page is built, with the tree's reason.

`test/testCheckPagePreview.cjs` builds the band on hand-made pictures (a right count accepted, a wrong one and reasons
that do not add up refused) and opens a page with the live panel in headless Chrome with no network: the bracket is
drawn, the hole's slider sends numbers alone and the picture uncovers pixels, the length's slider sends an outline and
the part covers more.

Limits: the time the panel shows is the page's own (computing and submitting a frame, and the gap between frames); it
does not wait for the GPU to finish a frame, so on a device whose GPU is the slow part the gap between frames is the
number to read. The pictures are drawn by headless Chrome on SwiftShader, a CPU: they show what is drawn, not how fast.
The panel has one build (no
before side: main has no preview). Documents with a part that has no formula (a round, a shell, a sweep) cannot be
shown live.

## The scene (#194): `--scenes` and `--scene-file`

Two options show the scene, the engine's meshes as a plain glTF 2.0 file (see [scene.md](scene.md)). A page built
without them is the page the script built before they existed.

`--scene-file <doc.graph.json>` (a document inside the repository) adds a band, "The scene, as a plain glTF file read
without nurbs-ts": the document's scene (the view part of every output, merged) as three downloads that are exactly the bytes
`Scenes.toGlb` and `Scenes.toGltf` give, `<name>.glb`, `<name>.gltf` and `<name>.bin` (the `.gltf` names the `.bin` as its
buffer), their sizes, a file input that opens a `.glb`, or a `.gltf` with its `.bin`, and a small 3D view of the file. That
viewer is `scripts/check-page/scene-viewer.mjs`: three.js's own `GLTFLoader` and `OrbitControls`, bundled by esbuild into
the page as a data URL, plus a face-name lookup written from `scene.md` alone. It draws the faces with their edges and
seams, and names the face under the pointer or the finger, read from the file's `_FEATURE_ID_0` and the property table of
`EXT_structural_metadata`. It contains no nurbs-ts code: `build.mjs` refuses a bundle with an input under `src/` or
`dist/`, and `test/testScenePage.cjs` runs the bundle in Node against the library's files. The band loads nothing from the
network (the parts viewer above it still loads three.js r128 from cdnjs): the viewer's loading manager refuses any resource
URL but `blob:` and `data:`, so a file that names an external buffer or image is refused, naming the URL, before any fetch.
The `.gltf` names its `.bin` by an encoded URI (`part%25.bin` for `part%.bin`), while the download keeps the plain name. Only
the latest file picked is drawn: an earlier one that finishes or fails later changes nothing, and a scene that is replaced has
its geometries, materials and textures disposed.

`--scenes` adds a table, "Scenes, per document": a row for the analysis mesh and one for the view mesh of every output
given, each a glTF part (taken from the scene the engine's reply carries, through `EngineClient.local()`, and said by the row's `source`
"engine"; a build whose engine sends no scene makes it with `Parts.of`, `source` "Parts.of"; the vase's downloadable files are taken the
same way), with its counts (triangles, the engine's vertices and the scene's after the
split per face, faces, edge and seam segments, the size of the `.glb`) and five results. Each is computed from the built
`dist/`, shown as a tick, or a cross with its reason, or "not compared" with why:

- **One face name per triangle**: the three vertices of every triangle carry one feature ID, below the property table's
  count, which equals the number of names.
- **Bytes the editor gets**: the part's positions, drawn normals and face names equal, bit for bit, what the engine of
  the `--before` build sends the editor, split as the editor splits it (`test/support/editorSplit.cjs`). Without
  `--before`, the engine's mesh is used when its digest is the one recorded in `test/fixtures/engine-meshes.json`; else
  the result is "not compared".
- **Every corner's exact normal**: the normal the scene keeps for each triangle corner equals the engine's `normal` array
  for that corner, bit for bit (`cornerNormalsDiffer`, the tests' one definition).
- **Saved and read back**: the `.glb`, and the `.gltf` with its `.bin`, read back give every accessor's bytes and every
  other field as written, and writing again gives the same bytes.
- **Valid glTF**: the Khronos glTF Validator reports 0 errors on the `.glb`. The page lists its warnings and informations
  by code.

Beside them, as information and never as a result, the table counts the corners whose own exact normal differs from the
normal drawn at their vertex (the drawn normal is one per face and vertex, as the editor draws it) and their largest angle.

Limits: the table compares with the engine of the `--before` build, so it says nothing about a mesh that both sides compute
wrongly. The validator does not know `EXT_mesh_features` and `EXT_structural_metadata` (it reports
`UNSUPPORTED_EXTENSION`), so it does not check them; `test/testScene.cjs` checks their rules. The viewer draws materials as
glTF says them, not the band and motif looks. An output whose mesh cannot be packed is recorded with its message.

The output is one self-contained HTML file (three.js r128 comes from cdnjs for the parts viewer). It is published privately for the owner,
and **the pull request links it on the first line of its body**, as `🔍 **[Check page: <short, clear title>](<link>)**` (the owner's
decision of 2026-12-14: a phone folds a long description), and again in its "Check" section.

## The speed table (#194): `speed.mjs` and `--speed`

Since #371 (the owner's decision of 2026-12-14) a pull request's check page no longer needs this band, and a pull
request no longer waits for the table: speed is proven every night on main, with this same tool and method ("Speed is
proven every night", below), and a slowdown found there is never accepted, only fixed. The band stays for a change
whose cost the owner wants to see before merge, and for finding the cause of a slowdown.

A change that adds work to every edit says what the work costs. `node scripts/check-page/speed.mjs --before <root> [--root
<root>] [--runs N] [--only <title>] --out speed.json` measures, for each of the editor's samples (`editor/samples.ts`), the
time from an edit to the reply that redraws the picture, before (`--before`, a build of main as it was before the change) and
after (`--root`, this build), and `--speed speed.json` on the page script adds the band "Speed: what the scene costs". Like
the other measurements it refuses a dirty tree and a stale `dist/`, and it refuses fewer than 8 runs or an odd count:
each build must run first in as many runs as the other (the owner's decision of 2026-12-12 on #194). 42 runs is the
tool's default (`--runs`), the count this phase's tables used.
`--gc predictable|single|v8` (the garbage collector's schedule in both builds' processes, `predictable` by default),
`--pause <ms>` (before each edit of either build, 50 by default), `--processes <n>` (the pairs of new processes each
sample's runs are split over, 21 by default) and `--settle on|off` (an untimed edit of the same process before each timed
one, on by default) are explained in "How speed is measured", below, with the self-test that runs
before any verdict and refuses the run when the order or the processes move the times.

How it measures:

- In Node, the engine as the editor drives it: per sample and build, one `Engine` served on a real `node:worker_threads`
  `MessageChannel` and one `EngineClient` on the other end, kept across the runs of one pair of processes as an editing
  session is (each sample's runs are split over 21 pairs of new processes, "How speed is measured"). The time runs from
  sending the edited document to receiving the `result` reply (or the `shelf` reply, for a document whose `view.shelf` is set,
  as the editor sets `SHELF`), with the script's own recording of each reply taken out.
- Each run edits the document to a value never evaluated before: the first `number` node's value times 1 + k/1000 for run k
  (or, when that does not change the mesh by every factor used, the first number of the nodes that does), so the engine's cache
  never answers the whole request; the script checks beforehand that every edit gives a mesh no other edit gives. A document
  whose geometry is written in text (the freeform vessels of the pottery sample are profiles such as `"17 0; 23.2 3.9"`) has no
  such number: `--only <title> --edit <path>` names one by hand, and the first number written in that text is the one
  multiplied. The page says when an edit was named by hand. Before any run, each build's session warms its engine up
  once (the owner's decision of 2026-12-12 on #194, as the browser's timings warm their pages up): `WARMUP_DOC`, a box and
  a cylinder that every build makes, is evaluated once as a shelf and once as one output, on a view of its own, untimed
  and not counted in the scene's time (each row records it under `warmup`, with the scene time it added: none). Two warm-up
  runs of the sample per build are then dropped; then the builds alternate (before then after on even runs, after then before on odd runs), so
  that drift falls on both, each build first in half of the runs. The page shows the median and the 25th to 75th percentile of the runs.
- The scene's share is measured inside each run, on the after build only: `Parts.lines` and `Parts.of` (which calls
  `Scenes.part`, the glTF scene as built: the edges, the split per face and its normals, the corners whose exact
  normal is not their vertex's, the feature IDs and materials, the JSON and the buffer) are wrapped with timers, and so are
  `KeptScenes.copy` and `KeptScenes.surfaces` (an output the edit left unchanged is sent as a copy of the scene the engine
  kept, once its surfaces are checked: that is the scene's time on such an output), and the run's share is the time
  spent in them until the redraw reply over the rest of that same run's time. It is shown for information: it does not
  count the memory the building leaves to collect, nor the hand-over.
- The verdict per sample (D-07, read by the owner on 2026-12-11 as the whole edit) is what the after build adds, balanced
  over the order the builds ran in (the owner's decision of 2026-12-12 on #194; `balanced` in speed.mjs): the median of the
  paired differences (after minus before, run by run) of the runs where the before build ran first, and the same of the
  runs where the after build ran first, averaged, over the median of every before run; at most 5%. Why: when the order moves
  the times, the paired differences form two clusters, one per order, and the median of all of them lands on the inner edge
  of one cluster or the other, swinging with the noise (with 9 and 21 runs, one or two small samples went over 5% that
  way, and back under at 41). With a first-run cost `e` common to both builds, the before-first differences are about
  `d + e` and the after-first ones `d - e`, so the mean of the two orders' medians is `d` whatever `e` is, and the median
  within each order keeps a stray run from moving it. What the order effect of this phase was, why the estimate alone was
  not enough, and how the tool now removes it and checks that it is gone, is in "How speed is measured", below. Each row
  records and the page shows both orders' medians (`orders.beforeFirst` and `orders.afterFirst`: the number of runs, each
  build's median, the spread of the paired differences, and its own added share, whose mean is the verdict), and the log
  prints them. The scene's share and its time (`share.balanced`, `sceneMs.balanced`) are balanced the same way: the mean of
  the two orders' medians. The page script checks each row's added time and orders against its runs and refuses a
  speed.json that disagrees (`speedData` in build.mjs). Each build runs in
  a Node process of its own (`speed-child.mjs`), and each sample's runs are split over 21 pairs of new, short-lived
  processes (the owner's decision of 2026-12-13 on #194, issuecomment-7671671985, replacing the long-lived process per
  build of 2026-12-11): with both builds in one process they share one heap, and collecting it slowed both and inflated the after build's extra memory (#194: the pottery sample's edit took
  26 s in one process and 16 s alone, and the after build added 19% against about 4%). The page also shows the spread of
  the paired differences, so that the noise level is in view.
- The same runs check that every `ArrayBuffer` reachable from every reply (a scene's buffers, and the flat arrays of a build before the scene) is in the
  reply's transfer list, once, that no listed buffer is one no field reaches, and that each reads 0 bytes after the post: the
  tick "handed over, not cloned". A failure names the reply and the field. The bytes handed over are those of the replies up to
  and including the redraw reply, in the run that is the middle one by total bytes (so that the scene's bytes and the rest add
  up to the total shown).

`--apps viewer` measures the viewer's examples instead (`--apps editor,viewer` both), on `--root` alone: their scene is
written by the viewer's own worker (`viewer/worker.ts`, bundled against the built library and run with a stand-in `self`,
as `test/testViewerScene.cjs` runs it), and there is no build before the phase that wrote one, so only the scene's own time
is measured: the time in `ViewScene.of` and `Scenes.transfer` per answer. First every example is answered once, untimed,
before any is timed (the warm-up, recorded under `viewer.warmup`; without it the first example, the exact circle, paid for
compiling `ViewScene.of`: 0.19 ms against 0.024 ms timed after the other curves), then 2 warm-ups and `--runs` timed answers
per example.
It goes under `viewer` in speed.json, and the browser's band (below, `--time`) divides it. Each editor row also keeps the
scene's own time per run (`sceneMs`); for a row written before it did, `sceneMsOf` recovers it from the run's share and time.

Limits: this is Node on one machine, not the browser (the browser's time is `screens.mjs --time`'s, below). The per-face split is moved, not added: when the editor draws the scene's split instead of splitting on the page, the
page's own split goes away, and this measurement does not subtract it. The share is not the whole cost of the scene: it
times the scene's building only, and the memory that building leaves to collect, the transfer and the reading fall outside
it (#194: on the pottery shelf, a share of 2.94% beside an edit 19% slower than before). They show in the "After minus
before" column, which the page gives in ms and as a percentage of the before time, with the spread of the paired runs. The numbers are of the machine and Node version the page names.

## How speed is measured (#194)

This section is for whoever runs the next speed check. It says what the tools do, what each step guards against, how to
read the result, and what it costs. It applies to `speed.mjs` (Node) and to `screens.mjs --time` (the browser). The
evidence is from plan 02-08 (2026-12-12): the data and the scripts are under `.planning/phases/02-scene/02-08-run11/`,
`-run12/`, `-trace11/` and `-trace12/` (the experiments: `aa.mjs`, `st.mjs`, `pot-cpu.mjs`, `ab.mjs` and the scripts and
logs named below), `-run13/` (the first table with the self-test, which found the fourth effect below), and `-run15/` and
`-run16/` (the final tables) on the milestone branch `claude/m1-phase2-plan`. An "A/A run" below is the after build timed against a copy of itself,
exactly as two builds are timed: any difference it reads comes from the tool or the machine.

### The method, step by step

1. **Two builds, each in a process of its own.** The build before the change and the build after it each run in their own
   Node process (`speed-child.mjs`), or their own Chrome. In Node each process lives for one pair's runs only (step 4),
   and keeps one editing session across them, as the editor does; in the browser each build's Chrome lives for one
   sample. *Guards against:* two builds sharing one heap, where collecting it slows both. In one process the pottery
   edit took 26 s against 16 s alone, and the after build seemed to add 19% instead of about 4%.
2. **A warm-up, then two discarded runs.** Each session first evaluates `WARMUP_DOC` once, untimed; then each build runs
   two discarded edits of the sample. *Guards against:* the first build to reach a code path paying alone for compiling
   it (the viewer's exact circle paid 0.19 ms against 0.024 ms before its warm-up).
3. **Pairs in alternating order, an even count.** Run j is a pair: before then after when j is even, after then before when
   j is odd. The count must be even and at least 8 (`--runs`, 42 by default, as the tables of this phase), so that each
   build runs first in exactly half of the pairs. *Guards against:* a drift of the machine (heat, another program) falling
   on one build only. The browser takes turns in another order with the same halves, the Thue-Morse sequence (below, "The
   browser's run order"), because a worker there collects every 2nd or 3rd edit.
4. **Many pairs of short-lived processes per sample** (`--processes`, 21 by default, the owner's decision of 2026-12-13
   on #194, issuecomment-7671671985, which replaced the long-lived process per build of 2026-12-11: 42 runs are 21 pairs
   of new processes with 2 runs each, one in each order, each pair warmed up and with its own two discarded runs). *Guards against:* two
   processes of one build differing in speed for their whole life, which no number of runs inside them averages out
   (below).
5. **A new value on every edit.** Run k multiplies the edited number by 1 + k/1000, and the tool first checks that every edit
   gives a mesh no other edit gives. *Guards against:* the engine's cache answering the whole request.
6. **A collection schedule that does not follow the clock** (`--gc`, `predictable` by default: each child runs with V8's
   `--predictable-gc-schedule`). *Guards against:* the order effect traced below. The flags each child really ran with are
   recorded in every row (`flags`).
7. **A short pause before every edit, in both builds alike** (`--pause`, 50 ms by default). *Guards against:* the same
   effect when V8's own schedule is used (`--gc v8`); with the predictable schedule it changes nothing, and is kept as cheap
   insurance.
8. **A settling edit before every timed edit** (`--settle`, on by default): the same process first makes an untimed edit,
   to a value of its own (after every warm-up and timed value; its mesh is checked distinct with the others), and the
   timed edit follows it. Every timed edit then has the same history, whatever the order. *Guards against:* the pages the
   other process takes back (the fourth effect, below). It doubles the edits of a sample.
9. **The tool's own checks make no garbage in one build only.** Each run's fingerprint (to check that every edit gives a
   new mesh) digests the scene's JSON and its buffers as they lie (`sceneDigest`), and the corner-normals check reads the
   glTF JSON (`keepsCornerNormals`). *Guards against:* the after build's process collecting, in its next timed edit, what
   the tool made after its last one (below).
10. **The self-test, before any verdict.** The tool first times the after build against itself on every sample whose edit
    takes under a second (on the sample itself, with `--only`), with the same runs, pairs of processes, schedule, pause and
    settling edits as for two builds, both copies timing their scene. Each order must read within
    `SELF_TEST_TOL` (3%) of 0%. If one does not, the run is refused with the reason and no verdict is written, and the page
    refuses a speed.json or times.json without a passing self-test. *Guards against:* an order effect that the balanced
    estimate cannot cancel, on this machine, on the day of the run.
11. **The balanced estimate.** The verdict is the mean of two medians, over the median of every before run: the median paired
    difference (after minus before) of the pairs where the before build ran first, and the same of the pairs where the after
    build ran first. With an order cost `e` common to both builds, the first is about `d + e` and the second `d - e`, so their
    mean is `d` whatever `e` is; the median within each order keeps one stray run from moving it. The estimate cannot cancel
    a cost that differs between the builds, which is why the self-test comes first. A row passes at 5% or less.

### The order effect found in plan 02-08

**Seen (2026-12-12).** "507: rim and spoke", a 160 ms edit, read 3.66% in run 11 and 7.89% in run 12, both with 42 runs and
the balanced estimate, although the code between them only lost work. Its two orders disagreed widely:

| Run | Before first | After first | Balanced |
|---|---|---|---|
| 11 (e21b29b) | -7.34% | +14.67% | 3.66% |
| 12 (71058ad) | -1.79% | +17.57% | 7.89% |

Earlier, with the median of all pairs, the same row had read 2.00% (9 runs), 5.88% (21 runs) and 1.39% (41 runs).

**Two effects, one cause.** In the alternating order, the first build of each pair ran just before (it runs twice in a
row), while the second sat idle through the other build's edit. So the two places in a pair have different histories in
time. V8 schedules its garbage collection partly by the clock: by how fast a process allocated per millisecond, by how long
it sat idle, and by what it does while idle. The history therefore changed how much collecting fell inside an edit:

- *Straight after itself (short edits).* A/A runs of rim and spoke, 22 runs (`02-08-trace11/aa.mjs`): runs that came
  straight after their own process's last edit took 178 ms; runs that came after the other process's edit took 154 to
  160 ms. V8's trace (`--trace-gc`, `marks.mjs`) showed that 16 of the 21 back-to-back runs began with a marking cycle still
  in progress, against 0 of the 23 others. A cycle still running at the end of an edit finished 30 to 54 ms later
  (`tails.mjs`), and main-thread collection inside a run took 7.1 ms back to back against 2.0 ms otherwise (`'gc'`
  performance entries).
- *After sitting idle (long edits).* A/A runs of "Fern sprout" (600 ms) and "Art nouveau vase" (2 s): runs after the other
  process's edit were 5 to 7% slower than back-to-back ones (fern 612 against 651 ms, vase 2070 against 2177 ms), with more
  main-thread collection (fern 31.6 against 53.8 ms). This is the "before first +4%, after first -5%" pattern of every long
  row in runs 11 and 12.

The after build allocates more per edit (it builds the scene), so neither effect was the same size for both builds, and
the balanced estimate could not cancel them. That is how rim and spoke reached 7.89%.

**The fix, and the check.** With `--predictable-gc-schedule` ("fixes heap growing, idle, and memory reducing behavior", in
V8's own words), collections follow the allocations alone, and both effects went away in A/A runs:

| A/A, 22 runs | V8's schedule, no pause | 50 ms pause | Predictable schedule, no pause | Predictable, 50 ms pause |
|---|---|---|---|---|
| Rim and spoke, back to back / after the other | 178 / 154-160 ms | 158 / 164 ms | 176.7 / 177.4 ms | 176.2 / 177.1 ms |
| Rim and spoke, before first / after first | -13.28% / +11.79% | +2.82% / -3.87% | +0.55% / -0.04% | -0.44% / -1.83% |
| Fern sprout, before first / after first | | +5.82% / -7.25% | +0.40% / +2.51% | |
| Vase, before first / after first (42 runs) | | +5.03% / -6.10% | | -1.52% / +0.69% (22 runs) |
| Tulip lamp, before first / after first | | -1.61% / -0.27% | | -1.14% / -0.38% |

The self-test's A/A data at the predictable schedule and a 50 ms pause, 42 runs over 3 pairs of processes, two rounds on
every sample under a second (`st-all.sh`; before first / after first): box less a cone +1.53% / -0.72% and +0.01% /
-0.56%; helix frames -0.30% / -0.07% and +0.67% / +0.29%; rim and spoke +1.59% / +2.29% and -2.94% / -3.38%; crank
+1.29% / -0.50% and +2.00% / +1.67%; wall bracket -0.33% / -0.52% and -0.01% / -0.08%; fern sprout +0.34% / -0.24% and
+0.05% / -0.27%; six windows -2.47% / -0.39% and -0.24% / -0.47%; tulip lamp +0.31% / +0.79% and +0.09% / -0.31%. Every
order was within 2.5% of 0% except rim and spoke's second round, which the next paragraph explains.

**A third effect: two processes of one build.** With the schedule fixed, a self-test of rim and spoke still read +4.51%
before first and +4.59% after first: both orders the same way, so not an order effect. The second copy was slower for its
whole life. Pair by pair (`st-save.mjs`, 7 pairs of 6 runs), the two copies of one pair differed by -3.1% to +5.7%. This
is the variation between executions that Kalibera and Jones describe as a level of its own: more runs inside the same two
processes do not average it out, new processes do. Over the same 42 runs of the rim and spoke self-test:

| Pairs of processes | Balanced readings (one per self-test) | Largest order reading |
|---|---|---|
| 1 (runs 11 and 12 used this) | 4.55% (three earlier ones, with single-threaded collection: 0.10% to 0.53%) | 4.59% |
| 3 pairs of 14 | 1.94%, -3.16% | 3.38% |
| 7 pairs of 6 | -0.92%, 1.99%, -3.36%, -0.46%, 1.70%, -0.80% | 3.96% |
| 21 pairs of 2 (the default) | 0.09%, 0.37%, 0.21%, 0.66% | 0.81% |

The same applies to the table itself: with one pair, a row's verdict carried its two processes' difference. With 21
pairs it carries their average.

**Ruled out, and why:**
- *The processor's clock, efficiency cores and thread placement.* Keeping another core busy all the time did not change
  either effect (fern A/A with a spinning process: +7.09% / -6.28%; rim and spoke with no pause: back to back 177 ms against
  161 ms). Keeping each waiting process itself busy between its edits (spinning in 1 ms slices) changed nothing either.
  Strictly alternating runs (each process always after the other) removed the short-edit effect with no pause (A/A 0.81%
  and 0.75%), which points at the process's own history, not at the machine. The clock does matter for the pause: 100 ms
  or more of idle let the M5 slow down (an edit of 162 ms after 50 ms took 169 ms after 100 ms and 197 ms after 200 ms, in
  both builds alike), so the pause stays short.
- *The shared caches.* Sweeping 256 MB through the parent before every edit, which evicts what the caches held, changed
  nothing (fern +6.52% / -6.94%).
- *File access and module loading.* Each child loads its modules once, and the warm-up runs before any timed edit. The
  effect was the same in the last pairs of a 42-run sample as in the first.
- *A child's start overlapping the last child's exit.* In those experiments the two processes of a sample lived for the
  whole sample, and the effect ran through all 42 pairs. `apart` now waits for each child to have exited before the next sample starts anyway.
- *One part of the collector alone.* Turning off concurrent marking, concurrent sweeping or the parallel scavenge one at a
  time left the short-edit effect in place (back to back 179 to 187 ms against 157 to 163 ms); so did V8's memory reducer
  (`--no-memory-reducer`, fern +6.15% / -7.05%) and a fixed young generation (`--min-semi-space-size=16
  --max-semi-space-size=16`, fern +8.88% / -8.63%). `--single-threaded-gc` alone reduced the short-edit effect but left
  the long-edit one (fern +6.55% / -0.67%), and a pause of one second only halved it (fern +3.14% / -3.58%).

### A fourth effect, found by the self-test: the pages the other process takes

**Seen (run 13, 2026-12-13).** The first table with the self-test refused the pottery shelf: the build against itself read
+28.47% before first and -31.05% after first. Every other sample's self-test passed. One pair of processes, 8 runs, read
the same (+31.82% / -31.40%, `02-08-trace11/pot.sh`).

**Cause.** Run by run (`pot-cpu.mjs`, which records each timed edit's processor time, system time, page faults and
context switches), the edits that came after the other process's edit took 2148 ms, against 1494 ms back to back. They
had 486 655 minor page faults against 56 033, and 1764 ms of system time against 144 ms; the processor time of the work
itself was the same. A process frees memory and keeps the pages for its next edit; while it waits, the other process's
edit (the pottery shelf allocates hundreds of MB an edit) makes macOS take those pages back, and the waiting process
faults them in again, page by page, in its next edit. A pause of 3 s before every edit changed nothing (+30.65% /
-30.65%): the cost comes from the other process's memory, not from time. The memory compressor held none of the two
processes' pages (`top`: 16 KB), and the machine was not short of memory (64% free).

**The fix.** The settling edit (step 8): every timed edit follows an untimed edit of its own process, which faults the
pages back in. The same A/A then read 1564 ms back to back and 1602 ms after the other, with about 100 000 faults in both,
and the tool's own self-test of the pottery shelf read +0.33% / +0.52% (2 pairs of processes, 8 runs).

### The tool's own garbage, and V8's own schedule

**The tool's checks.** Each run's fingerprint read the after build's scenes through `Scenes.parts` (engineHash's
`digest`), and the corner-normals check did again, for every mesh reply: each made every corner's normal as a new array
(36 bytes a triangle). That was done after each edit in the after build's process only (the before build's flat meshes are
digested where they lie), and its collection fell in the next timed edit. The fingerprint now digests the scene's JSON and
bytes as they lie, and the check reads the glTF JSON.

**V8's own schedule with the settling edit.** With the settling edit and V8's own schedule, rim and spoke's A/A read
-0.50% / -0.17% and fern's -0.06% / -0.34%, at the browser's absolute times (rim 155 ms, against 173 ms with the
predictable schedule). But box less a cone's A/A read +5.75% / +0.77%, and the same box B/A read 2.25% and then 6.90%
(`settle-v8.log`, `settle-v8b.log`). With the predictable schedule the same box B/A read 5.36% and 5.27%, both orders
within 0.2% of each other. The predictable schedule therefore stays the default.

### Box less a cone, rounded: the cut

Run 13 gave box less a cone 5.35% with a passing self-test, its scene's own share 4.80%. With the predictable schedule a
box edit takes 85 to 90 ms against 70 ms with V8's own: its young generation stays small and collects about 600 times an
edit, so what an edit allocates costs more than in the browser. Under it, the box's edges (`FaceEdges.lines`) took 2.83 ms
a request, against 0.92 ms with V8's schedule, `Scenes.part` 0.42 ms and the kept scene's copy 0.10 ms
(`02-08-trace12/scenecost.mjs`). Leaving the edges out altogether would save 1.5 to 1.9 ms (`var-noedges`), so the edges
alone are not the whole of it.

Two changes, both measured with the tool on this sample alone (working numbers, not the verdict): the tool's own garbage
above, and `Scenes.part` computing into working arrays kept from one part to the next (as `Meshes` packs into working
buffers) instead of about 5 MB of new arrays a request, made twice a request (the result's scene and its refined scene).
Every scene of every editor sample is the same, byte for byte (`samebytes.mjs`: 36 scenes, 0 differ). The old after build
against the new one read -0.49% on the box (28 runs over 7 pairs of processes); the before build against the new one read
3.93% (before first +4.23%, after first +3.63%, 42 runs over 21 pairs).

### The browser's run order: a worker that collects every 2nd edit

**Seen (run 16, 2026-12-13).** At 1c5e0f5, with the browser's self-test on box less a cone passing (-0.39% / +0.48%),
the viewer's "Appliance lid" read 13.88%: before first -6.16%, after first +33.93%. Over all 22 runs the means were
1273.3 ms before and 1284.1 ms after (+0.85%).

**Cause.** Each browser's worker made a slow edit, about 1.55 s against 1.08 s, at a fixed period of its own edits: in
run 16 the before build on its runs 3, 6, 9, ... and the after build on runs 2, 4, 6, .... The extra time is in the
worker's reply, so it is the worker's own work between edits, its garbage collection under Chrome's schedule. In run 5
(57d1242) the periods were the other way round (before every 2nd, after on 6, 12, 15, 18, 21), so the period comes from
the heap's state on the day, not from a build. The alternating order put a build's every 2nd run in one order alone: all
the after build's slow edits fell in the after-first pairs, two thirds of those pairs' differences were +500 ms, and that
order's median moved by 40%. The balanced estimate cancels a cost that the order adds to both builds alike, not one that
lines up with the order. The after build timed against itself on that sample read +0.48% before first and +40.66% after
first (balanced 20.57%): the self-test refuses it (`02-08-trace13/lid-aa.log`).

**The fix** (the owner's decision of 2026-12-13 on #194, issuecomment-7670186422): the browser takes turns in the
Thue-Morse order, before first in run j when the number of ones in j's binary digits is even: before, after, after,
before, after, before, before, after, .... Runs 2k and 2k + 1 always differ, so each build runs first in exactly half of
any even count. And t(2k) = t(k): the runs of every 2nd edit follow the sequence again, so they split between the orders
6 and 5 for 22 runs (every 4th and 8th likewise), where the alternating order put them 11 and 0. Every 3rd run splits
7 and 1, 1 and 6, 3 and 4 for 22 runs, by where it starts, where the alternating order split it evenly. The Node table
keeps the alternating order: its predictable schedule and settling edits give every timed edit the same history, and its
12 self-tests passed.

**What it fixes, and what it does not.** When both browsers' workers are periodic, as in run 16, their slow edits now
fall in both orders, and the pairs where both are slow, or neither, cancel: run 16's pattern (one browser slow every 2nd
edit, the other every 3rd) reads 0.10% in both orders, against +49.85% in one order before (testScreens). But each order
has 11 runs, an odd count, and a 6 and 5 split leaves 6 of one order's 11 runs slow when only one browser is periodic: that
order's median then lands on the slow side, in the Thue-Morse order as in the alternating one (a fake with one browser
slow every 2nd edit reads +50% in one order in both; slow every 3rd from run 1 or run 2, it reads +50% in one order in the
Thue-Morse order and 0.2% in the alternating one). The median of an order of which about half the runs are slow is
decided by one run either way, whatever the order. This is written as a limit below.

**The check.** Run 16's recorded runs, read in the Thue-Morse order (`02-08-trace13/reorder.mjs`, valid because the slow
edits come by each worker's own count, not by the order): Appliance lid -4.72% (-3.93% / -5.50%), and its A/A +0.95% /
+3.08%. Measured in the new order, the after build against itself on Appliance lid read -0.18% before first and -0.38%
after first (22 runs, 6d16eb1, `02-08-trace13/lid-aa-tm.log`), although its two browsers' medians were 1301.3 ms and
1100.7 ms: both browsers were periodic, and the paired differences cancelled in both orders.

### Why these settings

- The browser takes turns in the Thue-Morse order (the owner's decision of 2026-12-13, issuecomment-7670186422) because a
  worker's garbage collection every 2nd edit lined up with the alternating order (above). It keeps the property the owner
  asked for, each build first in exactly half of the runs, and its limit is written below.
- `--settle on` is the default because it is what removed the fourth effect, and with it every timed edit of a pair has
  the same history. It doubles the edits of a sample.
- `--gc predictable` is the default because it is the only setting that removed both effects, and the only one that kept
  the box's two orders together once the settling edit was in (above). `--gc single` (the same with
  `--single-threaded-gc`) read the same and made the heavy edits slower (fern 800 ms against 668 ms). `--gc v8` keeps
  V8's own schedule, for comparison only.
- The pause is 50 ms: enough for a marking cycle left running to finish under V8's own schedule (30 to 54 ms in the trace),
  and short of the 100 ms at which the processor starts to slow down. With the predictable schedule it changed nothing.
- 21 pairs of processes because 3 and 7 pairs still let one self-test of rim and spoke read more than 3% off 0% (above),
  and 21 brought it within 1%. It costs about 3 s per pair for the two new processes and their warm-up, and the two
  discarded runs of each pair.
- `SELF_TEST_TOL` is 3%. At the chosen settings, the self-tests read within 2.5% of 0% in every order but one (on 3 pairs,
  before 21 pairs were chosen) and within 0.81% on rim and spoke over 21 pairs. The effects it must catch read 4.5% to 13%
  (one pair of processes, or V8's own schedule). And it stays below the verdict's 5%, so that an order effect it lets
  through cannot by itself carry a row from 2% to over the limit.

### How to read the result

- Under each row's verdict the page shows both orders: "before first (21 runs): b -> a ms, +x%" and the same for after
  first. In a healthy run they agree within the noise. When they disagree by much more, the order moved the times.
- At the top of the band, the self-test's line gives, for each sample tested, how far from 0% each order read when the
  build was timed against itself. That is the noise floor of the run: a verdict closer to 5% than this is not decided by
  the measurement.
- The verdict passes at 5% or less. In Node the scene's share is shown for information; in the browser it counts too.
- "After minus before" is the plain difference of the medians, with the spread of the paired differences beside it. It is
  noise when it is within that spread.

### How to run it, and how long it takes

```
# Node, one sample per invocation: each runs its own self-test (the build against itself) and then its table row,
# 42 runs over 21 pairs of processes, each timed edit after a settling one (about 5 hours for the 12 samples)
node scripts/check-page/speed.mjs --before "$BEFORE" --only "Box less a cone, rounded" --out out/speed-box.json
# the pottery shelf: name its edit (its first vessel's height, as scripts/speed/select.mjs does), and use 3 pairs of processes
node scripts/check-page/speed.mjs --before "$BEFORE" --only "Pottery of ancient Italy, by period and form" \
  --edit nodes.EBA_cup_section.sketch.params.H --processes 3 --out out/speed-pottery.json
# the viewer's scene times (a few minutes)
node scripts/check-page/speed.mjs --apps viewer --out out/speed-viewer.json
# The browser, in the Thue-Morse order: its self-test on the quickest editor sample, then every sample of both apps
# (about 55 minutes)
node scripts/check-page/screens.mjs --app editor,viewer --before "$BEFORE" --time 22 --scene-times out/speed.json \
  --timeout 1800 --out out/times
npm run check-page -- --texts texts.json --out index.html --speed out/speed.json --times out/times/times.json ...
```

One sample per invocation, because without `--only` the search for an edit (`findEdit`) also tries the numbers of the
pottery shelf one by one, none of which changes its mesh: it had not finished after 15 minutes (and 4 GB) on 2026-12-12. The
per-sample files of one commit and settings are joined into one speed.json for the page, every row and every self-test
in it, with the viewer's part (plan 02-08 did it with `.planning/phases/02-scene/02-08-run13/merge-speed2.cjs`).

The tools refuse a dirty tree, a stale build, an odd run count or fewer than 8 runs, and a failing self-test. Run one sample
with `--only "<title>"`; the self-test then runs on that sample alone. Keep the machine as quiet as you can: close the
browser and the editor, and record the load and the swap with the run (`sysctl -n vm.loadavg vm.swapusage` on a Mac).

### Known limits

- **The predictable schedule is not the browser's.** With it, the heap grows by a fixed factor, so V8 collects more often
  than in the editor's worker: rim and spoke took 177 ms against 157 ms, the vase 2210 ms against 2070 ms. The Node verdict
  is therefore a little harsh on an after build that allocates more. The browser band (`--time`) runs Chrome's own schedule
  and is the measure of what the user waits for.
- **Variation between processes is averaged, not removed.** 21 pairs of processes bring the self-test of rim and spoke
  within 1%, but a sample whose processes differ more would need more pairs. The self-test's line on the page is the floor
  of each run: a verdict closer to 5% than the self-test is to 0% is not decided by the measurement.
- **The pottery shelf** (17 s an edit before the phase) runs with `--processes 3` in this phase's final table: each new
  process first evaluates the whole shelf (about 2 minutes), and its Node row, far below the limit, is for information
  (the browser band times it).
- **The settling edit measures each build in its steady state.** The cost of faulting freed pages back in, when another
  program has taken them while the editor waited, is not in the Node verdict. On the pottery shelf it was about 650 ms of
  a 1.5 s edit. The browser band, where the worker waits between edits beside the page, is the measure of that.
- **Which samples the self-test covers.** Run on all the samples at once, it covers those under a second; run one sample at
  a time (as above, and as this phase's tables), every sample has its own, the long ones included.
- **A browser whose worker alone is slow on about half its edits is not cancelled.** With 11 runs in each order, the
  Thue-Morse order splits a build's every 2nd run 6 and 5, and its every 3rd run from run 1 or 2 as 7 and 1 or 1 and 6: if
  only one browser has such a period, one order's median lands on its slow side and that order reads about +40% or -40%.
  The browser's self-test runs on the quickest editor sample only, so on another sample it is the row's two orders, shown
  under its verdict, that show such a case: they disagree by tens of percent. A slow before browser would make the row
  read low, so a row whose orders disagree like that is not decided by the measurement, whatever its verdict says.
- **The median reads the typical edit.** A slow edit every 2nd or 3rd edit of the same build is in the means but not in
  the medians; the medians and the verdict read the edit the user usually waits for.
- **One machine, one Node, one Chrome.** The numbers are of the machine the page names.

### References

- Tomas Kalibera and Richard Jones, "Rigorous Benchmarking in Reasonable Time", ISMM 2013 (ACM SIGPLAN International
  Symposium on Memory Management). The tools follow two of its points: measure after a warm-up, in a steady state, with many
  iterations within each process; and note that variation between processes (execution, in their terms) is a level of its
  own, which iterations inside one process do not average out. The second is why each sample's runs are split over 21
  pairs of new processes (step 4), where runs 11 and 12 had one process per build per sample.
- Axel Thue, "Uber die gegenseitige Lage gleicher Teile gewisser Zeichenreihen", Skrifter udgivne af Videnskabs-Selskabet
  i Christiania, 1912, and Jean-Paul Allouche and Jeffrey Shallit, "The ubiquitous Prouhet-Thue-Morse sequence", in
  Sequences and Their Applications (SETA '98), Springer, 1999: the sequence the browser takes turns in, and its
  properties t(2k) = t(k) and t(2k + 1) = 1 - t(2k).
- V8's flag list (`node --v8-options`): `--predictable-gc-schedule`, `--single-threaded-gc`, `--trace-gc`.
- Node's `process.cpuUsage()` and `process.resourceUsage()` (minor page faults, context switches), which `pot-cpu.mjs`
  reads around each timed edit.

## Opening a sample end to end (#541): `opening.mjs` and `--opening`

The table times edits; opening is timed apart, from the engine's own replies. Each run is a fresh Node process
(`--predictable-gc-schedule`) that loads a build's `dist/` and sends its `Engine` one evaluate request for every output
(`shelf: true`, what the editor asks for a shelf). Four moments are read, in the order the engine sends its replies
(`src/engine/Engine.ts`, `shelf`: every analysis mesh, the summary, then every view mesh):

| Moment | Reply | What it means |
|---|---|---|
| first piece | the first `part` | the first output on screen (its analysis mesh) |
| all built | `shelf` | every output built, each with its analysis mesh |
| first piece sharp | the first `part` with `refine` | the first view mesh: the engine sends none before every output is built |
| all sharp | `done` | every view mesh |

On the owner's Mac on 2026-12-17 (main 8d381ba, one run): the pottery shelf 4.31 s, 103.0 s, 104.0 s, 205.3 s; 507: six
windows (median of 3) 3.38 s, 11.1 s, 11.9 s, 15.2 s.

```
# tonight's two samples (the pottery shelf once, about 3.5 minutes; six windows three times, about 45 s), before and after
node scripts/speed/opening.mjs --root . --before "$BEFORE" --out opening.json
# one sample, a given number of runs on each build
node scripts/speed/opening.mjs --root . --before "$BEFORE" --only "Pottery of ancient Italy, by period and form" --runs 3 --out opening.json
npm run check-page -- --texts texts.json --out index.html --opening opening.json ...
```

With `--before`, each run opens the sample on both builds, the order alternating from run to run. `--opening` puts the
band "Opening a sample, end to end" on a check page: per sample, the four moments before and after and the change, a
slower one in red. The page computes each median again from the record's runs, and refuses a record whose medians differ
from its runs, or whose moments are not positive or not in the order above. Every track of #540 puts this band on its
check page. The band shows numbers, not a verdict: one run of a sample is one reading, without the self-test or the
balanced estimate of the speed table.

## Speed is proven every night (#371): `npm run speed:nightly`

**The owner's decision, 2026-12-14** (#371): the rule "no change may make an edit slower" stays, and no slowdown is
ever accepted. It is enforced after merge, every night: "no slowdown stays" replaces "no slowdown lands". A pull request
merges on `gate:fast` and its review; it does not wait for the speed table. Why: the table before merge took 3 to 4
hours per kernel pull request on a machine kept quiet, which blocked the work.

### What runs, and when

workbench.json's night job fetches main from GitHub and runs `wb nightly --ref origin/main` (the whole `gate:full`, test/README.md, on GitHub's main, not on the main checkout's local `main`, which nothing moves) and then, once it has finished,
never beside it, `npm run speed:nightly` in the nightly worktree (`.claude/nightly`, main as `gate:full` tested it).
`scripts/speed/nightly.mjs`:

1. **Waits for a quiet machine** (`scripts/speed/quiet.mjs`). While a gate, a build (`npm run build`, `tsc`), a test
   run (mocha, vitest, jest, c8), a headless browser, another repository's workbench job (`wb nightly`, `wb commit`, a
   held governor slot) or a native build runs, or the 1-minute load is half the cores or more, it waits, and says in the
   log which job it waits for. After `--wait` minutes (180) it refuses: nothing is timed, exit code 3, and the next night
   times these changes too. A heavy job that starts while a sample is timed stops that sample's processes; the sample is
   timed again from the start once the machine is quiet (3 times at most). The night job's own shell and the table's own
   processes never count.
2. **Builds** main (`--ref`, HEAD by default) and the last timed night's main, each in a detached worktree under the
   main checkout's `.claude/speed-nightly/` (`npm ci`, `npm run build`), kept while needed and removed afterwards.
3. **Chooses the samples** (`scripts/speed/select.mjs`). The coverage map (`scripts/speed/map.mjs`, `npm run
   speed:map`) records, for each editor sample, the source files its edit runs: each sample in a process of its own, as
   the table drives it, the document evaluated once, then V8's precise coverage (call counts per function) reset and
   two edits made to the number the table edits, by factors just past the table's own (1.087 and 1.088); a file counts when one of its functions ran during
   the edits, `dist/<p>.js` standing for `src/<p>.ts`. The map of tonight's main is made once per commit
   (`.cache/speed-nightly/map-<sha>.json`). A sample is timed when a file that changed since the last timed night is in
   its files in the map of either commit; the others are listed as skipped, with the reason. Every sample is timed when
   the map of either commit is missing, of another format or made at another commit, when shared code changed
   (`src/core/`, `src/engine/`), or when the build's settings changed (a `package.json`, the lock file, a tsconfig).
   A change outside the library (docs, tests, scripts) times no sample, except one missing from the maps.
4. **Times each chosen sample** with `scripts/check-page/speed.mjs --only <sample>`, the method of "How speed is
   measured", unchanged: its own self-test before the verdict, 42 runs over 21 pairs of fresh processes, the balanced
   estimate, `--predictable-gc-schedule`, a settling edit before each timed one (the pottery shelf with its named edit
   and 3 pairs of processes, as in "How to run it"). A sample whose self-test fails gets no verdict that night.
   Nor does a sample the before build does not draw (#461): every edit of the before build, as of the after, must give a
   mesh, a different one for each value. A build older than a sample's node type answers its edits at once with no mesh
   (beb3f043 and the sketched plate, the night of 2026-12-14: 0.2 ms against 55 ms, read as +24967%); the row then says
   "the before build … does not draw this sample", opens no issue, and the next night times it again. `speed:quick`
   skips such a sample the same way. The before build must also draw the same parts as the after build at every edit
   (#467): a shelf whose before build cannot build one part (a node type newer than it) still gives distinct meshes, as
   its other parts change, and would time a smaller shelf; the row then names the part ("at edit 1 of 44, it does not
   draw "B", which the after build draws"). The browser's band on the check page holds its editor rows to the same, from
   the parts the replies to the request that redrew carried, and shows such a row as "no verdict" with the same reason;
   its viewer rows are not held to it (the viewer's answers name no parts). A limit: a quality profile whose first answers
   carry no mesh (`viewing`, `export`) would draw no part; the editor and the table use `editing` and `moving`.
5. **Judges each row** (`scripts/speed/report.mjs`, `verdict`). A row is **slower** when both orders read slower and
   the balanced value is past its self-test's spread (how far from 0% the build timed against itself read, in either
   order), at any size: there is no 5% allowance at night.
6. **Opens an issue for a slower row**, labelled `perf` and `ready-for-agent`, with the issue form's headings: the
   sample, both orders and the balanced value against the self-test's spread, the run's settings, and the pull requests
   merged on main's first-parent line since the last timed night. Its body carries a marker
   (`<!-- speed-nightly sample="…" before=<sha> -->`), by which the next nights find it: while it is open, its sample is
   timed every night against the marker's baseline, and a row still slower is reported again on the same issue; a row
   no longer slower says so and closes it. The fix is a follow-up pull request, or a revert.
7. **Opens two samples end to end** (`scripts/speed/opening.mjs`, #541; "Opening a sample end to end" above): the
   pottery shelf (1 fresh process) and 507: six windows (3), on tonight's main, after a quiet wait. The log gives four
   times for each, beside that sample's last reading: `opening Pottery of ancient Italy, by period and form (73
   outputs, 1 run): first piece 4.31 s (was …), all built 103.0 s (was …), first piece sharp 104.0 s (was …), all sharp
   205.3 s (was …)`. They are read, not judged: no verdict, no issue. A heavy job still running when an opening ends voids
   that reading ("no reading: a heavy job was running when it ended"); one that fails, or takes over 30 minutes, is that
   sample's "no reading", and the night goes on.
8. **Records the night** in the main checkout's `.cache/speed-nightly/`: `latest.md` (the log), one line in
   `history.jsonl` (with the openings, `opening`), each sample's speed.json under `nights/`, and `state.json` (the last
   timed commit). The last timed commit moves to tonight's main only when every chosen sample got a verdict.

On the first night (no `state.json`), the baseline is `--before`, or main as it was 24 hours earlier on its
first-parent line. To see what a night would time without timing it: `npm run speed:nightly -- --plan`. A night with
nothing merged and no slowdown open times nothing, openings included: its numbers would be the last night's.

### The quick reading at push time

For a change under `src/` or `packages/`, `gate:fast` ends, after green tests, with a quick reading of the samples the
change touches against its merge base (`scripts/speed/quick.mjs`). It never fails the gate and is stopped at 120 s.
It skips itself, saying why, while a heavy job runs (the load is not read: the gate's own tests have just raised
it), when there is no coverage map yet, or when the build's settings changed. It builds the merge base once
(`.claude/speed-quick/<sha>`, with this tree's `node_modules` linked in, the 3 newest kept), picks the touched samples whose edit the map
times under 600 ms, quickest first, as many as fit, and times each with its self-test, 8 runs over 4 pairs of fresh
processes. It shows a large change (a few percent) at once; it is a hint, and the nightly table is the verdict.

### Limits

- **A slowdown is found the night after it merged, not before.** Until the night, main may be slower; the issue names
  the pull requests merged since the last timed night, so the cause is among them.
- **The map follows the code an edit runs, not all that can change its time.** A change to code the edit never calls
  but that changes the memory the process holds, or a change to the samples' documents, does not select a sample;
  shared code and the build's settings time every sample for that reason. A file whose functions only run at import,
  or only in the first evaluation, is not in the map, and neither is a file of constants alone (no function of it runs
  during an edit, though an edit may read its values): a change to such a file outside `src/core/` and `src/engine/`
  does not select a sample.
- **A busy machine delays the verdict.** A refused night, or a sample stopped too often, moves nothing: the next night
  times the changes of both. Workbench cannot yet keep other jobs from starting while the table runs; the table stops and
  restarts its sample instead.
- **The quick reading is noisy.** 8 runs over 4 pairs of processes read a self-test spread of a few percent; on this
  shared machine it is often skipped because another gate or browser runs.

## Pictures of the apps (#194): `screens.mjs`

A change that must not change what the editor or the viewer draws shows it with pictures: the 3D view of every editor
sample and every viewer example, before and after, with the number of pixels that differ (D-02 on #194: it must be 0).
The pictures are worth something only if the same build always gives the same picture (D-03), so that comes first.

```
npm run editor && npm run viewer
node scripts/check-page/screens.mjs --app editor --repeat 3 --root . --out shots
node scripts/check-page/screens.mjs --app viewer --repeat 3 --root . --out shots
```

`--repeat 3` shoots each sample three times, each time in a new browser, and fails the run, naming the sample and the
count, if any pixel differs between them. `--only <title or id>` (or `--only first`) takes one sample. `--diagnose` prints
what the browser reports instead of a picture (below). The pictures are `shots/<app>/<id>.<n>.png`.

### The browser: Chrome Headless Shell (#317)

The pictures and the browser timings run in Chrome Headless Shell, Google's test-only build of headless Chrome. It is a
plain executable, not an app, so on macOS it never shows in the Dock. Until #317 they ran in the installed Google Chrome
app, started headless, which bounced the owner's Chrome icon in the Dock for every picture and could leave ghost icons
behind. Install the shell once, into Puppeteer's cache (it needs no package in this repository):

```
npx @puppeteer/browsers install chrome-headless-shell@stable --path ~/.cache/puppeteer
```

Without `--path` the command unpacks it into the current folder, where `screens.mjs` does not look. The browser is
chosen in this order (`findChrome` in `screens.mjs`):

1. `--chrome <path>`;
2. the CHROME variable;
3. the newest shell in Puppeteer's cache for this machine (`~/.cache/puppeteer/chrome-headless-shell/<platform>-<version>/…/chrome-headless-shell`,
   by version number);
4. the newest in Playwright's (`~/Library/Caches/ms-playwright/chromium_headless_shell-<n>/…` on macOS,
   `~/.cache/ms-playwright` elsewhere).

With none of them, the run is refused with the install command above. It never falls back to the Chrome app: give
`--chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"` to use it on purpose. A record names the
browser that ran, its version and which executable it was (for example "HeadlessChrome/159.0.8154.59 (Chrome Headless
Shell)"), and the page shows it.

`--before-chrome <path>` (with `--before`) shoots the before side in another browser, to compare two browsers on the same
build. On 2026-12-14, at 183640f, the shell (159.0.8154.59) against the Chrome app (159.0.8154.58), on all 47 samples
(12 editor, 20 viewer, 15 playground): 0 differing pixels in every sample. The shell pictured twice, each time in a new
browser: 0 differing pixels in every sample too (the check page of #317). Before the generic fonts were set (below), the
20 viewer examples differed by 634 to 2225 pixels each, all in their text:

```
npm run editor && npm run viewer && npm run playground
node scripts/check-page/screens.mjs --app editor,viewer,playground --root . --before . --before-chrome "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --timeout 1800 --out out/shell-vs-app
```

How a picture is taken:

- Chrome Headless Shell (above), driven through the DevTools protocol, which the script speaks over Node's own
  WebSocket (no package). That WebSocket is a global from Node 22 on: on an older Node the tool refuses, naming the
  version, though the repository's own scripts run on Node 20. Every shot starts the browser on a fresh temporary profile, removed afterwards, with the
  debugging port chosen by the browser and bound to 127.0.0.1.
- WebGL is drawn by SwiftShader, Chrome's CPU implementation of the GPU, not by the machine's GPU: the flags
  `--use-angle=swiftshader --enable-unsafe-swiftshader` (below).
- The window is 1024 by 768 at device scale 1, light colour scheme, reduced motion. Every http(s) request is failed: the
  apps load their fonts from Google Fonts, and a font that arrives in one shot and not in the next would change the
  picture. The pictures therefore show the fallback font of the family the app names (the viewer's "Inter, sans-serif"
  falls back to the browser's sans-serif), on both sides of a comparison. On macOS every page gets the Chrome app's fonts
  for the generic families (`MAC_FONT_FAMILIES`: Helvetica for sans-serif, Times for serif and the standard font, Apple
  Chancery, Papyrus, STIX Two Math), whichever browser runs: the shell's own are Arial and Times New Roman, and with them
  all 20 viewer examples differed from the app's pictures by 634 to 2225 pixels, all in the label and the Re-frame button
  (#317). Other systems keep the browser's own fonts.
- The editor opens each sample from its link (`#g=` and `editor/storage.ts`'s `encode`), with no saved state; the viewer
  opens each example from its saved choice (localStorage `verb-viewer`, written before the page's scripts run).
- A picture is taken when the app has finished, seen from outside and with no change to the apps: a script that runs
  before the page's own wraps the page's `Worker` and records what is posted to it and what it answers, and the page's
  errors. The editor has finished when its engine has answered `done` (not superseded) to every evaluate request, one of
  them for the link's document; the viewer when its worker has answered the example asked. Then two animation frames, and
  the 3D view's element (the editor's `.view3d`, the viewer's `#stage`) is shot. It is shot again two frames later until
  two shots in a row are identical.
- The picture is of the 3D view alone: an element from outside the view that lies over or under its box is hidden
  (`visibility: hidden`) before the shot. Only the editor's large view has one: its toolbar, on the graph's side,
  overflows onto the 3D view (see "The pottery shelf" below).
- A page that still shows "Building", reported an error or an unhandled rejection, or has not finished after 10 minutes
  (`--timeout <s>`) is refused, naming the sample. The pottery shelf takes about 3 to 6 minutes, every other sample under
  10 s. One browser message is not counted as an error: "ResizeObserver loop completed with undelivered notifications",
  which says that some size notifications were put off to the next frame (the editor's shelf gives it); the shot waits
  for two identical pictures anyway.
- When the shots of a sample differ, the 3D view's markup (`.html`) and the whole window (`.window.png`) are written
  beside each picture, to trace the difference.

### The pottery shelf: what moved between runs, and what was done

On 2026-12-11 the first full run gave 11 of the 12 editor samples identical three times, and the pottery shelf ("Pottery
of ancient Italy, by period and form") differed: 39 pixels between its first shot and the two others. Further runs gave
three stable states (39, 109 and 147 pixels apart), each identical within a run of three shots. The differing pixels were
all along the shelf's labels, none in the 3D drawing. The whole window showed why: in the large view (which the shelf
turns on) the editor's toolbar overflows from the graph onto the 3D view and is drawn over its labels, and the toolbar's
sample menu was 358 px wide in some runs of Chrome and 362 px in others, which moved its edge over the labels. Why Chrome
gives the menu one width or the other was not found (it came with a heavily loaded machine, but not always). The fix is
on the tool's side: the toolbar is not part of the 3D view, so it is hidden before the shot (above); with it hidden, a
menu made 4 px wider moves no pixel of the shot. The editor's own layout is unchanged: a person sees the toolbar over the
large view, as before.

### Why the pictures stalled on 2026-12-10

Seen on 2026-12-10: headless Chrome "with SwiftShader" left the 3D view on "Building…" on every page, including one that
had rendered earlier that day. The flags that session used were not written down. Found on 2026-12-11, with Google Chrome
159.0.8154.58 on macOS (Apple M5), from what the browser itself reports (`--diagnose`: the console, the exceptions,
whether a `webgl2` and a `webgl` context can be made, and `SystemInfo.getInfo`'s GPU report), on the editor's vase:

- The cause is when the picture is taken, not SwiftShader. Chrome's own one-shot `--screenshot` shoots the page as soon as
  it has loaded, before the engine's worker has answered: the picture shows "Building…" and an empty grid, every time.
  Adding `--virtual-time-budget` (the usual way to "wait for the page") makes it worse: virtual time holds the page's
  dedicated worker too, so after the budget the engine has answered nothing, and 15 s later still nothing, while the vase
  is built in about 5 s when time runs. Any page whose drawing waits for a worker stays on "Building…" this way.
- With SwiftShader the page finishes: `--use-angle=swiftshader --enable-unsafe-swiftshader` gives both contexts on
  "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (LLVM 10.0.0)), SwiftShader driver)", and the vase is done in about
  5.5 s.
- Other flags, one at a time: `--headless=new` alone draws on the machine's GPU ("ANGLE Metal Renderer: Apple M5"), so the
  pictures would depend on the machine's GPU and driver. `--disable-gpu` and the older `--use-gl=swiftshader` give no
  WebGL context at all: three.js throws "Error creating WebGL context" and the editor shows nothing. `--use-angle=swiftshader`
  alone works through Chrome's "automatic fallback to software WebGL", which Chrome warns is deprecated; the opt-in
  `--enable-unsafe-swiftshader` is kept so that the flags keep working when the fallback goes. ("Unsafe" is about running
  untrusted pages on a CPU renderer; here the browser opens only the built apps from file://, with the network off.)

The fix is on the tool's side: the pictures wait for the app's own last answer, as described above, and use the two
flags. The vase in the editor and the first viewer example shot three times each gave identical pictures.

### Before and after, and the band `--screens`

With `--before <root>` the script shoots every sample on both builds, once each, the order of the two builds alternating
from one sample to the next, and writes `<out>/screens.json` with, per app and sample, the two pictures
(`<out>/<app>/<id>.before.png` and `.after.png`), their size and the number of pixels that differ in any channel (no
tolerance), plus a difference picture (`.diff.png`, the differing pixels in red) when that number is not 0. With
`--repeat 3` each build is shot three times per sample, and its three shots must be identical before the pair is
compared (a sample whose shots differ is recorded as not shot, and the run fails); the band then says so. Both trees must
be committed and both apps built (`npm run editor && npm run viewer` in each root; a build older than its sources is
refused). The before root is made as in "Making one", step 2, at the commit to compare with:

```
(cd "$BEFORE" && npm run build && npm run editor && npm run viewer)
npm run editor && npm run viewer
node scripts/check-page/screens.mjs --app editor,viewer --root . --before "$BEFORE" --repeat 3 --out shots
npm run check-page -- --texts texts.json --out index.html --screens shots/screens.json ...
```

`--screens shots/screens.json` adds the band "Pictures: before and after": per app and per sample, the two pictures side
by side (the files' exact bytes, as data URLs), labelled "before (main <commit>)" and "after", and under each pair "0 pixels
differ" or the number marked as a change, with the difference picture. The page script counts the pixels again from the
files and refuses a screens.json whose count disagrees. Names are set as text.

Limits:

- One machine and one Chrome version (the page names it). Another version of Chrome or SwiftShader may draw some pixels
  differently: compare two builds shot on the same machine with the same Chrome, in one run.
- SwiftShader draws on the CPU, not on the owner's GPU: a difference only a GPU shows (a driver's precision, a feature
  SwiftShader lacks) is not seen.
- The 3D view only, not the panels around it (the editor's readout, its graph, the viewer's side panel).
- The web fonts are not loaded (the network is off), so a text inside the view (the viewer's status, the editor's shelf
  labels) is in the fallback font on both sides.
- The page grows by about two pictures per sample (a few tens to a few hundred kB each).

### The pixel rule (a), computed (#195): `compareRule`, `--explain`, `--require-explained`, `--rule-demo`

The owner's rule for a change of the drawing code (#195, issuecomment-7679926338) is rule (a): "at most 4 levels out of
255, and only on 1-pixel edges; with the same renderer, the target is 0 pixels". `png.mjs` computes it, as
`compareRule( before, after )`, on every pair `screens.mjs --before` shoots, and writes its counts in screens.json (`rule`),
the list of differing pixels beside the pictures (`<app>/<id>.rule.json`) and, when a pixel differs, the rule's picture
(`<app>/<id>.rule.png`). How it is computed:

- per pixel, `d` is the largest absolute difference over its four channels (R, G, B, A), in levels of 255; a pixel with
  `d` above 0 differs;
- `LEVELS` = 4 (the owner's number): a pixel with `d` above it is `over` and always fails;
- an edge pixel is one whose largest channel step to any of its 8 neighbours is at least `EDGE_STEP` = 24 levels, in the
  picture before or in the picture after; a differing pixel that is not one is `offEdge` and fails;
- a difference wider than a 1-pixel edge: a differing pixel that is one of the four pixels of a 2 by 2 square of
  differing pixels is `wide` and fails (a line one pixel wide, straight, diagonal or stepped, holds no such square);
- any other differing pixel is `faint`; the verdict is strict: the pair passes only when `over`, `offEdge` and `wide`
  are all 0, and `failing` counts the pixels that fail.

`LEVELS` and `EDGE_STEP` were fixed in #195's first pull request, before any picture of the drawing adapter existed; a
later change to either is the owner's decision, never a step of the work.

Passing is not the aim: with the same renderer the target is 0 differing pixels (D-31 on #195), and every pair that
differs at all is explained. `--explain <explain.json>` reads a map of `"<app>:<id>"` to `{ "cause": <text>, "trace":
<what shows it: a commit, a file and line, a profile> }` and shows each under its pair; with `--require-explained` the
build fails, one line per pair, while a pair with a differing pixel, or a pair missing from one build, has no
explanation (or one without a cause or a trace), or an explanation names a pair with none (a stale entry). When nothing
differs, the file is `{}`.

An explanation never makes a failing pair pass (an approved difference declared with its mask is judged by its mask
instead: see the next section, #413). A pair fails rule (a), and so fails the page (the approved check: "any pixel
past that, or any difference wider than a 1-pixel edge, fails the page"), when its verdict fails, when its pictures differ in
size, or when it could not be shot (`ruleFailures` in build.mjs). With `--require-explained` the build refuses while one is
left, explained or not; without it the script warns, one line per pair, and the pictures band opens with the page's verdict:
"Rule (a) fails the page: K of N pairs fail (…)", or "Rule (a) passes on every pair compared".

The page counts the rule again from the files and refuses a screens.json whose counts disagree. Under each pair it shows
the rule's line, the rule's picture (failing pixels in red, circled at 6 pixels; faint edge pixels in blue), the
differing pixels with their levels (the first 200), and the explanation. `--rule-demo` adds the band "The pixel rule,
computed": the rule in words, `EDGE_STEP` and what it means, the 0-pixel target, and four hand-made pairs (`ruleDemo()`:
a faint 1-pixel edge difference, which passes; a difference 2 pixels wide, one pixel 5 levels off and a faint patch
inside a face, which fail), with the counts computed by the same function. `--same-twice <screens.json>` adds the table
of a run that pictured one build against itself (`--root . --before .`): per sample, the pixels that differ and the time
per picture; docs/research/headless-render.md is the record of that measurement and of the choice of the headless check
(#169). Such a run (both sides the same commit) fails, naming each sample, when any pair differs, differs in size or is
missing from one side (`sameBuildDiffers` in screens.mjs), after writing screens.json.

Known limit of rule (a) as defined: "only on 1-pixel edges" is judged pixel by pixel, from the edge test and the 2 by 2
square, not from the shape of the whole difference. On a face whose own texture steps by `EDGE_STEP` or more between
neighbours (a look with grain, stripes or motifs), every pixel is an edge pixel, and a scattered difference of at most 4
levels that never fills a 2 by 2 square passes, however much of the face it covers: on 64 by 64 pixels of 1-pixel stripes,
4 levels added to every other pixel in a checkerboard gives 2048 differing pixels and a pass (`test/testScreens.cjs`, "its
known limit"). The 0-pixel target covers it: such a pair still differs, so `--require-explained` asks its cause and trace.
Changing the definition (for example, counting the differing pixels per face) is the owner's decision.

### An approved difference, inside its mask (#413): `--mask lines`, `"expected"`, `--mask-demo`

A change whose purpose is to change what is drawn (a line added into a pole, #302; edge lines that follow the edge more
closely, #303) always fails rule (a), even when every differing pixel is one the owner asked for. Such a difference may
pass as **expected**, under one rule, in plain words:

- **The owner's approved check must name it.** The "How you'll check it" section the owner approved before the work
  started says which pictures change and how ("the mug, the cup and the two bosses now show the line into the pole").
  A difference that check does not name is not expected, whatever is written afterwards.
- **Its mask is computed from the change itself, never drawn by hand.** For a change of the drawn lines, `screens.mjs
  --before <root> --mask lines` shoots each pair that differs a second time on both builds, with the lines alone: every
  triangle is drawn into the depth buffer only (its colour writes off), so the faces are not seen but still hide what
  lies behind them, and every WebGL line and point is drawn as usual. The mask is every pixel where the two lines-alone
  pictures differ: the lines the change added, removed or moved. They are written beside the pair
  (`<app>/<id>.before.lines.png`, `.after.lines.png`, shot `--repeat` times like the pictures) and the record gets
  `mask: { kind, before, after, pixels }`. The page computes the mask again from those two pictures (png.mjs `maskOf`),
  reads them only under those names, refuses lines pictures that are the pair's own pictures, and refuses a record whose
  count disagrees. There is no mask file to read, so a mask cannot be painted; what remains is the trust the page already
  puts in the pictures themselves (a picture altered by hand is not detected).
- **Every differing pixel must lie inside the mask.** One differing pixel outside it, of any level, fails the pair,
  even one that rule (a) alone would call faint on an edge, and the page names it by its position. The page shows,
  beside each such pair, its mask (the lines alone, in orange; a pixel outside in red, circled), how many differing
  pixels lie inside and outside, the verdict "Expected, 0 pixels outside the mask" or the pixels that fail, and the
  approved check quoted.
- **Without a declaration, nothing changes.** A pair that is not declared expected is judged by rule (a) exactly as
  before, with or without a mask, and a written explanation alone (a cause and a trace) never makes a pair pass.

How to declare one: in the explanations file (`--explain`), the pair's entry adds `"expected"`, quoting the line of the
approved check that names it:

```json
{ "viewer:boss1": { "cause": "the seam of the fillet now runs into the pole",
                    "trace": "PR #409, src/solid/FaceEdges.ts",
                    "expected": { "check": "Its 4 differing pictures (the mug, the cup and the two bosses) now read \"expected\"",
                                  "mask": "lines" } } }
```

`--require-explained` then refuses to build while a declaration has no check or names another mask than `lines`, while a
declared pair's mask was not shot, and while a declared pair has a differing pixel outside its mask (`expectedVerdict`
and `ruleFailures` in build.mjs); without it, the script warns, one line per pair. A declaration on a pair that does not
differ is a stale entry, as an explanation is. `--mask-demo` adds the band "An approved difference, inside its mask": the
rule in words and two hand-made pairs (png.mjs `maskDemo()`: a dark diagonal line added to the grey square, every
differing pixel inside its mask, which passes; the same with one pixel 1 level off at (4, 27), outside it, which fails and
is named), judged by the same functions as the apps' pairs.

Seen on 2026-12-14, both shot again with `--mask lines` (test/fixtures/masks/ keeps the pictures, cropped, and
test/testScreens.cjs reads them):

- #409 (#302, lines into poles): the mug, the two bosses and the cup differ in 2, 84, 84 and 1 pixels, and their masks
  hold exactly those pixels: all four pass as expected, 0 pixels outside.
- #426 (#303, edge lines to the tolerance): none of its 8 differing viewer pictures passes. Most of each difference lies
  in the masks, but 1 (the G2 boss) to 1884 (the G2 corners) differing pixels per picture lie outside them, mostly 1 to 4
  levels and spread over the faces far from any line (the capped pipe: 1072 outside, 878 of them more than 5 pixels
  from the mask). The viewer frames its view on the bounding box of everything drawn, lines included
  (`frame()` in viewer/main.ts), so lines sampled differently can move the camera slightly and shade every face a little
  differently; this is the likely cause, not yet confirmed. Those pixels are changes the lines alone do not account for,
  so the mask fails them, as it should.

Known limits: `--mask lines` works on the viewer only, and is refused for the editor and the playground: the viewer
draws its lines as WebGL lines and points (`THREE.LineSegments`, `THREE.Points`), but the editor draws its lines as
triangles (three's `LineSegments2`, editor/previews.ts), which the lines-alone picture hides like a face; it is refused
with `--before-chrome` too, since two browsers would put every line in the mask. WebGL 1's `ANGLE_instanced_arrays`
and `WEBGL_multi_draw` calls are not wrapped (three.js on WebGL 2 does not use them): triangles drawn through them would
widen the mask. A line hidden by a face that the app draws after it is seen in the lines-alone picture (the face fills the
depth buffer only after the line is drawn), so the mask can be larger than the line's visible part, never smaller; the
pixels a mask allows are the changed lines' own pixels, not their neighbours, so a change that also moves the shading of a
face (a new tessellation) is not covered by a `lines` mask and still fails; `lines` is the only mask so far.

### The time of an edit in the browser: `--time`

D-07 asks for the time from an edit to the redrawn picture. The speed table above times the engine in Node; `--time N`
times the whole edit in the browser, on both builds, through the apps' own controls:

```
node scripts/check-page/speed.mjs --apps viewer --out out/speed-viewer.json   # the viewer's scene times, on this build
node scripts/check-page/screens.mjs --app editor,viewer --root . --before "$BEFORE" --time 8 --scene-times out/speed.json --out out/times
npm run check-page -- --texts texts.json --out index.html --speed out/speed.json --times out/times/times.json ...
```

`--scene-times` is a speed.json of this branch with the editor's rows and, for the viewer, its `viewer` part (the two
measured apart may be joined into one file). It writes `<out>/times.json`; `--times` adds the band "Speed in the browser:
from an edit to the redrawn picture". N below 8 or odd (each build must run first in half of the runs), and `--time` with
no `--before` or no `--scene-times`, are refused before any browser starts; dirty trees and stale builds are refused as for the pictures.

How it measures:

- Per sample, one Chrome per build, each on a fresh profile, opens the sample as for a picture and waits until the app has
  finished. Then 2 warm-up edits per build, dropped, and N timed ones, the builds taking turns in the Thue-Morse order
  (`BROWSER_ORDER`, speed.mjs `thueMorse`: before then after in run j when j has an even number of ones in binary, after
  then before otherwise; "The browser's run order", above). times.json records the order (`order`); a record without one
  was made in the alternating order, and the page reads it so. Meanwhile the other build's window is minimized, so its page is hidden
  and draws nothing (the viewer draws every frame); a page is woken, given its frames and half a second, before its edit.
- The editor's edit: the field that shows the number or text the speed table edits for that sample (its row's `edit.path`,
  so that Node and the browser time the same change; the first `number` node's value when there is no row) is found in the
  page (the number field `#p-<node>-<key>`, or the input of the node's box whose text is the document's, for a profile written
  as text), focused, its text selected and replaced with `Input.insertText` by the value of run k (times 1 + k/1000, as
  `editedDocument` gives it in Node), and committed with an Enter key. The watcher reads the document the page then sends,
  and a run whose value is not exactly the one typed is refused. A sample with no such field would be timed on opening (the
  page reloaded), and the band would say so. A refusal, or a single result that failed, draws no new picture and stops the
  sample's timing; a shelf whose some outputs failed is drawn with the others, so it is timed, and the band notes the failure
  (the pottery shelf in the browser, #312, on both builds).
- The viewer's edit: its example menu is set to the example and its change event sent, as choosing it does; the worker
  builds the example again (keeping its own caches, as in the page).
- The time is taken in the page, by the watcher (`watcher` in screens.mjs): from the app's request to its worker to the end
  of the first WebGL drawing after the reply that redraws (the editor's `result`, or `shelf` for a shelf document; the
  viewer's answer). When the page's code that made the first draw call has returned, the context's `finish()` waits for the
  drawing to be done. The editor's draw after its `result` is the result's mesh (checked on the box: its finer mesh,
  `refine`, arrives 0.3 s later and is not timed, as in Node). When the drawing is made in an animation frame (the viewer
  draws in its animation loop), the time between the moment the page's listeners of the reply returned and that frame's time
  is left out: the page only waited, for 0 to 16.7 ms depending on where in the display's frame the reply fell, not on the
  build. times.json keeps each run's time with it (`raw`) and the wait.
- Per row: the medians and spreads, the paired differences, what the after build adds (balanced over the order the builds
  ran in, as in Node: the mean of the two orders' median paired differences over the before median; the verdict), both
  orders' medians (`orders`, shown under the verdict), the scene's own time in Node for the same edit (for an editor
  sample, the mean of its two orders' medians, `sceneMs.balanced`; the viewer's is timed on one build, with no order, and
  its median is used), and the scene's share: that time over the browser's balanced after time (`afterBalanced`, the mean
  of the two orders' after medians) minus it. A row is within the limit when both are at most 5%. The band also shows the
  page's own part (from the reply to the end of the drawing), before and after: the editor's split per face was there
  before the scene, and is now done in the scene, so the share counts it while After minus before shows it moved.
- Before any row, the self-test: the after build timed against itself, two browsers of it, exactly as two builds are timed,
  on the editor sample whose edit is the quickest in the Node table (or the viewer example with the quickest answer, for
  `--app viewer` alone). Each order must read within `SELF_TEST_TOL` of 0%, as in Node; otherwise the run is refused with
  the reason and no row is timed. It is recorded under `selfTest` in times.json and shown at the top of the band. Chrome
  keeps its own collection schedule (the band measures what the user waits for), and each page is given half a second
  before its edit, which already acts as a pause.
- The page script computes each row's verdict and the self-test again from their runs, and refuses a times.json that
  disagrees or has no passing self-test.

Limits: one machine and one Chrome version. SwiftShader draws on the processor, so the drawing takes longer than on a
graphics card and the scene's share is smaller than it would be there. Headless Chrome's frames are not a display's. The
time ends at the end of the drawing, not when the picture reaches the screen (compositing is not timed).

## Docs-only changes (#364)

For a change to the docs, parts before and after prove nothing, since no code changed. The page script reads the change
as the everyday gate reads it: the difference between the working tree (untracked files included) and its merge base
with `--onto <ref>`, origin/main by default. When every file in it is docs, by the gate's own rule
(`scripts/docs-only.mjs`, which `scripts/gate-fast.mjs` imports too, so the two cannot disagree: Markdown anywhere,
anything under `docs/`, an image outside a `src/` folder), the page:

- builds no parts and has no viewer: three.js is not loaded, and the documents, `--before`, `--scenes`,
  `--scene-file` and `--configurator` are not used (the script names them on stderr). `--parts` builds them anyway, and
  the page then has the parts band as well as the list of files;
- shows the band "What changed": the line "No code, test, tool or app changed: every file is docs.", and each file with
  its lines added and removed (git's `--numstat`; "—" for a binary file);
- takes the log of a docs-only gate run. Such a run has no "N passing" line, since it runs no spec: the log must instead
  hold the line of each static step (layers, ratchets, strictness, audit:tools; lint's warnings are read from ESLint's
  summary and the cap from `config.maxLintWarnings` in `package.json`; build passed when gate-fast.mjs ran at all, since
  the npm script chains its steps with `&&`) and gate-fast.mjs's docs-only lines, and be the run of this change: one run,
  its base and count of files the page's, and the commit the pre-push hook names, if any, the page's commit. It is shown
  as "layers, lint (44 warnings, cap 50), ratchets, audit and build passed; 0 specs, docs only".

The change is not read for a page built from data measured earlier (`--data`), and a checkout with no merge base with
origin/main (no `--onto` given) builds the page as before; a base given with `--onto` that git cannot find is refused.
The base must be the pull request's real base: the page shows it beside the files.

A gate log with neither test counts nor the docs-only lines is refused, and so is a docs-only log for a change that is
not docs only, so that a gate that ran no test can never pass for one that did. The tree must be clean, as for any page.

To build one for a past commit, check it out in a temporary worktree and give its parent as the base, the base its gate
ran against:

```
git worktree add --detach /tmp/docs-page <sha>
npm run check-page -- --root /tmp/docs-page --onto <sha>^ --texts texts.json --gate-log gate.log --out index.html
```

A page built for a change that touches anything else is the page the script built before (the template's `parts`
markers are taken out, and the `change` blocks with their contents).

Limits: a docs-only change whose doc a spec reads (a spec that names the file's path in quotes) runs that spec in the gate;
its log then has test counts, which the page shows as for any change.

## A change with nothing visible

A change with nothing to see (a refactoring, a speed-up, a tool) says so in its finding, and shows that nothing
visible changed: it measures the fixtures and examples nearest to the code it touches, against a main build, and the
page shows the same numbers before and after.

## When something must run locally

It is one command, or a short block to copy, in `howToTry`, with what the owner should see. For anything the editor
shows, that command is `npm run try-pr <n>` (with a sample's name when the page is about one: `npm run try-pr 523
pottery`): it checks the pull request out in its own worktree, `~/worktrees/nurbs-ts-<n>`, builds it and opens the
editor on a storage of its own, so the owner's checkout and the documents autosaved by other builds are left alone.
Like any build, it runs the pull request's own scripts with the owner's permissions.

## Questions to the owner

A question on a check page or an issue is a decision about behaviour: the options, what each does, and a
recommendation. It is never "is this code right?"; that is the gates' and the reviewer's job.

## Limits

- The script measures graph documents only. A change outside the graph (a recipe called from code, the editor's
  look) is shown by the texts and a command to try, not by numbers.
- A refused document is recorded with its message, not drawn.
- A stale build is detected by file times only: `dist/index.js` must be newer than every file in `src/` and
  `tsconfig.json`. A build made from other sources and then touched, or a checkout that leaves old times, is not
  caught. Run `npm run build` right before the script.
- The shape is compared on the view mesh rounded to 1e-3 mm, so a change smaller than the rounding, or one that only
  moves the exact surfaces between the mesh's vertices, is not seen. A difference in the last bit of a vertex that
  falls on a rounding boundary shows as a changed shape; the kernel is deterministic (`core/Fdlibm`), so on one
  machine this does not happen between two builds of the same sources.
- The gate counts are read from the log given; the script does not check that the log comes from the same commit.
