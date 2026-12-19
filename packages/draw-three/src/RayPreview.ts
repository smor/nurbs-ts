// The exact view's experiment: the part drawn by casting one ray per pixel against its operands' formulas, with no mesh
// at all. One triangle covers the canvas; for each pixel the fragment shader makes the camera's ray and calls the plan's
// `previewTrace` (nurbs-ts `PreviewPlans.plan` with `trace`), which finds every point where the ray crosses an operand's
// surface by formula and keeps the nearest that the part's Boolean keeps. A slider changes numbers only: no display mesh
// is made or uploaded, and the surfaces drawn are the exact ones (a bore is a circle, not a polygon).
// (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image Processing 18(2), 1982.)
import * as THREE from "three";
import type { Preview, PreviewCamera, PreviewData, PreviewOptions, PreviewOutput } from "./Preview.js";

const OUTPUTS : Array<PreviewOutput> = ["shaded", "depth", "normal", "leaf"];
// as in Preview.ts: the share of the colour a face seen edge on keeps, with the light at the eye
const AMBIENT = 0.35;
const DEFAULT_NEAR = 1, DEFAULT_FAR = 5000;

// the leaves' colours as a row of texels, read exactly (no filtering, no mipmaps, no colour conversion: the bytes are sRGB)
const leafTexture = ( bytes : Uint8Array, n : number ) : THREE.DataTexture => {
    const t = new THREE.DataTexture( bytes, n, 1, THREE.RGBAFormat, THREE.UnsignedByteType );
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
};

