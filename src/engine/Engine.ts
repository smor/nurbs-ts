import { Graph, GraphError } from "../model/Graph.js";
import type { GraphDocument, GraphOptions, GraphResult, GraphValue, GraphValues } from "../model/Graph.js";
import { Scenes } from "../scene/Scene.js";
import type { Scene } from "../scene/Scene.js";
import { KeptScenes } from "./KeptScenes.js";
import type { HeldScene, NoScene, PrintedScene, SentScene } from "./KeptScenes.js";
import { Meshes } from "./Meshes.js";
import { Parts } from "./Parts.js";
import type { PartLines } from "./Parts.js";
import { PROTOCOL_FIELDS } from "./Protocol.js";
import { Quality } from "./Quality.js";
import type { QualityOverrides, QualityProfile } from "./Quality.js";
import type { MeshTolerance } from "../solid/ShellMesher.js";
import type { EngineFailure, EngineLook, EnginePort, EngineReply, EvaluateRequest, ExportRequest, Extras, PreviewRequest, ShelfReply } from "./Protocol.js";

/** Hands a reply to whoever asked, with the buffers it owns to transfer (a `postMessage` list). */
export type EngineSend = ( reply : EngineReply & Extras, transfer : Array<ArrayBuffer> ) => void;

/** What an engine is made with. */
export interface EngineOptions {
    /** Gives a component's document from the path its node names (`use`) and the path of the document that uses it, as `Graph` takes it. */
    resolve? : GraphOptions["resolve"];
    /**
     * Changes to the quality profiles, by task, for every request this engine answers (`Quality`, #476): what an
     * application sets for all its views. A request's own `quality` comes after it.
     */
    quality? : QualityOverrides;
}

// the looks of a result, each with the names of the faces it covers (a mesh's faces are named, in any order)
const looksOf = ( r : GraphResult ) : Array<EngineLook> | undefined => Parts.looks( r );

// let a newer request in: one macrotask, so that a message already queued is delivered before the work goes on
const yieldToQueue = () => new Promise<void>( res => setTimeout( res, 0 ) );

const messageOf = ( err : unknown ) : string => err instanceof Error ? err.message : String( err );

// The engine's packed meshes go into working buffers (Meshes, PackOptions): each feeds sceneOf at once, before any await,
// and Scenes.part copies it into the scene's own buffer, so the next packing may overwrite it (#194)
const REUSE = { reuse : true } as const;

// A result's edges and seams (`Parts.lines`), or why they could not be drawn
const linesOf = ( r : GraphResult ) : PartLines | { error : string } => {
    try { return Parts.lines( r ); } catch (err) { return { error : messageOf( err ) }; }
};

// The scene of one reply and its buffers to hand over, or, when it cannot be built, why: a scene that fails never takes
// the rest of the reply, or the rest of a shelf, with it (#194). The scene is the reply's only mesh: the packed mesh it is
// built from is not sent (the owner's decision of 2026-12-11 on #194)
const sceneOf = ( id : string, r : GraphResult, mesh : Parameters<typeof Parts.of>[2], lines : PartLines | { error : string }, exact : Parameters<typeof Parts.of>[4] = null ) : { part : { scene : Scene } | { sceneError : string }, transfer : Array<ArrayBuffer> } => {
    if ("error" in lines) return { part : { sceneError : `the edges could not be drawn: ${lines.error}` }, transfer : [] };
    try {
        const { scene } = Parts.of( id, r, mesh, lines, exact );
        return { part : { scene }, transfer : Scenes.transfer( scene ) };
    } catch (err) { return { part : { sceneError : messageOf( err ) }, transfer : [] }; }
};

// the reply fields when a profile sends no analysis mesh: no scene, nothing to transfer
const NO_PART : { part : Record<string, never>, transfer : Array<ArrayBuffer> } = { part : {}, transfer : [] };

