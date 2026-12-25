// The page of the ray view's spec (#650, test/testRayDraw.cjs): a ray view of the part's operands and, beside it, the built
// part's view mesh drawn by the GPU preview's pass (`createPreview` with a plan of one mesh), each on its own canvas, from
// the same camera. Exposes `window.rays`. Made with `worker`, the ray views draw in a worker (rayWorker.ts, as the editor's
// since #650 slice 7b) and the page reads their pictures and picks through it.
import { createPreview, createRayView, createWorkerRayView } from "../src/index.js";
import type { DrawImage, DrawLook, Preview, PreviewCamera, PreviewOutput, RayOutput, RayRole, RayView, RayViewOptions, WorkerRayView } from "../src/index.js";
import { pageSvgHost } from "../src/SvgMotifs.js";
import type { SvgHost } from "../src/SvgMotifs.js";

// the worker's source (rayWorker.ts), bundled by the spec (pages.bundle's `workers`)
declare const RAY_WORKER_SOURCE : string;

interface RawRays { key : string; glsl : string; fast? : string; code? : Array<number>; rows : Array<number>; values : Array<number>; faces : Array<Array<string>>; bounds? : { min : [number, number, number], max : [number, number, number] } | null; texture? : boolean; dataWidth? : number; pieces? : Array<string>; reupload? : Array<[number, number]> }
interface RawMesh { name : string; meshKey : string; positions : Array<number>; normals : Array<number>; indices : Array<number> }

const host = document.getElementById( "host" )!;
// every shader source the page hands WebGL, so that a spec can count how often a program was built
const sources : Array<string> = [];
// and, in order, each source handed (its index in `sources`) and each draw: which came first
const events : Array<number | "draw"> = [];
const shaderSource = WebGL2RenderingContext.prototype.shaderSource;
WebGL2RenderingContext.prototype.shaderSource = function ( this : WebGL2RenderingContext, shader : WebGLShader, source : string ) {
    events.push( sources.length );
    sources.push( source );
    shaderSource.call( this, shader, source );
};
// each draw to a target (not the canvas), by its viewport's width, and whether a fence made after the canvas's last draw
// (the picture) had been seen signalled before it: the GPU had finished that picture (`volumeAfterPicture`)
const targets : Array<[number, boolean]> = [];
const madeAfter = new WeakMap<WebGLSync, number>();
let pictures = 0, finished = false;
const fenceSync = WebGL2RenderingContext.prototype.fenceSync;
WebGL2RenderingContext.prototype.fenceSync = function ( this : WebGL2RenderingContext, condition : GLenum, flags : GLbitfield ) {
    const sync = fenceSync.call( this, condition, flags );
    if (sync != null) madeAfter.set( sync, pictures );
    return sync;
};
const clientWaitSync = WebGL2RenderingContext.prototype.clientWaitSync;
// fences held unsignalled while `holdFences` says so (the specs' stand-in for a GPU still drawing a picture), on the page
// and in the workers (`fencesHeld`)
let holdFences = false;
const fencesHeld = ( on : boolean ) => { holdFences = on; for (const w of workers) w.postMessage( { t : "fences", on } ); };
WebGL2RenderingContext.prototype.clientWaitSync = function ( this : WebGL2RenderingContext, sync : WebGLSync, flags : GLbitfield, timeout : GLuint64 ) {
    if (holdFences) return this.TIMEOUT_EXPIRED;
    const status = clientWaitSync.call( this, sync, flags, timeout );
    if (status != this.TIMEOUT_EXPIRED && status != this.WAIT_FAILED && pictures > 0 && madeAfter.get( sync ) == pictures) finished = true;
    return status;
};
const drawArrays = WebGL2RenderingContext.prototype.drawArrays;
WebGL2RenderingContext.prototype.drawArrays = function ( this : WebGL2RenderingContext, mode : GLenum, first : GLint, count : GLsizei ) {
    events.push( "draw" );
    if (this.getParameter( this.FRAMEBUFFER_BINDING ) == null) { pictures++; finished = false; }
    else targets.push( [(this.getParameter( this.VIEWPORT ) as Int32Array)[2] ?? 0, finished] );
    drawArrays.call( this, mode, first, count );
};
// the texels handed WebGL for float textures (a plan's numbers: texImage2D with data, texSubImage2D), so that a spec can
// bound what a value of the same tree uploads (#650 slice 7e)
let texels = 0;
const texImage2D = WebGL2RenderingContext.prototype.texImage2D as ( ...a : Array<unknown> ) => void;
WebGL2RenderingContext.prototype.texImage2D = function ( this : WebGL2RenderingContext, ...a : Array<unknown> ) {
    if (a.length >= 9 && a[7] === this.FLOAT && a[8] != null) texels += (a[3] as number) * (a[4] as number);
    texImage2D.apply( this, a );
} as typeof WebGL2RenderingContext.prototype.texImage2D;
const texSubImage2D = WebGL2RenderingContext.prototype.texSubImage2D as ( ...a : Array<unknown> ) => void;
WebGL2RenderingContext.prototype.texSubImage2D = function ( this : WebGL2RenderingContext, ...a : Array<unknown> ) {
    if (a.length >= 9 && a[7] === this.FLOAT) texels += (a[4] as number) * (a[5] as number);
    texSubImage2D.apply( this, a );
} as typeof WebGL2RenderingContext.prototype.texSubImage2D;
// compiles held unfinished while `holdCompile` says so (the specs' stand-in for a GPU that compiles in the background,
// KHR_parallel_shader_compile, while this thread is free): a program is reported not complete yet
const COMPLETION_STATUS_KHR = 0x91B1;
let holdCompile = false;
const realExtension = WebGL2RenderingContext.prototype.getExtension;
WebGL2RenderingContext.prototype.getExtension = function ( this : WebGL2RenderingContext, name : string ) {
    const e = realExtension.call( this, name ) as unknown;
    return e == null && name == "KHR_parallel_shader_compile" ? { COMPLETION_STATUS_KHR } : e;
} as typeof WebGL2RenderingContext.prototype.getExtension;
const realProgramParameter = WebGL2RenderingContext.prototype.getProgramParameter;
WebGL2RenderingContext.prototype.getProgramParameter = function ( this : WebGL2RenderingContext, program : WebGLProgram, pname : GLenum ) : unknown {
    if (pname == COMPLETION_STATUS_KHR) return !holdCompile && (realProgramParameter.call( this, program, this.LINK_STATUS ) as boolean | null) !== null;
    return realProgramParameter.call( this, program, pname );
};
const dataOf = ( raw : RawRays ) => ( { key : raw.key, glsl : raw.glsl, rows : new Float32Array( raw.rows ), values : new Float32Array( raw.values ), faces : raw.faces, bounds : raw.bounds ?? null,
    ...(raw.texture === true ? { texture : true, dataWidth : raw.dataWidth } : {}), ...(raw.pieces != null ? { pieces : raw.pieces } : {}), ...(raw.fast != null ? { fast : raw.fast } : {}),
    ...(raw.code != null ? { code : new Float32Array( raw.code ) } : {}), ...(raw.reupload != null ? { reupload : raw.reupload } : {}) } );
