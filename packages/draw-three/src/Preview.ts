// The GPU preview (#497): a part drawn before it is computed. Each operand of the part's Boolean is drawn once from its
// own display mesh, both sides, and the fragment shader decides each fragment: with the other operands' membership at
// the fragment's point (by formula) it evaluates the part's Boolean expression with the operand's own bit on and off,
// drops the fragment when the two agree (the point is not on the part's boundary) and turns its normal over when the
// part lies on the operand's outside (a subtracted tool). No Boolean is computed and no ray is cast: the depth buffer
// keeps the nearest fragment that survives.
// The membership functions and the expression arrive as GLSL in the plan (nurbs-ts `PreviewPlans`, generated from the
// same numbers as the kernel's own formulas), so this file knows no kind of solid.
// References: J. Hable, J. Rossignac, "Blister: GPU-based rendering of Boolean combinations of free-form triangulated
// shapes", ACM Transactions on Graphics 24(3), 2005; J. Rossignac, I. Fudos, A. Vasilakis, "Direct rendering of Boolean
// combinations of self-trimmed surfaces", Computer-Aided Design 45(2), 2013. Limits: docs/scene.md, "The GPU preview".
import * as THREE from "three";
import type { DrawImage, DrawVec } from "./Types.js";

/**
 * A display mesh: three coordinates per vertex, three per normal, three vertex indices per triangle. A drawing keeps its
 * upload by the leaf's `meshKey`: another mesh needs another key (nurbs-ts `PreviewPlans` keys a given mesh by its content).
 */
export interface PreviewMesh { positions : Float32Array; normals : Float32Array; indices : Uint32Array }

/**
 * One operand of a preview: its display mesh (uploaded again only when `meshKey` changes) and its placement: a vertex u
 * goes to `matrix · (u.x · k · scale.x, u.y · k · scale.y, u.z · scale.z, 1)`, `k = taper[0] + (taper[1] - taper[0]) · u.z`,
 * with `matrix` a 4x4 in column-major order.
 */
export interface PreviewLeaf { name : string; meshKey : string; mesh : PreviewMesh; matrix : Float32Array; scale : DrawVec; taper : [number, number] }

/**
 * A preview as nurbs-ts `PreviewPlans.plan` gives it: `key` names the program (while it stays the same, an update is new
 * numbers alone), `glsl` declares the uniforms `uPreviewRows` and `uPreviewValues` (arrays of vec4 that `rows` and
 * `values` fill) and `int previewKept( int own, vec3 p )`: 0 to drop the fragment of leaf `own` at p, 1 to keep it, -1 to
 * keep it with its normal turned over.
 */
export interface PreviewData { key : string; glsl : string; rows : Float32Array; values : Float32Array; leaves : Array<PreviewLeaf>;
    /** The ray caster's GLSL (`createRayPreview`): `previewTrace`, after `glsl`. */
    trace? : string;
    /**
     * Set when `glsl` reads `rows` then `values` from the float texture `uPreviewData`, `PREVIEW_DATA_WIDTH` texels a
     * row (nurbs-ts `PreviewPlans`, a plan past the uniforms the device has: a shelf of many parts).
     */
    texture? : true }

/** The width of the texture a plan's numbers are read from (`PreviewData.texture`), in texels (nurbs-ts's own). */
export const PREVIEW_DATA_WIDTH = 1024;

/** How a preview is made. */
export interface PreviewOptions {
    /** The largest pixel ratio drawn. */
    maxPixelRatio : number;
    /** The camera's vertical field of view, in degrees. */
    fov : number;
    /** The part's colour and the colour behind it, as CSS colours. */
    color : string;
    background : string;
    /**
     * How much of the part's colour a preview keeps, from 0 (the background) to 1 (the part as it will be): a preview is
     * drawn dimmed, so that it is not taken for the exact part. The word "Preview" beside it is the app's to write.
     */
    dim : number;
    /** Whether the ground grid is drawn round the part, as the exact view draws it (the ray caster's only, false when left out). */
    grid? : boolean;
    /**
     * Whether a new shader (another tree) is compiled in the background (the ray caster's only, false when left out):
     * `update` then returns at once, the pictures keep the shader drawn before until the new one is ready, and `ready`
     * says when it is. Without it, the first picture of a new tree waits for its shader, the page frozen meanwhile
     * (seconds for a shape never compiled on the machine before; the driver keeps the shaders it compiled).
     */
    compileInBackground? : boolean;
}

/** Where the camera is, the point it looks at, which way is up (z when left out), and its near and far planes, in mm. */
export interface PreviewCamera { position : DrawVec; target : DrawVec; up? : DrawVec; near : number; far : number }