// a scene built for a reply, as KeptScenes takes it: the scene and its transfer, or why it could not be built
const builtOf = ( id : string, r : GraphResult, mesh : Parameters<typeof Parts.of>[2], lines : PartLines | { error : string }, exact : Parameters<typeof Parts.of>[4] = null ) : SentScene | { sceneError : string } => {
    const s = sceneOf( id, r, mesh, lines, exact );
    return "scene" in s.part ? { scene : s.part.scene, transfer : s.transfer } : { sceneError : s.part.sceneError };
};

// the reply fields of a kept or built scene ({ scene, fingerprint }, { fingerprint } alone when the page holds it, or
// { sceneError }), and its transfer. `shown` is the fingerprint the reply names when the page holds the scene: the page's
// own (a first answer can name the view scene the page holds for an analysis scene rebuilt byte for byte, #315)
type ReplyPart = { scene : Scene, fingerprint : string } | { fingerprint : string } | { sceneError : string } | Record<string, never>;
const partOf = ( s : PrintedScene | HeldScene | NoScene, shown? : string ) : { part : ReplyPart, transfer : Array<ArrayBuffer> } =>
    "scene" in s ? { part : { scene : s.scene, fingerprint : s.fingerprint }, transfer : s.transfer }
        : "held" in s ? { part : { fingerprint : shown ?? s.fingerprint }, transfer : [] }
            : { part : { sceneError : s.sceneError }, transfer : [] };

// the fingerprint of a reply's part, when it has a scene (attached or held); null when it has none
const printOf = ( p : ReplyPart ) : string | null => "fingerprint" in p ? p.fingerprint : null;

// the names of a document's outputs (a version 1 model document, accepted as it is, has none)
const outputNames = ( doc : { outputs? : object } ) : Array<string> => Object.keys( doc.outputs ?? {} );

// the edges and seams of a result, computed when first asked (only a scene that is built needs them)
const lazyLines = ( r : GraphResult ) : () => PartLines | { error : string } => {
    let lines : PartLines | { error : string } | null = null;
    return () => lines ??= linesOf( r );
};

// the buffers of the previews' typed arrays, to transfer with the reply (each preview made its own)
const buffersOf = ( values : Array<GraphValue> ) : Array<ArrayBuffer> => values.flatMap( v => {
    const p = v.preview;
    if (p == null) return [];
    const arrays : Array<Float32Array | Uint32Array> = "polyline" in p ? [p.polyline] : [p.pos, p.idx, ...(p.loops ?? [])];
    return arrays.map( a => a.buffer as ArrayBuffer );
} );

// where an evaluation failed, when it says so (a GraphError); the parts it does not name are left out
const failureOf = ( err : unknown ) : { failure? : EngineFailure } => {
    if (!(err instanceof GraphError)) return {};
    const f : EngineFailure = { stage : err.stage };
    if (err.node != null) f.node = err.node;
    if (err.type != null) f.type = err.type;
    if (err.port != null) f.port = err.port;
    if (err.output != null) f.output = err.output;
    return { failure : f };
};

// the fields each kind of request defines: any other top-level field of a request is an extra
const DEFINED = {
    evaluate : new Set( ["kind", "view", "seq", "doc", "output", "shelf", "have", "task", "quality"] ),
    export : new Set( ["kind", "id", "doc", "output", "format", "name", "task", "quality"] ),
    preview : new Set( ["kind", "view", "seq", "doc", "output", "outputs", "afresh"] ),
};
const RESERVED = new Set( PROTOCOL_FIELDS );

const isObject = ( x : unknown ) : x is { [k : string] : unknown } => x != null && typeof x == "object";
const isName = ( x : unknown ) : x is string => typeof x == "string" && x.length > 0;

// a request that passed validation, with its extras; or why it did not
type Checked = { q : EvaluateRequest | ExportRequest | PreviewRequest; extras : Extras } | { refused : string };

