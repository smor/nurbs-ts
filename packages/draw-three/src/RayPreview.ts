// The exact view's experiment: the part drawn by casting one ray per pixel against its operands' formulas, with no mesh
// at all. One triangle covers the canvas; for each pixel the fragment shader makes the camera's ray and calls the plan's
// `previewTrace` (nurbs-ts `PreviewPlans.plan` with `trace`), which finds every point where the ray crosses an operand's
// surface by formula and keeps the nearest that the part's Boolean keeps. A slider changes numbers only: no display mesh
// is made or uploaded, and the surfaces drawn are the exact ones (a bore is a circle, not a polygon).
// (S. D. Roth, "Ray casting for modeling solids", Computer Graphics and Image Processing 18(2), 1982.)
import * as THREE from "three";
import { LOOK_FUNCTIONS, motifKind } from "./Looks.js";
import { svgAtlasTexture } from "./SvgMotifs.js";
import { PREVIEW_DATA_WIDTH } from "./Preview.js";
import type { Preview, PreviewCamera, PreviewData, PreviewLook, PreviewOptions, PreviewOutput } from "./Preview.js";

const OUTPUTS : Array<PreviewOutput> = ["shaded", "depth", "normal", "leaf"];
// as in Preview.ts: the share of the colour a face seen edge on keeps, with the light at the eye
const AMBIENT = 0.35;
const DEFAULT_NEAR = 1, DEFAULT_FAR = 5000;
// the ground grid, as the exact view's (View.ts: GridHelper( 200, 20, 0x888888 ) at 18 % opacity): its side and its cell in
// mm, its grey (sRGB) and how much of it shows
const GRID_SIZE = 200, GRID_CELL = 10, GRID_GREY = "0.533", GRID_OPACITY = "0.18";