/**
 * What a picture shows: the dimmed part (`shaded`), or data for a program to compare: the depth from the near plane to
 * the far one over 24 bits of red, green and blue (`depth`), the outward normal as 0.5 + n / 2 (`normal`), or the
 * operand's index plus one in red (`leaf`). Where nothing is drawn, a data picture is black with alpha 0.
 */
export type PreviewOutput = "shaded" | "depth" | "normal" | "leaf";

/** A preview drawn on a canvas: what `createPreview` returns. Every argument and result is plain data. */
/**
 * How one operand looks (nurbs-ts `ModelPreviewLook`): its material (glTF's metallic-roughness, colours "#rrggbb" sRGB;
 * null for the part's own) and the paint over it, bottom layer first, as the exact view's `Looks` draws them.
 */
export interface PreviewLook {
    material : { color : string, roughness : number, metalness : number, clearcoat : number, grain : number } | null;
    paint : ReadonlyArray<{ kind : "band" | "motif", color : string, from : number, to : number, count : number, motif : string, svg? : string }>;
    /** The box the paint's heights and turns are taken in (its axis's centre, its bottom and top), when not the part's (a piece of a shelf). */
    box? : { center : [number, number], from : number, to : number };
}

export interface Preview {
    /**
     * Takes a plan. Says what it cost: `uniforms` when only numbers changed (a slider moved), `meshes` when a display
     * mesh was uploaded too (a prism's outline changed), `program` when the shader was built again (another tree).
     */
    update( data : PreviewData ) : "uniforms" | "meshes" | "program";
    /**
     * While a new shader compiles in the background (`PreviewOptions.compileInBackground`), a promise that resolves
     * once the pictures draw the last plan given; null when they already do (the ray caster's only).
     */
    ready?() : Promise<void> | null;
    /** A promise that resolves once the GPU has done every picture asked so far (the ray caster's only). */
    finished?() : Promise<void>;
    camera( c : PreviewCamera ) : void;
    /** Sets the picture's size in CSS pixels (the canvas's own size when left to itself), and the device pixels per CSS pixel when given (the device's, capped at `maxPixelRatio`, when not). */
    size( width : number, height : number, pixelRatio? : number ) : void;
    /** Draws the dimmed part on the canvas. */
    render() : void;
    /** Sets how much of the part's colour the next pictures keep (`PreviewOptions.dim`; 1 is the whole colour). */
    dim( value : number ) : void;
    /**
     * Sets each leaf's look, in the plan's order (null: the part's colour), and the part's box that paint is placed in: its
     * centre round which an angle turns, and the heights its foot and its top are at (the ray caster's only). Given before
     * `update`: a tree with a look is drawn by a program that has the looks' shading, one with none by one that has not.
     * `changed` is called when an SVG motif has been read, later: draw again then.
     */
    looks?( list : ReadonlyArray<PreviewLook | null>, box : { center : [number, number], from : number, to : number }, changed? : () => void ) : void;
    /** The leaf and its surface under the point (x, y) of the canvas, in CSS pixels from its top left (the ray caster's only). */
    pick?( x : number, y : number ) : { leaf : number, face : number } | null;
    /**
     * The part's volume in mm³, from an n x n grid of rays across the box [min, max] that holds it (each ray's length
     * inside, times its cell's area); null when the device cannot read floats back (the ray caster's only).
     */
    volume?( min : [number, number, number], max : [number, number, number], n : number ) : Promise<number | null>;
    /** Lights up one surface of one leaf in the next pictures (-1, -1 for none; the ray caster's only). */
    highlight?( leaf : number, face : number ) : void;
    /** A picture of the given kind, at the canvas's size in device pixels, rows from the top. */
    image( output : PreviewOutput ) : DrawImage;
    /** How many vec4 of uniforms a fragment shader may take on this device (a plan's `maxVectors`, less the drawing's own 24). */
    uniformVectors() : number;
    /** Frees the renderer. */
    dispose() : void;
}

const OUTPUTS : Array<PreviewOutput> = ["shaded", "depth", "normal", "leaf"];

// The share of the part's colour a face keeps when it is seen edge on, from 0 (black) to 1 (no shading): the light is
// at the eye, a face seen straight on has the whole colour, and the rest falls off with the cosine of the angle between
// the normal and the eye.
const AMBIENT = 0.35;
// The camera's near and far planes, in mm, until `camera` sets them: from 1 mm in front of the eye to 5 m, which holds
// any part of the editor's (its catalogue's largest length is 1 m) seen from a few times its size.
const DEFAULT_NEAR = 1, DEFAULT_FAR = 5000;

