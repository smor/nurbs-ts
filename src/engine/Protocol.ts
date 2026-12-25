import type { GraphDocument, GraphResult, GraphValue } from "../model/Graph.js";
import type { ModelPreview } from "../model/Model.js";
import type { Scene } from "../scene/Scene.js";
import type { QualityOverride, QualityTask } from "./Quality.js";

/**
 * The version of the engine's message protocol. A page, a worker and a Node script that talk to the same engine agree
 * on it; it changes when a field is renamed or removed (a field only added does not change it). Version 2 (#194): the
 * result, refine and part replies no longer carry the flat mesh fields (`pos`, `idx`, `face`, `names`, `normal`); their
 * mesh is the glTF `scene` alone.
 */
export const ENGINE_PROTOCOL = 2;

/**
 * Fields a message carries besides the ones its kind defines. The engine echoes the extras of a request on every reply
 * to it, so a caller can tag a request with whatever it needs to recognise the answer.
 */
export type Extras = { [field : string] : unknown };

/** Asks the engine to evaluate a document: one output, or (with `shelf`) every output. */
export interface EvaluateRequest {
    kind : "evaluate";
    /** The view that asks: its replies come back with the same `view`, and a newer `seq` of it supersedes an older one. */
    view : string;
    /** The request's number within its view; the replies carry it. */
    seq : number;
    doc : GraphDocument;
    /** An output's name, or a reference to any solid node (`"@cut"`); default: the document's first output. */
    output? : string;
    /** Every output of the document, one reply each, instead of one output. */
    shelf? : boolean;
    /**
     * The scenes the page holds (#315): by output name, the fingerprint of the scene it draws for that output (the
     * `fingerprint` of the reply it came with). A reply attaches a scene only where its fingerprint differs from the one
     * listed here. Without it, every reply carries its scene (the "force": a fresh page, a reload, a script); an editor
     * or a viewer that keeps what it drew always sends it, `{}` when it holds nothing. Since `ENGINE_PROTOCOL` 2 (a field
     * only added).
     */
    have? : { [output : string] : string };
    /**
     * What the build is for (`Quality`, #476): it decides which meshes are sent. Default `"editing"`, today's replies.
     * When it is given, every reply to the request names it.
     */
    task? : QualityTask;
    /** Changes to the task's profile for this request only, after the engine's own (`EngineOptions.quality`). */
    quality? : QualityOverride;
}

/** How a solid looks, as a reply carries it: a look's values and the names of the faces it covers. */
export interface EngineLook {
    id : string;
    kind : "material" | "band" | "motif";
    values : { [k : string] : number | string };
    faces : Array<string>;
}

/**
 * The first answer to an evaluate request for one output: the analysis mesh (the Booleans' own, at once) as a glTF
 * scene, with the volume, the verdict and the state of every node; or the failure.
 */
export type ResultReply = {
    kind : "result";
    view : string;
    seq : number;
    /** The task of the request (`EvaluateRequest.task`), on every reply to a request that names one (#476). */
    task? : QualityTask;
    ok : true;
    ms : number;
    volume : number;
    /** How many faces the result has. */
    faces : number;
    verdict : { kind : GraphResult["verdict"]["kind"], reasons : Array<string> };
    nodes : GraphResult["nodes"];
    model : GraphResult["model"];
    params : GraphResult["parameters"];
    looks? : Array<EngineLook>;
    /**
     * Every value the document gives (`Graph.values`, #175): its type, the persistent name it carries and its value as
     * numbers; the nodes in the document's `view.preview` also carry the data to draw them, their typed arrays transferred.
     */
    values : Array<GraphValue>;
    /** Why `Graph.values` could not be asked (then `values` is empty); absent otherwise. */
    error? : string;
    /**
     * A one-part glTF scene (`Scene`, docs/scene.md) built from this reply's mesh: the part is named for the output, its
     * vertices are the mesh split per face, with the exact normal of every corner, its edges and seams, and the result's
     * looks as materials. It has a buffer of its own that is handed over with the reply (transferred, never copied); only
     * the small glTF JSON object is cloned. The parts of one request together make the document's scene
     * (`Scenes.merge`); the engine never lays them out. It is the reply's only
     * mesh: since `ENGINE_PROTOCOL` 2 the flat mesh fields are not sent (the owner's decision of 2026-12-11 on #194).
     */
    scene? : Scene;
    /**
     * The fingerprint of the scene that stands for this output now (`Fingerprint.of`, 32 hexadecimal digits; #315), sent
     * whether the scene is attached or not: absent `scene` and `sceneError`, the page already holds the scene of that
     * fingerprint (the request's `have`) and keeps drawing it. On a first answer (`result`, a `part` without `refine`) it
     * can be the fingerprint of the view scene the page holds, when this edit rebuilt the analysis scene it was made with
     * byte for byte (docs/engine.md, "Sending only what a page lacks"). Absent when there is no scene (`sceneError`).
     */
    fingerprint? : string;
    /** Why this reply's scene could not be built (then `scene` is absent, and the reply has no mesh); absent otherwise. */
    sceneError? : string;
} | {
    kind : "result";
    view : string;
    seq : number;
    task? : QualityTask;
    ok : false;
    error : string;
    /** Where the document failed, when the evaluation says (a `GraphError`): the stage and the node, port or output at fault. */
    failure? : EngineFailure;
    ms : number;
    /** The values that compile, as on an ok result: a refused document still gives them (#175). */
    values : Array<GraphValue>;
};

