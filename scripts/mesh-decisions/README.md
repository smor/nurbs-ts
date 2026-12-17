# Functions that still decide with a mesh

"Exact geometry first" (AGENTS.md): a mesh is an output or a search aid, never what decides the model. Each file here
names one function of `src/` that still decides something with a mesh, as `<source path>/<function>.txt`, and holds one
line: what it decides with the mesh, and the exact way to decide it instead (#570).

- `npm run ratchets` runs `scripts/check-mesh-decisions.mjs`, which fails on a function that uses a mesh and is neither
  listed here nor exempt in the script (with its reason), and on a file here whose function no longer uses a mesh.
- The list only shrinks: a fix removes a file, nobody ever adds one (`scripts/check-ratchets.mjs` refuses a file that
  the base did not have). Renaming a listed function is refused too, as a stale file and an added one: decide the
  function exactly, or leave its name.
- This README keeps the folder in git once the last file is gone, so that the ratchet keeps holding an empty list.
