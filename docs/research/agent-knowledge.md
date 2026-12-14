# Agents that know how to make a part: research and design

Research and design for #287, written for the owner's approval before anything is built. It answers, in this
order: what the target is, what the sources say, whether code-graph tools help here, how a fresh agent does today,
and then the design, point by point against the eight items of the issue's "Seen", with how it stays true as the
code changes. The decisions it asks for are listed at the end (§10).

**The owner's decision, 2026-12-14** (recorded on #287): treat AI agents as premium users of the library. The dream,
in the owner's words: "someone just npx a package and start building crazy parametric shapes from their prompt
line." Research and design now; a public package only after the format freeze at the end of milestone 2.

Sources are cited inline (author, title, venue, date). What was read in full, in part, or only cited is said for
each one.

## 1. The target, in one picture

Two audiences need the same knowledge, by two doors:

1. **An agent working in this repository** (the project's own sessions, Copilot, Codex): it reads `AGENTS.md` and
   the skills in `.claude/skills/`, runs the repository's commands, and must also know the contributor-only steps
   (adding an editor sample, its fixtures, the gate).
2. **An agent using the library from outside** (the npx dream): it has a shell, a prompt and the installed package.
   It must find, inside the package, how to write a part, how to check it, and how to show it, without the
   repository's history.

The design below builds door 1 first, in pieces that door 2 reuses unchanged after the freeze: the same commands
become the package's command-line tool, the same skills ship in the package, the same generated references become
the docs site's `llms.txt`.

## 2. What the sources say

### Anthropic's notes on skills, tools and context

- Barry Zhang, Keith Lazuka, Mahesh Murag, "Equipping agents for the real world with Agent Skills", Anthropic
  Engineering, 2025-10-16 (updated 2025-12-18 when the format became an open standard). Read in full. A skill is a
  folder with a `SKILL.md` whose name and description sit in the agent's context at all times; the body is read only
  when the task matches, and files beside it only when the body points to them ("progressive disclosure"). Scripts
  in the folder are run, not read, so they cost no context and give the same answer every time. Their advice: start
  from an evaluation on real tasks, watch where the agent goes wrong, and write those failures into the skill.
- Ken A. and colleagues, "Writing effective tools for agents — with agents", Anthropic Engineering, 2025-09-11. Read
  in full. A tool is a contract between a deterministic system and an agent that is not. Prefer a few tools that do a
  whole workflow ("schedule an event") over one wrapper per API call; return high-signal answers in natural words,
  concise by default with a detailed mode; truncate long output and say so; make error messages say how to fix the
  call. Measure tools on realistic multi-step tasks: run time, number of calls, tokens, errors.
- Prithvi Rajasekaran, Ethan Dixon, Carly Ryan, Jeremy Hadfield, "Effective context engineering for AI agents",
  Anthropic Engineering, 2025-09-29. Read in full. Context is a finite attention budget; give the smallest set of
  high-signal tokens. Instructions at the "right altitude" (neither brittle if-else rules nor vague goals);
  canonical examples rather than a list of every edge case; tools with no overlap ("if a human engineer can't say
  which tool to use, the agent can't either"); load details just in time from paths and searches.
- Thariq Shihipar and Sid Bidasaria, "A harness for every task: dynamic workflows in Claude Code", claude.dev blog,
  2026-06-02. Read in full. Workflows are small programs that run agents in sequence or in parallel. They exist to
  fix three failure modes: agentic laziness (stopping early), self-preferential bias (an agent judging its own work
  kindly) and goal drift. Patterns: classify-and-act, fan-out-and-synthesize, adversarial verification,
  generate-and-filter, tournament, loop until done. Good for evaluations and for rule adherence (one verifier per
  rule); not for routine tasks. **For us:** "build a part from a prompt" is a loop until done whose stopping test is
  code (the part evaluates, is closed, its sliders hold), not the agent's opinion; the benchmark of §4 is a
  fan-out over tasks with the result checked by commands.

### The skill format and the cross-agent conventions

- Anthropic, "Extend Claude with skills", Claude Code documentation (code.claude.com/docs/en/skills), fetched
  2026-12-14. Read: every section on writing skills, where they live, frontmatter, supporting files, lifecycle,
  dynamic context, forked runs, evaluation and troubleshooting; skimmed only: claude.ai sync, managed settings,
  permissions. Project skills live in `.claude/skills/<name>/SKILL.md` and load in cloud sessions too (this
  project's threads run there). A nested `.claude/skills` folder loads when the agent touches files below it. The
  description (with `when_to_use`) is capped at 1 536 characters and decides when the skill fires. Once used, a
  skill's body stays in context for the rest of the session, and after a compaction only its first 5 000 tokens come
  back: put the most important first. `` !`command` `` lines inject live output before the skill is read (Claude Code
  only). Rules that must always hold belong in hooks, not skills. Evaluate a skill on fresh sessions, with and
  without it: "leftover context masks gaps".
- Agent Skills specification (agentskills.io; `docs/specification.mdx` in github.com/agentskills/agentskills),
  fetched 2026-12-14. Read in full. `name`: at most 64 lowercase letters, digits and hyphens, equal to the folder's
  name; `description`: at most 1 024 characters, saying what the skill does and when to use it; optional `license`,
  `compatibility` (at most 500), `metadata`, `allowed-tools` (experimental). Optional folders `scripts/`,
  `references/`, `assets/`. Budget: about 100 tokens of metadata always loaded, a body under 5 000 tokens and 500
  lines, references one level deep. A validator exists (`skills-ref validate`).
- `AGENTS.md` (agents.md; README of github.com/openai/agents.md), fetched 2026-12-14. Read in full. "A README for
  agents": plain Markdown at the root, the nearest file wins in a monorepo, no required fields. Ours exists and is
  for contributors; nothing yet speaks to a *user* of the library.
- Jeremy Howard, "The /llms.txt file", v2.1, llmstxt.org (first 2024-09-03, last modified 2026-11-28). Read in
  full. A Markdown file at `/llms.txt`: an H1 name (the only required part), a one-paragraph summary, guidance, then
  H2 sections of `[name](url): note` links; each linked page should also exist as clean Markdown at the same URL plus
  `.md`. Test it by asking an agent questions with only the file as a start. **For us:** the docs site of the launch
  plan gets one, generated from `docs/` and the references of §5.

### The Model Context Protocol against a plain command

- Model Context Protocol specification, version 2025-11-25 (modelcontextprotocol.io): the overview, "Architecture"
  and "Server features: tools" read in full. Not read: the transport and authorization pages and the client features
  (sampling, roots, elicitation), which say how to connect a server, not whether a server beats a command. Servers
  are meant to be small, composable and isolated from the conversation (they should not read the whole conversation). A server offers tools (the model calls
  them), resources (context) and prompts (templates the user picks). A tool declares a JSON Schema for its input and
  may declare one for its output; a result can carry text, images (PNG as base64), resource links and a
  `structuredContent` object matching the output schema. Two kinds of error: protocol errors, and execution errors
  (`isError: true`) whose text should let the model "self-correct and retry". A person should be able to deny any
  call.
- **Reading.** Every agent the owner uses here has a shell (Claude Code, in the cloud and on the Mac; Codex;
  Copilot's agent). A command-line tool reaches all of them with no setup, prints text the agent reads, and writes
  PNG files it can open. MCP adds two things a command lacks: a typed schema the client checks, and a way in for chat
  applications without a shell (Claude's desktop and web apps). Both are worth having *after* the commands exist,
  as a thin adapter over the same functions. Decision proposed in §10: commands now, MCP after the freeze.

### How code-CAD projects teach agents

- Paul Fremantle, `build123d-mcp` 0.3.92, PyPI page (2026-12-11), its README and its `llms.md` (the reference it
  gives agents, github.com/pzfreo/build123d-mcp, fetched 2026-12-14). All read in full. An MCP server over the build123d Python library: run code in a persistent session, render PNG/SVG/DXF, measure
  (volume, area, box, topology, centre of mass), list features, select faces by a digest that must match exactly one
  face, check printability, export. It ships three skills in the Agent Skills format (modelling, editing, repair) and
  a default system prompt. Its loop: one feature at a time, measure after each step ("prefer `measure()` over
  `render_view()`: numbers are unambiguous"), render only once the numbers pass, validate before export. Three tools
  match our needs closely: `validate` (watertight, manifold, open edges, a PASS/FAIL line), `design_audit` (rebuild
  with each named parameter nudged ±10 % and label it robust, brittle, coupling, not a design parameter or
  inconclusive: a probe of slider ranges) and an
  experimental `verify_spec` (check the part against a declared spec of envelope, volume and features, each answer
  labelled with how it was measured). Its quick reference says "every example is tested on each release", and a
  failed run never advances the session's state. The maintainers claim the same model scored 0.360 without the server and 0.457 with it on CADGenBench
  (June 2026), validity 88 % to 100 %; not checked here.
- Greg Sweeney, "Zookeeper: the conversational CAD agent for parametric modeling", Zoo research page, 2026-02-05.
  Read in full. An agent that plans, writes Zoo's KCL language, runs the model often to catch errors, looks at
  multi-view snapshots, computes mass, centre of mass, area and volume, and searches the documentation while it
  works. Zoo moved from generating B-reps directly to an agent writing a design language. No numbers given.
- Mei Chen, Yu Xia, Haipeng Mao, "Parametric CAD Bench v3: evaluating agentic parametric CAD authoring from text and
  engineering drawings", gNucleus AI, arXiv 2611.02659, results of 2026-09-24. Read in full. 100 tasks in FreeCAD 1.1 (30 create, 30 create-then-edit, 40
  from a drawing); the score is the harmonic mean of a geometry score (volume, areas by surface type, moments,
  alignment) and a specification score (named dimensions measured on the result). Best system 61 %; 30 % of all
  runs score zero; five tasks score zero for every system, **all of them create-then-edit**. The paper does not
  measure what helped (documentation, feedback or verification). **For us:** editing an existing part is the hard
  case, so the benchmark must include it; and scoring by measured dimensions, not by eye, is the right model.
- Jeremy Wright (a CadQuery maintainer), `cadquery-llm-skill`, github.com/jmwright/cadquery-llm-skill, README and
  `SKILL.md`, `concepts/brep-mindset.md`, `patterns/anti-patterns.md` and `patterns/common-patterns.md` read in full
  2026-12-14. Not read: `concepts/selectors.md`, `workplanes.md`, `free-function-api.md` and `examples/`, which are
  reference on CadQuery's own API, not on how to teach an agent. It exists because
  "LLMs regularly get CadQuery wrong": they think in Booleans instead of the library's own features, misuse
  selectors and build in global coordinates. The skill is a dense quick reference (the two APIs, a selector table,
  numbered anti-patterns with the right form beside the wrong one, what a kernel error usually means), then deeper
  files one level down, and a local copy of the docs to grep. "All code examples must be verified before
  submission." Small open models (under 14 billion parameters) ignore it. For build123d, a web search on 2026-12-14 for its
  documentation for language models found no such page, only `build123d-mcp` above; build123d.readthedocs.io is
  blocked from this session, so this is not confirmed on the site itself.
- `openscad-mcp` (PyPI `openscad-mcp`; README fetched from github.com/quellant/openscad-mcp, which names
  github.com/robertcoop/openscad-mcp as its home; no author named): README and its skill
  `skills/openscad-design/SKILL.md` read in full 2026-12-14; `API.md` (the parameter list of each tool) not read. Twelve tools over OpenSCAD's command line: render with a stated
  scale, exact measures, checks between named parts (interference, clearance, contact), printability, export.
  Every answer carries parsed `errors`, `warnings` and `hints`, because "OpenSCAD exits 0 on a failed `assert()` …
  and draws a blank scene". `validate` can sweep a variable over values and report where a predicate flips: a slider
  probe again. The same checks run from a shell (`openscad-mcp check checks.yaml`, exit code 0/1/2), so one code base
  serves both a command and MCP. It ships a skill, a deterministic evaluation harness of 15 tasks, and counts each
  image's cost (about 640 vision tokens) so agents ask only for the views they need. Its skill opens with one rule:
  "**numbers decide, pictures confirm**", because "vision models routinely rate a broken model as fine"; measure and
  validate first, then one to three views, since "a four-view contact sheet is worse than one well-chosen view" for
  the model's own judgement. It asks the agent to state units, orientation and datum before writing code, to name
  every dimension a person might change, to iterate by changing one variable and re-measuring, and to write check
  limits "as SCAD expressions of the model's parameters … never as copied numbers: a copied number keeps passing
  after the parameter changes" (our item 6 of "Seen", met elsewhere).

### This project's own precedent

- 507's `docs/toolbox.md` (507 at eb76b0c, 2026-11-30), read in full: every shared helper with the first line of
  its doc comment and its file and line, generated by `pnpm 507 toolbox`, plus a hand-written "Pitfalls" part kept
  between markers that the generator preserves. "Search here before writing a helper." This is the model for §6:
  generated where the code knows the answer, hand-kept where only experience does, both in git.

## 3. Code-graph tools, tried on this repository

Graft was tried on 2026-12-10 (comment on #287). graphify was tried today, the same way.

**graphify** (graphifyy 0.9.130 from PyPI, on a copy of main at eda0764 made with `git archive`):
`graphify extract repo --code-only` builds its structural layer with tree-sitter and no model key. It took 9.0 s on
four cores: 430 code files, 5 689 nodes, 17 237 edges, 203 communities, 6.9 MB in a `graphify-out/` folder beside
the target. A second run into a fresh folder gave identical nodes and edges, so this layer is deterministic. It
skipped the 154 non-code files (129 of them Markdown): its document layer needs a language model (inside Claude Code its `/graphify` skill
makes the running agent extract concepts; headless, it needs an API key). That layer was not tried; its output
would be model-made, would differ between runs, and would live in the same untracked folder. It reported a syntax
error in `src/scene/Scene.ts` at line 138 (partial extraction) and no symbols for 60 code files. It also offers to
install git hooks and edit `CLAUDE.md`, which we would not accept.

The five questions the bracket's agent had to answer, asked with `graphify query "<question>" --budget 800` in these
words: "ports of the freeform/prism node type", "exact volume of a Boolean result", "adding an editor sample which
fixtures wire-baseline engine-meshes", "view.params keys sliders groups units", "how to make a countersink cone
revolve"; then with its cheap lookups (`def`, `callers`, `tests`):

| Question | Graft (2026-12-10) | graphify (2026-12-14) | grep |
|---|---|---|---|
| Ports of `freeform/prism` | the `GraphNodeType` interface, not the entry | `Primitives.prism`, the vessel recipe, noise; `def REGISTRY`: "not found" | `src/model/Graph.ts:2474`, the entry |
| Exact volume of a Boolean result | `BooleanResult`, `shellOf`; not the volume | starts from `exact()`, `Result`, `BooleanResult`, `.volume()`; `ShellBuilder.volume()` (static, `src/solid/BrepShell.ts:283`) and `ShellBuilder.fromResult()` are among the 34 nodes it shows (of 412 found); `tests fromResult`: "no tests found", wrong (8 specs use it) | `src/solid/BrepShell.ts` |
| Adding an editor sample: which fixtures | eight editor specs, not the fixtures | `fixtures()` in `test/support/wireBaseline.cjs`; `callers fixtures` with its grep cross-check adds `engineHash.cjs`; not the JSON fixtures, not the counts in `testEngine.cjs` and `testEditorWires.cjs` | the 10 files that read `wire-baseline` or `engine-meshes` |
| `view.params` keys | `rangeOf` and noise | noise (view classes, the playground's sliders) | `editor/controls/README.md:44`, the full list |
| How to make a countersink | `cone` methods | `cone`, `revolve`, `roundedCone`; nothing about `revolve` lofting circles | nothing either: it is knowledge, not code |

**Reading.** graphify gets nearer than Graft where the answer is a function (question 2, where the right two
methods are in its list among 32 others, and question 3, helped by its grep cross-check), and the same where it is
not: this repository's knowledge sits in a string-keyed registry,
in JSON, in prose and in pitfalls written nowhere. Neither beats `grep` on these questions, and both keep their
output outside git, where nothing tests it. Their call-graph lookups (`callers`, `outline`) could help a contributor
before changing a function, but that is not what #287 is about. Not done: the issue's "and their peers" (no third
tool was tried) and the owner's 2026-12-10 test of each tool on the benchmark with and without it. Both tools
missed the answers the benchmark agent needed (the fixtures, the exact volume's tolerance, the `view.params` keys),
so a timed run with them was not worth a second benchmark slot. **Recommendation:** adopt neither; generate the few
references that matter from the code itself (§5), check them in, and test them (§6).

## 4. The benchmark, and how a fresh agent does today

### The task

> « Fais-moi un configurateur pour un porte-crayons : un godet à fond plein, extérieur polygonal à N côtés (6 par
> défaut), intérieur rond, à peu près 80 mm de haut et 70 mm de large. Je veux pouvoir régler la hauteur, la
> largeur, l'épaisseur de la paroi et du fond, et le nombre de côtés, avec des curseurs qui ne cassent jamais la
> pièce. »

A fresh general-purpose agent (Claude Opus 5.5), given only a built checkout of main at eda0764 and the request
above, asked to log each file read, script written, command run and pitfall met, with timestamps. It was asked not
to run `gate:fast` (another job shared the machine's four cores) and to log where it would have.

### "Before" numbers (one run, 2026-12-14)

| Measure | Before |
|---|---|
| Time to the first valid graph (closed, genus 0, volume against the exact formula) | 2 min 23 s (agent's log) |
| Time to "done" (ranges checked, spec written, sample added) | 23 min 32 s (log); 23 min 56 s measured by the harness |
| Files read | 10 distinct before the first valid graph; 14 distinct (19 reads) in all, plus 8 searches |
| Helper scripts written from scratch | 6 (`check-cup.mjs`, four probes, a timing script), plus the graph and a spec |
| Commands run | 31, of which about 15 minutes sweeping slider ranges with its own script |
| Gate runs | 0 (not allowed); the three specs that read the samples, run afterwards on its tree: 169 passing, **3 failing** |
| Pitfalls met | 4 about the project (3 logged as pitfalls, the volume gap as a failed result), 2 about its own edits |
| Not done | check page, editor opened, review |

What it met:

1. A number node may not be called `e` (a constant of `Expr`). The rule is written (`docs/visual-programming.md`
   names "a function or constant of `Expr`", with `pi` and `round` as examples), but `e` is not listed.
2. The result's `report.volume` is the coarse analysis mesh's volume (1.8e-3 above exact here); it computed the
   print mesh's volume itself and bounded it against the exact formula.
3. The graph's verdict says "evaluate with certify to prove them", but a graph document has no way to ask for it;
   it compiled the graph to a Model document to certify.
4. With a 1.2 mm wall at 120 mm width the mesh is closed but the certified verdict is `unproven` (the round cavity
   nearly touches the flat sides); it raised the wall's minimum to 2 mm.
5. It named its number nodes in French (`paroi`, `fond`). Nothing stopped it, but the node-catalogue decisions of
   2026-12-14 (#174) and #402's wanted item 6 ("ids, port names, choices and face names stay English") want ids in English and labels in `locales/<lang>/`; the skill must say so.
6. **The hidden couplings of "Seen" item 7 are still there.** It added the sample to `editor/samples.ts` and never
   learned of the fixtures: `testEditorWires` fails (a hand-written count, 51 against 50), and `testWireFixtures`
   and `testEngine` fail on the recorded baselines. Its first gate run would have been red, and on the bracket that
   cost about an hour.

**Reading.** For a simple part the first valid graph is fast; the format is learnable from `docs/` and a fixture.
The time goes to things the repository could do or say: checking slider ranges (six throwaway scripts, most of the
run), knowing which volume is exact, and the couplings it cannot see. That is where "drastically" must be measured.
One run is not a distribution: the "after" measurement runs three tasks three times each (below).

### Targets for "after"

The benchmark becomes three tasks, each run three times on fresh sessions, before and after: the pencil cup above; a
part with Booleans and a repeated component (closer to the bracket, still not the bracket); and an edit of an
existing sample ("add a drainage hole whose diameter is a slider"), since edits are where every system in Parametric
CAD Bench v3 scored lowest. Measured per run, from the same log: time to the first valid graph; time to a configurator
delivered with its probe report and contact sheet **and the gate green**; files read before the first valid graph;
helper scripts written; gate runs until green; pitfalls met that the repository already describes.

| Measure (median of 3) | Before (cup, 1 run) | Target after |
|---|---|---|
| First valid graph | 2.4 min | at most 3 min (keep it) |
| Delivered, ranges checked, gate green | not reached in 24 min (gate would fail) | at most 15 min for the cup, 30 min for the Boolean part |
| Files read before the first valid graph | 10 | at most 5, the skill included |
| Helper scripts written | 6 | 0 |
| Gate runs until green | not measured (0 run; 3 specs red, so at least 2 estimated) | 1 |
| Project pitfalls met | 4, of which 1 written in general form | none that the skills describe; each new one added to them |

## 5. The design, point by point

Each item of "Seen" gets the lightest piece that answers it. The pieces are: four short skills, four generated
references, one command-line tool with five subcommands, the sample couplings removed, and one worked example (the
bracket, from sketch to configurator, inside `make-a-part`).

| "Seen" item | Piece chosen | Why this one |
|---|---|---|
| 1. How to write a document, which features fit | Skill **`make-a-part`**: the route from a description to a graph (one page), pointing to the generated **node reference** and **expression reference**; its "Pitfalls" start with the bracket's (`revolve` lofts circles, use a cylinder and a cone for a countersink; a prism's corner radius is its third value; `sind`/`cosd` exist) and the cup's (`e` is reserved; width across flats against `radius` to the corners) | Knowledge, not code: only a skill can say it. Short, so it stays loaded |
| 2. How to check a part exactly | Command **`check`**: evaluate a graph with values set, certify it, and print the verdict, closedness, genus, open edges and the **exact** volume from the shell (`Graph.shellOf`), never the mesh's. Skill **`check-a-part`** says when to use which number | The cup and the bracket both wrote this check themselves. A command gives the same answer every time and costs no context |
| 3. The graph format and the editor's nodes | Generated **node reference** (every node type: ports, kinds, defaults, ranges, help, from `Graph.REGISTRY`), **expression reference** (functions and reserved names, from `Expr`), **Model features reference** (from `schema/model.v1.schema.json`, checked against the features `Model.ts` accepts when the reference is built: `lathe` is accepted by the code and absent from the schema today), **`view.params` reference** (keys and meanings). Checked in under `docs/reference/`, tested. `view.params` is declared today only as `"view": {"type": "object"}` in `schema/graph.v2.schema.json`, its keys are in `editor/controls/README.md:44` and `editor/main.tsx`: first declare them in the schema (an additive format change, allowed before the freeze), then generate from it | The answers are in the code; generating them keeps them true. Today the 127 node types are only in the registry of `src/model/Graph.ts` and the schema, and the rest in 1 260 lines of prose |
| 4. A generator written from scratch | **No authoring library yet.** The skill shows a complete small graph to copy, and `check` closes the loop. Revisit when the Boolean-part benchmark shows agents still writing generators | The cup needed none. The format changes soon (#400 one definition per variant, #401 typed controls), so a helper now would be rewritten before the freeze, and it would be a public API (an owner's decision) |
| 5. Slider ranges found by hand | Command **`probe`**: sweep each slider over its range, then the corners of the range box, and report where the solid stops being closed or certified, with the values; `--grid` for pairs | The single biggest cost in the cup run (15 minutes of sweeps through its own check script, plus four probe scripts) and on the bracket (65 values by hand) |
| 6. A test checked against itself | Skill **`check-a-part`**, one rule with an example: the expected value comes from the description (a closed form you derive, or a measure a person gave), never from the graph; plus the spec template the cup's agent reinvented | A reviewer caught it once; the rule must be read before the test is written |
| 7. Hidden couplings when adding a sample | **Remove** the hand-written counts (derive them from `editor/samples.ts`); **one command** to add a sample's fixtures (`npm run fixtures -- --add <key>`), and the failing specs' messages name it. A contributor-only skill **`add-editor-sample`** for what stays | Proven again today: three specs red, invisible to the agent. Removing beats documenting |
| 8. Pictures of the part | Commands **`sheet`** (six views as one PNG, the "planche", for the owner; `--view iso` gives the agent one chosen view) and **`page`** (the editor opened on one document, or the check page's live configurator from #411) | Built ad hoc on the bracket. Numbers decide and pictures confirm (openscad-mcp's rule): the agent checks with `check` first, then looks at one view to catch a wrong orientation or a feature on the wrong face |

### The command-line tool

One entry point, so there is no overlap to choose between (Rajasekaran et al.): in the repository
`npm run part -- <subcommand>`, and after the freeze the package's own binary, so the npx line is the same command.

- `part check <doc> [--set name=value …] [--json]`
- `part probe <doc> [--slider name] [--corners] [--grid a,b] [--json]`
- `part sheet <doc> [--set …] --out sheet.png`
- `part page <doc>` (prints the path or URL to open)
- `part nodes [family|type]` (the node reference, filtered: the same text as the generated file)

Output follows Ken A.: a short verdict first, numbers in plain words, details on `--json`; every error names the
node id and port and says what to change ("number node `e`: `e` is a constant of expressions; rename it"). No
network, no randomness: the same document gives the same report. Its name is a public name, so it is decision 3 of
§10 (the project may be renamed).

### The skills

In `.claude/skills/`, in the open format so other agents can read them, each under 200 lines, each pointing to
references rather than copying them:

- `make-a-part`: from a description to a configurator: read the description, choose nodes (node reference), write
  the graph (the copyable example), set `view.params`, run `check`, then `probe`, then `sheet`; deliver the link,
  the probe report and the sheet. Pitfalls.
- `check-a-part`: which number is exact and which is a mesh's, certify, closedness and genus, the test rule of
  item 6, the spec template.
- `make-a-mechanism`: see §8.
- `add-editor-sample` (contributors only): register the sample, `npm run fixtures -- --add`, the gate.

The first three are written for both doors of §1 and ship in the package later; the fourth stays in the repository.
`AGENTS.md` stays as it is and gains one line pointing to the skills.

### Graph guidance from the node-catalogue decisions (#174, 2026-12-14)

The skills teach graphs the way the owner decided they will be, in this project's own words:

- Every input can take a wire. A constant typed into a port stays allowed, but the skill wires each dimension from a
  number node, so every dimension can become a slider.
- A computed value comes from an Expression node whose inputs are ports you add and name. Expressions never read
  another node by its name.
- The engine evaluates values as numbers; nodes come from one definition per variant (#400).
- No raw JSON fields: points, vectors and planes have typed controls (#401); the skill never tells an agent to paste
  JSON into a node.
- Code, ids and node names are in English; labels shown to people come from `locales/<lang>/`, English and French
  first (#402). The cup's agent named its nodes in French; the skill says not to.

Where a decision is not built yet, the generated reference shows what the code does today, and the skill says what
changes when the issue lands. No vocabulary, nicknames or help texts are borrowed from Grasshopper.

### What waits for the freeze (the npx door)

After milestone 2: the package declares its binary (`part`), ships `skills/` and a user's `AGENTS.md`, and the docs
site publishes `llms.txt` with `.md` pages built from `docs/` and the references. `npx <package> skill install`
copies the skills where the agent will find them. An MCP server, if wanted then, is a thin adapter over the same
functions: `check` and `probe` returning their report as `structuredContent` and `sheet` as an image.

## 6. How it stays true

A note left to rot is worse than none, because an agent trusts it. Each piece has a test in `gate:fast`:

1. **Generated references match the code.** One spec per reference regenerates it in memory and compares it with
   the file, as the schema's ratchet does today; the message says which command rewrites it.
2. **Every code block in a skill runs.** Blocks marked to run (a graph, a command) are executed against the built
   library in a temporary folder and must pass; the copyable example graph must `check` closed.
3. **Every path and command a skill names exists.** Paths are checked on disk and `npm run` names in
   `package.json`; issue numbers would be checked by the night's `gate:full`, which is proposed here to allow a network call for it.
4. **The skills follow the format.** Name and folder match, the length limits of §2, the line budget, references one
   level deep: checked by our own spec, with no new dependency.
5. **Pitfalls are dated and sourced.** Each line names the issue or thread that met it. When a fix removes the cause,
   the fix's PR removes the line (its test proves the pitfall is gone). Sessions add a line when they meet a new
   one.
6. **Changing a skill runs its tests.** `gate:fast` maps `.claude/skills/**` and `docs/reference/**` to the skill
   and reference specs, as it maps a package to its own specs today (#337).
7. **The benchmark is re-run** when a skill or a command changes a lot, and its numbers go on that PR's check page.

The issue asks whether `AGENTS.md`'s definition of done should say "update the skill when the behaviour it
describes changes". Recommended, as its own PR (decision 5).

## 7. Couplings to remove

From the cup run and the bracket: the counts in `testEditorWires.cjs` and `testEngine.cjs` derived from
`editor/samples.ts`; the two fixture files (`test/fixtures/wire-baseline.json`, `engine-meshes.json`) regenerated for
one new key by one command, other keys unchanged; and each failing comparison prints that command. The "evaluate
with certify" message of a graph's verdict either gains a way to certify a graph (a `certify` field or a
`part check` that does it) or stops pointing to something a graph cannot do; `report.volume` is renamed or
documented as the analysis mesh's. These are small kernel and test issues, filed after approval.

## 8. Articulated mechanisms

Today the kernel measures mechanisms but does not define them: clearance and contact between posed solids, the
closest approach along a motion, mass properties (`docs/mechanics.md`, #150). Joints in the kernel are a proposal
(#152, `docs/research/joints.md` and `joints-proposal.md`, PR #443). 507 builds its movements with its own packages
(`packages/movement`, `packages/kinematics`, `docs/toolbox.md`), and 507 is frozen (the owner, 2026-12-13, noted on
smor/507#57).

**The skill `make-a-mechanism`** says, in this order: what works today (pose each part by hand, a turn about an
axis then a move; check clearance at sampled poses and along the motion; mass properties); what does not exist yet
(declaring joints, solving a loop, driving a mechanism by one slider), each with the issue that will bring it (#152
and the build issues that follow it); and a short worked example (a crank and a rod checked for clearance over a
turn). When joints land, their PR updates the skill, and the skill's test (§6, item 2) runs its example.

**The 507 issue it needs** (drafted here, not filed until the owner agrees, and not before 507 thaws):

> **Title:** Agents know how 507 builds a mechanism: a skill from the line and the toolbox
>
> **Seen:** nurbs-ts #287 (2026-12-14) adds a `make-a-mechanism` skill in the kernel. How a movement is really
> built (the line, `defineMovement`, kits, hooks, the pitfalls in `docs/toolbox.md`) lives in 507 only.
> **Wanted:** 1. a skill in 507's `.claude/skills/` that walks from Brown's figure to a checked model, pointing to
> `docs/line.md` and the generated toolbox; 2. the kernel skill links it; 3. its code blocks run in 507's tests.
> **Tests:** the skill's blocks run; every path it names exists. **Acceptance:** a fresh 507 session asked for a
> simple movement loads the skill and reaches `pnpm 507 check <key>` green. **Size:** small.

## 9. The build, in small PRs

Each lands on main by its own PR with its gate and check page, in this order (each one helps the benchmark on its
own):

1. `part check` and `part probe`, with their specs (the probe on the bracket sample reports every slider closed
   within its ranges and finds #284's openings outside them).
2. Remove the sample couplings (§7).
3. The generated references and their specs (with `view.params` declared in the schema first).
4. The skills `make-a-part` (with the bracket as its worked example and its pitfalls), `check-a-part`,
   `add-editor-sample`, with the skill specs of §6.
5. `part sheet` and `part page`.
6. `make-a-mechanism`.
7. The "after" benchmark, on its check page.

## 10. Decisions for the owner

1. **Adopt the design of §5** (skills, generated references, one command-line tool, couplings removed), and neither
   code-graph tool (§3). Recommended.
2. **Commands now, MCP after the freeze** (§2). Recommended.
3. **The tool's name.** Recommended: `part` inside the repository (`npm run part -- check …`); the package's binary
   name waits for the rename question of the launch plan.
4. **No authoring library for graphs yet** (§5, item 4); revisit after the Boolean-part benchmark. Recommended.
5. **`AGENTS.md` definition of done** gains "update the skill when the behaviour it describes changes", in its own
   PR. Recommended.
6. **The benchmark targets of §4** as the meaning of "drastically". Recommended.
7. **The 507 issue of §8**: file it now as `blocked` on 507's thaw, or keep it here. Recommended: keep it here until
   507 thaws.
