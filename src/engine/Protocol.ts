import type { GraphDocument, GraphResult } from "../model/Graph.js";

/**
 * The version of the engine's message protocol. A page, a worker and a Node script that talk to the same engine agree
 * on it; it changes when a field is renamed or removed (a field only added does not change it).
 */
export const ENGINE_PROTOCOL = 1;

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
}

/**
 * A mesh as arrays: positions, triangles, for each triangle the index of its face name in `names`, and for each
 * triangle corner the exact normal of its face's surface there (0, 0, 0 where none could be had).
 */
export interface MeshArrays {
    pos : Float32Array;
    idx : Uint32Array;
    face : Uint32Array;
    names : Array<string>;
    normal : Float32Array;
}

/** How a solid looks, as a reply carries it: a look's values and the names of the faces it covers. */
export interface EngineLook {
    id : string;
    kind : "material" | "band" | "motif";
    values : { [k : string] : number | string };
    faces : Array<string>;
}

/**
 * The first answer to an evaluate request for one output: the analysis mesh (the Booleans' own, at once), with the
 * volume, the verdict and the state of every node; or the failure.
 */
export type ResultReply = {
    kind : "result";
    view : string;
    seq : number;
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
} & MeshArrays | {
    kind : "result";
    view : string;
    seq : number;
    ok : false;
    error : string;
    ms : number;
};

/**
 * The second answer: the view mesh, tessellated from the exact shell within 0.1 mm with far fewer triangles, and the
 * largest deviation measured from the exact faces (null: not measured). Absent when the view mesh could not be built.
 */
export type RefineReply = {
    kind : "refine";
    view : string;
    seq : number;
    refine : true;
    deviation : number | null;
} & MeshArrays;

/** The last answer to every evaluate request: its work is over (`superseded`: a newer request of the view stopped it). */
export interface DoneReply {
    kind : "done";
    view : string;
    seq : number;
    superseded : boolean;
}

/** The answer to a request the engine cannot take. */
export interface RefusedReply {
    kind : "refused";
    error : string;
    view? : string;
    seq? : number;
    id? : string;
}

/** Every reply of the engine. */
export type EngineReply = ResultReply | RefineReply | DoneReply | RefusedReply;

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
