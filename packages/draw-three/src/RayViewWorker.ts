// The page's side of the ray view in a worker (#650 slice 7b, D-09; RayWorker.ts is the worker's): a `RayView` whose
// canvas is drawn by a worker, so that a program's compile at its first draw holds the worker, not the page. Its answers
// that a RayView gives at once (`current`, `keeping`, `failure`, `uniformVectors`, `pick`) are the latest the worker sent;
// the others come back as promises. A plan's typed arrays are copied into buffers that are transferred, not cloned, and
// its program texts are sent once a key.
import type { DrawImage } from "./Types.js";
import type { RayData, RayPick, RayPrograms, RayView, RayViewOptions } from "./RayView.js";
import type { RayFromWorker, RayToWorker, RayWorkerData, RayWorkerOptions } from "./RayWorker.js";
import { readSvgBitmap } from "./SvgMotifs.js";

/** A ray view drawn in a worker: a `RayView`, and what only a worker's view has. */
export interface WorkerRayView extends RayView {
    /** Resolves once the worker has made its view (true), or could not (false: `failed` says why). */
    ready : Promise<boolean>;
    /** Why the worker could not make its view (no WebGL 2 in a worker), or null. */
    failed() : string | null;
    /** Called when the worker's context is lost, and when it is restored (the canvas element hears neither). */
    onContext( lost : () => void, restored : () => void ) : void;
    /** Loses or restores the worker's context as a GPU would (the specs' hook: the page holds no context to do it with). */
    loseContext( lose : boolean ) : void;
    /**
     * The worker's answer for a pick at this CSS pixel, if it has given one since the picture last changed (the plan, the
     * camera, the size or the looks): `{ hit }`, or null when not known yet (ask `pickAt`).
     */
    pickKnown( x : number, y : number ) : { hit : RayPick | null } | null;
}

/** Whether this browser can draw a canvas from a worker: OffscreenCanvas, with `transferControlToOffscreen`. */
export function workerCanvasSupported() : boolean {
    return typeof OffscreenCanvas != "undefined" && typeof HTMLCanvasElement != "undefined" && "transferControlToOffscreen" in HTMLCanvasElement.prototype;
}

/**
 * Makes a ray view drawn by `worker` on `canvas` (its drawing moves to the worker for good: `transferControlToOffscreen`).
 * The worker runs `serveRayView`. Wait for `ready` before trusting `uniformVectors`.
 *
 * @param canvas the canvas to draw on, not drawn on before
 * @param options as `createRayView`'s; `changed` is called on the page
 * @param worker a worker that runs `serveRayView`; terminated by `dispose`
 */