const VERTEX = `
precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform mat4 uMatrix;
uniform vec3 uScale;
uniform vec2 uTaper;
out vec3 vWorld;
out vec3 vNormal;
out float vDepth;
void main() {
    // the display mesh placed: a unit mesh takes its sizes here, so a size is a uniform
    float k = mix( uTaper.x, uTaper.y, position.z );
    vec4 world = uMatrix * vec4( position.xy * k * uScale.xy, position.z * uScale.z, 1.0 );
    // the normal by the inverse transpose of that map's derivative (times k, which keeps its direction and has no pole
    // at a cone's apex), then of the placement
    vec3 m = vec3( normal.xy / uScale.xy, (k * normal.z - (uTaper.y - uTaper.x) * dot( position.xy, normal.xy )) / uScale.z );
    vWorld = world.xyz;
    vNormal = transpose( inverse( mat3( uMatrix ) ) ) * m;
    vec4 eye = viewMatrix * world;
    vDepth = -eye.z;
    gl_Position = projectionMatrix * eye;
}
`;

const fragment = ( glsl : string ) => `
precision highp float;
precision highp int;
in vec3 vWorld;
in vec3 vNormal;
in float vDepth;
out vec4 outColor;
uniform int uOwn;
uniform int uOutput;
uniform vec3 uColor;
uniform vec3 uBackground;
uniform float uDim;
uniform vec3 uEye;
uniform vec2 uRange;
${glsl}
void main() {
    int kept = previewKept( uOwn, vWorld );
    if (kept == 0) discard;
    vec3 n = normalize( vNormal ) * float( kept );
    if (uOutput == 1) {
        float d = clamp( (vDepth - uRange.x) / (uRange.y - uRange.x), 0.0, 1.0 ) * 16777215.0;
        float r = floor( d / 65536.0 ), g = floor( (d - r * 65536.0) / 256.0 ), b = floor( d - r * 65536.0 - g * 256.0 );
        outColor = vec4( r / 255.0, g / 255.0, b / 255.0, 1.0 );
    } else if (uOutput == 2) {
        outColor = vec4( 0.5 + 0.5 * n, 1.0 );
    } else if (uOutput == 3) {
        outColor = vec4( float( uOwn + 1 ) / 255.0, 0.0, 0.0, 1.0 );
    } else {
        // a light at the eye; the part's colour, dimmed towards the background
        float lit = ${AMBIENT.toFixed( 2 )} + ${(1 - AMBIENT).toFixed( 2 )} * max( dot( n, normalize( uEye - vWorld ) ), 0.0 );
        outColor = vec4( mix( uBackground, uColor * lit, uDim ), 1.0 );
    }
}
`;

/**
 * Creates a GPU preview on a canvas (WebGL 2): the part's operands drawn from their display meshes and resolved per
 * pixel by the plan's shader, with no Boolean computed. `update` takes each new plan; while the tree keeps its shape, it
 * sets uniforms only.
 *
 * @param canvas the canvas to draw on
 * @param options the colours, the field of view and how dim a preview is
 */
