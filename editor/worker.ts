// The editor's worker: the engine, serving the page that made it. The evaluation (one Graph whose cache survives between
// edits, the analysis mesh then the view mesh of every solid, the shelf, the print files, the early stop when a newer
// request arrives) lives in src/engine/Engine.ts (docs/engine.md); this file is what editor/build.mjs bundles as the worker.
// Its port plans the shelf by rays where a preview request asks it (#650 slice 7e, editor/shelfPlanning.ts): the page
// receives the shelf's plan, not its trees.
import { Engine } from "../src/index.js";
import type { EnginePort } from "../src/index.js";
import { shelfPlanning } from "./shelfPlanning.js";

Engine.serve( shelfPlanning( self as unknown as EnginePort ) );
