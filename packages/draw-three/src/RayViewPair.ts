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
// how many times a change of roles waits for a plan given to the incoming view while it drew, before it swaps anyway (a
// drag faster than its pictures: the incoming view then shows the last one it has drawn, as a view alone would)
const FLIP_ROUNDS = 4;
/** The class of the canvas on screen (the front worker's) and of the other one. */
const FRONT_CLASS = "rays-view", BACK_CLASS = "rays-back";

/** Two ray views in two workers, drawn as one (`createRayViewPair`): a `WorkerRayView`, and its canvas on screen. */
export interface RayViewPair extends WorkerRayView {
    /** The canvas on screen now: the front worker's (it changes when the workers change roles). */
    front() : HTMLCanvasElement;
    /** How many times the workers have changed roles (the specs' count). */
    flips() : number;
    /**
     * Shows or hides the view (the caller's showing and hiding, for its mesh to stand in): the pair keeps it and applies it
     * to the canvas on screen now, and again to the one that comes on screen when the workers change roles, so that a
     * call made while they change roles holds (the other canvas is always hidden).
     */
    display( on : boolean ) : void;
}

/**
 * Makes a ray view drawn by two workers on two canvases (each canvas's drawing moves to its worker for good). The first
 * canvas is on screen first; the second is kept hidden (`display: none`) until the workers change roles. The caller shows
 * and hides the view through `display`, which the pair keeps across a change of roles. The first worker compiles the
 * generic program (`options.generic`) at once, the second once the first has. Wait for `ready`: false when the first
 * worker could not make its view or broke while the second started (the caller then draws another way); where only the
 * second could not, or broke while starting, the first draws alone and the second canvas is removed.
 *
 * @param canvases the two canvases, not drawn on before, laid one over the other
 * @param options as `createRayView`'s; `changed` is called on the page
 * @param workers two workers that run `serveRayView`; terminated by `dispose`
 * @param make how a worker's view is made: `createWorkerRayView`, or the specs' stand-in for it
 */