/**
 * The second answer: the view mesh, tessellated from the exact shell within 0.1 mm with far fewer triangles, and the
 * largest deviation measured from the exact faces (null: not measured). Absent when the view mesh could not be built.
 */
export type RefineReply = {
    kind : "refine";
    view : string;
    seq : number;
    task? : QualityTask;
    refine : true;
    deviation : number | null;
    /**
     * A one-part glTF scene (`Scene`, docs/scene.md) built from this reply's mesh: the part is named for the output, its
     * vertices are the mesh split per face, with the exact normal of every corner, its edges and seams, and the result's
     * looks as materials (so the scene is complete by itself). It has a buffer of its own that is handed over with the
     * reply (transferred, never copied); only the small glTF JSON object is cloned. The parts of one request together
     * make the document's scene (`Scenes.merge`); the engine never lays them out. It is the reply's only
     * mesh: since `ENGINE_PROTOCOL` 2 the flat mesh fields are not sent (the owner's decision of 2026-12-11 on #194).
     */
    scene? : Scene;
    /**
     * The fingerprint of the scene that stands for this output now (`Fingerprint.of`, 32 hexadecimal digits; #315), sent
     * whether the scene is attached or not: absent `scene` and `sceneError`, the page already holds the scene of that
     * fingerprint (the request's `have`) and keeps drawing it. On a first answer (`result`, a `part` without `refine`) it
     * can be the fingerprint of the view scene the page holds, when this edit rebuilt the analysis scene it was made with
     * byte for byte (docs/engine.md, "Sending only what a page lacks"). Absent when there is no scene (`sceneError`).
     */
    fingerprint? : string;
    /** Why this reply's scene could not be built (then `scene` is absent, and the reply has no mesh); absent otherwise. */
    sceneError? : string;
};

/**
 * The last answer to every evaluate request: its work is over (`superseded`: a newer request of the view stopped it;
 * `error`: the work failed after the request's first reply, which stays valid).
 */
export interface DoneReply {
    kind : "done";
    view : string;
    seq : number;
    task? : QualityTask;
    superseded : boolean;
    /** Why the work stopped, when it failed after a reply had been sent (a view mesh that threw, say). */
    error? : string;
}

/** The answer to a request the engine cannot take. */
export interface RefusedReply {
    kind : "refused";
    error : string;
    view? : string;
    seq? : number;
    id? : string;
}

/**
 * Where a document failed: the `GraphError`'s stage (`"document"`: the document itself, `"node"`: one node's value or
 * wire, `"build"`: the solid could not be built) and the parts of it that name the fault. Absent parts are left out.
 */
export interface EngineFailure {
    stage : "document" | "node" | "build";
    node? : string;
    type? : string;
    port? : string;
    output? : string;
}

