// The ray view in a worker (#650 slice 7b, D-09, the owner's decision of 2026-12-22): a driver compiles a program at its
// first draw, on the thread that draws, which held the page 3.5 to 6.2 s for a part's first picture and for its faster
// program (measured 2026-12-22 on a recent laptop GPU). Here the ray view (`createRayView`) draws on an OffscreenCanvas in
// a worker, so those holds fall on the worker; the page talks to it through `createWorkerRayView` (RayViewWorker.ts),
// which keeps the RayView contract. This file is the worker's side: `serveRayView` answers the page's messages.
import { createRayView } from "./RayView.js";
import type { RayData, RayView, RayViewOptions } from "./RayView.js";
import type { SvgHost } from "./SvgMotifs.js";

/** The options a worker's view is made with: `RayViewOptions` that are plain data (no callback, no host). */
export type RayWorkerOptions = Omit<RayViewOptions, "changed" | "svgHost" | "swapped">;

/** A plan as the page sends it (`RayData`), its program's texts left out when the worker has them for its key. */
export type RayWorkerData = Omit<RayData, "glsl"> & { glsl? : string };

/** What the page sends the worker. */
export type RayToWorker =
    | { t : "init", canvas : OffscreenCanvas, options : RayWorkerOptions }
    | { t : "call", id : number, m : string, a : Array<unknown> }
    | { t : "svg", id : number, image : ImageBitmap | null }
    | { t : "lose" } | { t : "restore" };

/** What the worker sends the page. */
export type RayFromWorker =
    | { t : "ready", vectors : number | null } | { t : "failed", error : string }
    | { t : "reply", id : number, v : unknown, m? : string, error? : string }
    | { t : "state", data : string, current : boolean, keeping : boolean, failure : string | null, generic : boolean }
    | { t : "changed" } | { t : "svg", id : number, doc : string } | { t : "lost" } | { t : "restored", vectors : number | null };

// the kinds of message the view answers
const KINDS = new Set( ["init", "call", "svg", "lose", "restore"] );
/** The methods of a view the page may call, by name, with their plain-data arguments. */
const CALLS = new Set( ["update", "camera", "size", "render", "frameTime", "settled", "motifs", "picture", "shading", "volume", "pickAt", "forget", "colors", "looks", "highlight", "drawn", "kept", "moving", "role", "generic", "dispose"] );

/**
 * Answers the page's messages in a worker: makes the ray view on the canvas the page transferred, calls its methods, and
 * sends back their answers, the programs' state after each call and each program drawn, the motifs to read, and the
 * context's loss and restoring.
 *
 * @param scope the worker's global scope
 */