/**
 * The graph engine: evaluates graph documents for pages, workers and Node scripts, and answers each request with
 * typed messages (`Protocol.ts`). One `Graph` lives here, so its content-hash cache survives between requests and is
 * shared by every view that talks to the engine.
 *
 * It is pure: it imports no package, and it touches no worker or DOM global but the `send` it is handed. A request
 * comes in through `handle`; the replies go out through `send`.
 */
export class Engine {

    private readonly graph = new Graph();
    // the newest seq of each view of each connection (the `send` a request came through): the work of an older request
    // stops when it sees that. Keyed by connection, so two clients may both name a view "main" without stopping each other.
    private readonly latest = new WeakMap<EngineSend, Map<string, number>>();
    // the scenes each view of each connection was sent, so that an edit does not build again an output it left unchanged
    // (KeptScenes); let go of with the connection
    private readonly kept = new WeakMap<EngineSend, Map<string, KeptScenes>>();

    /**
     * @param options what the engine is made with (`resolve`: how a component's document is read; `quality`: changes to
     * the quality profiles, checked here, so that a wrong one throws now rather than refuse every request)
     */
    public constructor( private readonly options : EngineOptions = {} ) {
        for (const task of Quality.TASKS) Quality.resolve( task, Quality.pick( options.quality, task ) );
    }

    /**
     * Answers one request. Never throws: an exception of the evaluation is a reply, and so is a request that is not
     * understood. The returned promise settles when the request's work is over (after its last reply).
     *
     * `send` is the connection: the requests that come through one `send` function are one client's, and a newer evaluate
     * request of a view stops only the older work of the same view of the same connection. Other views, other connections
     * and exports go on to their `done`. The check happens where it always did: after a result, before each shelf output
     * and before each view mesh. A `Graph` evaluation that is running is not interrupted.
     *
     * An evaluate request for one output is answered by `result` (the analysis mesh as a one-part glTF scene, volume, faces, verdict, node states,
     * parameters and looks, or the failure), then `refine` (the view mesh and its deviation, unless a newer request of the
     * same view came in or the view mesh could not be built), then `done`. With `shelf` it asks for every output: a `part`
     * reply for each one that builds (its analysis mesh), then a `shelf` reply (the outputs together), then a `part` reply
     * with `refine` for each (its view mesh), then `done`. An export request (`format` "stl") is answered by one `file`
     * reply, and neither starts nor stops an evaluation. Every reply carries the extras of its request, the fields the
     * request's kind does not define; a name in `PROTOCOL_FIELDS`, an unknown kind or a malformed request is refused. An
     * exception after an evaluate request's first reply ends it with a `done` that carries `error`, not with a refusal.
     *
     * @param request the message received
     * @param send where the replies go
     */
    public async handle( request : unknown, send : EngineSend ) : Promise<void> {
        // the evaluate request that has had a reply, with its extras: a failure after that ends it with a `done` that
        // carries the error, never with a refusal, which a page would take for the request's answer and show over the
        // result it already drew
        const answered : { by : { q : EvaluateRequest; extras : Extras } | null } = { by : null };
        try {
            const checked = Engine.check( request );
            if ("refused" in checked) {
                send( { kind : "refused", error : checked.refused, ...Engine.route( request ) }, [] );
                return;
            }
            const { q, extras } = checked;
            // a preview tree: answered at once, apart from evaluations (no profile, no task, nothing stopped)
            if (q.kind == "preview") { this.preview( q, extras, send ); return; }
            // the request's profile: the task's default, the engine's changes, the request's own (#476); one that cannot be
            // read is refused before any work
            let profile : QualityProfile;
            const task = q.task ?? (q.kind == "export" ? "export" : "editing");
            try { profile = Quality.resolve( task, Quality.pick( this.options.quality, task ), q.quality ); }
            catch (err) {
                send( { kind : "refused", error : `${q.kind} request: ${messageOf( err )}`, ...Engine.route( request ) }, [] );
                return;
            }
            // the task goes back on the replies of a request that named one; a request without one gets today's replies,
            // field for field
            const named = q.task !== undefined ? { task } : {};
            const say = ( reply : EngineReply, transfer : Array<ArrayBuffer> = [] ) => {
                send( { ...extras, ...reply, ...named }, transfer );
                if (q.kind == "evaluate") answered.by = { q, extras };
            };
            if (q.kind == "export") await this.export( q, say, profile );
            else if (q.shelf) await this.shelf( q, say, send, profile );
            else await this.evaluate( q, say, send, profile );
        } catch (err) {
            try {
                const a = answered.by;
                if (a != null) send( { ...a.extras, kind : "done", view : a.q.view, seq : a.q.seq, superseded : false, error : messageOf( err ), ...(a.q.task !== undefined ? { task : a.q.task } : {}) }, [] );
                else send( { kind : "refused", error : messageOf( err ), ...Engine.route( request ) }, [] );
            } catch { /* the port is gone: nothing is left to tell */ }
        }
    }