/** Asks the engine for a file of one output's solid, apart from the evaluations (it neither starts nor stops one). */
export interface ExportRequest {
    kind : "export";
    /** Names the request: the file reply carries it. */
    id : string;
    doc : GraphDocument;
    /** An output's name, or a reference to any solid node; default: the document's first output. */
    output? : string;
    /** The file's format: a binary STL of the print mesh, in millimetres. */
    format : "stl";
    /** The name in the file's header, `<name>, from nurbs-ts` (default: `id`). */
    name? : string;
    /** What the file is for (`Quality`, #476): its profile's `meshes.print` is the print mesh's tolerance. Default `"export"`. */
    task? : QualityTask;
    /** Changes to the task's profile for this request only. */
    quality? : QualityOverride;
}

/**
 * Asks the engine for an output's preview tree (`Graph.previewTree`, #497 and #650): its operands and the Boolean
 * expression over them, with no solid built and no Boolean run. A preview's sketches reuse the diagnosis of their
 * drawing's last solve (`Model.previewTree`). It neither starts nor stops an evaluation; an editor sends it to an engine
 * of its own, so that a tree while a value moves never waits behind a build.
 */
export interface PreviewRequest {
    kind : "preview";
    /** The view that asks: the reply comes back with the same `view`. */
    view : string;
    /** The request's number within its view; the reply carries it. */
    seq : number;
    doc : GraphDocument;
    /** An output's name, or a reference to any solid node; default: the document's first output. */
    output? : string;
    /**
     * "all": every output's tree at once (the shelf's, #650 slice 6: `Graph.previewTrees`, the document read once), in
     * the reply's `trees`; `output` is then not read.
     */
    outputs? : "all";
    /**
     * Auto's trial (#650 slice 7e): one sketch, the document's of the most entities and constraints, is solved again as
     * a value that changed it would be, the cache's solve not looked up (`Graph.previewTrees`' `afresh`), so that a round
     * that asks the same document again costs what a value costs. The trees are the same; the cache is left as it was.
     */
    afresh? : true;
}

/** Every request the engine takes. */
export type EngineRequest = EvaluateRequest | ExportRequest | PreviewRequest;

/**
 * One output of a shelf: its analysis mesh as soon as it is built, and (`refine`) its view mesh once every output is.
 * `part` names the output.
 */
export type PartReply = {
    kind : "part";
    view : string;
    seq : number;
    task? : QualityTask;
    part : string;
    verdict : string;
    looks? : Array<EngineLook>;
    refine? : true;
    /** On a refine part: the largest deviation of the view mesh from the exact faces (null: not measured). */
    deviation? : number | null;
    /**
     * A one-part glTF scene (`Scene`, docs/scene.md) built from this reply's mesh: the part is named for the output, its
     * vertices are the mesh split per face, with the exact normal of every corner, its edges and seams, and the result's
     * looks as materials (so the scene is complete by itself). It has a buffer of its own that is handed over with the
     * reply (transferred, never copied); only the small glTF JSON object is cloned. The parts of one request together
     * make the document's scene (`Scenes.merge`); the engine never lays them out. It is the reply's only
     * mesh: since `ENGINE_PROTOCOL` 2 the flat mesh fields are not sent (the owner's decision of 2026-12-11 on #194).
     */
    scene? : Scene;
    /**
     * The fingerprint of the scene that stands for this output now (`Fingerprint.of`, 32 hexadecimal digits; #315), sent
     * whether the scene is attached or not: absent `scene` and `sceneError`, the page already holds the scene of that
     * fingerprint (the request's `have`) and keeps drawing it. On a first answer (`result`, a `part` without `refine`) it
     * can be the fingerprint of the view scene the page holds, when this edit rebuilt the analysis scene it was made with
     * byte for byte (docs/engine.md, "Sending only what a page lacks"). Absent when there is no scene (`sceneError`).
     */
    fingerprint? : string;
    /** Why this reply's scene could not be built (then `scene` is absent, and the reply has no mesh); absent otherwise. */
    sceneError? : string;
};

