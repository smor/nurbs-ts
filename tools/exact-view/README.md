# Measuring the exact view (#614)

The tools that measured the spike's GPU preview: how long a shader takes to compile, how long a frame takes, how much
the preview's volume differs from the exact solid's, and whether a change made any of these worse. They drive the real
editor in a headless Chrome with the GPU on (`test/support/chrome.cjs`), at 1280 × 800 and device scale 2.

These are spike tools: no gate runs them, and they need a GPU (on SwiftShader the numbers mean nothing).

## Before you start

- **The editor.** By default the tools open `http://localhost:5173/`, a server with live reload (the spike's local
  `editor:dev`, not committed). To use the built page instead, run `npm run build && npm run editor`, then set
  `EDITOR_URL=file://<the repository>/editor/dist/index.html`.
- **The catalogue checks** (`catalog.mjs`, `catvol.mjs`, `doc.mjs`) read `dist/`, so run `npm run build` first.
- **A document** is given in one of these forms:
  - a `.json` graph document, such as those in `documents/`;
  - a URL, or a file holding one;
  - `sample:<part of a title>`, opened from the editor's samples menu (for example `sample:vine`, `sample:windows`,
    `sample:helix`).

## The tools

| Tool | What it answers | Example |
|---|---|---|
| `redraw.cjs <doc> [n]` | The GPU time of one full-resolution redraw, to a fraction of a millisecond. It draws the preview's last frame again n times, each followed by a one-pixel read. | `node tools/exact-view/redraw.cjs tools/exact-view/documents/tubes.json 60` |
| `latency.cjs <doc> <node> <from> <to>` | A slider dragged in 12 steps: the ms from each input to the new picture, and the GPU time of the last 12 draws (whole ms). | `node tools/exact-view/latency.cjs sample:vine turns 1.5 2.5` |
| `samples.cjs [--fresh] [--profile] [--stable ms] [sample ...]` | Opens samples from the menu, as a person does: when the GPU preview first appeared, and its volume off the exact one. `--fresh` measures a first compile, `--profile` lists the main thread's busiest functions. | `node tools/exact-view/samples.cjs --fresh helix windows` |
| `probe.cjs <doc> [out.png] [node=value ...]` | Sets number nodes, prints the readout (volume, view line) and saves a picture of the 3D view. | `node tools/exact-view/probe.cjs tools/exact-view/documents/coil.json coil.png r=2.6` |
| `ab.mjs --file <path> -- <command>` | Before and after, in alternation: the committed file (A) and the working copy (B) take turns. It prints each variant's medians and the B − A difference, pair by pair. | `node tools/exact-view/ab.mjs --pairs 8 --file src/model/PreviewPlans.ts -- node tools/exact-view/redraw.cjs sample:vine 40` |
| `catalog.mjs` | Whether every catalogue primitive is described for the preview, and whether its ray-picked face names are the exact part's. | `node tools/exact-view/catalog.mjs` |
| `catvol.mjs [list]` | Each described primitive's inside test against the exact solid's tessellation: the volume, and how many random points they disagree on. | `N=100000 node tools/exact-view/catvol.mjs '[{"name":"bent pipe","values":{}}]'` |
| `doc.mjs` | Makes a document: the whole catalogue in one union, or one primitive. | `node tools/exact-view/doc.mjs catalogue cat.json` |

`documents/` holds the tube documents the tube work was measured on:
- `tubes.json`: a straight tube and a conical tube, cut by a box, with a slider named `outer`;
- `coil.json`: a tight freeform coil, a pipe on a polynomial spine;
- `pipe.json` and `bent-pipe.json`: the bent pipe, on a rational spine.

## What each check proves, and what it does not

- **The readout's "rays x % off the exact volume"** is the first correctness check after any shader change.
  - Read it before and after the change: it should stay the same to 0.01 %.
  - A readout that says "Analysis mesh" instead means the GPU preview was refused, and the mesh is drawn instead.
    Possible causes: an operation the preview cannot draw yet, or too many uniforms.
  - Known value: the coil reads 5.4 %, and has since before the tube work.
- **`catalog.mjs`** checks the shape descriptions and the face names. It does not check the shader: a broken GLSL
  function still passes. After a shader change, also open the samples (`samples.cjs all`).
- **`catvol.mjs`** checks the CPU's inside test (`Canonical.inside`) against the exact tessellation. The GPU's test is
  meant to be the same formula, but `catvol.mjs` does not run it.

## Lessons learned while measuring

### Compile time

1. **Metal compiles a program at its first draw, not when it is linked.** The tools therefore time "first preview":
   from opening a sample to the first readout with "rays".
   - Since f59867f8, the editor compiles in the background (`compileAsync`, `KHR_parallel_shader_compile`) and keeps the
     old picture until a GPU fence says the new program has drawn.
2. **The driver keeps compiled programs across Chrome runs and profiles.** A second run therefore measures the cache
   (about 0.1 s), not a compile.
   - `--fresh` adds a test on a number never used before to every fragment shader of the preview (`lib.cjs`, `hook`), so
     each run is a real first compile. The test is never true.
   - An older trick padded the uniform array. It is no longer needed, and it pushed large documents over the uniform
     limit (the vine fell back to the mesh).
3. **The compiler copies a function's whole body at every place it is called.** Compile time therefore grows with the
   number of call sites of each heavy function, not with the size of the source.
   - Cutting call sites to one per heavy function made these first compiles faster:
     - six windows: 4.6 s → 1.5 s (931b7352: one loop over the leaves, with a switch on each leaf's kind);
     - helix: 3.1 s → 1.3 s (d7749256: the tube's distance and segment each called from one place).
   - Count the call sites of `previewTubeAt`, `previewMember` and similar functions before adding one.
4. **A branch that is never taken still costs.** Behind a runtime flag, the rational-tube branch made the vine's frames
   15 % slower. Flags that are known when the shader is written become constants in the GLSL template
   (`TUBE_AT( "R", true )`), so a part with no rational spine compiles no rational code.

### Frame time

1. **Time a draw with a one-pixel read, not with `finish()`.** In Chrome, `finish()` returned at once (0 ms).
   `readPixels` waits until the GPU is done.
2. **`latency.cjs` reads whole milliseconds.** A document that draws in 3 to 5 ms cannot show a change there. Use
   `redraw.cjs`, which times only the shader, to a fraction of a millisecond.
3. **Never conclude from one run.** On a loaded machine, two runs of the same code differed by half.
   - `ab.mjs` alternates the committed file and the working copy, so the machine's drift weighs on both alike.
   - It reports the difference pair by pair.
4. **Measure the noise first.** Run `ab.mjs` with a working copy equal to the commit. Two identical versions differed by
   up to 1.6 ms a frame on `tubes.json`, so a difference smaller than that proves nothing.
   - Use at least 8 pairs.
   - Look at how many pairs went each way, not only at the medians.
5. **Never swap versions with `git checkout -- <file>`.** It throws away what is not committed, and it did once during
   the spike. `ab.mjs` saves the working copy and writes it back at the end, also on an error or Ctrl-C.

### Opening samples

1. **Let the starting document settle before you switch.** Otherwise its own build and compile are counted in the
   next sample's time. `samples.cjs` waits for the readout to stay the same for 2 s.
2. **Some samples take seconds to settle** (the vine, six windows, sprout). A window of 1.5 s read them as having no
   preview at all. `--stable` sets the window; the default is 3 s.
3. **In zsh, `$FILES` holding several names is not split into words.** Use an array, or the tools' own loops.
