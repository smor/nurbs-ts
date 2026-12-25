// The worker of the ray view's spec page (rays.ts, #650 slice 7b): the ray view served as in the editor (RayWorker.ts), and
// the shader sources and draws it hands WebGL counted, as the page counts its own, for the specs that ask how often a
// program was built and whether a draw came before a faster program (`{ t : "probe" }`).
import { serveRayView } from "../src/index.js";

// the worker's scope, to listen on
const scope0 = () => self as unknown as { addEventListener( type : "message", l : ( e : MessageEvent<{ t : string, ms : number }> ) => void ) : void };

const sources : Array<string> = [];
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
// the draws to the canvas cut to one pixel by the scissor (a back view's first draw of a program, #650 slice 7c)
let dots = 0;
const fenceSync = WebGL2RenderingContext.prototype.fenceSync;
WebGL2RenderingContext.prototype.fenceSync = function ( this : WebGL2RenderingContext, condition : GLenum, flags : GLbitfield ) {
    const sync = fenceSync.call( this, condition, flags );
    if (sync != null) madeAfter.set( sync, pictures );
    return sync;
};
const clientWaitSync = WebGL2RenderingContext.prototype.clientWaitSync;
WebGL2RenderingContext.prototype.clientWaitSync = function ( this : WebGL2RenderingContext, sync : WebGLSync, flags : GLbitfield, timeout : GLuint64 ) {
    const status = clientWaitSync.call( this, sync, flags, timeout );
    if (status != this.TIMEOUT_EXPIRED && status != this.WAIT_FAILED && pictures > 0 && madeAfter.get( sync ) == pictures) finished = true;
    return status;
};
const drawArrays = WebGL2RenderingContext.prototype.drawArrays;
WebGL2RenderingContext.prototype.drawArrays = function ( this : WebGL2RenderingContext, mode : GLenum, first : GLint, count : GLsizei ) {
    events.push( "draw" );
    if (this.getParameter( this.FRAMEBUFFER_BINDING ) == null) {
        pictures++; finished = false;
        const box = this.getParameter( this.SCISSOR_BOX ) as Int32Array;
        if (this.isEnabled( this.SCISSOR_TEST ) && box[2] == 1 && box[3] == 1) dots++;
    }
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
// compiles held unfinished while `holdCompile` says so (the specs' stand-in (rays.ts `holdFor`) for a GPU that compiles in the background,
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
// fences held unsignalled while `holdFences` says so (rays.ts `fencesHeld`: a GPU still drawing a picture)
let holdFences = false;
const realClientWaitSync = WebGL2RenderingContext.prototype.clientWaitSync;
WebGL2RenderingContext.prototype.clientWaitSync = function ( this : WebGL2RenderingContext, sync : WebGLSync, flags : GLbitfield, timeout : GLuint64 ) {
    return holdFences ? this.TIMEOUT_EXPIRED : realClientWaitSync.call( this, sync, flags, timeout );
};
scope0().addEventListener( "message", ( e : MessageEvent<{ t : string, on : boolean }> ) => {
    if (e.data.t === "fences") holdFences = e.data.on;
} );
scope0().addEventListener( "message", ( e : MessageEvent<{ t : string, ms : number }> ) => {
    if (e.data.t !== "hold") return;
    holdCompile = true;
    setTimeout( () => { holdCompile = false; }, e.data.ms );
} );
interface Probe { t : "probe"; id : number; markers : Array<string> }
const scope = self as unknown as Parameters<typeof serveRayView>[0] & { postMessage( m : unknown ) : void, addEventListener( type : "message", l : ( e : MessageEvent<Probe> ) => void ) : void };
// a probe's answer: for every source handed so far, which of the markers it holds; the events, a source by its index; and
// the draws to targets
scope.addEventListener( "message", e => {
    if (e.data.t !== "probe") return;
    const { id, markers } = e.data;
    scope.postMessage( { t : "probe", id, sources : sources.map( s => markers.map( m => s.includes( m ) ) ), events, targets, dots, texels } );
} );
serveRayView( scope );
