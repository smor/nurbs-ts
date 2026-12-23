// Two ray workers (#650 slice 7c, D-05, the owner's decision of 2026-12-22): a driver compiles a program at its first draw,
// which holds the thread that draws for up to about 6 s on an empty shader cache (a part's own program on a recent laptop
// GPU, measured 2026-12-22); in one worker, a value dragged meanwhile waited for it. Here two workers draw, each on its own
// canvas with its own context: the front one draws what is on screen (the generic program, or the part's own program
// once it has it), the back one compiles the part's own program and draws it once on its hidden canvas. Then the back one
// draws the latest picture, and once the GPU has finished it the page shows its canvas and hides the other at the next
// frame: they change roles, and the drags go to the new front. Both are a `WorkerRayView`; this file keeps the RayView
// contract over the two.
import type { DrawImage } from "./Types.js";
import type { FrameTime, RayData, RayPick, RayPrograms, RayRole, RayShading, RayViewOptions, RayVolume, RayBox, RayOutput } from "./RayView.js";
import type { PreviewCamera } from "./Preview.js";
import type { DrawLook } from "./Types.js";
import { createWorkerRayView } from "./RayViewWorker.js";
import type { WorkerRayView } from "./RayViewWorker.js";

/**
 * How long no value has been dragged or typed, and the part been given, before the back worker compiles its own program,
 * in ms: as a view alone waits before its faster program (RayView's RAY_SWAP_IDLE_MS, #650 slice 7b: a compile in the
 * GPU's process slowed a drag's frames by a third).
 */
const PAIR_IDLE_MS = 1500;
/** How often the pair looks whether the back worker is to compile, in ms. */
const PAIR_POLL_MS = 100;
/** The class of the canvas on screen (the front worker's) and of the other one. */
const FRONT_CLASS = "rays-view", BACK_CLASS = "rays-back";

/** Two ray views in two workers, drawn as one (`createRayViewPair`): a `WorkerRayView`, and its canvas on screen. */
export interface RayViewPair extends WorkerRayView {
    /** The canvas on screen now: the front worker's (it changes when the workers change roles). */
    front() : HTMLCanvasElement;
    /** How many times the workers have changed roles (the specs' count). */
    flips() : number;
}

/**
 * Makes a ray view drawn by two workers on two canvases (each canvas's drawing moves to its worker for good). The first
 * canvas is on screen first; the second is kept hidden (`display: none`) until the workers change roles, and the pair
 * then gives the canvas coming on screen the other's `display`, so that whoever shows and hides the view keeps doing it
 * through `front()`. The first worker compiles the generic program (`options.generic`) at once, the second once the
 * first has. Wait for `ready`: false when either worker could not make its view (the caller then draws another way).
 *
 * @param canvases the two canvases, not drawn on before, laid one over the other
 * @param options as `createRayView`'s; `changed` is called on the page
 * @param workers two workers that run `serveRayView`; terminated by `dispose`
 */