    // the fields of a request a refusal can carry, so that its sender can route it: the ones that are valid
    private static route( request : unknown ) : { view? : string; seq? : number; id? : string } {
        if (!isObject( request )) return {};
        const out : { view? : string; seq? : number; id? : string } = {};
        if (isName( request.view )) out.view = request.view;
        if (typeof request.seq == "number" && Number.isFinite( request.seq )) out.seq = request.seq;
        if (isName( request.id )) out.id = request.id;
        return out;
    }

    // validation before any work: the request's shape, and its extras (copied as own data properties, never assigned, so
    // that a "__proto__" key stays a plain field)
    private static check( request : unknown ) : Checked {
        if (!isObject( request )) return { refused : "the request is not an object" };
        const kind = request.kind;
        if (kind !== "evaluate" && kind !== "export" && kind !== "preview") return { refused : `unknown request kind ${JSON.stringify( kind )}` };
        if (!isObject( request.doc ) || Array.isArray( request.doc )) return { refused : `${kind} request: doc is not an object` };
        if (kind == "preview") {
            if (!isName( request.view )) return { refused : "preview request: view is not a non-empty string" };
            if (typeof request.seq != "number" || !Number.isFinite( request.seq )) return { refused : "preview request: seq is not a finite number" };
            if (request.output !== undefined && !isName( request.output )) return { refused : "preview request: output is not a non-empty string" };
            if (request.outputs !== undefined && request.outputs !== "all") return { refused : `preview request: outputs ${JSON.stringify( request.outputs )} is not "all"` };
            if (request.afresh !== undefined && request.afresh !== true) return { refused : `preview request: afresh ${JSON.stringify( request.afresh )} is not true` };
        } else if (kind == "evaluate") {
            if (!isName( request.view )) return { refused : "evaluate request: view is not a non-empty string" };
            if (typeof request.seq != "number" || !Number.isFinite( request.seq )) return { refused : "evaluate request: seq is not a finite number" };
            const have = request.have;
            if (have !== undefined && (!isObject( have ) || Array.isArray( have ) || Object.values( have ).some( f => typeof f != "string" )))
                return { refused : "evaluate request: have is not an object of fingerprints (strings) by output name" };
        } else {
            if (!isName( request.id )) return { refused : "export request: id is not a non-empty string" };
            if (request.format != "stl") return { refused : `export request: format ${JSON.stringify( request.format )} is not one the engine writes (stl)` };
        }
        if (request.task !== undefined && !Quality.isTask( request.task )) return { refused : `${kind} request: task ${JSON.stringify( request.task )} is not one of ${Quality.TASKS.join( ", " )}` };
        if (request.quality !== undefined && (!isObject( request.quality ) || Array.isArray( request.quality ))) return { refused : `${kind} request: quality is not an object` };
        const extras = Object.fromEntries( Object.entries( request ).filter( ([k]) => !DEFINED[kind].has( k ) ) );
        for (const k of Object.keys( extras )) {
            if (RESERVED.has( k )) return { refused : `the field "${k}" is used by the protocol: an extension field needs a name of its own (a prefix)` };
        }
        return { q : request as unknown as EvaluateRequest | ExportRequest | PreviewRequest, extras };
    }

