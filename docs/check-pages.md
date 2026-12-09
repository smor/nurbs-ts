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
2. For a before-and-after comparison, build main in a temporary detached worktree:

   ```
   git worktree add --detach .claude/worktrees/main-before origin/main
   (cd .claude/worktrees/main-before && ln -s ../../../node_modules node_modules && npm run build)
   ```

   Remove it afterwards with `git worktree remove .claude/worktrees/main-before`.
3. Write the texts, a small JSON file kept outside the repository (each value is shown as plain text, never as markup):

   ```json
   {
     "title": "What the owner gets, in one line",
     "finding": "What was seen, in two or three plain sentences.",
     "notChecked": [ "Each thing that was not checked, one per item." ],
     "verdict": "The reviewer agent's verdict: pass, or the blocking findings and how they were fixed.",
     "gate": { "text": "gate:fast passed: … tests, … @slow tests of the files touched. gate:full was not run.", "figure": "1290", "figureLabel": "tests pass in gate:fast" },
     "howToTry": { "intro": "On your Mac, from the repository:", "commands": "git pull\nnpm run editor", "then": "Open … and you should see …" },
     "labels": { "tube": "Tube on the shared curve" }
   }
   ```

4. Build the page:

   ```
   npm run check-page -- --texts texts.json --out index.html --before .claude/worktrees/main-before \
     test/fixtures/wires/curve-shared.graph.json editor/samples/wall-bracket.graph.json
   ```

   Each document is evaluated with `new Graph().evaluate()` for all its outputs, or for the outputs named after a
   colon. Per output the page records the volume, closedness and genus (`checkClosedManifold`), the face names, the
   kernel's verdict and the view mesh (vertices rounded to 1e-3 mm, with each triangle's face). With `--before`, the
   same is measured on that build, and every field that differs is highlighted; a part that changed can be turned in
   3D both before and after. `--data-out data.json` also keeps the measured data; `--data data.json` builds a page
   from data measured earlier. `node scripts/check-page/data.mjs` measures alone.

The output is one self-contained HTML file (three.js r128 comes from cdnjs). It is published privately for the owner,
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
- Comparisons are exact: the kernel is deterministic (`core/Fdlibm`), so any difference in a volume is shown, however
  small.
