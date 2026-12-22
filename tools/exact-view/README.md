# Measuring the exact view (#614, #650)

The tools that measure how fast the exact view follows a slider: the time from a slider's input to the new picture over
the mesh, and whether a change made it slower. They drive the real editor in a headless Chrome with the GPU on
(`test/support/chrome.cjs`), at 1280 × 800 and device scale 2, the owner's screen.

No gate runs them, and they need a GPU: on SwiftShader (the gate's device) the numbers mean nothing. They came from the
exact view's spike (#614, tag `spike/vue-exacte-v1`) and were kept by slice 4 of #650 to measure its bar (XV-16).

## Before you start

- **The editor.** The tools open `EDITOR_URL`, by default `http://localhost:5173/` (a server with live reload). To use
  the built page, run `npm run build && node editor/build.mjs`, then set `EDITOR_URL=file://<the repository>/editor/dist/index.html`.
- **A document** is given in one of these forms:
  - a `.json` graph document;
  - a URL, or a file holding one;
  - `sample:<part of a title>`, opened from the editor's samples menu (for example `sample:vine`, `sample:helix`).
- Where the editor has a View menu (#650), the tools choose **Rays** in it, so the rays draw the part and the drag
  (`EXACT_VIEW=auto` leaves `latency.cjs` on Auto, the default since slice 7, and prints Auto's words for the part). The
  spike drew rays at all times and had no menu; the tools work on both.

## The tools

| Tool | What it answers | Example |
|---|---|---|
| `latency.cjs <doc> <node> <from> <to> [rounds]` | A slider dragged in 12 steps and back, `rounds` times: the ms from each input to the new picture, their median (the first step of each round left out), and the GPU time of the last 12 draws (whole ms). | `node tools/exact-view/latency.cjs sample:vine turns 1.5 2.5 3` |
| `compile.cjs <doc> [rounds]` | Chooses Rays once the document is settled under Mesh, with fresh shaders, and times until the rays' canvas shows the first picture (compiled, drawn, finished by the GPU); one new page per round. | `node tools/exact-view/compile.cjs sample:vine 2` |
| `shelf.cjs [edits] [--coverage]` | The pottery's shelf under Rays (#650, slice 6): `edits` documents each changing one pot's height, opened as a file: the ms the preview worker took for every output's tree (XV-23's bar, 16 ms, its median), the open to the shelf's picture, and the first picture's time after the first trees. `--coverage` runs testRayShelfDraw's shelf coverage for all 73 pots on this device's GPU and lists the worst five. | `EDITOR_URL=file://…/editor/dist/index.html node tools/exact-view/shelf.cjs 21` |
| `auto.cjs [title]` | Every sample of the menu opened under Auto, the default since slice 7 (#650, XV-24): per output, whether Auto draws it by rays or as the mesh, the View menu's words (the latency Auto measured here, or why the mesh), and the view meshes the engine sent at rest (#640: none where the rays draw); the count of outputs drawn by rays. | `EDITOR_URL=file://…/editor/dist/index.html node tools/exact-view/auto.cjs` |
| `ab.mjs --file <path> -- <command>` | Before and after, in alternation: the committed file (A) and the working copy (B) take turns. It prints each variant's medians and the B − A difference, pair by pair. | `node tools/exact-view/ab.mjs --pairs 8 --build "npm run build && node editor/build.mjs" --file src/model/CanonicalTube.ts -- node tools/exact-view/latency.cjs sample:vine turns 1.5 2.5` |

`lib.cjs` holds what they share: opening the editor, choosing a sample or Rays, timing the draws (`window.__gpu`), and
`fresh` shaders (a never-true test on a new number added to each fragment shader, so that a run measures a first compile
and not the driver's cache, which outlives Chrome's profiles).

To compare two versions of the editor (say the spike's tag and a branch), build each page once, then run `latency.cjs`
on each in turn, several rounds each, alternating: `EDITOR_URL=file://<page A> node tools/exact-view/latency.cjs …`,
then page B, and again.

## Lessons learned while measuring

### Frame time

1. **Time a draw with a one-pixel read, not with `finish()`.** In Chrome, `finish()` returned at once (0 ms).
   `readPixels` waits until the GPU is done.
2. **`latency.cjs` reads whole milliseconds per draw.** Its input-to-picture times are finer (they include the page's
   work, the preview engine's tree, the plan and the next frame).
3. **Never conclude from one run.** On a loaded machine, two runs of the same code differed by half. Alternate the
   versions, so the machine's drift weighs on both alike, and report the difference pair by pair.
4. **Measure the noise first.** Run the same version against itself; a difference smaller than that proves nothing.
   Use at least 8 pairs, and look at how many pairs went each way, not only at the medians.
5. **Never swap versions with `git checkout -- <file>`.** It throws away what is not committed. `ab.mjs` saves the
   working copy and writes it back at the end, also on an error or Ctrl-C.

### Compile time

1. **Metal compiles a program at its first draw, not when it is linked.** The editor compiles in the background
   (`compileAsync`, `KHR_parallel_shader_compile`) and keeps the old picture until a GPU fence says the new program has
   drawn; the first step of a drag that changes the tree's shape waits for it, so `latency.cjs` leaves it out.
2. **The compiler copies a function's whole body at every place it is called.** Compile time grows with the number of
   call sites of each heavy function: count the call sites of `rayTubeFoot`, `rayMember` and the like before adding one.
3. **A branch that is never taken still costs.** Flags known when the shader is written become constants in the GLSL.

### Opening samples

1. **Let the starting document settle before you switch**, or its own build and compile are counted in the next
   sample's time.
2. **Some samples take seconds to settle** (the vine, six windows, the fern sprout).
