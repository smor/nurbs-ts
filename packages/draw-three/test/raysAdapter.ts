// The page of the Rays adapter's spec (#650, slice 2, testRaysAdapter.cjs): main's mesh drawing (`createDrawing`) with the
// Rays adapter laid over it, as the editor makes them, the software renderer given by the spec (null: draw the rays even
// on SwiftShader, so that the gate can read them; a name: the fallback). Exposes `window.ra`. Made with a worker, the rays
// draw in it as the editor's do (#650 slice 7b, rayWorker.ts), or the page falls back to drawing them itself.
import { createDrawing, raysAdapter } from "../src/index.js";
import type { Drawing, RayShading, RaysAdapter } from "../src/index.js";
import { FOV, TAN_HALF_FOV, fitCamera } from "../../../editor/fit.js";
import { revive } from "./revive.js";
import { AUTO_PROBES, AutoChooser } from "../../../editor/auto.js";
import type { Spec } from "./revive.js";

// the rays' worker's source (rayWorker.ts), bundled by the spec (pages.bundle's `workers`)
declare const RAY_WORKER_SOURCE : string;
// a worker that makes no ray view, as one with no WebGL 2 answers
const FAILING_WORKER = `onmessage = e => { if (e.data.t == "init") postMessage( { t : "failed", error : "no WebGL 2 in this worker" } ); };`;
// a worker whose script throws as it loads
const THROWING_WORKER = `throw new Error( "a worker that throws as it loads" );`;
// the rays' worker, whose draws throw once the page says so (`ra.breakWorker`): a call that throws in the worker
const BREAKING_WORKER = `let breakNow = false;
self.addEventListener( "message", e => { if (e.data && e.data.t == "break") breakNow = true; } );
const realDraw = WebGL2RenderingContext.prototype.drawArrays;
WebGL2RenderingContext.prototype.drawArrays = function ( ...a ) { if (breakNow) throw new Error( "a draw that throws" ); return realDraw.apply( this, a ); };
`;
// how the rays draw: on the page; in a worker; in a worker that makes no view; asked in a worker where the browser
// cannot hand a canvas to one; in a worker whose script throws; in one whose draws throw once asked; or asked of a worker
// that cannot be made (its constructor throws)
type Where = "page" | "worker" | "failing" | "no-offscreen" | "throwing" | "breaking" | "unmakeable";
// the longest a worker may take to make its view (or say it cannot) on SwiftShader, in ms
const WORKER_READY_MS = 20000;
let where : Where = "page", worker : Worker | null = null;
// every worker made (two since #650 slice 7c: the rays draw in a pair), and how many were terminated
const workers : Array<Worker> = [];
let terminatedCount = 0;

interface RawRays { key : string; glsl : string; rows : Array<number>; values : Array<number>; faces : Array<Array<string>>; pieces? : Array<string>; texture? : boolean; dataWidth? : number; code? : Array<number>; fast? : string; bounds? : { min : [number, number, number], max : [number, number, number] } }

const host = document.getElementById( "host" )!;
let draw : Drawing | null = null, rays : RaysAdapter | null = null, changes = 0;
// whether the rays were ever on screen while their context was lost (told at each change), and the fence's answers held
// back: "hold" says the GPU has not finished yet, "fail" loses the context at the next wait and says the wait failed (as a
// lost context answers)
let shownLost = false, fence : "real" | "hold" | "fail" = "real", held = 0;
const raysCanvas = () => host.querySelector<HTMLCanvasElement>( "canvas.rays-view" );
// the rays' canvases by the order they were first seen (`pair`), and the probes asked of the workers
const order = new Map<HTMLCanvasElement, number>(), made : Array<HTMLCanvasElement> = [];
let probes0 = 0;
// (each canvas the adapter puts in the host, in the order it is made)
new MutationObserver( records => { for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLCanvasElement && (n.className == "rays-view" || n.className == "rays-back")) made.push( n ); } ).observe( host, { childList : true } );
// whether a canvas was handed to a worker (asking it for a context then throws)
const raysContextless = ( c : HTMLCanvasElement ) => { try { c.getContext( "webgl2" ); return false; } catch { return true; } };

