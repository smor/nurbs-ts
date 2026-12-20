// The page of the ray view's spec (#650, test/testRayDraw.cjs): a ray view of the part's operands and, beside it, the built
// part's view mesh drawn by the GPU preview's pass (`createPreview` with a plan of one mesh), each on its own canvas, from
// the same camera. Exposes `window.rays`.
import { createPreview, createRayView } from "../src/index.js";
import type { Preview, PreviewCamera, PreviewOutput, RayView } from "../src/index.js";

interface RawRays { key : string; glsl : string; rows : Array<number>; values : Array<number>; faces : Array<Array<string>> }
interface RawMesh { name : string; meshKey : string; positions : Array<number>; normals : Array<number>; indices : Array<number> }

const host = document.getElementById( "host" )!;
let rays : RayView | null = null, exact : Preview | null = null;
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
    make( width : number, height : number ) {
        rays = createRayView( canvasOf( width, height ), { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", grid : false } );
        rays.size( width, height );
        exact = createPreview( canvasOf( width, height ), { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", dim : 1 } );
        exact.size( width, height );
        return rays.uniformVectors();
    },
    // takes a ray plan; what it cost, how long the update took and, once its program is on the canvas, how long that took (ms)
    async update( raw : RawRays ) {
        const t0 = performance.now();
        const cost = rays!.update( { key : raw.key, glsl : raw.glsl, rows : new Float32Array( raw.rows ), values : new Float32Array( raw.values ), faces : raw.faces } );
        const t1 = performance.now();
        const drawn = await rays!.drawn();
        rays!.render();
        return { cost, ms : t1 - t0, drawnMs : performance.now() - t0, drawn, current : rays!.current(), failure : rays!.failure() };
    },
    // the update alone, not waiting for the program: whether the canvas shows the latest plan's program at once and, with
    // `picture`, how many pixels its depth picture covers, read in the same turn (no program is swapped in between)
    updateNow( raw : RawRays, picture = false ) {
        const cost = rays!.update( { key : raw.key, glsl : raw.glsl, rows : new Float32Array( raw.rows ), values : new Float32Array( raw.values ), faces : raw.faces } );
        const current = rays!.current();
        if (!picture) return { cost, current };
        const im = rays!.image( "depth" );
        let covered = 0;
        for (let i = 3; i < im.data.length; i += 4) if ((im.data[i] ?? 0) > 0) covered++;
        return { cost, current, covered };
    },
    drawn() { return rays!.drawn(); },
    // the built part's mesh, drawn by the GPU preview's pass with every fragment kept
    exact( m : RawMesh ) {
        exact!.update( { key : "mesh", glsl : "uniform vec4 uPreviewRows[1];\nuniform vec4 uPreviewValues[1];\nint previewKept( int own, vec3 p ) { return 1; }\n",
            rows : new Float32Array( 4 ), values : new Float32Array( 4 ),
            leaves : [{ name : m.name, meshKey : m.meshKey, mesh : { positions : new Float32Array( m.positions ), normals : new Float32Array( m.normals ), indices : new Uint32Array( m.indices ) },
                matrix : new Float32Array( [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] ), scale : [1, 1, 1], taper : [1, 1] }] } );
    },
    camera( c : PreviewCamera ) { rays!.camera( c ); exact!.camera( c ); rays!.render(); exact!.render(); },
    // a picture of one view, as its size and its RGBA bytes in base64
    image( which : "rays" | "exact", output : PreviewOutput ) {
        const im = which == "rays" ? rays!.image( output ) : exact!.image( output );
        return { width : im.width, height : im.height, data : base64( im.data ) };
    },
    pick( x : number, y : number ) { return rays!.pick( x, y ); },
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