// the generic view's size (`makeGeneric`)
let gsize : [number, number] = [1, 1];
let rays : RayView | null = null, exact : Preview | null = null, inWorker = false;
// the canvas the page's own ray view draws on (`loseAndRestore` takes its context away and back)
let raysCanvas : HTMLCanvasElement | null = null;
const workers : Array<Worker> = [];
// each worker's view's worker (a probe asks the view's own)
const workerOf = new Map<RayView, Worker>();
// the view made with the generic program (#650 slice 7c, `makeGeneric`)
let gview : RayView | null = null;
// a ray view on the page, or in a worker of its own (once the worker has made its view)
const viewOf = async ( canvas : HTMLCanvasElement, options : RayViewOptions ) : Promise<RayView> => {
    if (!inWorker) return createRayView( canvas, options );
    const w = new Worker( URL.createObjectURL( new Blob( [RAY_WORKER_SOURCE], { type : "text/javascript" } ) ) );
    workers.push( w );
    const v : WorkerRayView = createWorkerRayView( canvas, options, w );
    if (!(await v.ready)) throw new Error( "the worker made no ray view: " + String( v.failed() ) );
    workerOf.set( v, w );
    return v;
};
// how long `supersededUpgrade` holds the other tree's compile, in ms (past RAY_SWAP_IDLE_MS, 1.5 s)
const HELD_COMPILE_MS = 3000;
// how long `genericBackKept` holds the first tree's own program's compile, in ms: past the other tree and the return, given
// at once after the first picture
const KEPT_HOLD_MS = 15000;
// how long `genericFailedPending` holds the other tree's own program at most, in ms (let go once its picture is read)
const FAILED_HOLD_MS = 60000;
// how soon `returnedUpgrade` gives the first plan again, in ms (well inside the other's held compile)
const RETURN_AFTER_MS = 200;
// how long `updateNow` (with its picture) and `superseded` hold the new plan's compile, in ms: the stand-in GPU would finish
// it at its first look, and in the worker that look comes before the page's next call (the picture, the plan after it)
const NEW_PLAN_HOLD_MS = 500;
// compiles held for `ms`: on the page, or in the worker (rayWorker.ts): the view `of`'s, else the first
const holdFor = ( ms : number, of : RayView | null = null ) => {
    if (inWorker) { ((of != null ? workerOf.get( of ) : undefined) ?? workers[0]!).postMessage( { t : "hold", ms } ); return; }
    holdCompile = true;
    setTimeout( () => { holdCompile = false; }, ms );
};
// a view's picture: at once on the page, through the worker in one
const pictureOf = ( v : RayView, output : RayOutput ) : Promise<DrawImage> | DrawImage => inWorker ? (v as WorkerRayView).picture( output ) : v.image( output );
// the shader sources handed WebGL so far, each by whether it holds each marker, and the events (a source's index, or a
// draw), in order, and the draws to targets: the page's own, or the first worker's
let probed = 0;
interface Probed { sources : Array<Array<boolean>>, events : Array<number | "draw">, targets : Array<[number, boolean]>, texels : number }
// how many of the sources holding the first marker were handed WebGL after the `from`-th event and before the first draw
// that came after it (a part's first picture: the shaders compiled for it, not those handed once it was drawn)
const beforeDraw = ( p : Probed, from : number ) : number => {
    let n = 0;
    for (const e of p.events.slice( from )) {
        if (e === "draw") return n;
        if (p.sources[e]?.[0] === true) n++;
    }
    return n;
};
const probe = ( markers : Array<string>, of : RayView | null = null ) : Promise<Probed> => {
    if (!inWorker) return Promise.resolve( { sources : sources.map( x => markers.map( m => x.includes( m ) ) ), events : events.slice(), targets : targets.slice(), texels } );
    const w = (of != null ? workerOf.get( of ) : undefined) ?? workers[0]!, id = ++probed;
    return new Promise( resolve => {
        const heard = ( e : MessageEvent<Probed & { t : string, id : number }> ) => {
            if (e.data.t !== "probe" || e.data.id !== id) return;
            w.removeEventListener( "message", heard );
            resolve( e.data );
        };
        w.addEventListener( "message", heard );
        w.postMessage( { t : "probe", id, markers } );
    } );
};
const canvasOf = ( width : number, height : number ) => {
    const canvas = document.createElement( "canvas" );
    canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; canvas.style.display = "block";
    host.appendChild( canvas );
    return canvas;
};
const base64 = ( data : Uint8Array ) => {
    let s = "";
    for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode( ...data.subarray( i, i + 0x8000 ) );
    return btoa( s );
};

