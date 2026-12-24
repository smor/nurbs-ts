// The page's side of the ray view in a worker (#650 slice 7b, D-09; RayWorker.ts is the worker's): a `RayView` whose
// canvas is drawn by a worker, so that a program's compile at its first draw holds the worker, not the page. Its answers
// that a RayView gives at once (`current`, `keeping`, `failure`, `uniformVectors`, `pick`) are the latest the worker sent;
// the others come back as promises. A plan's typed arrays are copied into buffers that are transferred, not cloned, and
// its program texts are sent once a key.
import type { DrawImage } from "./Types.js";
import type { RayData, RayPick, RayPrograms, RayView, RayViewOptions } from "./RayView.js";
import type { RayFromWorker, RayToWorker, RayWorkerData, RayWorkerOptions } from "./RayWorker.js";
import { readSvgBitmap } from "./SvgMotifs.js";

/** How long a disposed view's worker may take to let its context go before it is terminated anyway, in ms. */
const RAY_WORKER_DISPOSE_MS = 1000;

/** A ray view drawn in a worker: a `RayView`, and what only a worker's view has. */
export interface WorkerRayView extends RayView {
    /** Resolves once the worker has made its view (true), or could not (false: `failed` says why). */
    ready : Promise<boolean>;
    /** Why the worker could not make its view (no WebGL 2 in a worker), or null. */
    failed() : string | null;
    /**
     * Called once if the worker breaks: its script throws, a message cannot be read, or a call throws there. Every call
     * waiting for an answer then gets its neutral answer (false, null, a missed frame), and every later call too; the
     * caller draws the rays another way (the adapter, on the page).
     */
    onBroken( broken : ( reason : string ) => void ) : void;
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
    let drawing = false;
    let vectors : number | null = null, failure : string | null = null, lost = false, sentKey : string | null = null;
    // the worker's latest state, and the plan key it is of (`current` and `keeping` hold for that key alone)
    let state = { data : "", current : false, keeping : false, failure : null as string | null, generic : false }, latest = "";
    let lastPick : RayPick | null = null, called = 0;
    // the picks answered since the picture last changed (`epoch`), by their CSS pixel
    let epoch = 0;
    const picks = new Map<string, RayPick | null>();
    const changedPicture = () => { epoch++; picks.clear(); };
    // the calls waiting for the worker's answer, each with the answer it gets if the worker breaks first
    const replies = new Map<number, { resolve : ( v : unknown ) => void, neutral : unknown }>();
    let onLost = () => {}, onRestored = () => {}, onBrokenNow : ( reason : string ) => void = () => {};
    // why the worker broke, once it has (no call is sent to it after)
    let broken : string | null = null;
    const post = ( m : RayToWorker, transfer : Array<Transferable> = [] ) => { if (broken == null) worker.postMessage( m, transfer ); };
    const call = <T>( m : string, a : Array<unknown> = [], transfer : Array<Transferable> = [], neutral : unknown = null ) : Promise<T> => {
        if (broken != null) return Promise.resolve( neutral as T );
        const id = ++called;
        post( { t : "call", id, m, a }, transfer );
        return new Promise<T>( resolve => { replies.set( id, { resolve : v => { resolve( v as T ); }, neutral } ); } );
    };
    let resolveReady : ( ok : boolean ) => void = () => {};
    const ready = new Promise<boolean>( resolve => { resolveReady = resolve; } );
    // the worker broken: as a view that failed to start (`failed`), and every answer it owes given now
    const breakDown = ( reason : string ) => {
        if (broken != null) return;
        broken = reason;
        failure ??= reason;
        drawing = false;
        resolveReady( false );
        for (const r of replies.values()) r.resolve( r.neutral );
        replies.clear();
        // (a settled waiting for a picture that will not be sent: answered, as every call is now, with null)
        const after = queuedSettled;
        queuedSettled = [];
        for (const go of after) go();
        onBrokenNow( reason );
    };
    worker.addEventListener( "error", e => { e.preventDefault(); breakDown( `the rays' worker failed (${e.message || "an error in its script"})` ); } );
    worker.addEventListener( "messageerror", () => { breakDown( "the rays' worker sent a message the page could not read" ); } );
    worker.addEventListener( "message", ( e : MessageEvent<RayFromWorker> ) => {
        const m = e.data;
        switch (m.t) {
            case "ready": vectors = m.vectors; resolveReady( true ); break;
            case "failed": failure = m.error; resolveReady( false ); break;
            case "reply":
                if (m.error != null) { breakDown( `the rays' worker failed in ${m.m ?? "a call"} (${m.error})` ); break; }
                replies.get( m.id )?.resolve( m.v ); replies.delete( m.id ); break;
            case "state": state = { data : m.data, current : m.current, keeping : m.keeping, failure : m.failure, generic : m.generic }; break;
            case "changed": options.changed?.(); break;
            // (a motif that cannot be read is answered too, as unreadable: the worker's atlas never waits for it)
            case "svg": void readSvgBitmap( m.doc ).then( image => { post( { t : "svg", id : m.id, image }, image != null ? [image] : [] ); }, () => { post( { t : "svg", id : m.id, image : null } ); } ); break;
            case "lost": lost = true; onLost(); break;
            case "restored": lost = false; vectors = m.vectors; onRestored(); break;
        }
    } );
    // (the callbacks stay on the page: a function cannot be posted to the worker, which makes its own)
    const { changed : _changed, svgHost : _svgHost, swapped : _swapped, ...plain } = options;
    const init : RayWorkerOptions = { ...plain, pixelRatio : options.pixelRatio ?? devicePixelRatio };
    post( { t : "init", canvas : offscreen, options : init }, [offscreen] );
    const ours = () => state.data == latest;
    // one picture in flight (#650 slice 7b): a picture is asked of the worker only once the one before is finished on
    // the GPU (its answer). Asked meanwhile, the latest plan, size and camera wait, each replacing the one before, and are
    // sent together when it answers: a value dragged faster than the GPU draws is drawn as the latest, and no queue of
    // older pictures builds up behind it (sent each, the vine column's values were drawn 40 to 90 ms after their input,
    // 2026-12-22). Any other call sends what waits first, so the worker sees every call in the order the page made it.
    const waiting : { data? : RayData, size? : Array<unknown>, camera? : Array<unknown>, render? : boolean } = {};
    const sendUpdate = ( data : RayData ) => {
        // (the numbers copied into buffers of their own and transferred; the program texts once a key)
        const rows = new Float32Array( data.rows ), values = new Float32Array( data.values ), code = data.code != null ? new Float32Array( data.code ) : null;
        const same = sentKey == data.key;
        const { glsl, fast, code : _code, ...rest } = data;
        const sent : RayWorkerData = { ...rest, rows, values, ...(code != null ? { code } : {}), ...(same ? {} : { glsl, ...(fast != null ? { fast } : {}) }) };
        sentKey = data.key;
        void call( "update", [sent], [rows.buffer, values.buffer, ...(code != null ? [code.buffer] : [])] );
    };
    // (`settled` asked while a picture waits behind the one in flight: asked once that picture is sent, so that its answer
    // is for the last picture asked, not the one before)
    let queuedSettled : Array<() => void> = [];
    const sendRender = () => {
        drawing = true;
        void call( "render" ).then( () => {
            drawing = false;
            flush();
        } );
        const after = queuedSettled;
        queuedSettled = [];
        for (const go of after) go();
    };
    // what waits sent, in the order a picture needs it (the plan, then the size and camera it is drawn at)
    const flush = () => {
        const { data, size, camera, render } = waiting;
        delete waiting.data; delete waiting.size; delete waiting.camera; delete waiting.render;
        if (data != null) sendUpdate( data );
        if (size != null) void call( "size", size );
        if (camera != null) void call( "camera", camera );
        if (render === true) { if (drawing) waiting.render = true; else sendRender(); }
    };
    // a call that is not a picture's: what waits goes first
    const inOrder = <T>( m : string, a : Array<unknown> = [], neutral : unknown = null ) : Promise<T> => { flush(); return call<T>( m, a, [], neutral ); };
    const view : WorkerRayView = {
        ready,
        failed() { return failure; },
        onContext( l, r ) { onLost = l; onRestored = r; },
        onBroken( b ) { onBrokenNow = b; },
        loseContext( lose ) { changedPicture(); post( { t : lose ? "lose" : "restore" } ); },
        pickKnown( x, y ) { const k = `${String( x )},${String( y )}`; return picks.has( k ) ? { hit : picks.get( k ) ?? null } : null; },
        update( data : RayData ) {
            changedPicture();
            const cost = state.data == data.key && state.current ? "uniforms" : "program";
            latest = data.key;
            if (cost == "program") state = { ...state, current : false, keeping : false };
            // (a plan of another tree goes at once: its program starts compiling, and what waits is older)
            if (drawing && cost == "uniforms") waiting.data = data; else { flush(); sendUpdate( data ); }
            return cost;
        },
        drawn() { return inOrder<boolean>( "drawn", [], false ); },
        moving( on ) { void inOrder( "moving", [on] ); },
        role( r ) { void inOrder( "role", [r] ); },
        generic() { return inOrder<boolean>( "generic", [], false ); },
        kept() { return inOrder<boolean>( "kept", [], false ); },
        failure() { return ours() ? state.failure : null; },
        current() { return ours() && state.current; },
        keeping() { return ours() && state.keeping; },
        programs() : RayPrograms { return { latest, shown : state.current ? state.data : null, drawn : state.current, keeping : view.keeping(), failure : view.failure(), generic : ours() && state.generic }; },
        camera( c ) { changedPicture(); if (drawing) waiting.camera = [c]; else void call( "camera", [c] ); },
        size( width, height, pixelRatio ) {
            changedPicture();
            const a = [width, height, pixelRatio ?? options.pixelRatio ?? devicePixelRatio];
            if (drawing) waiting.size = a; else void call( "size", a );
        },
        render() { if (drawing) waiting.render = true; else { flush(); sendRender(); } },
        frameTime( width, height ) { return inOrder( "frameTime", [width, height], { missed : "none" } ); },
        // (the worker's clock moved to the page's)
        settled() {
            const ask = () => inOrder<number | null>( "settled" ).then( at => at == null ? null : at - performance.timeOrigin );
            if (waiting.render !== true || broken != null) return ask();
            return new Promise<void>( resolve => { queuedSettled.push( resolve ); } ).then( ask );
        },
        motifs() { return inOrder( "motifs", [], { cells : 0, cell : 0, failure : broken ?? "the rays' worker failed" } ); },
        image() { throw new Error( "a worker's ray view gives its pictures by `picture`" ); },
        picture( output ) { return inOrder<DrawImage>( "picture", [output], { width : 0, height : 0, data : new Uint8Array( 0 ) } ); },
        shading( mode, o ) { void inOrder( "shading", [mode, o] ); },
        volume( n, box, island ) { return inOrder( "volume", [n, box, island] ); },
        pick( x, y ) { void view.pickAt( x, y ); return lastPick; },
        pickAt( x, y ) {
            const at = epoch;
            return inOrder<RayPick | null>( "pickAt", [x, y] ).then( p => { lastPick = p; if (at == epoch) picks.set( `${String( x )},${String( y )}`, p ); return p; } );
        },
        forget() { changedPicture(); flush(); sentKey = null; state = { data : "", current : false, keeping : false, failure : null, generic : false }; void call( "forget" ); },
        colors( c, b ) { void inOrder( "colors", [c, b] ); },
        looks( looks, box, leafBoxes ) { changedPicture(); void inOrder( "looks", [looks, box, leafBoxes] ); },
        highlight( leaf, face ) { void inOrder( "highlight", [leaf, face] ); },
        uniformVectors() { return lost ? null : vectors; },
        // (terminated once the worker has let its context go, or after RAY_WORKER_DISPOSE_MS if it does not answer)
        dispose() {
            const end = setTimeout( () => { worker.terminate(); }, RAY_WORKER_DISPOSE_MS );
            void inOrder( "dispose" ).then( () => { clearTimeout( end ); worker.terminate(); } );
        },
    };
    return view;
}
