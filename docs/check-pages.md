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
network (the parts viewer above it still loads three.js r128 from cdnjs).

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