// (none for a canvas handed to a worker: asking it for a context throws)
const raysGl = () => { const c = raysCanvas(); return c == null || raysContextless( c ) ? null : c.getContext( "webgl2" ); };
// the extension that loses and restores the rays' context, kept from before the loss (a lost context gives none)
let loser : WEBGL_lose_context | null = null;
const realWait = WebGL2RenderingContext.prototype.clientWaitSync;
WebGL2RenderingContext.prototype.clientWaitSync = function ( this : WebGL2RenderingContext, sync : WebGLSync, flags : GLbitfield, timeout : GLuint64 ) : GLenum {
    if (fence == "hold") { held++; return this.TIMEOUT_EXPIRED; }
    if (fence == "fail") { fence = "real"; loser = this.getExtension( "WEBGL_lose_context" ); loser?.loseContext(); return this.WAIT_FAILED; }
    return realWait.call( this, sync, flags, timeout );
};
// the programs the page has linked (a shading that compiled one would add to it)
let linked = 0;
const realLink = WebGL2RenderingContext.prototype.linkProgram;
WebGL2RenderingContext.prototype.linkProgram = function ( this : WebGL2RenderingContext, program : WebGLProgram ) { linked++; realLink.call( this, program ); };
// the size of each picture drawn on the rays' canvas itself (not a target): its viewport, "width x height"
const screenDraws : Array<string> = [];
const realDraw = WebGL2RenderingContext.prototype.drawArrays;
WebGL2RenderingContext.prototype.drawArrays = function ( this : WebGL2RenderingContext, mode : GLenum, first : GLint, count : GLsizei ) {
    const c = this.canvas;
    if (c instanceof HTMLCanvasElement && c.classList.contains( "rays-view" ) && this.getParameter( this.FRAMEBUFFER_BINDING ) == null) {
        const v = this.getParameter( this.VIEWPORT ) as Int32Array;
        screenDraws.push( `${String( v[2] )} x ${String( v[3] )}` );
    }
    realDraw.call( this, mode, first, count );
};
const frames = () => new Promise<void>( r => requestAnimationFrame( () => requestAnimationFrame( () => r() ) ) );
// the persistent name a pick gives, without the "#k" of a face the exact part split in pieces (the rays name the face whole)
const whole = ( name : string ) => name.replace( /#\d+$/, "" );

(window as unknown as { ra : unknown }).ra = {
    // the drawing and the adapter, active; how many uniform vectors a plan may take (null: never drawn here)
    // (`generic`: the generic program the adapter is made with, #650 slice 7c; none by default)
    make( software : string | null, how : Where = "page", generic : { glsl : string, width : number } | null = null ) {
        where = how;
        if (how == "no-offscreen") delete (HTMLCanvasElement.prototype as Partial<HTMLCanvasElement>).transferControlToOffscreen;
        const source = how == "failing" ? FAILING_WORKER : how == "throwing" ? THROWING_WORKER : how == "breaking" ? BREAKING_WORKER + RAY_WORKER_SOURCE : RAY_WORKER_SOURCE;
        const made = how == "page" ? {} : { worker : () => {
            if (how == "unmakeable") throw new Error( "this worker cannot be made" );
            const w = new Worker( URL.createObjectURL( new Blob( [source], { type : "text/javascript" } ) ) );
            worker = w;
            workers.push( w );
            const end = w.terminate.bind( w );
            w.terminate = () => { terminatedCount++; end(); };
            return w;
        } };
        draw = createDrawing( host, { maxPixelRatio : 1, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV, solid : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 } } );
        rays = raysAdapter( draw, host, { software : () => software, ...made, ...(generic != null ? { generic } : {}), maxPixelRatio : 1, fov : FOV, color : "#8fa7bf", background : "#ffffff", onChange : () => { changes++; if (rays?.drawing() === true && raysGl()?.isContextLost() === true) shownLost = true; } } );
        rays.activate( true );
        return rays.maxVectors();
    },
    // `make`, then, with a worker, waits until its view is made (or the page's stands in for it): its uniform vectors
    async made( software : string | null, how : Where = "page", generic : { glsl : string, width : number } | null = null ) {
        const max = this.make( software, how, generic );
        if (how == "page" || software != null) return max;
        const t0 = performance.now();
        while (rays!.maxVectors() == null && performance.now() - t0 < WORKER_READY_MS) await new Promise( r => setTimeout( r, 20 ) );
        return rays!.maxVectors();
    },
    // the built part's view mesh, framed as the editor frames it, drawn
    solid( raw : Spec ) {
        const s = revive( raw );
        draw!.solid( s.part, s.looks, s.plain );
        const sphere = draw!.sphere( "solid" );
        if (sphere != null) draw!.camera( fitCamera( sphere, draw!.aspect(), false ) );
        draw!.render();
    },
    // a plan, or why there is none, given to the adapter as the editor gives it; what it shows at once
    show( raw : RawRays | { unsupported : string } ) {
        rays!.show( "unsupported" in raw ? raw : { key : raw.key, glsl : raw.glsl, rows : new Float32Array( raw.rows ), values : new Float32Array( raw.values ), faces : raw.faces, ...(raw.pieces != null ? { pieces : raw.pieces } : {}),
            ...(raw.texture === true && raw.dataWidth != null ? { texture : true, dataWidth : raw.dataWidth } : {}),
            ...(raw.code != null ? { code : new Float32Array( raw.code ) } : {}), ...(raw.fast != null ? { fast : raw.fast } : {}),
            ...(raw.bounds != null ? { bounds : raw.bounds } : {}) } );
        return this.state();
    },
    // what the view shows: the rays or the mesh, why the mesh, the rays' canvas's display (null: none made), the changes
    // told, and whether the rays draw in a worker (the canvas handed to one: the page can take no context of it)
    state() {
        const c = host.querySelectorAll<HTMLCanvasElement>( "canvas.rays-view" );
        const last = c.length > 0 ? c[c.length - 1]! : null;
        return { drawing : rays!.drawing(), fallback : rays!.fallback(), canvas : last == null ? null : last.style.display, canvases : c.length, changes, shownLost, maxVectors : rays!.maxVectors(),
            inWorker : worker != null && last != null && raysContextless( last ), where };
    },
    // waits until the rays are on screen, or their shader failed, or `ms` pass, a frame after; the time it took
    async drawn( ms : number ) {
        const t0 = performance.now();
        while (!rays!.drawing() && !/did not compile/.test( rays!.fallback() ?? "" ) && performance.now() - t0 < ms) await new Promise( r => setTimeout( r, 20 ) );
        await frames();
        return { drawing : rays!.drawing(), ms : performance.now() - t0 };
    },
    // the sizes of the pictures drawn on the rays' canvas so far, and the drawing buffer's size now
    screenDraws() { const c = host.querySelector<HTMLCanvasElement>( "canvas.rays-view" ); return { draws : [...screenDraws], buffer : c == null ? null : `${String( c.width )} x ${String( c.height )}` }; },
    // the drawing's frame turned by a camera change: the rays follow it (they paint on the drawing's frames)
    async turn() { draw!.render(); await frames(); },
    // the camera turned a little about the part (a new picture by rays), and two frames after
    async orbit( by : number ) {
        const c = draw!.currentCamera(), dx = c.position[0] - c.target[0], dy = c.position[1] - c.target[1];
        draw!.camera( { ...c, position : [c.target[0] + dx - by * dy, c.target[1] + dy + by * dx, c.position[2]] } );
        draw!.render();
        await frames();
    },
    // `orbit`, then until the GPU has finished the rays' commands sent (the picture of that camera drawn: a worker's view
    // sends a picture only once the one before is finished, and the latest camera with it)
    async orbitDrawn( by : number ) { await this.orbit( by ); await rays!.finished(); },
    // the workers' draws made to throw from now on (`BREAKING_WORKER`)
    breakWorker() { for (const w of workers) w.postMessage( { t : "break" } ); },
    // the adapter disposed; then, `ms` later, the rays' canvases left in the page and whether the worker was terminated
    async dispose( ms : number ) {
        rays!.dispose();
        await new Promise( r => setTimeout( r, ms ) );
        return { canvases : host.querySelectorAll( "canvas.rays-view, canvas.rays-back" ).length, terminated : workers.length > 0 && terminatedCount == workers.length };
    },
    // the names the Rays adapter's pick and the mesh's pick give at each of these CSS pixels (null for nothing); drawn in a
    // worker, each pixel is asked twice, the second time once the worker has answered the first (a pointer resting there)
    async picks( points : Array<[number, number]> ) {
        const r = host.getBoundingClientRect();
        if (where == "worker") {
            for (const [x, y] of points) rays!.pick( r.left + x, r.top + y );
            // (the worker answers in order: a volume asked after the picks is answered after them)
            await new Promise( res => setTimeout( res, 0 ) );
            await rays!.frameTime();
        }
        return points.map( ( [x, y] ) => {
            const a = rays!.pick( r.left + x, r.top + y ), m = draw!.pick( r.left + x, r.top + y );
            return [a == null ? null : a.kind == "face" ? a.name : a.kind == "piece" ? `piece:${a.name}` : a.kind, m == null ? null : m.kind == "face" ? whole( m.name ) : m.kind];
        } );
    },
    // the mesh's pick alone (for the outline round a pixel)
    meshPicks( points : Array<[number, number]> ) {
        const r = host.getBoundingClientRect();
        return points.map( ( [x, y] ) => { const m = draw!.pick( r.left + x, r.top + y ); return m == null ? null : m.kind == "face" ? whole( m.name ) : m.kind; } );
    },
    unlight() { rays!.unlight(); },
    // what the fence answers from now on (see `fence`)
    fence( how : "real" | "hold" | "fail" ) { fence = how; held = 0; },
    // waits until a held fence has been waited on (a program compiled and drawn, its picture not finished), or `ms` pass
    async untilHeld( ms : number ) {
        const t0 = performance.now();
        while (held == 0 && performance.now() - t0 < ms) await new Promise( r => setTimeout( r, 20 ) );
        await frames();
        return { held : held > 0, ms : performance.now() - t0 };
    },
    // the rays' context lost (as a GPU drops it), or given back; resolved once the browser has told the page, a frame after
    async lose() {
        if (where == "worker") { await this.workerContext( "lose", () => rays!.fallback()?.includes( "dropped" ) === true ); return; }
        await this.contextEvent( "webglcontextlost", ext => { ext.loseContext(); } );
    },
    async restore() {
        if (where == "worker") { await this.workerContext( "restore", () => rays!.fallback()?.includes( "dropped" ) !== true ); return; }
        await this.contextEvent( "webglcontextrestored", ext => { ext.restoreContext(); } );
    },
    // the worker's context lost or given back (the page holds none to do it with); resolved once the adapter has heard
    async workerContext( t : "lose" | "restore", heard : () => boolean ) {
        // (a GPU that drops its contexts drops both workers')
        for (const w of workers) w.postMessage( { t } );
        const t0 = performance.now();
        while (!heard() && performance.now() - t0 < 5000) await new Promise( r => setTimeout( r, 10 ) );
        await frames();
    },
    async contextEvent( type : string, act : ( ext : WEBGL_lose_context ) => void ) {
        const c = raysCanvas()!;
        if (loser == null) loser = raysGl()!.getExtension( "WEBGL_lose_context" );
        const ext = loser!;
        const told = new Promise<void>( r => { c.addEventListener( type, () => { r(); }, { once : true } ); } );
        act( ext );
        await told;
        await frames();
    },
    // waits until the rays' context is lost, or `ms` pass
    async untilLost( ms : number ) {
        const t0 = performance.now();
        while (raysGl()?.isContextLost() !== true && performance.now() - t0 < ms) await new Promise( r => setTimeout( r, 20 ) );
        // (the browser tells the page a task later; what the adapter does after the failed wait is done by then)
        await new Promise( r => setTimeout( r, 300 ) );
        await frames();
        return raysGl()?.isContextLost() === true;
    },
    // the theme changed: the part's and the background's colours, drawn again
    async colors( color : string, background : string ) { rays!.colors( color, background ); await frames(); },
    // a shading chosen (the editor's menu), drawn; with the programs linked so far
    async shading( mode : RayShading ) { rays!.shading( mode ); await frames(); return { linked }; },
    // once the rays show their latest program (a shading's variant compiled), drawn
    async settled() { const ok = await rays!.settled(); await frames(); return ok; },
    capabilities() { return rays!.capabilities(); },
    // slice 7c (#650): the two workers' state: which canvas is on screen (its order among the rays' canvases made, 0 first),
    // how many rays canvases there are, and for each worker, how many ray shader sources holding each marker it handed
    // WebGL, and how many pictures it drew on its canvas (not on a target)
    async pair( markers : Array<string> ) {
        const all = [...host.querySelectorAll<HTMLCanvasElement>( "canvas.rays-view, canvas.rays-back" )];
        made.forEach( c => { if (!order.has( c )) order.set( c, order.size ); } );
        for (const c of all) if (!order.has( c )) order.set( c, order.size );
        const front = all.find( c => c.classList.contains( "rays-view" ) );
        const probes = await Promise.all( workers.map( ( w, i ) => new Promise<{ sources : Array<Array<boolean>>, events : Array<number | "draw">, targets : Array<[number, boolean]>, dots : number }>( resolve => {
            const id = 1000 + i + 10 * ++probes0;
            const heard = ( e : MessageEvent<{ t : string, id : number, sources : Array<Array<boolean>>, events : Array<number | "draw">, targets : Array<[number, boolean]>, dots : number }> ) => {
                if (e.data.t !== "probe" || e.data.id !== id) return;
                w.removeEventListener( "message", heard );
                resolve( e.data );
            };
            w.addEventListener( "message", heard );
            w.postMessage( { t : "probe", id, markers } );
        } ) ) );
        return { front : front == null ? -1 : order.get( front ) ?? -1, shown : front?.style.display ?? null, canvases : all.length,
            workers : probes.map( p => ({ marked : markers.map( ( _, k ) => p.sources.filter( x => x[k] === true ).length ),
                pictures : p.events.filter( e => e === "draw" ).length - p.targets.length, dots : p.dots }) ) };
    },
    // one worker's context lost or given back (`index`: in the order made), resolved once the adapter has heard
    async workerOne( index : number, t : "lose" | "restore" ) {
        workers[index]?.postMessage( { t } );
        const t0 = performance.now(), dropped = () => rays!.fallback()?.includes( "dropped" ) === true;
        while ((t == "lose" ? !dropped() : dropped()) && performance.now() - t0 < 5000) await new Promise( r => setTimeout( r, 10 ) );
        await frames();
    },
    // a drag of a value begun or ended (the editor's `moving`)
    moving( on : boolean ) { rays!.moving( on ); },
    // the part's volume by the rays, on an n x n grid over its plan's box (null where none is measured)
    async volume( n : number ) { return (await rays!.volume( n ))?.volume ?? null; },
    // a worker's compiles held for `ms` (the specs' stand-in for a GPU that is still compiling: rayWorker.ts `hold`)
    hold( index : number, ms : number ) { workers[index]?.postMessage( { t : "hold", ms } ); },
    // Auto's measures (#650 slice 7): the part's frames as a drag draws it (`frameTime`), n of them; the losses counted
    async frameTimes( n : number ) {
        const out : Array<number | string> = [];
        for (let i = 0; i < n; i++) { const t = await rays!.frameTime(); out.push( "ms" in t ? t.ms : t.missed ); }
        return { frames : out, losses : rays!.losses() };
    },
    // Auto's chooser (editor/auto.ts) given the part's frames on this device as its trial's latencies, with this bar (ms);
    // its verdict and the frames (the page has no preview engine: the tree's round trip and the plan are not added here)
    async auto( bar : number ) {
        const c = new AutoChooser( bar ), frames : Array<number | string> = [];
        for (let i = 0; i < AUTO_PROBES; i++) { const t = await rays!.frameTime(); frames.push( "ms" in t ? t.ms : t.missed ); if ("ms" in t) c.sample( "part", t.ms ); }
        return { verdict : c.verdict( "part" ), frames };
    },
};
