# 07c research: one generic program, and a second worker

## What a first picture waits on today (slice 7b)

- A part's first picture by rays compiles its own fragment program (`RayPlans.plan`'s `glsl`), then 7b's faster one
  (`fast`) after 1.5 s of rest. Each program is new text for every new tree shape, so the browser's shader cache never
  has it on a first visit.
- On a recent laptop GPU the reference program of the krater links and draws in about 0.8 s, its faster program in about
  1.0 s, the TV support's in about 0.9 s (scratch probe, SwiftShader, under load). A fresh cache on the laptop: up to
  about 6 s of the worker's thread for the faster program (7b's known limit, the drag waiting on it).

## The generic program

- One program reads the tree from a data texture: the header (counts and offsets), each leaf's kind, its offset into
  the rows and values, its island; the expression as a postfix of bits; the islands' tables. A part is one island whose
  box holds every ray. The kinds' member and hit functions are all compiled, switched on the leaf's kind.
- The expression's stack is one `uint` of bits: at most 31 levels (`RAY_GENERIC_DEPTH`). Every sample's tree fits; a
  deeper tree gets no code and keeps 7b's path.
- Compiled with every look feature (glaze, grain, every motif and the SVG motifs, 8 layers): a part's looks never force
  a compile. Curvature is not in it (its four probe traces would quadruple the trace code); a part shaded by curvature
  waits for its own program, as in 7b.
- Its pictures equal the own programs' (7b's faster one, `fast`) byte for byte on every sample tried, a dressed part
  included. A first run showed 10 000 shaded pixels differing on the dressed krater: the spec's fault, not the program's
  (the looks' box follows the part's bounds from the plan drawn before; the spec now gives the plan's bounds first).

### Compile cost

- SwiftShader (the specs' renderer): the raw generic program links and draws in about 6 s; the full view's program
  (three's lighting, every look feature) about 325 s, once per browser run (the shader cache then has it: the next
  pages draw it in seconds). This is the specs' cost, not the owner's: a hardware GPU compiles it in the background, once,
  and the browser keeps it across visits.
- The owner's laptop: measured by hand (task 4), cold cache and warm.

## A second worker

- A program's first draw holds its context's thread until the driver has finished the compile it deferred, even after
  `KHR_parallel_shader_compile` says it is complete. On a fresh cache that is seconds (7b: up to about 5 s of a drag).
- A second worker, with its own OffscreenCanvas and context, takes that first draw: the front worker goes on drawing
  every value with the program it has (the generic one, or the part's own once flipped). Once the back worker's first
  picture is finished, the page swaps the canvases' display at an animation frame: the next frame shows the back's
  canvas, already drawn with the same camera, so nothing changes on screen.
- Whether the GPU process compiles both contexts' programs on one thread (then the back's compile would still stall the
  front's draws) is measured by the paced traces: the front's per-value times during the back's compile.

## Sources

- KHR_parallel_shader_compile, Khronos WebGL extension registry (the completion status, and its limits).
- Chrome's GPU process: one command decoder per context, programs linked in the GPU process; the shader cache keyed on
  the program's source (Chromium source, `gpu/command_buffer/service/program_cache.cc`).
