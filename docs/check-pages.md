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
     "gate": "What else ran and what did not, for example: gate:full was not run.",
     "howToTry": { "intro": "On your Mac, from the repository:", "commands": "git pull\nnpm run editor", "then": "Open … and you should see …" },
     "labels": { "tube": "Tube on the shared curve" }
   }
   ```

5. Build the page, from the root of the worktree:

   ```
   npm run check-page -- --texts texts.json --out index.html --before "$BEFORE" --gate-log gate.log \
     test/fixtures/wires/curve-shared.graph.json editor/samples/wall-bracket.graph.json
   ```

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
and **the pull request links it** in its "Check" section.

## The speed table (#194): `speed.mjs` and `--speed`

A change that adds work to every edit says what the work costs. `node scripts/check-page/speed.mjs --before <root> [--root
<root>] [--runs N] [--only <title>] --out speed.json` measures, for each of the editor's samples (`editor/samples.ts`), the
time from an edit to the reply that redraws the picture, before (`--before`, a build of main as it was before the change) and
after (`--root`, this build), and `--speed speed.json` on the page script adds the band "Speed: what the scene costs". Like
the other measurements it refuses a dirty tree and a stale `dist/`, and it refuses fewer than 8 runs or an odd count
(10 by default): each build must run first in as many runs as the other (the owner's decision of 2026-12-12 on #194).

How it measures:

- In Node, the engine as the editor drives it: per sample and build, one `Engine` served on a real `node:worker_threads`
  `MessageChannel` and one `EngineClient` on the other end, kept across the runs as an editing session is. The time runs from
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
  runs where the after build ran first, averaged, over the median of every before run; at most 5%. Why: the build that runs
  second in a pair is helped by the first (a warmer cache, a processor already at speed; about 25 ms of a 160 ms edit for
  "507: rim and spoke", on both builds alike, plan 02-08's trace), so the paired differences form two clusters, one per
  order, and the median of all of them lands on the inner edge of one cluster or the other, swinging with the noise (with 9
  and 21 runs, one or two small samples went over 5% that way, and back under at 41). With a first-run cost `e` common to
  both builds, the before-first differences are about `d + e` and the after-first ones `d - e`, so the mean of the two
  orders' medians is `d` whatever `e` is, and the median within each order keeps a stray run from moving it. Each row
  records and the page shows both orders' medians (`orders.beforeFirst` and `orders.afterFirst`: the number of runs, each
  build's median, the spread of the paired differences, and its own added share, whose mean is the verdict), and the log
  prints them. The scene's share and its time (`share.balanced`, `sceneMs.balanced`) are balanced the same way: the mean of
  the two orders' medians. The page script checks each row's added time and orders against its runs and refuses a
  speed.json that disagrees (`speedData` in build.mjs). Each build runs in
  a Node process of its own (`speed-child.mjs`), its session kept across the runs: with both in one process they share
  one heap, and collecting it slowed both and inflated the after build's extra memory (#194: the pottery sample's edit took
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

How a picture is taken:

- The Google Chrome installed on the machine (`--chrome <path>` or the CHROME variable otherwise), headless, driven
  through the DevTools protocol, which the script speaks over Node's own WebSocket (no package). Every shot starts Chrome
  on a fresh temporary profile, removed afterwards, with the debugging port chosen by Chrome and bound to 127.0.0.1.
- WebGL is drawn by SwiftShader, Chrome's CPU implementation of the GPU, not by the machine's GPU: the flags
  `--use-angle=swiftshader --enable-unsafe-swiftshader` (below).
- The window is 1024 by 768 at device scale 1, light colour scheme, reduced motion. Every http(s) request is failed: the
  apps load their fonts from Google Fonts, and a font that arrives in one shot and not in the next would change the
  picture. The pictures therefore show the system's fallback font, on both sides of a comparison.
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

### The time of an edit in the browser: `--time`

D-07 asks for the time from an edit to the redrawn picture. The speed table above times the engine in Node; `--time N`
times the whole edit in the browser, on both builds, through the apps' own controls:

```
node scripts/check-page/speed.mjs --apps viewer --out speed-viewer.json   # the viewer's scene times, on this build
node scripts/check-page/screens.mjs --app editor,viewer --root . --before "$BEFORE" --time 7 --scene-times speed.json --out times
npm run check-page -- --texts texts.json --out index.html --speed speed.json --times times/times.json ...
```

`--scene-times` is a speed.json of this branch with the editor's rows and, for the viewer, its `viewer` part (the two
measured apart may be joined into one file). It writes `<out>/times.json`; `--times` adds the band "Speed in the browser:
from an edit to the redrawn picture". N below 8 or odd (each build must run first in half of the runs), and `--time` with
no `--before` or no `--scene-times`, are refused before any browser starts; dirty trees and stale builds are refused as for the pictures.

How it measures:

- Per sample, one Chrome per build, each on a fresh profile, opens the sample as for a picture and waits until the app has
  finished. Then 2 warm-up edits per build, dropped, and N timed ones, the builds taking turns as in speed.mjs (before then
  after on even runs, after then before on odd ones). Meanwhile the other build's window is minimized, so its page is hidden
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
- The page script computes each row's verdict again from its runs and refuses a times.json that disagrees.

Limits: one machine and one Chrome version. SwiftShader draws on the processor, so the drawing takes longer than on a
graphics card and the scene's share is smaller than it would be there. Headless Chrome's frames are not a display's. The
time ends at the end of the drawing, not when the picture reaches the screen (compositing is not timed).

## A change with nothing visible

A change with nothing to see (a refactoring, a speed-up, a tool) says so in its finding, and shows that nothing
visible changed: it measures the fixtures and examples nearest to the code it touches, against a main build, and the
page shows the same numbers before and after.

## When something must run locally

It is one command, or a short block to copy, in `howToTry`, with what the owner should see.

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