export function createRayViewPair( canvases : readonly [HTMLCanvasElement, HTMLCanvasElement], options : RayViewOptions, workers : readonly [Worker, Worker] ) : RayViewPair {
    const views : [WorkerRayView, WorkerRayView] = [createWorkerRayView( canvases[0], options, workers[0] ), createWorkerRayView( canvases[1], { ...options, warm : false }, workers[1] )];
    canvases[0].classList.add( FRONT_CLASS ); canvases[0].classList.remove( BACK_CLASS );
    canvases[1].classList.add( BACK_CLASS ); canvases[1].classList.remove( FRONT_CLASS );
    canvases[1].style.display = "none";
    // the front worker's index; the latest plan, size and camera (the back worker takes them before it comes on screen)
    let f = 0, flipped = 0;
    let latestData : RayData | null = null, latestSize : [number, number, number | undefined] | null = null, latestCamera : PreviewCamera | null = null, shade : RayShading = "studio";
    // whether the front worker's generic program is drawn once (it can draw a part at once), known once asked
    const genericOk = [false, false];
    // the input (`moving`) and when the latest input or part came: the back compiles once it has rested
    let movingNow = false, stirred = -Infinity;
    // the key the back worker compiles now, and the waiters for a change of roles that puts a key's own program on screen
    let backKey : string | null = null;
    // the key of the part's own program each worker last showed (`flip`): a worker keeps it aside while it draws another
    // tree by the generic program (RayView's `left`), and draws it again with no compile
    const ownKey : [string | null, string | null] = [null, null];
    // the tree given to the back worker alone, which keeps its program aside: the front draws nothing of it, and the pair
    // shows it once the back has drawn it (a drag back to a tree, drawn by its own program rather than the generic one)
    let routing : string | null = null;
    const waiters : Array<{ key : string, resolve : ( ok : boolean ) => void }> = [];
    const settle = ( key : string | null, ok : boolean ) => {
        for (let i = waiters.length - 1; i >= 0; i--) {
            const w = waiters[i];
            if (w != null && (key == null || w.key == key)) { waiters.splice( i, 1 ); w.resolve( ok ); }
        }
    };
    // a promise of the key's own program on screen by a change of roles (false once another part is given)
    // (at once false where no change of roles can come: a worker broken, the pair disposed, a context lost)
    const flippedTo = ( key : string ) : Promise<boolean> => broken || disposed || lost[0] || lost[1] ? Promise.resolve( false ) : new Promise( resolve => { waiters.push( { key, resolve } ); } );
    // (by index, 0 or 1, without an index that might be past the end)
    const viewAt = ( i : number ) => i == 0 ? views[0] : views[1], canvasAt = ( i : number ) => i == 0 ? canvases[0] : canvases[1];
    const front = () => viewAt( f ), back = () => viewAt( 1 - f );
    const latestKey = () => latestData?.key ?? null;
    let broken = false, disposed = false, single = false;
    // each worker's context lost now (the pair is lost while either is)
    const lost = [false, false];
    let onLost = () => {}, onRestored = () => {}, onBrokenNow : ( reason : string ) => void = () => {};

    // the workers change roles: the back one, its own program drawn for `key`, takes the latest numbers, size and camera,
    // draws, and once the GPU has finished that picture the page shows its canvas and hides the other at the next frame
    const flip = async ( key : string ) => {
        const nb = back(), was = front(), from = f;
        if (latestData == null || latestData.key != key) return;
        f = 1 - f;
        nb.role( "front" ); was.role( "back" );
        nb.update( latestData );
        if (latestSize != null) nb.size( ...latestSize );
        if (latestCamera != null) nb.camera( latestCamera );
        nb.render();
        await nb.settled();
        await new Promise<void>( resolve => { requestAnimationFrame( () => { resolve(); } ); } );
        if (disposed) return;
        const on = canvasAt( 1 - from ), off = canvasAt( from );
        // (the canvas coming on screen takes the other's display, so that the adapter's showing and hiding holds)
        on.style.display = off.style.display;
        on.classList.add( FRONT_CLASS ); on.classList.remove( BACK_CLASS );
        off.style.display = "none";
        off.classList.add( BACK_CLASS ); off.classList.remove( FRONT_CLASS );
        flipped++;
        ownKey[1 - from] = key;
        settle( key, latestKey() == key );
        // (its faster program next, once the input rests, where it came with its first)
        schedule();
    };
    // whether the back worker is to draw the latest part's own program now, and which: the front does not keep it and the
    // back is not compiling it. At once with no compile where the back worker keeps that tree's program aside (a drag back
    // to a tree); at once when the front cannot draw the part (no generic program, or under Curvature, or a plan with no
    // tree for it); at once, its first program, during a drag that reached a new tree (as a view alone compiles it then,
    // but without holding the front's thread); else its faster program once the input has rested
    let timer : ReturnType<typeof setTimeout> | null = null;
    const look = () => {
        timer = null;
        if (disposed || broken || single || latestData == null || lost[0] || lost[1]) return;
        const data = latestData, key = data.key, fr = front(), pr = fr.programs();
        // (what the front worker told last may be of the tree before: its keeping counts only once it shows this one, or
        // keeps it aside, where it draws it again by its own program)
        const frontHas = (pr.shown != null && pr.shown == pr.latest && pr.latest.startsWith( key )) || ownKey[f] == key;
        if ((frontHas && fr.keeping()) || backKey == key) return;
        const aside = ownKey[1 - f] == key, urgent = genericOk[f] !== true || data.code == null || shade == "curvature";
        const rested = !movingNow && performance.now() - stirred >= PAIR_IDLE_MS;
        let role : RayRole = "back";
        if (!aside && !urgent && !rested) {
            // (a front that shows this tree's first program already waits for the rest; one that draws it by the generic
            // program has its first program compiled in the back at once, during a drag)
            if (!(movingNow && data.fast != null && !frontHas)) { timer = setTimeout( look, PAIR_POLL_MS ); return; }
            role = "back-first";
        }
        backKey = key;
        const b = back();
        b.role( role );
        b.update( data );
        void b.drawn().then( ok => {
            if (backKey == key && b === back()) backKey = null;
            if (b !== back() || latestKey() != key) return;
            if (ok) { void flip( key ); return; }
            // (its own program did not compile: the front keeps the generic program, which is then the one kept)
            settle( key, false );
        } );
    };
    const schedule = () => { if (timer == null && !disposed) timer = setTimeout( look, 0 ); };

    let resolveReady : ( ok : boolean ) => void = () => {};
    const ready = new Promise<boolean>( resolve => { resolveReady = resolve; } );
    void Promise.all( [views[0].ready, views[1].ready] ).then( ( [a, b] ) => {
        if (!a) { resolveReady( false ); return; }
        if (!b) {
            // the second worker could not draw: the first draws alone, as a view alone does
            single = true;
            views[1].dispose();
            views[0].role( "whole" );
            resolveReady( true );
            return;
        }
        views[0].role( "front" ); views[1].role( "back" );
        // the first worker's generic program, then the second's (the browser's shader cache then warm)
        void views[0].generic().then( ok => {
            genericOk[0] = ok;
            schedule();
            return views[1].generic();
        } ).then( ok => { genericOk[1] = ok; } );
        resolveReady( true );
    } );
    views.forEach( ( v, i ) => {
        v.onContext( () => {
            const was = lost[0] || lost[1];
            lost[i] = true;
            if (!was) { settle( null, false ); onLost(); }
        }, () => {
            lost[i] = false;
            if (!lost[0] && !lost[1]) onRestored();
        } );
        v.onBroken( reason => {
            if (broken || (single && i == 1)) return;
            broken = true;
            settle( null, false );
            onBrokenNow( reason );
        } );
    } );
    // every call that sets what a picture shows goes to both views (the back's first picture must be the front's)
    const both = ( call : ( v : WorkerRayView ) => void ) => { call( views[0] ); if (!single) call( views[1] ); };

    const pair : RayViewPair = {
        ready,
        front() { return canvasAt( single ? 0 : f ); },
        flips() { return flipped; },
        failed() { return views[0].failed() ?? (single ? null : views[1].failed()); },
        onContext( l, r ) { onLost = l; onRestored = r; },
        onBroken( b ) { onBrokenNow = b; },
        loseContext( lose ) { both( v => { v.loseContext( lose ); } ); },
        pickKnown( x, y ) { return front().pickKnown( x, y ); },
        update( data ) {
            const fresh = latestData == null || latestData.key != data.key;
            if (fresh) { stirred = performance.now(); settle( null, false ); }
            latestData = data;
            // (a tree the back worker keeps aside: drawn there, and shown once drawn; its later values wait for that)
            if (!single && !lost[0] && !lost[1] && !broken && (routing == data.key || (fresh && ownKey[1 - f] == data.key && backKey == null))) {
                if (routing != data.key) {
                    const key = data.key, b = back();
                    routing = key; backKey = key;
                    b.role( "back" );
                    b.update( data );
                    void b.drawn().then( ok => {
                        if (routing == key) routing = null;
                        if (backKey == key) backKey = null;
                        if (b !== back() || latestKey() != key || latestData == null) return;
                        if (ok) { void flip( key ); return; }
                        // (not drawn there: the front draws it)
                        front().update( latestData );
                        schedule();
                    } );
                }
                return "program";
            }
            routing = null;
            // (the back worker compiling this key takes the latest numbers only when it comes on screen, `flip`: a drag's values
            // are drawn once, by the front)
            const cost = front().update( data );
            if (!single) schedule();
            return cost;
        },
        drawn() {
            const key = latestKey();
            if (key == null) return Promise.resolve( false );
            if (routing == key) return flippedTo( key );
            return front().drawn().then( ok => ok && latestKey() == key ? true : single || latestKey() != key ? false : front().current() ? true : flippedTo( key ) );
        },
        failure() { return front().failure(); },
        current() { return front().current(); },
        kept() {
            const key = latestKey();
            if (key == null) return Promise.resolve( false );
            if (routing == key) return flippedTo( key ).then( up => up && front().keeping() );
            return front().kept().then( ok => ok && latestKey() == key ? true : single || latestKey() != key ? false : front().keeping() ? true : flippedTo( key ).then( up => up && front().keeping() ) );
        },
        moving( on ) { if (movingNow && !on) stirred = performance.now(); movingNow = on; if (on) stirred = performance.now(); both( v => { v.moving( on ); } ); },
        keeping() { return front().keeping(); },
        role( _r : RayRole ) { /* the pair gives its views their roles */ },
        generic() { return front().generic(); },
        programs() : RayPrograms { return front().programs(); },
        camera( c ) { latestCamera = c; both( v => { v.camera( c ); } ); },
        size( width, height, pixelRatio ) { latestSize = [width, height, pixelRatio]; both( v => { v.size( width, height, pixelRatio ); } ); },
        render() { front().render(); },
        frameTime( width, height ) : Promise<FrameTime> { return front().frameTime( width, height ); },
        settled() { return front().settled(); },
        motifs() { return front().motifs(); },
        image() : DrawImage { throw new Error( "a worker's ray view gives its pictures by `picture`" ); },
        picture( output : RayOutput ) { return front().picture( output ); },
        shading( mode, o ) { shade = mode; both( v => { v.shading( mode, o ); } ); if (!single) schedule(); },
        volume( n : number, box? : RayBox, island? : number ) : Promise<RayVolume | null> { return front().volume( n, box, island ); },
        pick( x, y ) : RayPick | null { return front().pick( x, y ); },
        pickAt( x, y ) { return front().pickAt( x, y ); },
        forget() { backKey = null; settle( null, false ); both( v => { v.forget(); } ); },
        colors( c, b ) { both( v => { v.colors( c, b ); } ); },
        looks( looks : ReadonlyArray<DrawLook> | null, box : RayBox | null, leafBoxes? : ReadonlyArray<RayBox | null> ) { both( v => { v.looks( looks, box, leafBoxes ); } ); if (!single) schedule(); },
        highlight( leaf, face ) { both( v => { v.highlight( leaf, face ); } ); },
        uniformVectors() { return front().uniformVectors(); },
        dispose() {
            disposed = true;
            if (timer != null) clearTimeout( timer );
            settle( null, false );
            views[0].dispose();
            if (!single) views[1].dispose();
        },
    };
    return pair;
}