    // a preview tree (`Graph.previewTree`, whose sketches reuse their drawings' last diagnoses): the tree, or why the
    // document could not be read; it neither starts nor stops an evaluation of any view
    private preview( q : PreviewRequest, extras : Extras, send : EngineSend ) : void {
        const { view, seq, doc, output } = q, t = performance.now();
        let reply : EngineReply;
        try {
            const resolve = this.options.resolve, again = q.afresh === true ? { afresh : true } : {};
            if (q.outputs == "all") {
                // every output's tree, the document read once (the shelf's)
                const trees = this.graph.previewTrees( doc, { ...(resolve !== undefined ? { resolve } : {}), ...again } );
                const first = Object.values( trees )[0] ?? { unsupported : "the document has no output", feature : "" };
                reply = { kind : "preview", view, seq, ok : true, ms : performance.now() - t, tree : first, trees };
            } else {
                const tree = this.graph.previewTree( doc, { ...(output !== undefined ? { output } : {}), ...(resolve !== undefined ? { resolve } : {}), ...again } );
                reply = { kind : "preview", view, seq, ok : true, ms : performance.now() - t, tree };
            }
        } catch (err) {
            reply = { kind : "preview", view, seq, ok : false, ms : performance.now() - t, error : messageOf( err ), ...failureOf( err ) };
        }
        send( { ...extras, ...reply }, [] );
    }

    // one output: the analysis mesh at once, then the view mesh unless a newer request has arrived in between; the profile
    // says which of the two are sent (#476): the exact result is the same either way
    private async evaluate( q : EvaluateRequest, say : Say, send : EngineSend, profile : QualityProfile ) : Promise<void> {
        const { view, seq, doc, output } = q;
        this.newest( send ).set( view, seq );
        const t = performance.now();
        let r : GraphResult;
        try { r = this.graph.evaluate( doc, { output, resolve : this.options.resolve } ); }
        catch (err) {
            // refused or failed: still the values that compile, and where it failed
            const ms = performance.now() - t, found = this.values( doc );
            say( { kind : "result", view, seq, ok : false, error : messageOf( err ), ...failureOf( err ), ms, values : found.values }, buffersOf( found.values ) );
            say( { kind : "done", view, seq, superseded : false } );
            return;
        }
        // the outputs of this document are the ones whose scenes stay kept for the view
        const keep = this.keptOf( send, view );
        keep.prune( [...outputNames( doc ), r.output] );
        // the analysis mesh before the view mesh, as the editor's worker builds them: the page can draw it at once (the
        // view mesh no longer changes it, #220). The result's edges and seams once, when a scene is built; each reply's
        // scene writes them into its own buffer (PD-7)
        const lines = lazyLines( r );
        const h = q.have?.[r.output];
        const brep = profile.meshes.brep;
        const sa = Engine.analysisOf( keep, r.output, r, lines, h, profile, brep );
        const ms = performance.now() - t, found = this.values( doc );
        say( { kind : "result", view, seq, ok : true, ms,
            volume : r.result.report.volume, faces : r.faceNames.length, verdict : { kind : r.verdict.kind, reasons : r.verdict.reasons }, nodes : r.nodes,
            model : r.model, params : r.parameters, looks : looksOf( r ), values : found.values, ...sa.part, ...(found.error != null ? { error : found.error } : {}) },
            [...sa.transfer, ...buffersOf( found.values )] );
        const tolerance = profile.meshes.view;
        if (tolerance == null) {
            say( { kind : "done", view, seq, superseded : false } );
            return;
        }
        if (await this.superseded( send, view, seq )) {
            say( { kind : "done", view, seq, superseded : true } );
            return;
        }
        const v = this.viewSceneOf( keep, r.output, r, lines, Engine.holds( sa.part, h, profile ), sa.analysis, tolerance, brep );
        if (v != null) {
            // complete by itself: the same lines and looks as the result reply's scene, in a buffer of its own
            const sv = partOf( v );
            say( { kind : "refine", view, seq, refine : true, deviation : v.deviation ?? null, ...sv.part }, sv.transfer );
        }
        say( { kind : "done", view, seq, superseded : false } );
    }