/** The answer after every analysis mesh of a shelf: its outputs together, then the view meshes follow. */
export interface ShelfReply {
    kind : "shelf";
    view : string;
    seq : number;
    task? : QualityTask;
    /** False when an output failed (`failures`). */
    ok : boolean;
    shelf : true;
    /** The outputs that are switched off: left off the shelf, not failures. */
    off : Array<string>;
    ms : number;
    /** The built outputs' volumes added up. */
    volume : number;
    faces : 0;
    /** Each node's state over the outputs (a state other than "unused" replaces one that is not "built"). */
    nodes : GraphResult["nodes"];
    params : GraphResult["parameters"];
    verdict : { kind : GraphResult["verdict"]["kind"], reasons : Array<string> };
    /** The failures joined by "; ", when there are any. */
    error? : string;
    /** Each output that failed, with the message and, when the evaluation says, where. */
    failures : Array<{ output : string; error : string } & Partial<EngineFailure>>;
    /** Every value the document gives (`Graph.values`, #175), with no preview: previews are not drawn on the shelf. */
    values : Array<GraphValue>;
    /**
     * Every output on the shelf, in the document's order, with the fingerprint of its scene as its `part` reply gave it
     * (null when its scene could not be built), #315. An output not listed (removed, switched off, failed) is not on
     * the shelf: the page drops what it drew of it.
     */
    parts : Array<{ part : string, fingerprint : string | null }>;
}

/** The answer to an export request: the file, or why there is none. */
export type FileReply = {
    kind : "file";
    id : string;
    format : "stl";
    task? : QualityTask;
    ok : true;
    /** The file's bytes. */
    data : ArrayBuffer;
    /** The print mesh's triangle count (the STL holds `84 + 50 * triangles` bytes). */
    triangles : number;
    deviation : number | null;
    verdict : string;
} | {
    kind : "file";
    id : string;
    format : "stl";
    task? : QualityTask;
    ok : false;
    error : string;
    failure? : EngineFailure;
};

/**
 * The answer to a preview request: the tree (which may say, in `unsupported`, why the part has no formula), or why the
 * document could not be read (`error`, `failure`), and how long it took.
 */
export type PreviewReply = {
    kind : "preview";
    view : string;
    seq : number;
    ok : true;
    ms : number;
    tree : ModelPreview;
    /** With `outputs : "all"`: every output's tree, by its name, in the document's order (`tree` is the first's). */
    trees? : { [output : string] : ModelPreview };
} | {
    kind : "preview";
    view : string;
    seq : number;
    ok : false;
    ms : number;
    error : string;
    failure? : EngineFailure;
};

/** Every reply of the engine. */
export type EngineReply = ResultReply | RefineReply | DoneReply | RefusedReply | PartReply | ShelfReply | FileReply | PreviewReply;

/**
 * Every field name a request or a reply of the protocol uses, and the flat mesh fields that version 1 sent (`pos`, `idx`,
 * `face`, `names`, `normal`), kept reserved so that an extra never takes a name an older client reads as a mesh. The
 * engine refuses a request whose extra field has one of these names, so an extra can never overwrite a field of a reply. An extension field should carry a prefix of its own
 * (`x507`, `acme_job`), as glTF's extensions do, so that the protocol can add a field later without taking a name an
 * extension already uses.
 */
export const PROTOCOL_FIELDS : ReadonlyArray<string> = Object.freeze( [
    "kind", "view", "seq", "doc", "output", "shelf", "id", "format", "name", "ok", "error", "failure", "failures", "ms", "volume",
    "faces", "verdict", "nodes", "model", "params", "looks", "pos", "idx", "face", "names", "normal", "refine", "deviation", "part",
    "off", "data", "triangles", "superseded", "values", "scene", "sceneError", "have", "fingerprint", "parts", "task", "quality", "tree",
    "outputs", "trees",
] );

/**
 * The part of a message port the engine and its clients use: a `Worker`, a `MessagePort` and the two ends of a
 * `MessageChannel` all fit, and so does the in-process pair of `EngineClient.local`.
 */
export interface EnginePort {
    postMessage( message : unknown, transfer : Array<ArrayBuffer> ) : void;
    addEventListener( type : "message", listener : ( event : { data : unknown } ) => void ) : void;
    /** Starts delivery on a port that queues until it is started (a `MessagePort`). */
    start?() : void;
    /** Ends the port. */
    close?() : void;
}