export function createRayViewPair( canvases : readonly [HTMLCanvasElement, HTMLCanvasElement], options : RayViewOptions, workers : readonly [Worker, Worker],
    make : typeof createWorkerRayView = createWorkerRayView ) : RayViewPair {
    const views : [WorkerRayView, WorkerRayView] = [make( canvases[0], options, workers[0] ), make( canvases[1], { ...options, warm : false }, workers[1] )];
    canvases[0].classList.add( FRONT_CLASS ); canvases[0].classList.remove( BACK_CLASS );
    canvases[1].classList.add( BACK_CLASS ); canvases[1].classList.remove( FRONT_CLASS );
    canvases[1].style.display = "none";
    // the front worker's index (it changes only when the canvases swap, `flip`); the latest plan, size and camera (the back
    // worker takes them before it comes on screen)
    let f = 0, flipped = 0;
    // whether the caller shows the view (`display`); the change of roles under way (its number: a later one overtakes it)
    // and the view coming on screen, which takes a drag's values meanwhile too
    let showOn = false, flipSeq = 0;
    let incoming : WorkerRayView | null = null;
    // the tree of the change of roles under way, and how many plans its incoming view was given since it began (the swap waits
    // until the incoming view has drawn the last one given: the screen never goes back to an older value)
    let incomingKey : string | null = null, incomingGiven = 0;
    // during a change of roles, the drag's values of its tree go to the incoming view alone: drawn by both, the two pictures
    // shared the GPU (measured 2026-12-23 on the vine column: the value at the swap took 61 to 79 ms, its GPU time 30 to 44 ms
    // against 15). The front, then given nothing, is caught up with the latest plan at once where the change is dropped
    const toIncoming = () => incoming != null && incomingKey != null && incomingKey == latestKey();
    let latestData : RayData | null = null, latestSize : [number, number, number | undefined] | null = null, latestCamera : PreviewCamera | null = null, shade : RayShading = "studio";
    // whether the front worker's generic program is drawn once (it can draw a part at once), known once asked
    const genericOk = [false, false];
    // the input (`moving`) and when the latest input or part came: the back compiles once it has rested
    let movingNow = false, stirred = -Infinity;
    // the key the back worker compiles now, and the waiters for a change of roles that puts a key's own program on screen
    let backKey : string | null = null;
    // the key of the part's own program each worker holds (`flip`): a worker keeps it aside while it draws another tree by
    // the generic program (RayView's `left`), and draws it again with no compile; null once that worker is given another
    // tree to compile (it lets that program go) or forgets its programs
    const ownKey : [string | null, string | null] = [null, null];
    // the tree given to the back worker alone, which keeps its program aside: the front draws nothing of it, and the pair
    // shows it once the back has drawn it (a drag back to a tree, drawn by its own program rather than the generic one)
    let routing : string | null = null;
    const waiters : Array<{ key : string, resolve : ( ok : boolean ) => void }> = [];
    // the tree whose own program the back could not compile: the front keeps the generic program for it, and a later wait
    // for its change of roles ends at once (cleared once that tree is given to the back again)
    let refused : string | null = null;
    const settle = ( key : string | null, ok : boolean ) => {
        for (let i = waiters.length - 1; i >= 0; i--) {
            const w = waiters[i];
            if (w != null && (key == null || w.key == key)) { waiters.splice( i, 1 ); w.resolve( ok ); }
        }
    };
    // a promise of the key's own program on screen by a change of roles (false once another part is given)
    // (at once false where no change of roles can come: a worker broken, the pair disposed, the front's context lost, the
    // back's compile refused. The back's context lost alone: waited for, the change of roles comes once it is back)
    const flippedTo = ( key : string ) : Promise<boolean> => broken || disposed || lost[f] || refused == key ? Promise.resolve( false ) : new Promise( resolve => { waiters.push( { key, resolve } ); } );
    // (by index, 0 or 1, without an index that might be past the end)
    const viewAt = ( i : number ) => i == 0 ? views[0] : views[1], canvasAt = ( i : number ) => i == 0 ? canvases[0] : canvases[1];
    const front = () => viewAt( f ), back = () => viewAt( 1 - f );
    const latestKey = () => latestData?.key ?? null;
    let broken = false, disposed = false, single = false;
    // the tree whose change of roles the GPU gave no answer for (`flip`): asked again once the input has rested
    let unanswered : string | null = null;
    // each worker's context lost now (the pair is lost while either is)
    const lost = [false, false];
    let onLost = () => {}, onRestored = () => {}, onBrokenNow : ( reason : string ) => void = () => {};

    // the canvas on screen shown as the caller asked (`display`), the other hidden
    const showFront = () => {
        canvasAt( f ).style.display = showOn ? "block" : "none";
        if (!single) canvasAt( 1 - f ).style.display = "none";
    };
    const stopped = () => disposed || broken || single || lost[0] || lost[1];
    // the workers change roles: the back one, its own program drawn for `key`, takes the latest numbers, size and camera,
    // draws, and once the GPU has finished that picture the page shows its canvas and hides the other at the next frame.
    // Until then the front stays the front (what is shown and hidden, picked and timed is its); the view coming on screen
    // takes a drag's values too. A change of roles is dropped where a later one overtook it, the tree changed, a worker
    // broke, a context was lost or the pair was disposed meanwhile
    const flip = async ( key : string ) => {
        if (stopped() || latestData == null || latestData.key != key) return;
        const nb = back(), was = front(), from = f, seq = ++flipSeq;
        incoming = nb; incomingKey = key; incomingGiven = 0;
        nb.role( "front" );
        nb.update( latestData );
        if (latestSize != null) nb.size( ...latestSize );
        if (latestCamera != null) nb.camera( latestCamera );
        nb.render();
        // (shown once it has drawn the last plan given to it: a plan given while it drew is waited for too, a few times at
        // most, so that a drag faster than its pictures still swaps; the front, given nothing meanwhile, is never newer)
        // (`seen`: the GPU said it had finished the last picture asked of the incoming view, `settled`. A change of roles
        // never comes before that answer: one not given, past FENCE_WAIT_MS or with a context lost, drops the change at
        // once, and it is asked again only once the input has rested (`unanswered`): the front, which takes the values
        // again, is held at most one fence's wait for it)
        let seen = false;
        for (let round = 0; round < FLIP_ROUNDS; round++) {
            const given = incomingGiven;
            seen = (await nb.settled()) != null;
            if (seq != flipSeq || stopped() || !seen) break;
            if (given != incomingGiven) continue;
            await new Promise<void>( resolve => { requestAnimationFrame( () => { resolve(); } ); } );
            if (given == incomingGiven) break;
        }
        const latest = seq == flipSeq;
        if (latest) { incoming = null; incomingKey = null; }
        if (!latest || !seen || stopped() || f != from || latestKey() != key) {
            if (latest && !seen) { unanswered = key; stirred = performance.now(); }
            // (dropped: the back stays the back, and holds the program it drew where nothing stopped)
            if (latest && !stopped() && f == from) { nb.role( "back" ); ownKey[1 - from] = key; schedule(); }
            // (the front, given none of the values of this tree meanwhile, takes the latest at once)
            if (latest && !disposed && !broken && f == from && latestData.key == key) { was.update( latestData ); was.render(); }
            return;
        }
        unanswered = null;
        f = 1 - from;
        was.role( "back" );
        const on = canvasAt( f ), off = canvasAt( from );
        showFront();
        on.classList.add( FRONT_CLASS ); on.classList.remove( BACK_CLASS );
        off.classList.add( BACK_CLASS ); off.classList.remove( FRONT_CLASS );
        flipped++;
        ownKey[f] = key;
        settle( key, true );
        // (its faster program next, once the input rests, where it came with its first)
        schedule();
    };
    // the back worker given a tree to compile: the program it held is let go
    const assign = ( key : string, role : RayRole, data : RayData ) => {
        const b = back();
        if (refused == key) refused = null;
        if (ownKey[1 - f] != key) ownKey[1 - f] = null;
        backKey = key;
        b.role( role );
        b.update( data );
        return b;
    };
    // whether the back worker is to draw the latest part's own program now, and which: the front does not keep it and the
    // back is not compiling it. At once with no compile where the back worker keeps that tree's program aside (a drag back
    // to a tree); at once when the front cannot draw the part (no generic program, or under Curvature, or a plan with no
    // tree for it); at once, its first program, during a drag that reached a new tree (as a view alone compiles it then,
    // but without holding the front's thread); else its faster program once the input has rested
    let timer : ReturnType<typeof setTimeout> | null = null;
    // how many shadings and looks were given: each may ask the views for another variant of the part's program
    let variants = 0;
    const look = () => {
        timer = null;
        if (stopped() || latestData == null) return;
        // (the back coming on screen: looked at again once it is the front)
        if (incoming != null) return;
        const data = latestData, key = data.key, fr = front(), pr = fr.programs();
        // (what the front worker told last may be of the tree before: its keeping counts only once it shows this one by
        // its own program, not the generic one, or keeps that program aside, where it draws it again with no compile)
        const frontHas = (pr.shown != null && pr.shown == pr.latest && pr.latest.startsWith( key ) && pr.generic !== true) || ownKey[f] == key;
        if ((frontHas && fr.keeping()) || backKey == key) return;
        const aside = ownKey[1 - f] == key, urgent = genericOk[f] !== true || data.code == null || shade == "curvature";
        const rested = !movingNow && performance.now() - stirred >= PAIR_IDLE_MS;
        // (a change of roles to this tree the GPU gave no answer for: asked again once the input has rested)
        if (unanswered == key && !rested) { timer = setTimeout( look, PAIR_POLL_MS ); return; }
        let role : RayRole = "back";
        if (!aside && !urgent && !rested) {
            // (a front that shows this tree's own first program already waits for the rest; one that draws it by the generic
            // program has its first program compiled in the back at once, as slice 7b's view alone compiles a new tree's
            // first program at once)
            if (frontHas) { timer = setTimeout( look, PAIR_POLL_MS ); return; }
            role = "back-first";
        }
        const b = assign( key, role, data ), variant = variants;
        void b.drawn().then( ok => {
            if (backKey == key && b === back()) backKey = null;
            if (b !== back() || latestKey() != key) return;
            if (ok) { void flip( key ); return; }
            // (the back's context lost meanwhile: the wait goes on until it is back, `lose`)
            if (lost[1 - f]) return;
            // (a shading or looks given meanwhile asked another variant of the program, which ended this wait unfinished: the
            // back is asked for that variant)
            if (variant != variants && b.failure() == null) { schedule(); return; }
            // (its own program did not compile: the front keeps the generic program, which is then the one kept, and a later
            // wait for this tree ends at once)
            if (b.failure() != null) refused = key;
            settle( key, false );
        } );
    };
    const schedule = () => { if (timer == null && !disposed) timer = setTimeout( look, 0 ); };

    let resolveReady : ( ok : boolean ) => void = () => {};
    const ready = new Promise<boolean>( resolve => { resolveReady = resolve; } );
    // (whether the pair has started, `ready`; the second worker broken before: the first draws alone)
    let started = false, secondBroke = false;
    void Promise.all( [views[0].ready, views[1].ready] ).then( ( [a, b] ) => {
        started = true;
        // (the first worker broken while the second was starting: no view to draw)
        if (!a || broken || disposed) { resolveReady( false ); return; }
        if (!b || secondBroke) {
            // the second worker could not draw: the first draws alone, as a view alone does, and its canvas goes
            single = true;
            views[1].dispose();
            canvases[1].remove();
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
    // whether the caller was told the view is lost (`onLost`): only once the front worker's context is lost. The back's alone
    // (its canvas hidden) leaves the front drawing, and ends no wait: no change of roles until it is back, its programs then
    // forgotten, once the input has rested
    let lostTold = false;
    // each worker's context given back and waiting for the rest to be taken in (`lost` holds meanwhile)
    const restoring = [false, false];
    // the back's context back, taken in once the input has rested: forgetting its programs compiles its generic program
    // again, whose first draw holds the GPU's process, and so the front's pictures, while it lasts
    const takeBack = ( i : number ) => {
        if (disposed || !restoring[i]) return;
        if (!lostTold && (movingNow || performance.now() - stirred < PAIR_IDLE_MS)) { setTimeout( () => { takeBack( i ); }, PAIR_POLL_MS ); return; }
        restoring[i] = false;
        lost[i] = false;
        if (lostTold) {
            if (!lost[0] && !lost[1]) { lostTold = false; onRestored(); }
            return;
        }
        // (what it held was in the context it lost: it compiles anew, as the pair schedules)
        ownKey[i] = null;
        backKey = null;
        viewAt( i ).forget();
        viewAt( i ).role( "back" );
        schedule();
    };
    views.forEach( ( v, i ) => {
        v.onContext( () => {
            if (single && i == 1) return;
            lost[i] = true;
            restoring[i] = false;
            if (i == f) {
                settle( null, false );
                if (!lostTold) { lostTold = true; onLost(); }
                return;
            }
            backKey = null;
            // (a tree routed to the back, which the front drew nothing of: drawn by the front now, and the waits for it
            // answered by the front's picture; one the front cannot draw waits for the back to come back)
            if (routing != null && latestData != null) {
                const key = routing;
                routing = null;
                const fr = front();
                fr.update( latestData );
                fr.render();
                void fr.drawn().then( ok => { if (ok && latestKey() == key && fr === front()) settle( key, true ); } );
            }
        }, () => {
            if (single && i == 1) return;
            if (lostTold || i == f) {
                lost[i] = false;
                if (lostTold && !lost[0] && !lost[1]) { lostTold = false; onRestored(); }
                return;
            }
            restoring[i] = true;
            takeBack( i );
        } );
        v.onBroken( reason => {
            if (!started && i == 1) { secondBroke = true; return; }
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
        display( on ) { showOn = on; showFront(); },
        failed() { return views[0].failed() ?? (single ? null : views[1].failed()); },
        onContext( l, r ) { onLost = l; onRestored = r; },
        onBroken( b ) { onBrokenNow = b; },
        loseContext( lose ) { both( v => { v.loseContext( lose ); } ); },
        pickKnown( x, y ) { return front().pickKnown( x, y ); },
        update( data ) {
            const fresh = latestData == null || latestData.key != data.key;
            if (fresh) {
                stirred = performance.now(); settle( null, false );
                // (a new tree looked at once: its first program may be due in the back now, not after the poll)
                if (timer != null) { clearTimeout( timer ); timer = null; }
            }
            latestData = data;
            // (a tree the back worker keeps aside, and the front does not: drawn there, and shown once drawn; its later
            // values wait for that)
            if (!stopped() && (routing == data.key || (incoming == null && fresh && ownKey[1 - f] == data.key && ownKey[f] != data.key && backKey == null))) {
                if (routing != data.key) {
                    const key = data.key;
                    routing = key;
                    const b = assign( key, "back", data );
                    void b.drawn().then( ok => {
                        if (backKey == key) backKey = null;
                        if (b !== back() || latestKey() != key || latestData == null) { if (routing == key) routing = null; return; }
                        // (routed until the back is on screen: the front draws nothing of this tree meanwhile)
                        if (ok) { void flip( key ).finally( () => { if (routing == key) routing = null; } ); return; }
                        // (not drawn there: the front draws it)
                        if (routing == key) routing = null;
                        front().update( latestData );
                        schedule();
                    } );
                }
                // (the back coming on screen takes its values)
                if (incoming != null) { incomingGiven++; incoming.update( data ); }
                return "program";
            }
            routing = null;
            // (during a change of roles, a value of its tree goes to the incoming view alone)
            if (toIncoming() && incoming != null) { incomingGiven++; return incoming.update( data ); }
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
        // (a tree routed to the back is not on screen until the back comes on screen)
        current() { return routing != null && routing == latestKey() ? false : front().current(); },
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
        // (a camera or a size that changes the picture, given during a change of roles: the incoming view draws another
        // picture, which its canvas waits for before it comes on screen, `flip`)
        camera( c ) {
            const changed = latestCamera == null || JSON.stringify( [c.position, c.target, c.up ?? null, c.near, c.far] ) != JSON.stringify( [latestCamera.position, latestCamera.target, latestCamera.up ?? null, latestCamera.near, latestCamera.far] );
            latestCamera = c;
            if (changed && incoming != null) incomingGiven++;
            both( v => { v.camera( c ); } );
        },
        size( width, height, pixelRatio ) {
            const changed = latestSize == null || latestSize[0] != width || latestSize[1] != height || latestSize[2] != pixelRatio;
            latestSize = [width, height, pixelRatio];
            if (changed && incoming != null) incomingGiven++;
            both( v => { v.size( width, height, pixelRatio ); } );
        },
        render() { if (toIncoming() && incoming != null) incoming.render(); else { front().render(); incoming?.render(); } },
        frameTime( width, height ) : Promise<FrameTime> { return front().frameTime( width, height ); },
        // (the end of the latest picture: during a change of roles, the incoming view's, which alone was given it)
        settled() { return (toIncoming() && incoming != null ? incoming : front()).settled(); },
        motifs() { return front().motifs(); },
        image() : DrawImage { throw new Error( "a worker's ray view gives its pictures by `picture`" ); },
        picture( output : RayOutput ) { return front().picture( output ); },
        shading( mode, o ) { shade = mode; variants++; both( v => { v.shading( mode, o ); } ); if (!single) schedule(); },
        // (during a change of roles, by the incoming view, which alone is given the latest values)
        volume( n : number, box? : RayBox, island? : number ) : Promise<RayVolume | null> { return (toIncoming() && incoming != null ? incoming : front()).volume( n, box, island ); },
        pick( x, y ) : RayPick | null { return front().pick( x, y ); },
        pickAt( x, y ) { return front().pickAt( x, y ); },
        forget() {
            // (a change of roles under way dropped: the view coming on screen goes back, and holds nothing any more)
            flipSeq++;
            if (incoming != null) { incoming.role( "back" ); incoming = null; incomingKey = null; }
            backKey = null; routing = null; refused = null; ownKey[0] = null; ownKey[1] = null;
            settle( null, false );
            both( v => { v.forget(); } );
        },
        colors( c, b ) { both( v => { v.colors( c, b ); } ); },
        looks( looks : ReadonlyArray<DrawLook> | null, box : RayBox | null, leafBoxes? : ReadonlyArray<RayBox | null> ) { variants++; both( v => { v.looks( looks, box, leafBoxes ); } ); if (!single) schedule(); },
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