    // every output: a part each as it is built (analysis meshes), the summary, then the view meshes
    private async shelf( q : EvaluateRequest, say : Say, send : EngineSend, profile : QualityProfile ) : Promise<void> {
        const { view, seq, doc } = q;
        this.newest( send ).set( view, seq );
        const t = performance.now();
        const names = outputNames( doc );
        const keep = this.keptOf( send, view );
        keep.prune( names );
        const parts : ShelfReply["parts"] = [];
        const nodes : GraphResult["nodes"] = {}, failed : Array<string> = [], failures : ShelfReply["failures"] = [], off : Array<string> = [], built : Array<[string, GraphResult, () => PartLines | { error : string }, string | null, string | null]> = [];
        let params : GraphResult["parameters"] = {};
        let volume = 0, buildable = 0, unproven = 0;
        const stale = async () => {
            if (!await this.superseded( send, view, seq )) return false;
            say( { kind : "done", view, seq, superseded : true } );
            return true;
        };
        for (const name of names) {
            if (await stale()) return;
            let r : GraphResult, lines : () => PartLines | { error : string }, sa : ReturnType<typeof Engine.analysisOf>;
            try {
                r = this.graph.evaluate( doc, { output : name, resolve : this.options.resolve } );
                const R = r;
                lines = lazyLines( R );
                sa = Engine.analysisOf( keep, name, R, lines, q.have?.[name], profile, false );
            } catch (err) {
                // an output switched off is left off the shelf, not a failure
                if (/is switched off/.test( messageOf( err ) )) off.push( name );
                else { failed.push( `${name}: ${messageOf( err )}` ); failures.push( { output : name, error : messageOf( err ), ...failureOf( err ).failure } ); }
                continue;
            }
            for (const [k, v] of Object.entries( r.nodes )) if (v != "unused" && nodes[k] != "built") nodes[k] = v;
            volume += r.result.report.volume;
            params = { ...params, ...r.parameters };
            if (r.verdict.kind == "buildable") buildable++; else if (r.verdict.kind == "unproven") unproven++;
            // the output's edges and seams once, kept with it for its view part (PD-7)
            built.push( [name, r, lines, sa.analysis, Engine.holds( sa.part, q.have?.[name], profile )] );
            parts.push( { part : name, fingerprint : printOf( sa.part ) } );
            say( { kind : "part", view, seq, part : name, verdict : r.verdict.kind, looks : looksOf( r ), ...sa.part }, sa.transfer );
        }
        const shown = names.length - off.length;
        say( { kind : "shelf", view, seq, ok : failed.length == 0, shelf : true, off, ms : performance.now() - t, volume, faces : 0, nodes, params,
            verdict : { kind : buildable == shown ? "buildable" : buildable + unproven == shown ? "unproven" : "visual",
                reasons : [`${buildable} of ${shown} outputs buildable` + (unproven > 0 ? `, ${unproven} unproven` : ""), ...(off.length ? [`switched off: ${off.join( ", " )}`] : []), ...failed] },
            ...(failed.length > 0 ? { error : failed.join( "; " ) } : {}), failures, values : this.values( doc, [] ).values, parts } );
        const tolerance = profile.meshes.view;
        // (no view meshes when the profile sends none: the shelf is done after its summary)
        for (const [name, r, lines, analysis, holds] of built) {
            if (tolerance == null) break;
            if (await stale()) return;
            const v = this.viewSceneOf( keep, name, r, lines, holds, analysis, tolerance, false );
            if (v != null) {
                const sv = partOf( v );
                say( { kind : "part", view, seq, part : name, refine : true, verdict : r.verdict.kind, looks : looksOf( r ), deviation : v.deviation ?? null, ...sv.part }, sv.transfer );
            }
        }
        say( { kind : "done", view, seq, superseded : false } );
    }

