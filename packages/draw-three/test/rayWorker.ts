// The worker of the ray view's spec page (rays.ts, #650 slice 7b): the ray view served as in the editor (RayWorker.ts), and
// the shader sources and draws it hands WebGL counted, as the page counts its own, for the specs that ask how often a
// program was built and whether a draw came before a faster program (`{ t : "probe" }`).
import { serveRayView } from "../src/index.js";

const sources : Array<string> = [];
const events : Array<number | "draw"> = [];
const shaderSource = WebGL2RenderingContext.prototype.shaderSource;
WebGL2RenderingContext.prototype.shaderSource = function ( this : WebGL2RenderingContext, shader : WebGLShader, source : string ) {
    events.push( sources.length );
    sources.push( source );
    shaderSource.call( this, shader, source );
};
const drawArrays = WebGL2RenderingContext.prototype.drawArrays;
WebGL2RenderingContext.prototype.drawArrays = function ( this : WebGL2RenderingContext, mode : GLenum, first : GLint, count : GLsizei ) {
    events.push( "draw" );
    drawArrays.call( this, mode, first, count );
};

interface Probe { t : "probe"; id : number; markers : Array<string> }
const scope = self as unknown as Parameters<typeof serveRayView>[0] & { postMessage( m : unknown ) : void, addEventListener( type : "message", l : ( e : MessageEvent<Probe> ) => void ) : void };
// a probe's answer: for every source handed so far, which of the markers it holds; and the events, a source by its index
scope.addEventListener( "message", e => {
    if (e.data.t !== "probe") return;
    const { id, markers } = e.data;
    scope.postMessage( { t : "probe", id, sources : sources.map( s => markers.map( m => s.includes( m ) ) ), events } );
} );
serveRayView( scope );