const VERTEX = `
in vec3 position;
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

const fragment = ( glsl : string, trace : string ) => `
precision highp float;
precision highp int;
out vec4 outColor;
uniform int uOutput;
uniform vec3 uColor;
uniform vec3 uBackground;
uniform float uDim;
uniform vec3 uEye;
uniform vec3 uForward;
uniform vec2 uRange;
uniform vec2 uViewport;
uniform mat4 uUnproject;
uniform int uPick;
uniform vec2 uPickNdc;
uniform int uHiLeaf;
uniform int uHiFace;
uniform vec3 uVolMin;
uniform vec3 uVolMax;
uniform float uVolN;
// each leaf's colour (sRGB, alpha 1), or alpha 0 for the part's colour: a texture, so that it takes none of the uniforms
// a tree's numbers need
uniform sampler2D uLeafColors;
uniform int uLeafCount;
${glsl}
${trace}
// the camera's ray through a point of the canvas, in device pixels
void rayAt( vec2 px, out vec3 o, out vec3 d ) {
    vec2 ndc = px / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    o = a.xyz / a.w;
    d = normalize( b.xyz / b.w - o );
}
// the colour of a leaf: its material's when it has one, the part's otherwise
vec3 leafColor( int leaf ) {
    if (leaf < 0 || leaf >= uLeafCount) return uColor;
    vec4 t = texelFetch( uLeafColors, ivec2( leaf, 0 ), 0 );
    return t.a > 0.5 ? t.rgb : uColor;
}
// the colour of the last trace's hit, premultiplied: a light at the eye, the face under the pointer lit up; nothing (alpha
// 0) when it missed, so that what the view draws behind (its ground grid) shows round the part
vec4 shadeHit( vec3 d ) {
    if (gT >= 1e29) return vec4( 0.0 );
    vec3 n = normalize( gN );
    if (dot( n, d ) > 0.0) n = -n;
    float lit = ${AMBIENT.toFixed( 2 )} + ${(1 - AMBIENT).toFixed( 2 )} * max( -dot( n, d ), 0.0 );
    vec3 c = leafColor( gLeaf );
    if (gLeaf == uHiLeaf && gFace == uHiFace) c = mix( c, vec3( 0.31, 0.55, 1.0 ), 0.45 );
    return vec4( mix( uBackground, c * lit, uDim ), 1.0 );
}
void main() {
    if (uOutput == 4) {
        // the volume's rays: one per cell of an N x N grid over the box, upward from under it; the length inside, in mm
        // (each ray at a fixed place of its cell drawn from the cell's index, not at its centre: a grid of centres lines
        // up with a part's straight edges and errs the same way all along them; jittered, the errors cancel)
        // (an integer hash, exact on every GPU: a sine's precision is the driver's, so a sine-based jitter would put the
        // rays elsewhere on another machine; PCG's output function, M. E. O'Neill, "PCG: A family of simple fast
        // space-efficient statistically good algorithms for random number generation", HMC-CS-2014-0905, 2014)
        vec2 cell = floor( gl_FragCoord.xy );
        uvec2 c = uvec2( cell );
        uint hx = c.x * 747796405u + c.y * 2891336453u + 1u;
        hx = ((hx >> ((hx >> 28u) + 4u)) ^ hx) * 277803737u; hx = (hx >> 22u) ^ hx;
        uint hy = hx * 747796405u + 2891336453u;
        hy = ((hy >> ((hy >> 28u) + 4u)) ^ hy) * 277803737u; hy = (hy >> 22u) ^ hy;
        vec2 jitter = vec2( float( hx >> 8u ), float( hy >> 8u ) ) / 16777216.0;
        vec2 xy = mix( uVolMin.xy, uVolMax.xy, (cell + jitter) / uVolN );
        outColor = vec4( previewLength( vec3( xy, uVolMin.z - 1.0 ), vec3( 0.0, 0.0, 1.0 ) ), 0.0, 0.0, 1.0 );
        return;
    }
    if (uOutput == 0 && uPick == 0) {
        // one ray per pixel; where the leaf, the face or the depth changes across the pixel's 2 x 2 neighbourhood (an
        // edge or a silhouette), four more rays on a rotated grid, averaged: antialiasing where it is needed only
        vec3 o, d;
        rayAt( gl_FragCoord.xy, o, d );
        previewTrace( o, d );
        bool miss = gT >= 1e29;
        float key = miss ? -1.0 : float( gLeaf * 256 + gFace ), depth = miss ? 1e6 : gT;
        vec4 col = shadeHit( d );
        float edge = fwidth( key ) + step( 0.02, fwidth( depth ) / max( depth, 1e-3 ) );
        if (edge > 0.0) {
            vec4 sum = col;
            // written out, not as a loop of 4: on Apple's GPU through ANGLE and Metal, the loop gave pure yellow pixels
            // (blue lost) along the outlines of parts with a pipe, never on SwiftShader, and any line of instrumentation
            // made them go (a compiler's fault, seen 2026-12-18 on an M5). Keep it unrolled, or check the vase again
            rayAt( gl_FragCoord.xy + vec2( 0.125, 0.375 ), o, d ); previewTrace( o, d ); sum += shadeHit( d );
            rayAt( gl_FragCoord.xy + vec2( -0.375, 0.125 ), o, d ); previewTrace( o, d ); sum += shadeHit( d );
            rayAt( gl_FragCoord.xy + vec2( -0.125, -0.375 ), o, d ); previewTrace( o, d ); sum += shadeHit( d );
            rayAt( gl_FragCoord.xy + vec2( 0.375, -0.125 ), o, d ); previewTrace( o, d ); sum += shadeHit( d );
            col = sum / 5.0;
        }
        outColor = col;
        return;
    }
    vec2 ndc = uPick == 1 ? uPickNdc : gl_FragCoord.xy / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    vec3 o = a.xyz / a.w, d = normalize( b.xyz / b.w - o );
    previewTrace( o, d );
    if (gT >= 1e29) {
        outColor = vec4( 0.0 );
        return;
    }
    vec3 p = o + gT * d, n = normalize( gN );
    // the normal faces the eye: a formula's normal has no set side, and the part's surface is seen from outside
    if (dot( n, d ) > 0.0) n = -n;
    if (uOutput == 1) {
        float z = clamp( (dot( p - uEye, uForward ) - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0 ) * 16777215.0;
        float r = floor( z / 65536.0 ), g = floor( (z - r * 65536.0) / 256.0 ), bl = floor( z - r * 65536.0 - g * 256.0 );
        outColor = vec4( r / 255.0, g / 255.0, bl / 255.0, 1.0 );
    } else if (uOutput == 2) {
        outColor = vec4( 0.5 + 0.5 * n, 1.0 );
    } else if (uOutput == 3) {
        outColor = vec4( float( gLeaf + 1 ) / 255.0, float( gFace + 1 ) / 255.0, 0.0, 1.0 );
    } else {
        float lit = ${AMBIENT.toFixed( 2 )} + ${(1 - AMBIENT).toFixed( 2 )} * max( -dot( n, d ), 0.0 );
        vec3 c = leafColor( gLeaf );
        // the face under the pointer, lit up
        if (gLeaf == uHiLeaf && gFace == uHiFace) c = mix( c, vec3( 0.31, 0.55, 1.0 ), 0.45 );
        outColor = vec4( mix( uBackground, c * lit, uDim ), 1.0 );
    }
}
`;

/**
 * Creates the ray-cast preview on a canvas (WebGL 2): the same interface as `createPreview`, for plans made with `trace`
 * (a plan without it is refused). No mesh is drawn or uploaded.
 *
 * @param canvas the canvas to draw on
 * @param options the colours, the field of view and how dim the part is drawn
 */
export function createRayPreview( canvas : HTMLCanvasElement, options : PreviewOptions ) : Preview {
    // (alpha: where no ray meets the part, the canvas is clear and the view behind it shows, its ground grid with it)
    const renderer = new THREE.WebGLRenderer( { canvas : canvas, antialias : false, alpha : true, premultipliedAlpha : true } );
    renderer.setPixelRatio( Math.min( devicePixelRatio, options.maxPixelRatio ) );
    const background = new THREE.Color( options.background ).convertLinearToSRGB(), color = new THREE.Color( options.color ).convertLinearToSRGB();
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera( options.fov, canvas.clientWidth / Math.max( 1, canvas.clientHeight ), DEFAULT_NEAR, DEFAULT_FAR );
    cam.up.set( 0, 0, 1 );
    const uniforms = {
        uPreviewRows : { value : new Float32Array( 4 ) as Float32Array }, uPreviewValues : { value : new Float32Array( 4 ) as Float32Array }, uOutput : { value : 0 },
        uColor : { value : color }, uBackground : { value : background }, uDim : { value : options.dim }, uEye : { value : new THREE.Vector3() },
        uForward : { value : new THREE.Vector3() }, uRange : { value : new THREE.Vector2( cam.near, cam.far ) }, uViewport : { value : new THREE.Vector2( 1, 1 ) },
        uUnproject : { value : new THREE.Matrix4() }, uPick : { value : 0 }, uPickNdc : { value : new THREE.Vector2() },
        uHiLeaf : { value : -1 }, uHiFace : { value : -1 },
        uVolMin : { value : new THREE.Vector3() }, uVolMax : { value : new THREE.Vector3() }, uVolN : { value : 1 },
        uLeafColors : { value : leafTexture( new Uint8Array( 4 ), 1 ) }, uLeafCount : { value : 0 },
    };
    let leafColors = "";
    // the volume's grid: N x N rays, lengths read back as floats (WebGL 2 with EXT_color_buffer_float)
    let volumeTarget : THREE.WebGLRenderTarget | null = null;
    const pickTarget = new THREE.WebGLRenderTarget( 1, 1, { depthBuffer : false } );
    // one triangle over the whole canvas
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute( "position", new THREE.BufferAttribute( new Float32Array( [-1, -1, 0, 3, -1, 0, -1, 3, 0] ), 3 ) );
    let mesh : THREE.Mesh | null = null, material : THREE.RawShaderMaterial | null = null, key : string | null = null;
    // each shader has its own plan numbers (the others' uniforms are shared): the one drawn keeps its plan while the next
    // compiles (`PreviewOptions.compileInBackground`), and they never read each other's layout
    type Own = { uPreviewRows : { value : Float32Array }, uPreviewValues : { value : Float32Array } };
    let own : Own | null = null;
    let pending : { key : string, mesh : THREE.Mesh, material : THREE.RawShaderMaterial, own : Own, done : Promise<void> } | null = null;
    const swap = ( m : THREE.Mesh, mat : THREE.RawShaderMaterial, o : Own, k : string ) => {
        if (mesh != null) { scene.remove( mesh ); material?.dispose(); }
        mesh = m; material = mat; own = o; key = k;
        scene.add( m );
    };
    let target : THREE.WebGLRenderTarget | null = null;

    const draw = ( output : PreviewOutput, to : THREE.WebGLRenderTarget | null ) => {
        uniforms.uOutput.value = OUTPUTS.indexOf( output );
        uniforms.uRange.value.set( cam.near, cam.far );
        uniforms.uEye.value.copy( cam.position );
        cam.getWorldDirection( uniforms.uForward.value );
        uniforms.uUnproject.value.multiplyMatrices( cam.matrixWorld, cam.projectionMatrixInverse );
        const size = renderer.getDrawingBufferSize( new THREE.Vector2() );
        uniforms.uViewport.value.set( to?.width ?? size.x, to?.height ?? size.y );
        renderer.setRenderTarget( to );
        renderer.setClearColor( 0x000000, 0 );
        renderer.clear();
        if (mesh != null) renderer.render( scene, cam );
        renderer.setRenderTarget( null );
    };

    return {
        update( data : PreviewData ) {
            if (data.trace == null) throw new Error( "createRayPreview: the plan has no trace (make it with PreviewPlans.plan( tree, { trace : true } ))" );
            // the tree drawn: its numbers only (and a shader compiling for another tree is not wanted any more)
            if (data.key == key && own != null) {
                if (pending != null) { pending.material.dispose(); pending = null; }
                own.uPreviewRows.value = data.rows; own.uPreviewValues.value = data.values;
                return "uniforms";
            }
            // the tree whose shader is compiling: its numbers, for when it is ready
            if (pending != null && data.key == pending.key) {
                pending.own.uPreviewRows.value = data.rows; pending.own.uPreviewValues.value = data.values;
                return "program";
            }
            const o : Own = { uPreviewRows : { value : data.rows }, uPreviewValues : { value : data.values } };
            const mat = new THREE.RawShaderMaterial( { glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : fragment( data.glsl, data.trace ), uniforms : { ...uniforms, ...o }, depthTest : false, depthWrite : false } );
            const m = new THREE.Mesh( geometry, mat );
            m.frustumCulled = false;
            if (options.compileInBackground !== true) { swap( m, mat, o, data.key ); return "program"; }
            // compiled in the background (KHR_parallel_shader_compile, through three's compileAsync, which polls the
            // driver without waiting on it): the shader drawn stays until this one is ready
            if (pending != null) pending.material.dispose();
            const k = data.key, alone = new THREE.Scene();
            alone.add( m );
            const p : NonNullable<typeof pending> = { key : k, mesh : m, material : mat, own : o, done : Promise.resolve() };
            p.done = renderer.compileAsync( alone, cam ).then( () => {
                alone.remove( m );
                if (pending !== p) return;
                pending = null;
                swap( m, mat, o, k );
            } );
            pending = p;
            return "program";
        },
        camera( c : PreviewCamera ) {
            const up = c.up ?? [0, 0, 1];
            cam.up.set( up[0], up[1], up[2] );
            cam.position.set( c.position[0], c.position[1], c.position[2] );
            cam.near = c.near; cam.far = c.far;
            cam.lookAt( c.target[0], c.target[1], c.target[2] );
            cam.updateProjectionMatrix();
            cam.updateMatrixWorld();
        },
        size( width : number, height : number, pixelRatio? : number ) {
            // a lower ratio draws fewer pixels, which the canvas stretches to its size (a moving part, drawn sooner)
            if (pixelRatio != null) renderer.setPixelRatio( Math.min( pixelRatio, options.maxPixelRatio ) );
            renderer.setSize( width, height, false );
            cam.aspect = width / Math.max( 1, height );
            cam.updateProjectionMatrix();
        },
        render() { draw( "shaded", null ); },
        dim( value : number ) { uniforms.uDim.value = value; },
        colors( list : ReadonlyArray<string | null> ) {
            const k = list.join( "," );
            if (k == leafColors) return;
            leafColors = k;
            const n = Math.max( 1, list.length ), bytes = new Uint8Array( 4 * n );
            list.forEach( ( c, i ) => {
                if (c == null || !/^#[0-9a-fA-F]{6}$/.test( c )) return;
                const v = parseInt( c.slice( 1 ), 16 );
                bytes.set( [v >> 16, (v >> 8) & 255, v & 255, 255], 4 * i );
            } );
            uniforms.uLeafColors.value.dispose();
            uniforms.uLeafColors.value = leafTexture( bytes, n );
            uniforms.uLeafCount.value = list.length;
        },
        pick( x : number, y : number ) {
            if (mesh == null) return null;
            const w = canvas.clientWidth, h = canvas.clientHeight;
            if (!(w > 0 && h > 0)) return null;
            uniforms.uPick.value = 1;
            uniforms.uPickNdc.value.set( x / w * 2 - 1, 1 - y / h * 2 );
            draw( "leaf", pickTarget );
            uniforms.uPick.value = 0;
            const px = new Uint8Array( 4 );
            renderer.readRenderTargetPixels( pickTarget, 0, 0, 1, 1, px );
            const leaf = (px[0] ?? 0) - 1, face = (px[1] ?? 0) - 1;
            return leaf < 0 ? null : { leaf, face };
        },
        ready() { return pending?.done ?? null; },
        finished() {
            // a fence after the commands sent so far, polled without waiting on it (a driver may build a new shader's
            // pipeline at its first draw, seconds for one it never compiled: the picture is only ready then)
            const gl = renderer.getContext() as WebGL2RenderingContext, sync = gl.fenceSync( gl.SYNC_GPU_COMMANDS_COMPLETE, 0 );
            gl.flush();
            return new Promise<void>( resolve => {
                const poll = () => {
                    if (sync == null) { resolve(); return; }
                    const r = gl.clientWaitSync( sync, 0, 0 );
                    if (r == gl.TIMEOUT_EXPIRED) { setTimeout( poll, 8 ); return; }
                    gl.deleteSync( sync );
                    resolve();
                };
                poll();
            } );
        },
        async volume( min : [number, number, number], max : [number, number, number], n : number ) {
            // the volume of the plan given last: once its shader, if it is compiling, is ready
            // the volume of the plan given last: once its shader, if it is compiling, is ready; none (null) when another
            // tree's shader replaced it meanwhile (its box is not that tree's)
            const want = pending?.key ?? key;
            for (let p = pending; p != null; p = pending) await p.done;
            if (key != want) return null;
            if (mesh == null || renderer.extensions.get( "EXT_color_buffer_float" ) == null) return null;
            if (volumeTarget == null || volumeTarget.width != n) {
                volumeTarget?.dispose();
                volumeTarget = new THREE.WebGLRenderTarget( n, n, { depthBuffer : false, type : THREE.FloatType, format : THREE.RGBAFormat } );
            }
            uniforms.uVolMin.value.set( min[0], min[1], min[2] );
            uniforms.uVolMax.value.set( max[0], max[1], max[2] );
            uniforms.uVolN.value = n;
            uniforms.uOutput.value = 4;
            renderer.setRenderTarget( volumeTarget );
            renderer.setClearColor( 0x000000, 0 );
            renderer.clear();
            renderer.render( scene, cam );
            renderer.setRenderTarget( null );
            // read back without waiting for the GPU (a pixel buffer and a fence): a picture is never held up by its volume
            const px = new Float32Array( 4 * n * n );
            await renderer.readRenderTargetPixelsAsync( volumeTarget, 0, 0, n, n, px );
            let sum = 0;
            for (let i = 0; i < px.length; i += 4) sum += px[i] ?? 0;
            return sum * ((max[0] - min[0]) / n) * ((max[1] - min[1]) / n);
        },
        highlight( leaf : number, face : number ) { uniforms.uHiLeaf.value = leaf; uniforms.uHiFace.value = face; },
        image( output : PreviewOutput ) {
            const size = renderer.getDrawingBufferSize( new THREE.Vector2() ), w = size.x, h = size.y;
            if (target == null || target.width != w || target.height != h) {
                target?.dispose();
                target = new THREE.WebGLRenderTarget( w, h, { depthBuffer : false } );
            }
            draw( output, target );
            const raw = new Uint8Array( 4 * w * h ), data = new Uint8Array( 4 * w * h );
            renderer.readRenderTargetPixels( target, 0, 0, w, h, raw );
            for (let y = 0; y < h; y++) data.set( raw.subarray( 4 * w * (h - 1 - y), 4 * w * (h - y) ), 4 * w * y );
            // a shaded picture is the part over the background, opaque (the canvas leaves the background to the view behind)
            if (output == "shaded") {
                const bg = [background.r * 255, background.g * 255, background.b * 255];
                for (let i = 0; i < data.length; i += 4) {
                    const t = 1 - (data[i + 3] ?? 255) / 255;
                    for (let k = 0; k < 3; k++) data[i + k] = Math.round( (data[i + k] ?? 0) + (bg[k] ?? 0) * t );
                    data[i + 3] = 255;
                }
            }
            return { width : w, height : h, data };
        },
        uniformVectors() {
            const gl = renderer.getContext();
            return gl.getParameter( gl.MAX_FRAGMENT_UNIFORM_VECTORS ) as number;
        },
        dispose() {
            if (mesh != null) scene.remove( mesh );
            material?.dispose();
            pending?.material.dispose();
            pending = null;
            geometry.dispose();
            target?.dispose();
            pickTarget.dispose();
            volumeTarget?.dispose();
            renderer.dispose();
        },
    };
}
