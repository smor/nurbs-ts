// The page of the Rays adapter's spec (#650, slice 2, testRaysAdapter.cjs): main's mesh drawing (`createDrawing`) with the
// Rays adapter laid over it, as the editor makes them, the software renderer given by the spec (null: draw the rays even
// on SwiftShader, so that the gate can read them; a name: the fallback). Exposes `window.ra`.
import { createDrawing, raysAdapter } from "../src/index.js";
import type { Drawing, RayShading, RaysAdapter } from "../src/index.js";
import { FOV, TAN_HALF_FOV, fitCamera } from "../../../editor/fit.js";
import { revive } from "./revive.js";
import { AUTO_PROBES, AutoChooser } from "../../../editor/auto.js";
import type { Spec } from "./revive.js";

interface RawRays { key : string; glsl : string; rows : Array<number>; values : Array<number>; faces : Array<Array<string>>; pieces? : Array<string>; texture? : boolean; dataWidth? : number }

const host = document.getElementById( "host" )!;
let draw : Drawing | null = null, rays : RaysAdapter | null = null, changes = 0;
// whether the rays were ever on screen while their context was lost (told at each change), and the fence's answers held
// back: "hold" says the GPU has not finished yet, "fail" loses the context at the next wait and says the wait failed (as a
// lost context answers)
let shownLost = false, fence : "real" | "hold" | "fail" = "real", held = 0;
const raysCanvas = () => host.querySelector<HTMLCanvasElement>( "canvas.rays-view" );
const raysGl = () => raysCanvas()?.getContext( "webgl2" ) ?? null;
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
    make( software : string | null ) {
        draw = createDrawing( host, { maxPixelRatio : 1, exposure : 1.05, fov : FOV, tanHalfFov : TAN_HALF_FOV, solid : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 } } );
        rays = raysAdapter( draw, host, { software : () => software, maxPixelRatio : 1, fov : FOV, color : "#8fa7bf", background : "#ffffff", onChange : () => { changes++; if (rays?.drawing() === true && raysGl()?.isContextLost() === true) shownLost = true; } } );
        rays.activate( true );
        return rays.maxVectors();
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
            ...(raw.texture === true && raw.dataWidth != null ? { texture : true, dataWidth : raw.dataWidth } : {}) } );
        return this.state();
    },
    // what the view shows: the rays or the mesh, why the mesh, the rays' canvas's display (null: none made), the changes told
    state() {
        const c = host.querySelector<HTMLCanvasElement>( "canvas.rays-view" );
        return { drawing : rays!.drawing(), fallback : rays!.fallback(), canvas : c == null ? null : c.style.display, changes, shownLost, maxVectors : rays!.maxVectors() };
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
    // the names the Rays adapter's pick and the mesh's pick give at each of these CSS pixels (null for nothing)
    picks( points : Array<[number, number]> ) {
        const r = host.getBoundingClientRect();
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
    async lose() { await this.contextEvent( "webglcontextlost", ext => { ext.loseContext(); } ); },
    async restore() { await this.contextEvent( "webglcontextrestored", ext => { ext.restoreContext(); } ); },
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