    // The fingerprint of the scene the page holds once an output's first answer has reached it (#315): the one that answer
    // named, or, when the profile sends no analysis mesh (#476), the one the request said the page holds
    private static holds( part : ReplyPart, h : string | undefined, profile : QualityProfile ) : string | null {
        return profile.meshes.analysis || "fingerprint" in part ? printOf( part ) : h ?? null;
    }

    // The first answer's scene of an output (#315), `h` being the fingerprint of the scene the page holds for it:
    //  - the page holds the view scene that would be taken again now: nothing is built, and the reply names it;
    //  - the analysis scene is built (or taken again), and not sent when the page holds it, or holds the view scene last
    //    built from the same analysis bytes (an edit that rebuilt them gives the same fingerprint: the early cutoff), the
    //    reply then naming the page's scene; the view scene that follows decides whether that one still stands.
    // `analysis` is the analysis scene's own fingerprint (null when none was built or taken), for `viewSceneOf`.
    // `brep`: whether the view scene carries the exact part (the profile's `meshes.brep` for one output, never on a shelf).
    private static analysisOf( keep : KeptScenes, name : string, r : GraphResult, lines : () => PartLines | { error : string }, h : string | undefined, profile : QualityProfile, brep : boolean ) : ReturnType<typeof partOf> & { analysis : string | null } {
        const tolerance = profile.meshes.view;
        if (h != null && tolerance != null && keep.fingerprintOf( "view", name, r, tolerance, brep ) == h) return { part : { fingerprint : h }, transfer : [], analysis : null };
        // (a profile that sends no analysis mesh, #476: no scene on the first answer, and the page keeps what it holds)
        if (!profile.meshes.analysis) return { ...NO_PART, analysis : null };
        // (not for a lattice: its view scene is the lattice's own mesh, which can change while the solid it fills, and so
        // the analysis scene, stays the same)
        const paired = r.lattice == null;
        const held = ( f : string ) => h != null && (f == h || (paired && keep.viewFor( name, f, brep ) == h));
        const a = keep.sceneOf( "analysis", name, r, () => builtOf( name, r, Meshes.analysis( r, REUSE ), lines() ), held );
        return { ...partOf( a, h ), analysis : "fingerprint" in a ? a.fingerprint : null };
    }

    // The view mesh's scene of an output, not sent when the page holds it (`h`: the fingerprint the page holds once the
    // first answer has reached it, the one that answer named, not the request's, since an analysis scene sent replaces what
    // the page held), with the analysis scene it goes with recorded for the next edit (`KeptScenes.pair`); null when the
    // exact shell cannot be meshed
    private viewSceneOf( keep : KeptScenes, name : string, r : GraphResult, lines : () => PartLines | { error : string }, h : string | null, a : string | null, tolerance : MeshTolerance, brep : boolean ) : ( PrintedScene | HeldScene | ( NoScene & { deviation : number | null } ) ) | null {
        const v = keep.sceneOf( "view", name, r, () => this.viewOf( name, r, lines, tolerance, brep ), f => f == h, tolerance, brep );
        if (v != null && "fingerprint" in v && a != null && r.lattice == null) keep.pair( name, a, v.fingerprint, brep );
        return v as ( PrintedScene | HeldScene | ( NoScene & { deviation : number | null } ) ) | null;
    }