export function serveRayView( scope : { postMessage( m : RayFromWorker, transfer? : Array<Transferable> ) : void, addEventListener( type : "message", listener : ( e : MessageEvent<RayToWorker> ) => void ) : void } ) : void {
    let view : RayView | null = null, canvas : OffscreenCanvas | null = null, dataKey = "";
    // the latest plan's program texts, by its key (the page sends them once a key)
    let texts : { key : string, glsl : string, fast? : string } | null = null;
    // the motifs the page reads for the atlas, by request
    let asked = 0;
    const reads = new Map<number, ( image : ImageBitmap | null ) => void>();
    const svgHost : SvgHost = {
        canvas( width, height ) { return new OffscreenCanvas( width, height ); },
        read( doc ) { const id = ++asked; scope.postMessage( { t : "svg", id, doc } ); return new Promise( resolve => { reads.set( id, resolve ); } ); },
    };
    const send = ( m : RayFromWorker, transfer : Array<Transferable> = [] ) => { scope.postMessage( m, transfer ); };
    const state = () => {
        if (view == null) return;
        send( { t : "state", data : dataKey, current : view.current(), keeping : view.keeping(), failure : view.failure(), generic : view.programs().generic === true } );
    };
    // the state once the latest plan's program is drawn and once the program kept is
    // (kept asked once drawn: the faster program's compile starts with the first picture, and a view asked before it
    // answers false at once)
    const watch = ( v : RayView ) => { void v.drawn().then( () => { state(); return v.kept(); } ).then( state ); };
    let loser : WEBGL_lose_context | null = null;
    const vectors = () => view?.uniformVectors() ?? null;
    scope.addEventListener( "message", e => {
        // (a message of another kind is another listener's: a spec's probe)
        if (!KINDS.has( (e.data as { t : string }).t )) return;
        const m = e.data;
        if (m.t == "init") {
            canvas = m.canvas;
            try {
                view = createRayView( canvas, { ...m.options, svgHost, changed : () => { state(); send( { t : "changed" } ); }, swapped : state } );
            } catch (err) {
                send( { t : "failed", error : err instanceof Error ? err.message : String( err ) } );
                return;
            }
            // (listened to after three's renderer, which listens when it is made: it has marked its context lost, or made
            // its state anew, before these run)
            canvas.addEventListener( "webglcontextlost", ev => { ev.preventDefault(); send( { t : "lost" } ); } );
            canvas.addEventListener( "webglcontextrestored", () => { send( { t : "restored", vectors : vectors() } ); } );
            send( { t : "ready", vectors : vectors() } );
            return;
        }
        if (m.t == "svg") { reads.get( m.id )?.( m.image ); reads.delete( m.id ); return; }
        // (the specs lose and restore the context as a GPU would; the page has no context of its own to do it with)
        if (m.t == "lose" || m.t == "restore") {
            const gl = canvas?.getContext( "webgl2" ) ?? null;
            if (loser == null && gl != null) loser = gl.getExtension( "WEBGL_lose_context" );
            if (m.t == "lose") loser?.loseContext(); else loser?.restoreContext();
            return;
        }
        const v = view;
        if (v == null || !CALLS.has( m.m )) { send( { t : "reply", id : m.id, v : null } ); return; }
        // (a call that throws, here or in its promise, is answered with the error: the page then draws another way, and no
        // answer it waits for is left unsent)
        const fail = ( err : unknown ) => { send( { t : "reply", id : m.id, v : null, m : m.m, error : err instanceof Error ? err.message : String( err ) } ); };
        try { answer( v, m ); } catch (err) { fail( err ); }
    } );
    // a call of the page's on the view, answered
    const answer = ( v : RayView, m : { id : number, m : string, a : Array<unknown> } ) => {
        if (m.m == "update") {
            const d = m.a[0] as RayWorkerData;
            if (d.glsl != null) texts = { key : d.key, glsl : d.glsl, ...(d.fast != null ? { fast : d.fast } : {}) };
            const t = texts != null && texts.key == d.key ? texts : null;
            dataKey = d.key;
            const cost = v.update( { ...d, glsl : t?.glsl ?? "", ...(t?.fast != null ? { fast : t.fast } : {}) } );
            state();
            watch( v );
            send( { t : "reply", id : m.id, v : cost } );
            return;
        }
        if (m.m == "dispose") { v.dispose(); view = null; send( { t : "reply", id : m.id, v : null } ); return; }
        const f = (v as unknown as Record<string, ( ...a : Array<unknown> ) => unknown>)[m.m];
        // (a render answered once the GPU has finished it: the page sends the next picture only then, `RayViewWorker`)
        const out = m.m == "render" ? (f?.apply( v, m.a ), v.settled()) : f?.apply( v, m.a );
        if (m.m == "forget") texts = null;
        if (m.m == "shading" || m.m == "looks" || m.m == "forget") { state(); watch( v ); }
        void Promise.resolve( out ).then( r => {
            // (a fence's time, from this worker's clock to the page's: their origins differ)
            const value = m.m == "settled" && typeof r == "number" ? r + performance.timeOrigin : r;
            const transfer = m.m == "picture" && r != null ? [(r as { data : Uint8Array }).data.buffer] : [];
            // (the state first: a page that awaited `kept` or `drawn` reads `keeping` and `current` at once; a render
            // may have swapped the faster program in)
            state();
            send( { t : "reply", id : m.id, v : value }, transfer as Array<Transferable> );
        }, ( err : unknown ) => { send( { t : "reply", id : m.id, v : null, m : m.m, error : err instanceof Error ? err.message : String( err ) } ); } );
    };
}