// the paint layers a leaf may wear (as the exact view's `Looks.MAX_LAYERS`), and the motifs by number (`Looks.MOTIFS`)
const LOOK_LAYERS = 8;
// the texture of the leaves' looks: a column per leaf; row 0 its material's colour (sRGB, alpha 1 when it has a material),
// row 1 its roughness, metalness, clear coat and grain, row 2 its number of paint layers, row 3 the box its paint is
// taken in (its axis's centre x y, its bottom and top), then two rows per layer: its colour and motif, and its span
// (from, to, repeats)
const LOOK_ROWS = 4 + 2 * LOOK_LAYERS;
// read exactly: floats, no filtering, no mipmaps, no colour conversion
const lookTexture = ( data : Float32Array, n : number ) : THREE.DataTexture => {
    const t = new THREE.DataTexture( data, n, LOOK_ROWS, THREE.RGBAFormat, THREE.FloatType );
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
};
const rgbOf = ( c : string ) : [number, number, number] => {
    const v = /^#[0-9a-fA-F]{6}$/.test( c ) ? parseInt( c.slice( 1 ), 16 ) : 0;
    return [(v >> 16) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
};

// for a tree with no look: nothing of the looks' shading is compiled
const NO_LOOKS = `
bool lookHas( int leaf ) { return false; }
vec3 lookShade( int leaf, vec3 p, vec3 n, vec3 v ) { return uColor; }
`;

// Looks, drawn as the exact view draws them (packages/draw-three/src/Looks.ts: the same grain, bands and friezes in the
// part's coordinates), lit with a metallic-roughness model: GGX's distribution and Smith's shadowing for two lights (one
// at the eye, one above), and the surroundings as an analytic sky and ground, its reflection blurred with the roughness
// and weighted by Karis's fit of the split-sum's scale and bias; a clear coat is a second, smooth lobe over the rest.
// (B. Walter et al., "Microfacet models for refraction through rough surfaces", EGSR 2007; B. Karis, "Real shading in
// Unreal Engine 4" and "Physically based shading on mobile", 2013 and 2014.)
const GLSL_LOOKS = `
uniform sampler2D uLooks;
uniform int uLookCount;
vec4 lookRow( int leaf, int row ) { return texelFetch( uLooks, ivec2( leaf, row ), 0 ); }
bool lookHas( int leaf ) {
    if (leaf < 0 || leaf >= uLookCount) return false;
    return lookRow( leaf, 0 ).a > 0.5 || lookRow( leaf, 2 ).x > 0.5;
}
${LOOK_FUNCTIONS}
// the surroundings seen along r (linear): a bright sky, a soft horizon and a darker floor, blurred towards their mean
vec3 lookSky( vec3 r, float rough ) {
    float z = r.z;
    vec3 sharp = z > 0.0 ? mix( vec3( 0.62, 0.66, 0.72 ), vec3( 1.0, 0.99, 0.97 ), sqrt( z ) ) : mix( vec3( 0.55, 0.53, 0.5 ), vec3( 0.16, 0.15, 0.14 ), sqrt( -z ) );
    return mix( sharp, vec3( 0.55, 0.56, 0.58 ), rough * rough );
}
vec2 lookEnvBrdf( float nv, float rough ) {
    vec4 r = rough * vec4( -1.0, -0.0275, -0.572, 0.022 ) + vec4( 1.0, 0.0425, 1.04, -0.04 );
    float a = min( r.x * r.x, exp2( -9.28 * nv ) ) * r.x + r.y;
    return vec2( -1.04, 1.04 ) * a + r.zw;
}
// one light's specular, GGX with Smith's shadowing (Schlick's form), times n.l
vec3 lookSpecular( vec3 n, vec3 v, vec3 l, float rough, vec3 f0 ) {
    vec3 h = normalize( l + v );
    float nl = max( dot( n, l ), 0.0 ), nv = max( dot( n, v ), 1e-3 ), nh = max( dot( n, h ), 0.0 ), vh = max( dot( v, h ), 0.0 );
    float a = rough * rough, a2 = a * a, dd = nh * nh * ( a2 - 1.0 ) + 1.0, D = a2 / ( 3.14159265 * dd * dd );
    float k = a * 0.5, G = nl / ( nl * ( 1.0 - k ) + k ) * nv / ( nv * ( 1.0 - k ) + k );
    vec3 F = f0 + ( 1.0 - f0 ) * pow( 1.0 - vh, 5.0 );
    return D * G * F / ( 4.0 * nv ) ;
}
// the lit colour (sRGB) of a leaf with a look, at p, its normal n facing the eye, v towards the eye
vec3 lookShade( int leaf, vec3 p, vec3 n, vec3 v ) {
    vec4 m = lookRow( leaf, 0 ), q = lookRow( leaf, 1 );
    bool own = m.a > 0.5;
    vec3 base = own ? m.rgb : uColor;
    float rough = own ? q.x : 0.45, metal = own ? q.y : 0.15, coat = own ? q.z : 0.0, grain = own ? q.w : 0.0;
    vec4 box = lookRow( leaf, 3 );
    float h = ( p.z - box.z ) / max( box.w - box.z, 1e-6 );
    float a = atan( p.y - box.y, p.x - box.x ) / 6.2831853 + 0.5;
    if (grain > 0.0) {
        float g = lookNoise( p * 1.7 ) * 0.6 + lookNoise( p * 6.0 ) * 0.4;
        base *= 1.0 - grain * 0.35 * ( g - 0.5 ) - grain * 0.25 * step( 0.92, lookHash( floor( p * 3.0 ) ) );
        rough = rough + grain * 0.2 * ( lookNoise( p * 2.3 ) - 0.5 );
    }
    int layers = int( lookRow( leaf, 2 ).x + 0.5 );
    for (int i = 0; i < ${String( LOOK_LAYERS )}; i++) {
        if (i >= layers) break;
        vec4 c = lookRow( leaf, 4 + 2 * i ), s = lookRow( leaf, 5 + 2 * i );
        float f = s.x <= 0.001 ? -1.0 : s.x, t = s.y >= 0.999 ? 2.0 : s.y;
        if (h < f || h > t) continue;
        float cover = lookCover( int( c.a + 0.5 ), fract( a * s.z ), clamp( ( h - s.x ) / max( s.y - s.x, 1e-6 ), 0.0, 1.0 ) );
        base = mix( base, c.rgb, cover );
    }
    rough = clamp( rough, 0.04, 1.0 );
    vec3 lin = pow( base, vec3( 2.2 ) ), f0 = mix( vec3( 0.04 ), lin, metal ), diffuse = lin * ( 1.0 - metal );
    float nv = max( dot( n, v ), 1e-3 );
    vec3 key = normalize( vec3( 0.35, -0.45, 1.0 ) );
    vec3 c = diffuse * ( 0.55 * max( dot( n, v ), 0.0 ) + 0.75 * max( dot( n, key ), 0.0 ) ) / 1.0
        + lookSpecular( n, v, v, rough, f0 ) * 0.55 + lookSpecular( n, v, key, rough, f0 ) * 0.75;
    vec2 ab = lookEnvBrdf( nv, rough );
    vec3 r = reflect( -v, n );
    c += diffuse * lookSky( n, 1.0 ) * 0.35 + lookSky( r, rough ) * ( f0 * ab.x + ab.y ) * 1.25;
    if (coat > 0.0) {
        float fc = 0.04 + 0.96 * pow( 1.0 - nv, 5.0 );
        c = c * ( 1.0 - coat * fc ) + coat * ( lookSky( r, 0.08 ) * fc + lookSpecular( n, v, key, 0.08, vec3( 0.04 ) ) * 0.75 );
    }
    return pow( c / ( 1.0 + c * 0.15 ), vec3( 1.0 / 2.2 ) );
}
`;

const VERTEX = `
in vec3 position;
void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }
`;

const fragment = ( glsl : string, trace : string, looked : boolean ) => `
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
uniform int uGrid;
${looked ? GLSL_LOOKS : NO_LOOKS}
${glsl}
${trace}
// the camera's ray through a point of the canvas, in device pixels
void rayAt( vec2 px, out vec3 o, out vec3 d ) {
    vec2 ndc = px / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    o = a.xyz / a.w;
    d = normalize( b.xyz / b.w - o );
}
// the colour of the last trace's hit: its look when it has one, else the part's colour lit from the eye; the face under
// the pointer lit up; the background when it missed
vec4 shadeHit( vec3 o, vec3 d ) {
    if (gT >= 1e29) return vec4( uBackground, 1.0 );
    vec3 n = normalize( gN );
    if (dot( n, d ) > 0.0) n = -n;
    vec3 c;
    if (lookHas( gLeaf )) {
        c = lookShade( gLeaf, o + gT * d, n, -d );
        if (gLeaf == uHiLeaf && gFace == uHiFace) c = mix( c, vec3( 0.31, 0.55, 1.0 ), 0.45 );
    } else {
        float lit = ${AMBIENT.toFixed( 2 )} + ${(1 - AMBIENT).toFixed( 2 )} * max( -dot( n, d ), 0.0 );
        c = uColor;
        if (gLeaf == uHiLeaf && gFace == uHiFace) c = mix( c, vec3( 0.31, 0.55, 1.0 ), 0.45 );
        c *= lit;
    }
    return vec4( mix( uBackground, c, uDim ), 1.0 );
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
${looked ? `        // (the hits are kept, then shaded in one loop: a look's shading is long, and each call site would be a copy of it)
        vec3 o, d, sO[5], sD[5], sN[5];
        float sT[5];
        int sL[5], sF[5];
        rayAt( gl_FragCoord.xy, o, d );
        previewTrace( o, d );
        sO[0] = o; sD[0] = d; sT[0] = gT; sN[0] = gN; sL[0] = gLeaf; sF[0] = gFace;
        bool miss = gT >= 1e29;
        float key = miss ? -1.0 : float( gLeaf * 256 + gFace ), depth = miss ? 1e6 : gT;
        float edge = fwidth( key ) + step( 0.02, fwidth( depth ) / max( depth, 1e-3 ) );
        // the ground grid, as the exact view draws it (a 200 mm square of 10 mm cells on z = 0, grey at 18 %): where the
        // primary ray meets the ground before the part; lines a pixel wide from the derivatives of the cell coordinates,
        // taken here, in uniform control flow, on the primary ray
        float gt = abs( d.z ) > 1e-9 ? -o.z / d.z : -1.0;
        vec2 gp = ( o + max( gt, 0.0 ) * d ).xy, gc = gp / ${GRID_CELL.toFixed( 1 )}, gf = abs( fract( gc - 0.5 ) - 0.5 ) / max( fwidth( gc ), vec2( 1e-4 ) );
        float gline = uGrid == 1 && gt > 0.0 && gt < depth && max( abs( gp.x ), abs( gp.y ) ) <= ${(GRID_SIZE / 2).toFixed( 1 )} ? 1.0 - min( min( gf.x, gf.y ), 1.0 ) : 0.0;
        int count = 1;
        if (edge > 0.0) {
            // written out, not as a loop of 4: on Apple's GPU through ANGLE and Metal, the loop gave pure yellow pixels
            // (blue lost) along the outlines of parts with a pipe, never on SwiftShader, and any line of instrumentation
            // made them go (a compiler's fault, seen 2026-12-18 on an M5). Keep it unrolled, or check the vase again
            rayAt( gl_FragCoord.xy + vec2( 0.125, 0.375 ), o, d ); previewTrace( o, d ); sO[1] = o; sD[1] = d; sT[1] = gT; sN[1] = gN; sL[1] = gLeaf; sF[1] = gFace;
            rayAt( gl_FragCoord.xy + vec2( -0.375, 0.125 ), o, d ); previewTrace( o, d ); sO[2] = o; sD[2] = d; sT[2] = gT; sN[2] = gN; sL[2] = gLeaf; sF[2] = gFace;
            rayAt( gl_FragCoord.xy + vec2( -0.125, -0.375 ), o, d ); previewTrace( o, d ); sO[3] = o; sD[3] = d; sT[3] = gT; sN[3] = gN; sL[3] = gLeaf; sF[3] = gFace;
            rayAt( gl_FragCoord.xy + vec2( 0.375, -0.125 ), o, d ); previewTrace( o, d ); sO[4] = o; sD[4] = d; sT[4] = gT; sN[4] = gN; sL[4] = gLeaf; sF[4] = gFace;
            count = 5;
        }
        vec4 sum = vec4( 0.0 );
        for (int k = 0; k < 5; k++) {
            if (k >= count) break;
            gT = sT[k]; gN = sN[k]; gLeaf = sL[k]; gFace = sF[k];
            sum += shadeHit( sO[k], sD[k] );
        }
        outColor = sum / float( count );
        if (gline > 0.0) outColor.rgb = mix( outColor.rgb, vec3( ${GRID_GREY} ), ${GRID_OPACITY} * gline );
        return;` : `        vec3 o, d;
        rayAt( gl_FragCoord.xy, o, d );
        previewTrace( o, d );
        bool miss = gT >= 1e29;
        float key = miss ? -1.0 : float( gLeaf * 256 + gFace ), depth = miss ? 1e6 : gT;
        vec4 col = shadeHit( o, d );
        float edge = fwidth( key ) + step( 0.02, fwidth( depth ) / max( depth, 1e-3 ) );
        // the ground grid, as the exact view draws it (a 200 mm square of 10 mm cells on z = 0, grey at 18 %): where the
        // primary ray meets the ground before the part; lines a pixel wide from the derivatives of the cell coordinates,
        // taken here, in uniform control flow, on the primary ray
        float gt = abs( d.z ) > 1e-9 ? -o.z / d.z : -1.0;
        vec2 gp = ( o + max( gt, 0.0 ) * d ).xy, gc = gp / ${GRID_CELL.toFixed( 1 )}, gf = abs( fract( gc - 0.5 ) - 0.5 ) / max( fwidth( gc ), vec2( 1e-4 ) );
        float gline = uGrid == 1 && gt > 0.0 && gt < depth && max( abs( gp.x ), abs( gp.y ) ) <= ${(GRID_SIZE / 2).toFixed( 1 )} ? 1.0 - min( min( gf.x, gf.y ), 1.0 ) : 0.0;
        if (edge > 0.0) {
            vec4 sum = col;
            // written out, not as a loop of 4: on Apple's GPU through ANGLE and Metal, the loop gave pure yellow pixels
            // (blue lost) along the outlines of parts with a pipe, never on SwiftShader, and any line of instrumentation
            // made them go (a compiler's fault, seen 2026-12-18 on an M5). Keep it unrolled, or check the vase again
            rayAt( gl_FragCoord.xy + vec2( 0.125, 0.375 ), o, d ); previewTrace( o, d ); sum += shadeHit( o, d );
            rayAt( gl_FragCoord.xy + vec2( -0.375, 0.125 ), o, d ); previewTrace( o, d ); sum += shadeHit( o, d );
            rayAt( gl_FragCoord.xy + vec2( -0.125, -0.375 ), o, d ); previewTrace( o, d ); sum += shadeHit( o, d );
            rayAt( gl_FragCoord.xy + vec2( 0.375, -0.125 ), o, d ); previewTrace( o, d ); sum += shadeHit( o, d );
            col = sum / 5.0;
        }
        outColor = col;
        if (gline > 0.0) outColor.rgb = mix( outColor.rgb, vec3( ${GRID_GREY} ), ${GRID_OPACITY} * gline );
        return;`}
    }
    vec2 ndc = uPick == 1 ? uPickNdc : gl_FragCoord.xy / uViewport * 2.0 - 1.0;
    vec4 a = uUnproject * vec4( ndc, -1.0, 1.0 ), b = uUnproject * vec4( ndc, 1.0, 1.0 );
    vec3 o = a.xyz / a.w, d = normalize( b.xyz / b.w - o );
    previewTrace( o, d );
    if (gT >= 1e29) {
        if (uOutput == 0) outColor = vec4( uBackground, 1.0 ); else outColor = vec4( 0.0 );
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
        vec3 c = uColor;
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
    // (opaque: a canvas with alpha made a first picture 0.3 s slower to show, on the six windows; the ground grid is drawn
    // by the shader instead, `PreviewOptions.grid`)
    const renderer = new THREE.WebGLRenderer( { canvas : canvas, antialias : false, alpha : false } );
    renderer.setPixelRatio( Math.min( devicePixelRatio, options.maxPixelRatio ) );
    const background = new THREE.Color( options.background ).convertLinearToSRGB(), color = new THREE.Color( options.color ).convertLinearToSRGB();
    const scene = new THREE.Scene();
    const cam = new THREE.PerspectiveCamera( options.fov, canvas.clientWidth / Math.max( 1, canvas.clientHeight ), DEFAULT_NEAR, DEFAULT_FAR );
    cam.up.set( 0, 0, 1 );
    // the SVG motifs' atlas: drawn again when a motif's cell is ready (`looks`'s `changed`)
    const svgAtlas = svgAtlasTexture( () => { redraw?.(); } );
    const uniforms = {
        uPreviewRows : { value : new Float32Array( 4 ) as Float32Array }, uPreviewValues : { value : new Float32Array( 4 ) as Float32Array }, uOutput : { value : 0 },
        uColor : { value : color }, uBackground : { value : background }, uDim : { value : options.dim }, uEye : { value : new THREE.Vector3() },
        uForward : { value : new THREE.Vector3() }, uRange : { value : new THREE.Vector2( cam.near, cam.far ) }, uViewport : { value : new THREE.Vector2( 1, 1 ) },
        uUnproject : { value : new THREE.Matrix4() }, uPick : { value : 0 }, uPickNdc : { value : new THREE.Vector2() },
        uHiLeaf : { value : -1 }, uHiFace : { value : -1 },
        uVolMin : { value : new THREE.Vector3() }, uVolMax : { value : new THREE.Vector3() }, uVolN : { value : 1 },
        uGrid : { value : options.grid === true ? 1 : 0 },
        uSvgMotifs : { value : svgAtlas.texture },
        uLooks : { value : lookTexture( new Float32Array( 4 * LOOK_ROWS ), 1 ) }, uLookCount : { value : 0 },
    };
    // whether any leaf has a look: only then is the looks' shading in the program (a program without it compiles sooner)
    let lookKey = "", looked = false, redraw : (() => void) | null = null;
    // the volume's grid: N x N rays, lengths read back as floats (WebGL 2 with EXT_color_buffer_float)
    let volumeTarget : THREE.WebGLRenderTarget | null = null;
    const pickTarget = new THREE.WebGLRenderTarget( 1, 1, { depthBuffer : false } );
    // one triangle over the whole canvas
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute( "position", new THREE.BufferAttribute( new Float32Array( [-1, -1, 0, 3, -1, 0, -1, 3, 0] ), 3 ) );
    let mesh : THREE.Mesh | null = null, material : THREE.RawShaderMaterial | null = null, key : string | null = null;
    // each shader has its own plan numbers (the others' uniforms are shared): the one drawn keeps its plan while the next
    // compiles (`PreviewOptions.compileInBackground`), and they never read each other's layout
    type Own = { uPreviewRows : { value : Float32Array }, uPreviewValues : { value : Float32Array }, uPreviewData : { value : THREE.DataTexture | null } };
    // a plan's numbers as a texture (`PreviewData.texture`): rows then values, PREVIEW_DATA_WIDTH texels a row, read exactly
    const dataTexture = ( data : PreviewData ) : THREE.DataTexture | null => {
        if (data.texture !== true) return null;
        const n = (data.rows.length + data.values.length) / 4, h = Math.max( 1, Math.ceil( n / PREVIEW_DATA_WIDTH ) );
        const all = new Float32Array( 4 * PREVIEW_DATA_WIDTH * h );
        all.set( data.rows, 0 ); all.set( data.values, data.rows.length );
        const t = new THREE.DataTexture( all, PREVIEW_DATA_WIDTH, h, THREE.RGBAFormat, THREE.FloatType );
        t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false;
        t.needsUpdate = true;
        return t;
    };
    const setOwn = ( o : Own, data : PreviewData ) => {
        o.uPreviewRows.value = data.rows; o.uPreviewValues.value = data.values;
        o.uPreviewData.value?.dispose();
        o.uPreviewData.value = dataTexture( data );
    };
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
        if (output == "shaded") renderer.setClearColor( background, 1 ); else renderer.setClearColor( 0x000000, 0 );
        renderer.clear();
        if (mesh != null) renderer.render( scene, cam );
        renderer.setRenderTarget( null );
    };

    return {
        update( data : PreviewData ) {
            if (data.trace == null) throw new Error( "createRayPreview: the plan has no trace (make it with PreviewPlans.plan( tree, { trace : true } ))" );
            // the tree drawn: its numbers only (and a shader compiling for another tree is not wanted any more)
            const dataKey = data.key + (looked ? "+looks" : "");
            if (dataKey == key && own != null) {
                if (pending != null) { pending.material.dispose(); pending = null; }
                setOwn( own, data );
                return "uniforms";
            }
            // the tree whose shader is compiling: its numbers, for when it is ready
            if (pending != null && dataKey == pending.key) {
                setOwn( pending.own, data );
                return "program";
            }
            const o : Own = { uPreviewRows : { value : data.rows }, uPreviewValues : { value : data.values }, uPreviewData : { value : dataTexture( data ) } };
            const mat = new THREE.RawShaderMaterial( { glslVersion : THREE.GLSL3, vertexShader : VERTEX, fragmentShader : fragment( data.glsl, data.trace, looked ), uniforms : { ...uniforms, ...o }, depthTest : false, depthWrite : false } );
            const m = new THREE.Mesh( geometry, mat );
            m.frustumCulled = false;
            if (options.compileInBackground !== true) { swap( m, mat, o, dataKey ); return "program"; }
            // compiled in the background (KHR_parallel_shader_compile, through three's compileAsync, which polls the
            // driver without waiting on it): the shader drawn stays until this one is ready
            if (pending != null) pending.material.dispose();
            const k = dataKey, alone = new THREE.Scene();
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
        looks( list : ReadonlyArray<PreviewLook | null>, box : { center : [number, number], from : number, to : number }, changed? : () => void ) {
            redraw = changed ?? null;
            const k = JSON.stringify( [list, box] );
            if (k == lookKey) return;
            lookKey = k;
            looked = list.some( l => l != null );
            const n = Math.max( 1, list.length ), data = new Float32Array( 4 * n * LOOK_ROWS );
            const put = ( leaf : number, row : number, v : [number, number, number, number] ) => { data.set( v, 4 * (row * n + leaf) ); };
            list.forEach( ( look, i ) => {
                if (look == null) return;
                const m = look.material;
                if (m != null) { put( i, 0, [...rgbOf( m.color ), 1] ); put( i, 1, [m.roughness, m.metalness, m.clearcoat, m.grain] ); }
                const layers = look.paint.slice( -LOOK_LAYERS );
                put( i, 2, [layers.length, 0, 0, 0] );
                const b = look.box ?? box;
                put( i, 3, [b.center[0], b.center[1], b.from, b.to] );
                layers.forEach( ( l, j ) => {
                    put( i, 4 + 2 * j, [...rgbOf( l.color ), l.kind == "band" ? 0 : motifKind( l.motif, l.svg )] );
                    put( i, 5 + 2 * j, [l.from, l.to, Math.max( 1, Math.round( l.count ) ), 0] );
                } );
            } );
            uniforms.uLooks.value.dispose();
            uniforms.uLooks.value = lookTexture( data, n );
            uniforms.uLookCount.value = list.length;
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
            svgAtlas.stop();
            svgAtlas.texture.dispose();
            pickTarget.dispose();
            volumeTarget?.dispose();
            renderer.dispose();
        },
    };
}