(window as unknown as { rays : unknown }).rays = {
    // the two views, `width` by `height` pixels each; how many uniform vectors a fragment shader may take
    async make( width : number, height : number, worker = false ) {
        inWorker = worker;
        raysCanvas = canvasOf( width, height );
        rays = await viewOf( raysCanvas, { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", grid : false } );
        rays.size( width, height );
        exact = createPreview( canvasOf( width, height ), { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", dim : 1 } );
        exact.size( width, height );
        return rays.uniformVectors();
    },
    // a plan given to the view (the generic view with `generic`) and drawn: whether it was, and the texels of float textures
    // (a plan's numbers) handed WebGL meanwhile, by the page or by the view's worker (#650 slice 7e)
    async updateTexels( raw : RawRays, generic = false ) {
        const v = generic ? gview! : rays!;
        // (in front, as the editor's front view draws a new tree: by the generic program)
        if (generic) v.role( "front" );
        const t0 = (await probe( [], v )).texels;
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        v.render();
        // (the picture drawn and finished, in the worker too, before its texels are read)
        await v.settled();
        return { drawn, generic : v.programs().generic === true, texels : (await probe( [], v )).texels - t0 };
    },
    // the ray view's context lost and restored, by WEBGL_lose_context (on the page, or in the view's worker): resolves once
    // it is restored (#650 slice 7e: a restored context holds no texture, `refreshFloatTextures`)
    async loseAndRestore() {
        const v = rays!;
        if (inWorker) {
            const w = v as WorkerRayView;
            await new Promise<void>( back => { w.onContext( () => { w.loseContext( false ); }, () => { back(); } ); w.loseContext( true ); } );
            return true;
        }
        const gl = raysCanvas!.getContext( "webgl2" ), lose = gl?.getExtension( "WEBGL_lose_context" );
        if (gl == null || lose == null) return false;
        await new Promise<void>( back => {
            raysCanvas!.addEventListener( "webglcontextlost", () => { setTimeout( () => { lose.restoreContext(); }, 0 ); }, { once : true } );
            raysCanvas!.addEventListener( "webglcontextrestored", () => { setTimeout( back, 0 ); }, { once : true } );
            lose.loseContext();
        } );
        return true;
    },
    // takes a ray plan; what it cost, how long the update took and, once its program is on the canvas, how long that took (ms)
    async update( raw : RawRays ) {
        const t0 = performance.now();
        const cost = rays!.update( dataOf( raw ) );
        const t1 = performance.now();
        const drawn = await rays!.drawn();
        rays!.render();
        return { cost, ms : t1 - t0, drawnMs : performance.now() - t0, drawn, current : rays!.current(), failure : rays!.failure() };
    },
    // the update alone, not waiting for the program: whether the canvas shows the latest plan's program at once and, with
    // `picture`, how many pixels its depth picture covers, read in the same turn (no program is swapped in between)
    async updateNow( raw : RawRays, picture = false ) {
        // (a new program still compiling when its picture is read: held, see NEW_PLAN_HOLD_MS)
        if (picture) holdFor( NEW_PLAN_HOLD_MS );
        const cost = rays!.update( dataOf( raw ) );
        const current = rays!.current();
        if (!picture) return { cost, current };
        const im = await pictureOf( rays!, "depth" );
        let covered = 0;
        for (let i = 3; i < im.data.length; i += 4) if ((im.data[i] ?? 0) > 0) covered++;
        return { cost, current, covered };
    },
    drawn() { return rays!.drawn(); },
    // the latest plan's frame timed offscreen at w x h, n times one after the other (ms each, or why none) (#650 slice 7)
    async frameTimes( n : number, w : number, h : number ) {
        const out : Array<number | string> = [];
        for (let i = 0; i < n; i++) { const t = await rays!.frameTime( w, h ); out.push( "ms" in t ? t.ms : t.missed ); }
        return out;
    },
    // the frame of a view given no plan yet: why there is none
    async frameTimeUnplanned() {
        const v = await viewOf( canvasOf( 32, 32 ), { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", grid : false } );
        const t = await v.frameTime( 32, 32 );
        v.dispose();
        return "ms" in t ? t.ms : t.missed;
    },
    // the plan's volume by rays, n by n (`RayView.volume`), and how long it took once its program was compiled (ms)
    async volume( raw : RawRays, n : number ) {
        rays!.update( dataOf( raw ) );
        const first = await rays!.volume( n );
        const t0 = performance.now(), again = await rays!.volume( n );
        return { first, again, ms : performance.now() - t0 };
    },
    // the plan drawn, a picture drawn again, then its volume, n by n: for each draw of the volume (to its n by n target),
    // whether a fence made after the last picture had been seen signalled before it (the GPU had finished that picture);
    // and the volume, with the one measured at once again
    async volumeAfterPicture( raw : RawRays, n : number ) {
        rays!.update( dataOf( raw ) );
        await rays!.drawn();
        const from = (await probe( [] )).targets.length;
        rays!.render();
        const first = await rays!.volume( n );
        const again = await rays!.volume( n );
        const after = (await probe( [] )).targets.slice( from ).filter( t => t[0] == n ).map( t => t[1] );
        return { after, first, again };
    },
    // a shelf's volume of each island (its box given, the island's index its place in `boxes`), n by n rays each
    // (`RayView.volume` with a box and an island)
    async volumes( raw : RawRays, n : number, boxes : Array<{ min : [number, number, number], max : [number, number, number] }> ) {
        rays!.update( dataOf( raw ) );
        const t0 = performance.now(), out : Array<number | null> = [];
        for (const [i, b] of boxes.entries()) out.push( (await rays!.volume( n, b, i ))?.volume ?? null );
        return { volumes : out, ms : performance.now() - t0 };
    },
    // plan a, then at once plan b, which supersedes it while it compiles; once b is drawn and a's compile has had time to
    // settle, how many times a shader holding `marker` (a's) was handed to WebGL
    async superseded( a : RawRays, b : RawRays, marker : string ) {
        const before = (await probe( [] )).sources.length;
        // (a still compiling when b comes: held, see NEW_PLAN_HOLD_MS)
        holdFor( NEW_PLAN_HOLD_MS );
        rays!.update( dataOf( a ) );
        rays!.update( dataOf( b ) );
        const drawn = await rays!.drawn();
        await new Promise( resolve => setTimeout( resolve, 1500 ) );
        return { drawn, built : (await probe( [marker] )).sources.slice( before ).filter( x => x[0] ).length };
    },
    // the ms from a plan's update to its first picture drawn and finished (`drawn`), and to the program kept drawn
    // (`kept`: its faster program swapped in, where it has one; not waited for with `waitKept` false) (#650 slice 7b,
    // measured by hand on a GPU)
    async timed( raw : RawRays, waitKept = true ) {
        // (and the longest the page's thread was held, before the first picture and after it, from a timer's ticks)
        let last = performance.now(), held = 0;
        const tick = setInterval( () => { const now = performance.now(); held = Math.max( held, now - last ); last = now; }, 4 );
        const t0 = performance.now();
        rays!.update( dataOf( raw ) );
        const drawn = await rays!.drawn(), drawnMs = performance.now() - t0, heldFirst = held;
        held = 0;
        const kept = waitKept ? await rays!.kept() : false;
        clearInterval( tick );
        return { drawn, kept, drawnMs, keptMs : performance.now() - t0, heldFirst, heldAfter : held };
    },
    // slice 7b (#650): a plan with a faster program (`RayData.fast`, its solver marked by `marker`). Its first picture,
    // whether it was drawn before the faster program was handed to WebGL and whether the view keeps it yet; then, once kept, the depth
    // pictures of both (equal bytes: how many differ), a frame timed (`frameTime` waits for the kept program), and,
    // after plan `other` and then this plan again, whether its first picture is at once by the kept program and how many
    // shaders of the first program and of the faster one were handed to WebGL for it
    async upgrade( raw : RawRays, other : RawRays, marker : string ) {
        // (each source by whether it is a ray program, and whether the faster one)
        const marks = [ "rayTrace", marker ], at = (await probe( marks )).events.length;
        rays!.update( dataOf( raw ) );
        const drawn = await rays!.drawn(), keepingAtFirst = rays!.keeping();
        // (the events since: whether a draw came before the faster program's source was handed to WebGL)
        const p1 = await probe( marks ), since = p1.events.slice( at );
        const fastAt = since.findIndex( e => e !== "draw" && p1.sources[e]![0] === true && p1.sources[e]![1] === true );
        const drawnBeforeFast = fastAt < 0 || since.slice( 0, fastAt ).includes( "draw" );
        const first = await pictureOf( rays!, "depth" );
        const t0 = performance.now(), kept = await rays!.kept(), keptMs = performance.now() - t0, keeping = rays!.keeping();
        const fastShaders = (await probe( marks )).sources.filter( x => x[0] === true && x[1] === true ).length;
        const faster = await pictureOf( rays!, "depth" );
        let covered = 0, differ = 0;
        for (let i = 0; i < first.data.length; i += 4) {
            if ((first.data[i + 3] ?? 0) > 0) covered++;
            for (let c = 0; c < 4; c++) if (first.data[i + c] !== faster.data[i + c]) { differ++; break; }
        }
        const frame = await rays!.frameTime( 64, 48 );
        rays!.update( dataOf( other ) );
        const otherDrawn = await rays!.drawn();
        const again = (await probe( marks )).sources.length;
        rays!.update( dataOf( raw ) );
        const againDrawn = await rays!.drawn(), keepingAgain = rays!.keeping();
        const shaders = (await probe( marks )).sources.slice( again ).filter( x => x[0] === true );
        return { drawn, drawnBeforeFast, fastShaders, keepingAtFirst, kept, keptMs, keeping, covered, differ, frame : "ms" in frame ? frame.ms : frame.missed, otherDrawn, againDrawn, keepingAgain,
            againFast : shaders.filter( x => x[1] === true ).length, againFirst : shaders.filter( x => x[1] !== true ).length };
    },
    // a plan with a faster program drawn, then another tree's plan (its compile held), then the first plan again before
    // the other is drawn, as a drag that comes back: whether the first plan's program kept is its faster one, and how
    // many of the faster program's shaders were handed to WebGL
    async returnedUpgrade( raw : RawRays, other : RawRays, marker : string ) {
        const marks = [ "rayTrace", marker ];
        rays!.update( dataOf( raw ) );
        const drawn = await rays!.drawn();
        const from = (await probe( marks )).sources.length;
        holdFor( HELD_COMPILE_MS );
        rays!.update( dataOf( other ) );
        await new Promise( r => setTimeout( r, RETURN_AFTER_MS ) );
        rays!.update( dataOf( raw ) );
        const kept = await rays!.kept(), keeping = rays!.keeping();
        const fast = (await probe( marks )).sources.slice( from ).filter( x => x[0] === true && x[1] === true ).length;
        return { drawn, kept, keeping, fast };
    },
    // a plan with a faster program drawn, then at once another tree's plan: how many of the first plan's faster program's
    // shaders were handed to WebGL while the other's first program compiled (until its first picture), and after it
    async supersededUpgrade( raw : RawRays, other : RawRays, marker : string ) {
        const marks = [ "rayTrace", marker ];
        rays!.update( dataOf( raw ) );
        const drawn = await rays!.drawn();
        const from = (await probe( marks )).sources.length;
        // (its compile held 3 s, past RAY_SWAP_IDLE_MS, this thread free meanwhile)
        holdFor( HELD_COMPILE_MS );
        rays!.update( dataOf( other ) );
        const t0 = performance.now(), otherDrawn = await rays!.drawn(), otherMs = performance.now() - t0;
        const during = (await probe( marks )).sources.slice( from ).filter( x => x[0] === true && x[1] === true ).length;
        return { drawn, otherDrawn, otherMs, during };
    },
    // a ray view of its own with the ground grid, drawing the plan from the camera: how many pixels of its shaded picture
    // are not the background (white)
    async grid( raw : RawRays, c : PreviewCamera, width : number, height : number ) {
        const canvas = canvasOf( width, height ), view = await viewOf( canvas, { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", grid : true } );
        view.size( width, height );
        view.update( dataOf( raw ) );
        const drawn = await view.drawn();
        view.camera( c );
        const im = await pictureOf( view, "shaded" );
        let marked = 0;
        for (let i = 0; i < im.data.length; i += 4) if ((im.data[i] ?? 0) < 255 || (im.data[i + 1] ?? 0) < 255 || (im.data[i + 2] ?? 0) < 255) marked++;
        view.dispose();
        canvas.remove();
        return { drawn, marked };
    },
    // slice 7c (#650): a second ray view, made with the generic program (`RayViewOptions.generic`), on the page or in a worker
    // of its own as the first; resolves once its generic program is compiled and drawn once, with how long that took (ms)
    async makeGeneric( width : number, height : number, glsl : string, genericWidth : number ) {
        const t0 = performance.now();
        gsize = [width, height];
        gview = await viewOf( canvasOf( width, height ), { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", grid : false, generic : { glsl, width : genericWidth } } );
        gview.size( width, height );
        const ok = await gview.generic();
        return { ok, ms : performance.now() - t0 };
    },
    // a plan drawn on the generic view in `role` (`front`: by the generic program; `back`: by the part's own program), then
    // its pictures from the camera: whether it was drawn, how many ray shaders were handed to WebGL between the plan and
    // its first picture, whether the generic program drew it, whether the program is the one kept, and each picture's bytes
    async genericPictures( raw : RawRays, role : RayRole, c : PreviewCamera, outputs : Array<RayOutput>, looks? : { looks : Array<DrawLook>, box : { min : [number, number, number], max : [number, number, number] } } ) {
        const v = gview!;
        v.role( role );
        // (the looks' box follows the part's bounds as they move from the plan before, as in the editor: the plan given
        // first under another key, in front by the generic program with no compile, so that the box is the plan's own
        // whatever part was drawn before)
        if (looks != null && role == "front") v.update( dataOf( { ...raw, key : raw.key + " (its bounds)" } ) );
        if (looks != null) v.looks( looks.looks, looks.box );
        v.camera( c );
        const before = (await probe( ["rayTrace"], v )).sources.length;
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        const compiled = (await probe( ["rayTrace"], v )).sources.slice( before ).filter( x => x[0] === true ).length;
        const generic = v.programs().generic === true;
        if (looks != null) await v.motifs();
        const pictures : { [output : string] : string } = {};
        for (const o of outputs) pictures[o] = base64( (await pictureOf( v, o )).data );
        return { drawn, compiled, generic, keeping : v.keeping(), pictures };
    },
    // a plan on the generic view alone (`whole`): how many ray shaders were handed to WebGL before its first picture, which
    // program drew it, its depth and shaded pictures; then, once the part's own program is kept, the same, and a frame timed
    async genericWhole( raw : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        const shots = async () => ({ depth : base64( (await pictureOf( v, "depth" )).data ), shaded : base64( (await pictureOf( v, "shaded" )).data ) });
        const p0 = await probe( ["rayTrace"], v ), before = p0.sources.length;
        // (the part's own program is compiled at once after the first picture: held meanwhile, so that the first picture
        // is read before it can take its place)
        holdFor( HELD_COMPILE_MS, v );
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        const compiledFirst = beforeDraw( await probe( ["rayTrace"], v ), p0.events.length );
        const genericFirst = v.programs().generic === true, keepingFirst = v.keeping(), first = await shots();
        const kept = await v.kept();
        const compiledKept = (await probe( ["rayTrace"], v )).sources.slice( before ).filter( x => x[0] === true ).length;
        const genericKept = v.programs().generic === true, keeping = v.keeping(), then = await shots();
        const frame = await v.frameTime( 64, 48 );
        return { drawn, compiledFirst, genericFirst, keepingFirst, first, kept, compiledKept, genericKept, keeping, then, frame : "ms" in frame ? frame.ms : frame.missed };
    },
    // on the generic view alone (`whole`), during a drag (`moving`): a new tree drawn by the generic program, then whether
    // the part's own program took its place while the drag goes on (waited for up to `ms`), how many ray shaders were handed
    // to WebGL for it, and both pictures' shaded bytes; the drag then ends, and whether the program kept follows
    // (`other`: then, still during the drag, another tree, drawn by the generic program, and back to this one, drawn again by
    // its first program put aside, before its faster one was compiled)
    async genericDrag( plain : RawRays, c : PreviewCamera, ms : number, other : RawRays | null = null ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        // (dressed: a material on every face, so that its programs' keys carry their looks' features. Its faces renamed, so
        // that the part drawn before, which has none of them, is not made again with these looks: its program, alive in
        // three's cache, would then be this part's, with no compile; and given before the plan, so that a worker, which
        // takes them in a message of their own, gets both before it draws)
        const raw = { ...plain, faces : plain.faces.map( l => l.map( n => n == "" ? n : n + " (dressed)" ) ) };
        const names = raw.faces.flat().filter( n => n != "" );
        v.looks( [{ id : "glaze", kind : "material", values : { color : "#1d4e5f", roughness : 0.3, metalness : 0, clearcoat : 0, grain : 0 }, faces : names }], raw.bounds ?? null );
        v.moving( true );
        const before = (await probe( ["rayTrace"], v )).sources.length;
        // (held, so that the first picture is read before the part's own program can take its place)
        holdFor( HELD_COMPILE_MS, v );
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        const genericFirst = v.programs().generic === true;
        const first = base64( (await pictureOf( v, "shaded" )).data );
        const t0 = performance.now();
        while (v.programs().generic === true && performance.now() - t0 < ms) await new Promise( r => setTimeout( r, 50 ) );
        const own = v.programs().generic !== true, waited = performance.now() - t0;
        const compiled = (await probe( ["rayTrace"], v )).sources.slice( before ).filter( x => x[0] === true ).length;
        const then = base64( (await pictureOf( v, "shaded" )).data );
        // the volume asked during the drag, and again at rest (the editor asks it when a drag slows): the volume programs
        // compiled for each
        const volumes = async () => (await probe( ["#define RAY_VOLUME"], v )).sources.filter( x => x[0] === true ).length;
        const volumesBefore = await volumes();
        const dragVolume = (await v.volume( 64 ))?.volume ?? null;
        const dragVolumes = (await volumes()) - volumesBefore;
        let returned : { otherGeneric : boolean, compiled : number, generic : boolean, keeping : boolean } | null = null;
        if (other != null) {
            // (the other tree's own program, compiled at once after its first picture, held: it is drawn by the generic program)
            holdFor( HELD_COMPILE_MS, v );
            v.update( dataOf( other ) );
            await v.drawn();
            const otherGeneric = v.programs().generic === true;
            const sources = (await probe( ["rayTrace"], v )).sources.length;
            v.update( dataOf( raw ) );
            await v.drawn();
            returned = { otherGeneric, compiled : (await probe( ["rayTrace"], v )).sources.slice( sources ).filter( x => x[0] === true ).length, generic : v.programs().generic === true, keeping : v.keeping() };
        }
        // (the drag ends: its faster program follows after the rest, waited for, so that nothing compiles past this step)
        v.moving( false );
        const kept = await v.kept();
        const restVolume = (await v.volume( 64 ))?.volume ?? null;
        const restVolumes = (await volumes()) - volumesBefore - dragVolumes;
        v.looks( [], null );
        return { drawn, genericFirst, own, waited, compiled, first, then, kept, dragVolume, dragVolumes, restVolume, restVolumes, returned };
    },
    // a view on the page whose SVG motif is read only after the part's first picture (its reads held): the pictures drawn
    // on the canvas for a render asked with nothing changed before the motif is read, then for one asked once it is read
    // and painted in the atlas (with no new layout: the atlas's version is the same)
    async motifLate( raw : RawRays, c : PreviewCamera, svg : string, width : number, height : number ) {
        const page = pageSvgHost()!;
        let release = () => {}, wasRead = () => {};
        const held = new Promise<void>( resolve => { release = resolve; } ), readDone = new Promise<void>( resolve => { wasRead = resolve; } );
        const svgHost : SvgHost = { canvas : ( w, h ) => page.canvas( w, h ), read : async d => { await held; const img = await page.read( d ); wasRead(); return img; } };
        const canvas = canvasOf( width, height );
        const v = createRayView( canvas, { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", grid : false, svgHost } );
        v.size( width, height );
        v.camera( c );
        const names = raw.faces.flat().filter( n => n != "" );
        v.looks( [{ id : "m", kind : "motif", values : { motif : "svg", svg, color : "#7a3520", from : 0.2, to : 0.8, count : 4 }, faces : names }], raw.bounds ?? null );
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        await v.settled();
        let at = pictures;
        v.render();
        await v.settled();
        const idle = pictures - at;
        // (waited for here, not by the view's `motifs`: a call to the view marks its canvas stale itself; the atlas paints the
        // motif as the read resolves)
        release();
        await readDone;
        await new Promise( r => setTimeout( r, 50 ) );
        at = pictures;
        v.render();
        await v.settled();
        const read = pictures - at;
        v.dispose();
        canvas.remove();
        return { drawn, idle, read };
    },
    // on the generic view alone (`whole`): a new tree drawn (its picture drawn as its program is swapped in), then a render
    // asked with nothing changed, then another after a camera change: the whole pictures drawn on the canvas for each
    async genericRedraw( raw : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        const pictures = async () => { const p = await probe( [], v ); return p.events.filter( e => e === "draw" ).length - p.targets.length; };
        holdFor( HELD_COMPILE_MS, v );
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        await v.settled();
        const atFirst = await pictures();
        // (the same camera and size given again, as the page gives them with each picture)
        v.camera( c );
        v.size( gsize[0], gsize[1] );
        v.render();
        await v.settled();
        const afterSame = (await pictures()) - atFirst;
        v.camera( { ...c, position : [c.position[0] * 1.01, c.position[1], c.position[2]] } );
        v.render();
        await v.settled();
        const afterCamera = (await pictures()) - atFirst - afterSame;
        v.camera( c );
        v.render();
        await v.kept();
        return { drawn, afterSame, afterCamera };
    },
    // on the generic view alone (`whole`): a plan, kept on its own program; another tree, drawn by the generic program; the
    // first again: how many ray shaders were handed to WebGL for it the second time, whether the generic program drew it,
    // whether it is kept, and whether its shaded picture is the one before, byte for byte
    async genericReturn( a : RawRays, b : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        v.update( dataOf( a ) );
        const kept = await v.kept();
        const before = base64( (await pictureOf( v, "shaded" )).data );
        // (the other tree's own program, compiled at once after its first picture, held: it is drawn by the generic program)
        holdFor( HELD_COMPILE_MS, v );
        v.update( dataOf( b ) );
        const other = await v.drawn(), otherGeneric = v.programs().generic === true;
        const sources = (await probe( ["rayTrace"], v )).sources.length;
        v.update( dataOf( a ) );
        const drawn = await v.drawn();
        const compiled = (await probe( ["rayTrace"], v )).sources.slice( sources ).filter( x => x[0] === true ).length;
        const generic = v.programs().generic === true, keeping = v.keeping();
        const again = base64( (await pictureOf( v, "shaded" )).data );
        return { kept, other, otherGeneric, drawn, compiled, generic, keeping, same : again == before };
    },
    // a plan drawn by the generic program, then, in one turn, another tree (drawn by the generic program too, at the next
    // turn) and the first again: whether it is drawn, by which program, and its picture before and after
    async genericBackInTurn( a : RawRays, b : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        // (the part's own program, compiled at once after its first picture, held: the generic program stays on screen)
        holdFor( HELD_COMPILE_MS, v );
        v.update( dataOf( a ) );
        await v.drawn();
        const before = base64( (await pictureOf( v, "shaded" )).data );
        v.update( dataOf( b ) );
        v.update( dataOf( a ) );
        const drawn = await v.drawn();
        await v.settled();
        const generic = v.programs().generic === true;
        const after = base64( (await pictureOf( v, "shaded" )).data );
        return { drawn, generic, same : after == before };
    },
    // a plan with no faster program drawn by the generic program, then its own program swapped in: whether the
    // view says it keeps it while the GPU has not finished that program's first picture (its fences held), then once it has
    // (a review's finding on #718)
    async genericSwapKeeping( a : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        const d = dataOf( a );
        delete (d as { fast? : string }).fast;
        v.update( d );
        await v.drawn();
        fencesHeld( true );
        const t0 = performance.now();
        while (v.programs().generic === true && performance.now() - t0 < 60000) await new Promise( r => setTimeout( r, 0 ) );
        const swapped = v.programs().generic !== true, during = v.keeping();
        fencesHeld( false );
        const kept = await v.kept(), after = v.keeping();
        return { swapped, during, kept, after };
    },
    // as genericBackInTurn, then the part kept on its own program: its upgrade, dropped when the other tree was given, asked
    // again when the first came back before the other was shown (a review's finding on #718)
    async genericBackKept( a : RawRays, b : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        // (the first tree's own program held compiling past the other tree and its return, which drop and ask it)
        holdFor( KEPT_HOLD_MS, v );
        v.update( dataOf( a ) );
        await v.drawn();
        const before = base64( (await pictureOf( v, "shaded" )).data );
        v.update( dataOf( b ) );
        v.update( dataOf( a ) );
        const drawn = await v.drawn(), held = v.programs().generic === true;
        const kept = await v.kept(), keeping = v.keeping(), generic = v.programs().generic === true;
        await v.settled();
        const after = base64( (await pictureOf( v, "shaded" )).data );
        return { drawn, held, kept, keeping, generic, same : after == before };
    },
    // a plan whose program does not compile (`broken`, with no tree for the generic program), then a plan drawn by the
    // generic program; then, in one turn, another tree (whose generic plan is pending), the broken plan, and the first again;
    // then the other tree again, drawn by the generic program: whether it is, and the generic program's shaders handed to
    // WebGL since the turn
    async genericFailedPending( a : RawRays, b : RawRays, broken : RawRays, c : PreviewCamera ) {
        const v = gview!;
        v.role( "whole" );
        v.camera( c );
        v.update( dataOf( broken ) );
        const brokenDrawn = await v.drawn(), failure = v.failure();
        holdFor( HELD_COMPILE_MS, v );
        v.update( dataOf( a ) );
        await v.drawn();
        const sources = (await probe( ["rayGeneric"], v )).sources.length;
        v.update( dataOf( b ) );
        v.update( dataOf( broken ) );
        v.update( dataOf( a ) );
        await v.drawn();
        // (the other tree's own program, compiled at once after its first picture, held until it is read: drawn by the generic
        // program, whose first picture of a part takes seconds on the stand-in GPU)
        holdFor( FAILED_HOLD_MS, v );
        v.update( dataOf( b ) );
        const drawn = await v.drawn();
        const programs = v.programs(), generic = programs.generic === true;
        const compiledGeneric = (await probe( ["rayGeneric"], v )).sources.slice( sources ).filter( x => x[0] === true ).length;
        holdFor( 1, v );
        return { brokenDrawn, failed : failure != null, drawn, generic, compiledGeneric, programs };
    },
    // a plan's volume by rays, n by n, on the generic view in `role`
    async genericVolume( raw : RawRays, role : RayRole, n : number, box? : { min : [number, number, number], max : [number, number, number] }, island? : number ) {
        const v = gview!;
        v.role( role );
        v.update( dataOf( raw ) );
        const drawn = await v.drawn();
        const generic = v.programs().generic === true;
        return { drawn, generic, volume : await v.volume( n, box, island ) };
    },
    // the built part's mesh, drawn by the GPU preview's pass with every fragment kept
    exact( m : RawMesh ) {
        exact!.update( { key : "mesh", glsl : "uniform vec4 uPreviewRows[1];\nuniform vec4 uPreviewValues[1];\nint previewKept( int own, vec3 p ) { return 1; }\n",
            rows : new Float32Array( 4 ), values : new Float32Array( 4 ),
            leaves : [{ name : m.name, meshKey : m.meshKey, mesh : { positions : new Float32Array( m.positions ), normals : new Float32Array( m.normals ), indices : new Uint32Array( m.indices ) },
                matrix : new Float32Array( [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] ), scale : [1, 1, 1], taper : [1, 1] }] } );
    },
    camera( c : PreviewCamera ) { rays!.camera( c ); exact!.camera( c ); rays!.render(); exact!.render(); },
    // a picture of one view, as its size and its RGBA bytes in base64
    async image( which : "rays" | "exact", output : PreviewOutput ) {
        const im = which == "rays" ? await pictureOf( rays!, output ) : exact!.image( output );
        return { width : im.width, height : im.height, data : base64( im.data ) };
    },
    pick( x : number, y : number ) { return inWorker ? (rays as WorkerRayView).pickAt( x, y ) : rays!.pick( x, y ); },
    // the GPU the page draws on, as WebGL names it
    renderer() {
        const gl = document.createElement( "canvas" ).getContext( "webgl2" );
        if (gl == null) return "no WebGL 2";
        const info = gl.getExtension( "WEBGL_debug_renderer_info" );
        const name = String( gl.getParameter( info != null ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER ) );
        // (the context is let go at once: the browser keeps a few at most)
        gl.getExtension( "WEBGL_lose_context" )?.loseContext();
        return name;
    },
};