export function createPreview( canvas : HTMLCanvasElement, options : PreviewOptions ) : Preview {
    // (no antialiasing: a data picture must hold one fragment's value per pixel; docs/scene.md names the limit)
    const renderer = new THREE.WebGLRenderer( { canvas : canvas, antialias : false, alpha : false } );
    renderer.setPixelRatio( Math.min( devicePixelRatio, options.maxPixelRatio ) );
    const background = new THREE.Color( options.background ).convertLinearToSRGB(), color = new THREE.Color( options.color ).convertLinearToSRGB();
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera( options.fov, canvas.clientWidth / Math.max( 1, canvas.clientHeight ), DEFAULT_NEAR, DEFAULT_FAR );
    cam.up.set( 0, 0, 1 );
    // what every leaf's material shares: the plan's numbers, the colours, the eye and the picture's kind
    const shared = {
        uPreviewRows : { value : new Float32Array( 4 ) as Float32Array }, uPreviewValues : { value : new Float32Array( 4 ) as Float32Array }, uOutput : { value : 0 },
        uColor : { value : color }, uBackground : { value : background }, uDim : { value : options.dim }, uEye : { value : cam.position },
        uRange : { value : new THREE.Vector2( cam.near, cam.far ) },
    };
    const geometries = new Map<string, THREE.BufferGeometry>();
    let key : string | null = null;
    let leaves : Array<{ mesh : THREE.Mesh, meshKey : string, material : THREE.RawShaderMaterial, matrix : THREE.Matrix4, scale : THREE.Vector3, taper : THREE.Vector2 }> = [];
    let target : THREE.WebGLRenderTarget | null = null;

    const geometryOf = ( l : PreviewLeaf ) : { geometry : THREE.BufferGeometry, made : boolean } => {
        const known = geometries.get( l.meshKey );
        if (known != null) return { geometry : known, made : false };
        const g = new THREE.BufferGeometry();
        g.setAttribute( "position", new THREE.BufferAttribute( l.mesh.positions, 3 ) );
        g.setAttribute( "normal", new THREE.BufferAttribute( l.mesh.normals, 3 ) );
        g.setIndex( new THREE.BufferAttribute( l.mesh.indices, 1 ) );
        geometries.set( l.meshKey, g );
        return { geometry : g, made : true };
    };
    // geometries no leaf draws any more are freed
    const prune = () => {
        const used = new Set( leaves.map( l => l.meshKey ) );
        for (const [k, g] of geometries) if (!used.has( k )) { g.dispose(); geometries.delete( k ); }
    };
    const clear = () => {
        for (const l of leaves) { scene.remove( l.mesh ); l.material.dispose(); }
        leaves = [];
    };
    const draw = ( output : PreviewOutput, to : THREE.WebGLRenderTarget | null ) => {
        shared.uOutput.value = OUTPUTS.indexOf( output );
        shared.uRange.value.set( cam.near, cam.far );
        renderer.setRenderTarget( to );
        // a data picture is black where nothing is drawn, with alpha 0
        if (output == "shaded") renderer.setClearColor( background, 1 ); else renderer.setClearColor( 0x000000, 0 );
        renderer.clear();
        renderer.render( scene, cam );
        renderer.setRenderTarget( null );
    };

    return {
        update( data ) {
            let cost : "uniforms" | "meshes" | "program" = "uniforms";
            shared.uPreviewRows.value = data.rows;
            shared.uPreviewValues.value = data.values;
            if (data.key != key || data.leaves.length != leaves.length) {
                clear();
                const source = fragment( data.glsl );
                leaves = data.leaves.map( ( l, i ) => {
                    const matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), taper = new THREE.Vector2();
                    const material = new THREE.RawShaderMaterial( {
                        glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : source, side : THREE.DoubleSide,
                        uniforms : { ...shared, uOwn : { value : i }, uMatrix : { value : matrix }, uScale : { value : scale }, uTaper : { value : taper } },
                    } );
                    const mesh = new THREE.Mesh( geometryOf( l ).geometry, material );
                    // the vertex shader places the mesh: three's own box of it says nothing of where it is drawn
                    mesh.frustumCulled = false;
                    mesh.matrixAutoUpdate = false;
                    scene.add( mesh );
                    return { mesh, meshKey : l.meshKey, material, matrix, scale, taper };
                } );
                key = data.key;
                cost = "program";
            }
            data.leaves.forEach( ( l, i ) => {
                const at = leaves[i];
                if (at == null) return;
                if (at.meshKey != l.meshKey) {
                    const g = geometryOf( l );
                    at.mesh.geometry = g.geometry;
                    at.meshKey = l.meshKey;
                    if (g.made && cost == "uniforms") cost = "meshes";
                }
                at.matrix.fromArray( l.matrix );
                at.scale.set( l.scale[0], l.scale[1], l.scale[2] );
                at.taper.set( l.taper[0], l.taper[1] );
            } );
            prune();
            return cost;
        },
        camera( c ) {
            const up = c.up ?? [0, 0, 1];
            cam.up.set( up[0], up[1], up[2] );
            cam.position.set( c.position[0], c.position[1], c.position[2] );
            cam.near = c.near; cam.far = c.far;
            cam.lookAt( c.target[0], c.target[1], c.target[2] );
            cam.updateProjectionMatrix();
            cam.updateMatrixWorld();
        },
        size( width, height ) {
            renderer.setSize( width, height, false );
            cam.aspect = width / Math.max( 1, height );
            cam.updateProjectionMatrix();
        },
        render() { draw( "shaded", null ); },
        dim( value : number ) { shared.uDim.value = value; },
        image( output ) {
            const size = renderer.getDrawingBufferSize( new THREE.Vector2() ), w = size.x, h = size.y;
            if (target == null || target.width != w || target.height != h) {
                target?.dispose();
                target = new THREE.WebGLRenderTarget( w, h, { depthBuffer : true } );
            }
            draw( output, target );
            const raw = new Uint8Array( 4 * w * h ), data = new Uint8Array( 4 * w * h );
            renderer.readRenderTargetPixels( target, 0, 0, w, h, raw );
            for (let y = 0; y < h; y++) data.set( raw.subarray( 4 * w * (h - 1 - y), 4 * w * (h - y) ), 4 * w * y );
            return { width : w, height : h, data };
        },
        uniformVectors() {
            const gl = renderer.getContext();
            return gl.getParameter( gl.MAX_FRAGMENT_UNIFORM_VECTORS ) as number;
        },
        dispose() {
            clear(); prune();
            target?.dispose();
            renderer.dispose();
        },
    };
}
