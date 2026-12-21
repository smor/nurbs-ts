// The exact view by rays (#650, slice 2): the part drawn by casting one ray per pixel against its operands' formulas, with
// no mesh at all. One triangle covers the canvas; for each pixel the fragment shader makes the camera's ray and calls the
// plan's `rayTrace` (nurbs-ts `RayPlans.plan`), which finds every point where the ray crosses an operand's surface by
// formula and keeps the nearest where the ray enters the part. A slider that changes sizes changes numbers only: no mesh
// is made or uploaded, and the surfaces drawn are the exact ones (a bore is a circle, not a polygon). The plan's GLSL
// arrives as data (generated from the same numbers as the kernel's own formulas), so this file knows no kind of solid.
// (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image Processing 18(2), 1982.)
// Limits: docs/architecture.md, "View adapters and the overlay layer (#650)".
import * as THREE from "three";
import type { PreviewCamera, PreviewOutput } from "./Preview.js";
import type { DrawImage } from "./Types.js";

/**
 * A part to draw by rays, as nurbs-ts `RayPlans.plan` gives it: `key` names the program (while it stays the same, an update
 * is new numbers alone), `glsl` declares the uniforms `uPreviewRows` and `uPreviewValues` (arrays of vec4 that `rows` and
 * `values` fill), `const float RAY_UNBOUNDED` (the t of a miss) and `void rayTrace( vec3 o, vec3 d )`, which leaves the
 * nearest point of the part on the ray in `gT` (`RAY_UNBOUNDED` when it misses), `gN`, `gLeaf` and `gFace`; `faces` names
 * each leaf's faces, by `gFace`. The view reads a miss through the plan's own `RAY_UNBOUNDED`, so the two never differ.
 */
export interface RayData {
    key : string; glsl : string; rows : Float32Array; values : Float32Array; faces : ReadonlyArray<ReadonlyArray<string>>;
    /**
     * A box that holds the part (nurbs-ts `RayPlans.bounds`), which `volume` casts its grid of rays across; without it, or
     * null, no volume is measured. The plan's `glsl` then declares `float rayLength( vec3 o, vec3 d )` too.
     */
    bounds? : { min : [number, number, number], max : [number, number, number] } | null;
}

/** The part's volume by rays: `RayView.volume`. */
export interface RayVolume {
    /** The volume, in mm³. */
    volume : number;
    /** The grid's side: n by n rays. */
    n : number;
}

/** How a ray view is made. */
export interface RayViewOptions {
    /** The largest pixel ratio drawn. */
    maxPixelRatio : number;
    /** The camera's vertical field of view, in degrees. */
    fov : number;
    /** The part's colour and the colour behind it, as CSS colours. */
    color : string;
    background : string;
    /** Whether the ground grid of the mesh view (a 200 mm square of 10 mm cells on z = 0) is drawn behind the part. */
    grid : boolean;
}

/** What is under a pixel of a ray view: the leaf and its face the ray enters the part by, and that face's persistent name. */
export interface RayPick { leaf : number; face : number; name : string }