export function createWorkerRayView( canvas : HTMLCanvasElement, options : RayViewOptions, worker : Worker ) : WorkerRayView {
    const offscreen = canvas.transferControlToOffscreen();
    let vectors : number | null = null, failure : string | null = null, lost = false, sentKey : string | null = null;
    // the worker's latest state, and the plan key it is of (`current` and `keeping` hold for that key alone)
    let state = { data : "", current : false, keeping : false, failure : null as string | null }, latest = "";
    let lastPick : RayPick | null = null, called = 0;
    // the picks answered since the picture last changed (`epoch`), by their CSS pixel
    let epoch = 0;
    const picks = new Map<string, RayPick | null>();
    const changedPicture = () => { epoch++; picks.clear(); };
    const replies = new Map<number, ( v : unknown ) => void>();
    let onLost = () => {}, onRestored = () => {};
    const post = ( m : RayToWorker, transfer : Array<Transferable> = [] ) => { worker.postMessage( m, transfer ); };
    const call = <T>( m : string, a : Array<unknown> = [], transfer : Array<Transferable> = [] ) : Promise<T> => {
        const id = ++called;
        post( { t : "call", id, m, a }, transfer );
        return new Promise<T>( resolve => { replies.set( id, v => { resolve( v as T ); } ); } );
    };
    let resolveReady : ( ok : boolean ) => void = () => {};
    const ready = new Promise<boolean>( resolve => { resolveReady = resolve; } );
    worker.addEventListener( "message", ( e : MessageEvent<RayFromWorker> ) => {
        const m = e.data;
        switch (m.t) {
            case "ready": vectors = m.vectors; resolveReady( true ); break;
            case "failed": failure = m.error; resolveReady( false ); break;
            case "reply": replies.get( m.id )?.( m.v ); replies.delete( m.id ); break;
            case "state": state = { data : m.data, current : m.current, keeping : m.keeping, failure : m.failure }; break;
            case "changed": options.changed?.(); break;
            case "svg": void readSvgBitmap( m.doc ).then( image => { post( { t : "svg", id : m.id, image }, image != null ? [image] : [] ); } ); break;
            case "lost": lost = true; onLost(); break;
            case "restored": lost = false; vectors = m.vectors; onRestored(); break;
        }
    } );
    const { changed : _changed, svgHost : _svgHost, ...plain } = options;
    const init : RayWorkerOptions = { ...plain, pixelRatio : options.pixelRatio ?? devicePixelRatio };
    post( { t : "init", canvas : offscreen, options : init }, [offscreen] );
    const ours = () => state.data == latest;
    const view : WorkerRayView = {
        ready,
        failed() { return failure; },
        onContext( l, r ) { onLost = l; onRestored = r; },
        loseContext( lose ) { changedPicture(); post( { t : lose ? "lose" : "restore" } ); },
        pickKnown( x, y ) { const k = `${String( x )},${String( y )}`; return picks.has( k ) ? { hit : picks.get( k ) ?? null } : null; },
        update( data : RayData ) {
            // (the numbers copied into buffers of their own and transferred; the program texts once a key)
            const rows = new Float32Array( data.rows ), values = new Float32Array( data.values );
            const same = sentKey == data.key;
            const { glsl, fast, ...rest } = data;
            const sent : RayWorkerData = { ...rest, rows, values, ...(same ? {} : { glsl, ...(fast != null ? { fast } : {}) }) };
            sentKey = data.key;
            changedPicture();
            const cost = state.data == data.key && state.current ? "uniforms" : "program";
            latest = data.key;
            if (cost == "program") state = { ...state, current : false, keeping : false };
            void call( "update", [sent], [rows.buffer, values.buffer] );
            return cost;
        },
        drawn() { return call<boolean>( "drawn" ); },
        moving( on ) { void call( "moving", [on] ); },
        kept() { return call<boolean>( "kept" ); },
        failure() { return ours() ? state.failure : null; },
        current() { return ours() && state.current; },
        keeping() { return ours() && state.keeping; },
        programs() : RayPrograms { return { latest, shown : state.current ? state.data : null, drawn : state.current, keeping : view.keeping(), failure : view.failure() }; },
        camera( c ) { changedPicture(); void call( "camera", [c] ); },
        size( width, height, pixelRatio ) { changedPicture(); void call( "size", [width, height, pixelRatio ?? options.pixelRatio ?? devicePixelRatio] ); },
        render() { void call( "render" ); },
        frameTime( width, height ) { return call( "frameTime", [width, height] ); },
        // (the worker's clock moved to the page's)
        settled() { return call<number | null>( "settled" ).then( at => at == null ? null : at - performance.timeOrigin ); },
        motifs() { return call( "motifs" ); },
        image() { throw new Error( "a worker's ray view gives its pictures by `picture`" ); },
        picture( output ) { return call<DrawImage>( "picture", [output] ); },
        shading( mode, o ) { void call( "shading", [mode, o] ); },
        volume( n, box, island ) { return call( "volume", [n, box, island] ); },
        pick( x, y ) { void view.pickAt( x, y ); return lastPick; },
        pickAt( x, y ) {
            const at = epoch;
            return call<RayPick | null>( "pickAt", [x, y] ).then( p => { lastPick = p; if (at == epoch) picks.set( `${String( x )},${String( y )}`, p ); return p; } );
        },
        forget() { changedPicture(); sentKey = null; state = { data : "", current : false, keeping : false, failure : null }; void call( "forget" ); },
        colors( c, b ) { void call( "colors", [c, b] ); },
        looks( looks, box, leafBoxes ) { changedPicture(); void call( "looks", [looks, box, leafBoxes] ); },
        highlight( leaf, face ) { void call( "highlight", [leaf, face] ); },
        uniformVectors() { return lost ? null : vectors; },
        dispose() { void call( "dispose" ).then( () => { worker.terminate(); } ); },
    };
    return view;
}