    // the view mesh's scene of a result and its deviation, or null when the exact shell cannot be meshed; with `brep`, the
    // scene carries the exact part (#254: the B-rep, each triangle's face, each corner's (u, v)) for exact shading (#256)
    private viewOf( id : string, r : GraphResult, lines : () => PartLines | { error : string }, tolerance : MeshTolerance, brep : boolean ) : ( SentScene | { sceneError : string, deviation : number | null } ) | null {
        // (a lattice's mesh has no faces to give (u, v) on: none is asked for it)
        const v = Meshes.view( this.graph, r, brep && r.lattice == null ? { ...REUSE, uv : true } : REUSE, tolerance );
        if (v == null) return null;
        // (a mesh that is not the exact shell's, as an open result's or a lattice's, has no deviation: no exact part is sent
        // with it, and it is shaded by its mesh normals as before)
        // (and its (u, v), asked for before the deviation was known, are dropped with it: a scene carries corner parameters
        // only beside the exact part they refer to)
        const exact = brep && v.deviation != null ? { shell : this.graph.shellOf( r ) } : null;
        const sent = exact == null && v.uv != null ? Meshes.withoutUV( v ) : v;
        return { ...builtOf( id, r, sent, lines(), exact ), deviation : v.deviation };
    }

    // a print file of one output, apart from the evaluations: it neither starts nor stops one, and reads no `latest`
    private export( q : ExportRequest, say : Say, profile : QualityProfile ) : void {
        const { id, doc, output, format } = q;
        try {
            const r = this.graph.evaluate( doc, { output, resolve : this.options.resolve } );
            const f = Meshes.printStl( this.graph, r, q.name ?? id, profile.meshes.print );
            say( { kind : "file", id, format, ok : true, data : f.data, triangles : f.triangles, deviation : f.deviation, verdict : r.verdict.kind }, [f.data] );
        } catch (err) { say( { kind : "file", id, format, ok : false, error : messageOf( err ), ...failureOf( err ) } ); }
    }

    // the document's values (`Graph.values`), with the previews of `preview` (default: the document's `view.preview`); a
    // document whose values cannot even be asked gives none, and the message
    private values( doc : GraphDocument, preview? : Array<string> ) : GraphValues {
        try { return this.graph.values( doc, { resolve : this.options.resolve, ...(preview != null ? { preview } : {}) } ); }
        catch (err) { return { values : [], error : messageOf( err ) }; }
    }

    // the newest seq of each view of one connection
    private keptOf( send : EngineSend, view : string ) : KeptScenes {
        let m = this.kept.get( send );
        if (m == null) { m = new Map<string, KeptScenes>(); this.kept.set( send, m ); }
        let k = m.get( view );
        if (k == null) { k = new KeptScenes(); m.set( view, k ); }
        return k;
    }

    private newest( send : EngineSend ) : Map<string, number> {
        let m = this.latest.get( send );
        if (m == null) { m = new Map<string, number>(); this.latest.set( send, m ); }
        return m;
    }

    // lets a newer request in, then tells whether one of the view (of the same connection) came: true when this work is stale
    private async superseded( send : EngineSend, view : string, seq : number ) : Promise<boolean> {
        await yieldToQueue();
        return this.newest( send ).get( view ) != seq;
    }

    /**
     * Serves an engine on a port: every message that arrives is a request, and the replies go back through the same port
     * with their buffers transferred. A port is one connection (its views are its own, whatever other ports name theirs).
     * Call it again with another port and the same engine and both share its content-hash cache, as two components of a
     * page share one worker.
     *
     * Any port fits that posts and receives messages: a `Worker`'s own global scope (`self`), a browser `MessagePort` (a
     * `MessageChannel` end, a `SharedWorker` port), a Node `worker_threads` `MessagePort` (`parentPort` or a `MessageChannel`
     * end). The port is started when it has `start`. Closing it is its owner's to do.
     *
     * @param port where the requests arrive and the replies go
     * @param engine the engine to serve (default: a new one)
     * @returns the engine, to serve a second port with
     */
    public static serve( port : EnginePort, engine : Engine = new Engine() ) : Engine {
        const send : EngineSend = ( reply, transfer ) => port.postMessage( reply, transfer );
        port.addEventListener( "message", event => { void engine.handle( event.data, send ); } );
        port.start?.();
        return engine;
    }
}

// a reply with the request's extras added, and the buffers it owns to transfer
type Say = ( reply : EngineReply, transfer? : Array<ArrayBuffer> ) => void;