/** A part drawn by rays on a canvas: what `createRayView` returns. Every argument and result is plain data. */
export interface RayView {
    /**
     * Takes a plan. Says what it cost: `uniforms` when only numbers changed (a slider moved), `program` when a shader is to
     * be built for another tree. A new program is compiled in the background where the browser can
     * (KHR_parallel_shader_compile): the picture of the program before stays until `drawn` says the new one is on screen.
     */
    update( data : RayData ) : "uniforms" | "program";
    /**
     * Resolves once the latest plan's program is compiled and a picture of it has been drawn on the canvas and finished
     * by the GPU (true), or with false when a later plan of another tree took its place first. Until then, what the canvas
     * shows is the program before's, or nothing.
     */
    drawn() : Promise<boolean>;
    /**
     * Why the latest plan's program cannot be drawn (its shader did not compile or link, with the driver's log), or null:
     * then `drawn` resolves false and the picture before stays.
     */
    failure() : string | null;
    /** Whether the canvas shows the latest plan's program (`drawn` has resolved true, and no other tree came since). */
    current() : boolean;
    camera( c : PreviewCamera ) : void;
    /**
     * Sets the picture's size in CSS pixels; with `pixelRatio`, the device pixels drawn per CSS pixel (at most the view's
     * `maxPixelRatio`), which the canvas stretches to its size: 1 draws a quarter of a ratio 2 screen's pixels, sooner (a
     * part being dragged). Without it, the ratio of the screen.
     */
    size( width : number, height : number, pixelRatio? : number ) : void;
    /** Draws the part on the canvas (nothing before the first program is ready). */
    render() : void;
    /** A picture of the given kind, at the canvas's size in device pixels, rows from the top (`PreviewOutput`; `leaf` has the face plus one in green). */
    image( output : PreviewOutput ) : DrawImage;
    /**
     * The volume of the latest plan's part by rays: n by n parallel rays cast up the z axis across its box (`bounds`), one
     * in each cell at a place drawn from the cell's index (jittered, so that a part's straight edges do not line up with the
     * grid and err the same way all along), each giving how much of it lies in the part (`rayLength`); their sum times a
     * cell's area. A program of its own, compiled once per tree in the background; read back without holding the page (a
     * fence). Null when the plan has no box, the device cannot draw to float pixels (EXT_color_buffer_float), a plan of
     * another tree came before it was measured, or a ray met more crossings than its plan's windows hold (its length is not
     * known, and a sum without it would be too small). (The jitter: PCG's output function, M. E. O'Neill, "PCG: A family of
     * simple fast space-efficient statistically good algorithms for random number generation", HMC-CS-2014-0905, 2014.)
     */
    volume( n : number ) : Promise<RayVolume | null>;
    /** What the ray through these coordinates (CSS pixels from the canvas's top left) meets first, or null for nothing. */
    pick( x : number, y : number ) : RayPick | null;
    /**
     * Drops the programs, drawn or compiling, once a lost context is restored (they went with it): the next `update`
     * compiles its plan again, and `current()` is false until that program has been drawn and finished by the GPU.
     */
    forget() : void;
    /** Sets the part's colour and the colour behind it, as CSS colours (a theme changed), for the next `render`. */
    colors( color : string, background : string ) : void;
    /** Lights the face of a leaf up (leaf -1 for none), at the next `render`. */
    highlight( leaf : number, face : number ) : void;
    /**
     * How many vec4 of uniforms a fragment shader may take on this device (MAX_FRAGMENT_UNIFORM_VECTORS). The ray view's own
     * shader takes `RAY_OWN_VECTORS` of them: a plan's `maxVectors` is this less `RAY_OWN_VECTORS`. Null while the context
     * is lost (the device's limit is unknown then: no plan is to be made, or refused, for it).
     */
    uniformVectors() : number | null;
    dispose() : void;
}

/** The uniform vectors the ray view's own shader takes besides a plan's: its camera, colours and picks (fewer than 24). */
export const RAY_OWN_VECTORS = 24;

const OUTPUTS : Array<PreviewOutput> = ["shaded", "depth", "normal", "leaf"];
// as in Preview.ts: the share of the colour a face seen edge on keeps, with the light at the eye
const AMBIENT = 0.35;
const DEFAULT_NEAR = 1, DEFAULT_FAR = 5000;
// the ground grid, as the mesh view's (View.ts: GridHelper( 200, 20, 0x888888 ) at 18 % opacity): its side and its cell in
// mm, its grey (sRGB) and how much of it shows
const GRID_SIZE = 200, GRID_CELL = 10, GRID_GREY = "0.533", GRID_OPACITY = "0.18";
// the colour a lit-up face is mixed towards, and how much (the mesh view's hover blue)
const HIGHLIGHT = "vec3( 0.31, 0.55, 1.0 )", HIGHLIGHT_MIX = "0.45";
// where an edge is: the leaf, face or relative depth changes across the pixel's 2 x 2 neighbourhood by more than this
const EDGE_DEPTH = "0.02";
// the least depth the relative change is divided by, in mm (a hit nearer the eye than this is not told apart)
const EDGE_NEAR = "1e-3";
// a ray whose direction rises or falls less than this (a unit vector's z) is taken as level: it meets no ground
const GRID_LEVEL = "1e-9";

// how far under the part's box the volume's rays start, in mm (they start outside the part, below its lowest point)
const VOLUME_BELOW = "1.0";

const VERTEX = `
in vec3 position;
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

const fragment = ( glsl : string ) => `
precision highp float;
precision highp int;
out vec4 outColor;
uniform int uOutput;
uniform vec3 uColor;
uniform vec3 uBackground;
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec2 uRange;
uniform vec2 uViewport;
uniform mat4 uUnproject;
uniform int uPick;
uniform vec2 uPickNdc;
uniform int uHiLeaf;
uniform int uHiFace;
uniform int uGrid;
${glsl}
#ifdef RAY_VOLUME
uniform vec3 uVolMin;
uniform vec3 uVolMax;
uniform float uVolN;
#endif
// the camera's ray through a point of the canvas, in device pixels
void rayAt( vec2 px, out vec3 o, out vec3 d ) {
    vec2 ndc = px / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    o = a.xyz / a.w;
    d = normalize( b.xyz / b.w - o );
}
// a t at or past this is a miss: the plan's RAY_UNBOUNDED (declared by its glsl above), with a margin for float32
const float RAY_MISS = 0.1 * RAY_UNBOUNDED;
// the camera's trace: a hit past the far plane (its depth along the view's axis beyond uRange.y) is a miss, in every
// picture and in the pick, as the mesh view clips it there (the near plane needs no test: the rays start on it)
void viewTrace( vec3 o, vec3 d ) {
    rayTrace( o, d );
    if (gT < RAY_MISS && dot( o + gT * d - uEye, uForward ) > uRange.y) { gT = RAY_UNBOUNDED; gLeaf = -1; gFace = -1; gN = vec3( 0.0 ); }
}
// the colour of the last trace's hit, lit from the eye, the face under the pointer lit up; the background when it missed
vec4 shadeHit( vec3 d ) {
    if (gT >= RAY_MISS) return vec4( uBackground, 1.0 );
    vec3 n = normalize( gN );
    if (dot( n, d ) > 0.0) n = -n;
    vec3 c = uColor;
    if (gLeaf == uHiLeaf && gFace == uHiFace) c = mix( c, ${HIGHLIGHT}, ${HIGHLIGHT_MIX} );
    return vec4( c * (${AMBIENT.toFixed( 2 )} + ${(1 - AMBIENT).toFixed( 2 )} * max( -dot( n, d ), 0.0 )), 1.0 );
}
void main() {
#ifdef RAY_VOLUME
    // the volume's rays: one per cell of an n x n grid over the box, upward from under it; the length inside, in mm. Each
    // ray at a place of its cell drawn from the cell's index by an integer hash, exact on every GPU (a sine's precision is
    // the driver's: a sine-based jitter would put the rays elsewhere on another machine)
    uvec2 c = uvec2( floor( gl_FragCoord.xy ) );
    uint hx = c.x * 747796405u + c.y * 2891336453u + 1u;
    hx = ((hx >> ((hx >> 28u) + 4u)) ^ hx) * 277803737u; hx = (hx >> 22u) ^ hx;
    uint hy = hx * 747796405u + 2891336453u;
    hy = ((hy >> ((hy >> 28u) + 4u)) ^ hy) * 277803737u; hy = (hy >> 22u) ^ hy;
    vec2 jitter = vec2( float( hx >> 8u ), float( hy >> 8u ) ) / 16777216.0;
    vec2 xy = mix( uVolMin.xy, uVolMax.xy, (floor( gl_FragCoord.xy ) + jitter) / uVolN );
    // (green: 1 when the ray's crossings outran its plan's windows, its length then unknown)
    float len = rayLength( vec3( xy, uVolMin.z - ${VOLUME_BELOW} ), vec3( 0.0, 0.0, 1.0 ) );
    outColor = vec4( len, gOver ? 1.0 : 0.0, 0.0, 1.0 );
    return;
#endif
    if (uOutput == 0 && uPick == 0) {
        vec3 o, d;
        rayAt( gl_FragCoord.xy, o, d );
        viewTrace( o, d );
        bool miss = gT >= RAY_MISS;
        float key = miss ? -1.0 : float( gLeaf * 256 + gFace ), depth = miss ? 1e6 : gT;
        vec4 col = shadeHit( d );
        // the ground grid, as the mesh view draws it, where the primary ray meets the ground before the part: lines a pixel
        // wide from the derivatives of the cell coordinates, taken here, in uniform control flow
        float gt = abs( d.z ) > ${GRID_LEVEL} ? -o.z / d.z : -1.0;
        vec2 gp = (o + max( gt, 0.0 ) * d).xy, gc = gp / ${GRID_CELL.toFixed( 1 )}, gf = abs( fract( gc - 0.5 ) - 0.5 ) / max( fwidth( gc ), vec2( 1e-4 ) );
        // (nor past the far plane, as the part)
        float gline = uGrid == 1 && gt > 0.0 && gt < depth && dot( o + gt * d - uEye, uForward ) <= uRange.y && max( abs( gp.x ), abs( gp.y ) ) <= ${(GRID_SIZE / 2).toFixed( 1 )} ? 1.0 - min( min( gf.x, gf.y ), 1.0 ) : 0.0;
        // where the leaf, the face or the depth changes across the pixel's neighbourhood (an edge or an outline), four more
        // rays on a rotated grid, averaged: antialiasing where it is needed only. Written out, not as a loop of 4: on Apple's
        // GPU through ANGLE and Metal, the loop gave pure yellow pixels along some outlines (#614, seen 2026-12-18), never
        // on SwiftShader
        float edge = fwidth( key ) + step( ${EDGE_DEPTH}, fwidth( depth ) / max( depth, ${EDGE_NEAR} ) );
        if (edge > 0.0) {
            vec4 sum = col;
            rayAt( gl_FragCoord.xy + vec2( 0.125, 0.375 ), o, d ); viewTrace( o, d ); sum += shadeHit( d );
            rayAt( gl_FragCoord.xy + vec2( -0.375, 0.125 ), o, d ); viewTrace( o, d ); sum += shadeHit( d );
            rayAt( gl_FragCoord.xy + vec2( -0.125, -0.375 ), o, d ); viewTrace( o, d ); sum += shadeHit( d );
            rayAt( gl_FragCoord.xy + vec2( 0.375, -0.125 ), o, d ); viewTrace( o, d ); sum += shadeHit( d );
            col = sum / 5.0;
        }
        outColor = col;
        if (gline > 0.0) outColor.rgb = mix( outColor.rgb, vec3( ${GRID_GREY} ), ${GRID_OPACITY} * gline );
        return;
    }
    // a data picture, or the pick's one ray: no antialiasing, one ray per pixel
    vec2 ndc = uPick == 1 ? uPickNdc : gl_FragCoord.xy / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    vec3 o = a.xyz / a.w, d = normalize( b.xyz / b.w - o );
    viewTrace( o, d );
    if (gT >= RAY_MISS) { outColor = uOutput == 0 ? vec4( uBackground, 1.0 ) : vec4( 0.0 ); return; }
    vec3 p = o + gT * d, n = normalize( gN );
    // the normal faces the eye: a formula's normal has no set side, and the part's surface is seen from outside
    if (dot( n, d ) > 0.0) n = -n;
    if (uOutput == 1) {
        float z = clamp( (dot( p - uEye, uForward ) - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0 ) * 16777215.0;
        float r = floor( z / 65536.0 ), g = floor( (z - r * 65536.0) / 256.0 ), bl = floor( z - r * 65536.0 - g * 256.0 );
        outColor = vec4( r / 255.0, g / 255.0, bl / 255.0, 1.0 );
    } else if (uOutput == 2) {
        outColor = vec4( 0.5 + 0.5 * n, 1.0 );
    } else {
        outColor = vec4( float( gLeaf + 1 ) / 255.0, float( gFace + 1 ) / 255.0, 0.0, 1.0 );
    }
}
`;

/** The numbers of one program: each shader has its own, so the one drawn keeps its plan while the next compiles. */
interface Own { uPreviewRows : { value : Float32Array }; uPreviewValues : { value : Float32Array } }
interface Program { key : string; mesh : THREE.Mesh; material : THREE.RawShaderMaterial; own : Own; faces : ReadonlyArray<ReadonlyArray<string>> }

/**
 * Creates a ray view on a canvas (WebGL 2): the part drawn from its operands' formulas by one ray per pixel, with no mesh.
 * `update` takes each new plan; while the tree keeps its shape, it sets uniforms only.
 *
 * @param canvas the canvas to draw on
 * @param options the colours, the field of view and whether the ground grid is drawn
 */
export function createRayView( canvas : HTMLCanvasElement, options : RayViewOptions ) : RayView {
    // (opaque, and no antialiasing of its own: a data picture holds one ray's value per pixel, and the shaded picture
    // antialiases its edges with more rays)
    const renderer = new THREE.WebGLRenderer( { canvas : canvas, antialias : false, alpha : false } );
    renderer.setPixelRatio( Math.min( devicePixelRatio, options.maxPixelRatio ) );
    const background = new THREE.Color( options.background ).convertLinearToSRGB(), color = new THREE.Color( options.color ).convertLinearToSRGB();
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera( options.fov, canvas.clientWidth / Math.max( 1, canvas.clientHeight ), DEFAULT_NEAR, DEFAULT_FAR );
    cam.up.set( 0, 0, 1 );
    const shared = {
        uOutput : { value : 0 }, uColor : { value : color }, uBackground : { value : background }, uEye : { value : new THREE.Vector3() },
        uForward : { value : new THREE.Vector3() }, uRange : { value : new THREE.Vector2( cam.near, cam.far ) }, uViewport : { value : new THREE.Vector2( 1, 1 ) },
        uUnproject : { value : new THREE.Matrix4() }, uPick : { value : 0 }, uPickNdc : { value : new THREE.Vector2() },
        uHiLeaf : { value : -1 }, uHiFace : { value : -1 }, uGrid : { value : options.grid ? 1 : 0 },
    };
    // one triangle over the whole canvas
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute( "position", new THREE.BufferAttribute( new Float32Array( [-1, -1, 0, 3, -1, 0, -1, 3, 0] ), 3 ) );
    const pickTarget = new THREE.WebGLRenderTarget( 1, 1, { depthBuffer : false } );
    let target : THREE.WebGLRenderTarget | null = null;
    // the program drawn, and the one compiling for the latest tree (null when the latest tree is the one drawn)
    let shown : Program | null = null, pending : { program : Program, done : Promise<boolean> } | null = null, latest = "";
    // whether the program shown has been drawn once and finished by the GPU; and the promise of the latest program's, kept
    // until it settles (it is past `pending` while its first picture is being finished)
    let shownDrawn = false, settling : { key : string, done : Promise<boolean> } | null = null;
    // three checks a program when it is first used, not when compileAsync resolves (which it does whether the shader
    // compiled or not): its report of a link failure is kept here, the programs that failed by their plan's key (three
    // keeps a program by its source and checks it once), and the latest plan's failure
    const link : { error : string | null } = { error : null }, reported = () : string | null => link.error;
    let failure : string | null = null;
    const failed = new Map<string, string>();
    renderer.debug.onShaderError = ( gl, program, vertex, fragmentShader ) => {
        // (the shaders' own logs first: they name the line; the program's says only that one did not compile)
        const logs = [gl.getShaderInfoLog( fragmentShader ), gl.getShaderInfoLog( vertex ), gl.getProgramInfoLog( program )].map( x => (x ?? "").trim() ).filter( x => x != "" );
        link.error = logs.length > 0 ? logs.join( "\n" ) : "the shader did not link";
    };

    const draw = ( output : PreviewOutput, to : THREE.WebGLRenderTarget | null ) => {
        shared.uOutput.value = OUTPUTS.indexOf( output );
        shared.uRange.value.set( cam.near, cam.far );
        shared.uEye.value.copy( cam.position );
        cam.getWorldDirection( shared.uForward.value );
        shared.uUnproject.value.multiplyMatrices( cam.matrixWorld, cam.projectionMatrixInverse );
        const size = renderer.getDrawingBufferSize( new THREE.Vector2() );
        shared.uViewport.value.set( to?.width ?? size.x, to?.height ?? size.y );
        renderer.setRenderTarget( to );
        if (output == "shaded") renderer.setClearColor( background, 1 ); else renderer.setClearColor( 0x000000, 0 );
        renderer.clear();
        if (shown != null) renderer.render( scene, cam );
        renderer.setRenderTarget( null );
    };
    // a fence after the commands sent so far, polled without waiting on it (a driver may build a new shader's pipeline at its
    // first draw: the picture is only there then): true once the GPU has finished them, false when it cannot say (no fence
    // was made, or the wait failed: a context lost answers so, and nothing it drew is on its canvas)
    const finished = () : Promise<boolean> => {
        const gl = renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync( gl.SYNC_GPU_COMMANDS_COMPLETE, 0 );
        gl.flush();
        return new Promise<boolean>( resolve => {
            const poll = () => {
                if (sync == null) { resolve( false ); return; }
                const status = gl.clientWaitSync( sync, 0, 0 );
                if (status == gl.TIMEOUT_EXPIRED) { setTimeout( poll, 8 ); return; }
                gl.deleteSync( sync );
                resolve( status != gl.WAIT_FAILED && !gl.isContextLost() );
            };
            poll();
        } );
    };
    const swap = ( p : Program ) => {
        if (shown != null) { scene.remove( shown.mesh ); shown.material.dispose(); }
        shown = p;
        scene.add( p.mesh );
    };
    const setOwn = ( o : Own, data : RayData ) => { o.uPreviewRows.value = data.rows; o.uPreviewValues.value = data.values; };
    // the volume's program (`volume`): its plan's key, its numbers and the box, and whether it compiled and linked; the
    // latest plan given; the float target the grid's lengths are drawn to
    const box = { uVolMin : { value : new THREE.Vector3() }, uVolMax : { value : new THREE.Vector3() }, uVolN : { value : 1 } };
    let volumeProgram : { key : string, mesh : THREE.Mesh, material : THREE.RawShaderMaterial, own : Own, ready : Promise<boolean> } | null = null;
    let latestData : RayData | null = null;
    // the volume's float targets, by grid size (`volume`)
    const volumeTargets = new Map<number, THREE.WebGLRenderTarget>();
    const volumeOf = ( data : RayData ) => {
        if (volumeProgram != null && volumeProgram.key == data.key) { setOwn( volumeProgram.own, data ); return volumeProgram; }
        volumeProgram?.material.dispose();
        const own : Own = { uPreviewRows : { value : data.rows }, uPreviewValues : { value : data.values } };
        const material = new THREE.RawShaderMaterial( { glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : "#define RAY_VOLUME\n" + fragment( data.glsl ),
            uniforms : { ...shared, ...own, ...box }, depthTest : false, depthWrite : false } );
        const mesh = new THREE.Mesh( geometry, material );
        mesh.frustumCulled = false;
        const alone = new THREE.Scene();
        alone.add( mesh );
        const v = { key : data.key, mesh, material, own, ready : Promise.resolve( false ) };
        v.ready = renderer.compileAsync( alone, cam ).then( () => {
            if (volumeProgram !== v) return false;
            // used once on the one-pixel target, so that three checks it now (a program that did not link measures nothing)
            link.error = null;
            renderer.setRenderTarget( pickTarget );
            renderer.render( alone, cam );
            renderer.setRenderTarget( null );
            return reported() == null;
        } );
        volumeProgram = v;
        return v;
    };

    return {
        update( data ) {
            latest = data.key;
            latestData = data;
            failure = failed.get( data.key ) ?? null;
            if (failure != null) {
                if (pending != null) { pending.program.material.dispose(); pending = null; }
                settling = { key : data.key, done : Promise.resolve( false ) };
                return "program";
            }
            if (shown != null && shown.key == data.key) {
                if (pending != null) { pending.program.material.dispose(); pending = null; }
                setOwn( shown.own, data );
                shown.faces = data.faces;
                return "uniforms";
            }
            if (pending != null && pending.program.key == data.key) { setOwn( pending.program.own, data ); pending.program.faces = data.faces; return "program"; }
            if (pending != null) pending.program.material.dispose();
            const own : Own = { uPreviewRows : { value : data.rows }, uPreviewValues : { value : data.values } };
            const material = new THREE.RawShaderMaterial( { glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : fragment( data.glsl ),
                uniforms : { ...shared, ...own }, depthTest : false, depthWrite : false } );
            const mesh = new THREE.Mesh( geometry, material );
            mesh.frustumCulled = false;
            const program : Program = { key : data.key, mesh, material, own, faces : data.faces };
            // compiled in the background (three's compileAsync polls KHR_parallel_shader_compile without waiting on the
            // driver), then drawn once and finished by the GPU before it is said to be drawn
            const alone = new THREE.Scene();
            alone.add( mesh );
            const p : { program : Program, done : Promise<boolean> } = { program, done : Promise.resolve( false ) };
            p.done = renderer.compileAsync( alone, cam ).then( async () => {
                // superseded while it compiled: its material is disposed, and drawing it would have three build its
                // program again, at once and on this thread, and keep it (a later plan of the same key compiles anew)
                if (pending !== p) { alone.remove( mesh ); return false; }
                // used once, on the one-pixel target, so that three checks it now: a program that did not link is never
                // swapped in, and the picture before stays
                link.error = null;
                renderer.setRenderTarget( pickTarget );
                renderer.render( alone, cam );
                renderer.setRenderTarget( null );
                alone.remove( mesh );
                const error = reported();
                if (error != null) {
                    failed.set( program.key, error );
                    material.dispose();
                    if (pending === p) { pending = null; failure = error; }
                    return false;
                }
                if (pending !== p) return false;
                pending = null;
                swap( program );
                shownDrawn = false;
                draw( "shaded", null );
                if (!(await finished()) || shown !== program) return false;
                shownDrawn = true;
                return true;
            } );
            pending = p;
            settling = { key : data.key, done : p.done };
            return "program";
        },
        drawn() {
            if (shown != null && shown.key == latest && shownDrawn) return Promise.resolve( true );
            if (settling == null || settling.key != latest) return Promise.resolve( false );
            return settling.done.then( ok => ok && shown?.key == latest );
        },
        failure() { return failure; },
        current() { return pending == null && shown != null && shown.key == latest && shownDrawn; },
        camera( c ) {
            const up = c.up ?? [0, 0, 1];
            cam.up.set( up[0], up[1], up[2] );
            cam.position.set( c.position[0], c.position[1], c.position[2] );
            cam.near = c.near; cam.far = c.far;
            cam.lookAt( c.target[0], c.target[1], c.target[2] );
            cam.updateProjectionMatrix();
            cam.updateMatrixWorld();
        },
        size( width, height, pixelRatio ) {
            const ratio = Math.min( pixelRatio ?? devicePixelRatio, options.maxPixelRatio );
            if (renderer.getPixelRatio() != ratio) renderer.setPixelRatio( ratio );
            renderer.setSize( width, height, false );
            cam.aspect = width / Math.max( 1, height );
            cam.updateProjectionMatrix();
        },
        render() { draw( "shaded", null ); },
        image( output ) {
            const size = renderer.getDrawingBufferSize( new THREE.Vector2() ), w = size.x, h = size.y;
            if (target == null || target.width != w || target.height != h) {
                target?.dispose();
                target = new THREE.WebGLRenderTarget( w, h, { depthBuffer : false } );
            }
            draw( output, target );
            const raw = new Uint8Array( 4 * w * h ), data = new Uint8Array( 4 * w * h );
            renderer.readRenderTargetPixels( target, 0, 0, w, h, raw );
            for (let y = 0; y < h; y++) data.set( raw.subarray( 4 * w * (h - 1 - y), 4 * w * (h - y) ), 4 * w * y );
            return { width : w, height : h, data };
        },
        async volume( n ) {
            const data = latestData;
            if (data?.bounds == null || failure != null || renderer.extensions.get( "EXT_color_buffer_float" ) == null) return null;
            const v = volumeOf( data );
            if (!(await v.ready) || volumeProgram !== v || latestData?.key != v.key) return null;
            // the latest numbers of the same tree, and their box
            const now = latestData, b = now.bounds;
            if (b == null) return null;
            setOwn( v.own, now );
            // a target of each size kept (a drag's grid and the exact result's alternate: none is made anew at each switch)
            let volumeTarget = volumeTargets.get( n );
            if (volumeTarget == null) {
                volumeTarget = new THREE.WebGLRenderTarget( n, n, { depthBuffer : false, type : THREE.FloatType, format : THREE.RGBAFormat } );
                volumeTargets.set( n, volumeTarget );
            }
            box.uVolMin.value.set( b.min[0], b.min[1], b.min[2] );
            box.uVolMax.value.set( b.max[0], b.max[1], b.max[2] );
            box.uVolN.value = n;
            const alone = new THREE.Scene();
            alone.add( v.mesh );
            renderer.setRenderTarget( volumeTarget );
            renderer.setClearColor( 0x000000, 0 );
            renderer.clear();
            renderer.render( alone, cam );
            renderer.setRenderTarget( null );
            alone.remove( v.mesh );
            // read back without waiting for the GPU (a pixel buffer and a fence): a picture is never held up by its volume
            const px = new Float32Array( 4 * n * n );
            await renderer.readRenderTargetPixelsAsync( volumeTarget, 0, 0, n, n, px );
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) {
                if ((px[i + 1] ?? 0) > 0) return null;
                sum += px[i] ?? 0;
            }
            return { volume : sum * ((b.max[0] - b.min[0]) / n) * ((b.max[1] - b.min[1]) / n), n };
        },
        pick( x, y ) {
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (shown == null || !(w > 0 && h > 0)) return null;
            shared.uPick.value = 1;
            shared.uPickNdc.value.set( x / w * 2 - 1, 1 - y / h * 2 );
            draw( "leaf", pickTarget );
            shared.uPick.value = 0;
            const px = new Uint8Array( 4 );
            renderer.readRenderTargetPixels( pickTarget, 0, 0, 1, 1, px );
            const leaf = (px[0] ?? 0) - 1, face = (px[1] ?? 0) - 1;
            return leaf < 0 ? null : { leaf, face, name : shown.faces[leaf]?.[face] ?? "" };
        },
        forget() {
            if (shown != null) { scene.remove( shown.mesh ); shown.material.dispose(); }
            pending?.program.material.dispose();
            volumeProgram?.material.dispose();
            shown = null; pending = null; settling = null; shownDrawn = false; latest = ""; volumeProgram = null;
        },
        colors( c, b ) {
            color.set( c ).convertLinearToSRGB();
            background.set( b ).convertLinearToSRGB();
        },
        highlight( leaf, face ) { shared.uHiLeaf.value = leaf; shared.uHiFace.value = face; },
        uniformVectors() {
            // (a lost context answers null)
            const gl = renderer.getContext(), n = gl.getParameter( gl.MAX_FRAGMENT_UNIFORM_VECTORS ) as number | null;
            return typeof n == "number" && !gl.isContextLost() ? n : null;
        },
        dispose() {
            if (shown != null) { scene.remove( shown.mesh ); shown.material.dispose(); }
            pending?.program.material.dispose();
            volumeProgram?.material.dispose();
            pending = null; shown = null; volumeProgram = null;
            geometry.dispose();
            target?.dispose();
            for (const t of volumeTargets.values()) t.dispose();
            volumeTargets.clear();
            pickTarget.dispose();
            renderer.dispose();
            // the context is let go at once, not when the canvas is collected (a browser keeps a few at most)
            renderer.forceContextLoss();
        },
    };
}
