// Exact shading (#256): the normal of each pixel from the part's exact NURBS surface, evaluated in the fragment shader at
// the pixel's (u, v), interpolated from the triangle's corners (the scene's exact data, #254), instead of the normal
// interpolated across the triangle. The faces' rational Bézier patches (Patches.ts) sit in float textures; the shader finds
// the patch under (u, v) among its face's knots and sums the tensor-product Bernstein basis and its derivatives
// (Piegl and Tiller, "The NURBS Book", 1997, sections 1.3 and 4.5: the rational derivatives from the homogeneous ones).
// The (u, v) is the triangle's, interpolated from its corners, not the point where the pixel's ray meets the surface:
// the normal drawn is that of a point a little off the pixel (docs/architecture.md, "Exact shading", for how far and
// for the exact way, a ray-patch Newton step from the interpolated (u, v)).
// The same evaluation gives the analysis views: zebra (reflection lines) and the mean curvature, and two data pictures
// (the normal, the face and (u, v)) that the tests and the check page decode.
//
// Where S_u x S_v vanishes (a pole) or a face could not be packed, the pixel keeps the mesh's interpolated normal. The
// exact normal is turned to the side of the mesh normal, which the engine already orients outwards.
import * as THREE from "three";
import { PATCH_MAX_DEGREE, packPatches } from "./Patches.js";
import type { PatchPack, PatchSurface } from "./Patches.js";
import { EXACT_POLE_RATIO2, EXACT_POLE_SINE2 } from "./Tolerances.js";

/** A part's exact data, as `Scenes.parts` gives it (#254): each corner's (u, v), each triangle's B-rep face, and the faces' surfaces. */
export interface DrawExact {
    /** The (u, v) of every triangle corner, 2 per corner in the order of the part's index. */
    cornerUV : Float32Array;
    /** Each triangle's face of `faces` (0xFFFFFFFF: none). */
    brepFace : Uint32Array;
    /** The B-rep's faces: their NURBS surfaces (`SceneSurface`). */
    faces : Array<{ surface : PatchSurface }>;
}

/**
 * How the solid is shaded: lit (`studio`), reflection lines (`zebra`), the mean curvature (`curvature`), or a data picture:
 * `normals`, the object-frame normal (octahedral, 16 bits a coordinate: red and green, then blue and alpha); `parameters`,
 * (u, v) within the face's domain (16 bits each, the same way); `faces`, the B-rep face's number + 1 in red (low byte) and
 * green (high byte), 0 for none, alpha 255. Data pictures are for tests and check pages: they are read with `toImage`.
 */
export type DrawShading = "studio" | "zebra" | "curvature" | "normals" | "parameters" | "faces";

const TEXTURE_WIDTH = 1024;

// a float texture of `size` numbers per texel (4: RGBA, 1: red), rows of 1024
const texture = ( data : Float32Array, size : 1 | 4 ) : THREE.DataTexture => {
    const n = Math.max( 1, data.length / size ), w = Math.min( TEXTURE_WIDTH, n ), h = Math.ceil( n / TEXTURE_WIDTH );
    const all = new Float32Array( size * w * h );
    all.set( data );
    const t = new THREE.DataTexture( all, w, h, size == 4 ? THREE.RGBAFormat : THREE.RedFormat, THREE.FloatType );
    t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    return t;
};

// The evaluation, shared by the lit materials and the analysis material. `exactAt` returns false where the pixel keeps
// the mesh normal; otherwise the unit normal of S_u x S_v (object frame) and the mean curvature with that normal.
const EVALUATE = /* glsl */`
#define PATCH_MAX_DEGREE ${ String( PATCH_MAX_DEGREE ) }
#define EXACT_POLE_SINE2 ${ EXACT_POLE_SINE2.toExponential() }
#define EXACT_POLE_RATIO2 ${ EXACT_POLE_RATIO2.toExponential() }
uniform highp sampler2D exactPoints;
uniform highp sampler2D exactFaces;
uniform highp sampler2D exactBreaks;
vec4 exactTexel( highp sampler2D t, int i ) { int w = textureSize( t, 0 ).x; return texelFetch( t, ivec2( i % w, i / w ), 0 ); }
float exactBreak( int i ) { int w = textureSize( exactBreaks, 0 ).x; return texelFetch( exactBreaks, ivec2( i % w, i / w ), 0 ).r; }
// the Bernstein basis of degree p at s and its first and second derivatives
void exactBasis( int p, float s, out float b[ PATCH_MAX_DEGREE + 1 ], out float d[ PATCH_MAX_DEGREE + 1 ], out float dd[ PATCH_MAX_DEGREE + 1 ] ) {
    float t[ PATCH_MAX_DEGREE + 1 ], t1[ PATCH_MAX_DEGREE + 1 ], t2[ PATCH_MAX_DEGREE + 1 ];
    for ( int i = 0; i <= PATCH_MAX_DEGREE; i ++ ) { t[ i ] = 0.0; t1[ i ] = 0.0; t2[ i ] = 0.0; }
    t[ 0 ] = 1.0;
    for ( int k = 1; k <= PATCH_MAX_DEGREE; k ++ ) {
        if ( k > p ) break;
        if ( k == p - 1 ) for ( int i = 0; i <= PATCH_MAX_DEGREE; i ++ ) t2[ i ] = t[ i ];
        if ( k == p ) for ( int i = 0; i <= PATCH_MAX_DEGREE; i ++ ) t1[ i ] = t[ i ];
        for ( int i = PATCH_MAX_DEGREE; i >= 1; i -- ) { if ( i > k ) continue; t[ i ] = ( 1.0 - s ) * t[ i ] + s * t[ i - 1 ]; }
        t[ 0 ] = ( 1.0 - s ) * t[ 0 ];
    }
    // t1: degree p - 1 (saved before the last round), t2: degree p - 2 (saved before the round before; p = 1: t2 unused)
    if ( p == 1 ) { for ( int i = 0; i <= PATCH_MAX_DEGREE; i ++ ) t1[ i ] = i == 0 ? 1.0 : 0.0; }
    float fp = float( p );
    for ( int i = 0; i <= PATCH_MAX_DEGREE; i ++ ) {
        b[ i ] = t[ i ];
        float a1 = i >= 1 ? t1[ i - 1 ] : 0.0, a2 = i >= 2 ? t2[ i - 2 ] : 0.0, a3 = i >= 1 ? t2[ i - 1 ] : 0.0;
        d[ i ] = fp * ( a1 - t1[ i ] );
        dd[ i ] = p >= 2 ? fp * ( fp - 1.0 ) * ( a2 - 2.0 * a3 + t2[ i ] ) : 0.0;
    }
}
// a packed face's domain: u0, u1, v0, v1; false for a face not packed
bool exactDomain( float faceIn, out vec4 d ) {
    d = vec4( 0.0, 1.0, 0.0, 1.0 );
    if ( faceIn < -0.5 ) return false;
    int face = int( faceIn + 0.5 );
    vec4 f0 = exactTexel( exactFaces, 2 * face ), f1 = exactTexel( exactFaces, 2 * face + 1 );
    if ( f1.z < 0.5 ) return false;
    int nU = int( f0.y + 0.5 ), nV = int( f0.z + 0.5 ), b0 = int( f0.w + 0.5 );
    d = vec4( exactBreak( b0 ), exactBreak( b0 + nU ), exactBreak( b0 + nU + 1 ), exactBreak( b0 + nU + 1 + nV ) );
    return true;
}
bool exactAt( float faceIn, vec2 uv, out vec3 normal, out float mean ) {
    normal = vec3( 0.0 ); mean = 0.0;
    if ( faceIn < -0.5 ) return false;
    int face = int( faceIn + 0.5 );
    vec4 f0 = exactTexel( exactFaces, 2 * face ), f1 = exactTexel( exactFaces, 2 * face + 1 );
    if ( f1.z < 0.5 ) return false;
    int first = int( f0.x + 0.5 ), nU = int( f0.y + 0.5 ), nV = int( f0.z + 0.5 ), b0 = int( f0.w + 0.5 );
    int p = int( f1.x + 0.5 ), q = int( f1.y + 0.5 );
    // the patch under (u, v): the last knot span whose start is at or before it (a binary search)
    int lo = 0, hi = nU - 1;
    for ( int k = 0; k < 24; k ++ ) { if ( lo >= hi ) break; int mid = ( lo + hi + 1 ) / 2; if ( uv.x >= exactBreak( b0 + mid ) ) lo = mid; else hi = mid - 1; }
    int iu = lo;
    lo = 0; hi = nV - 1;
    for ( int k = 0; k < 24; k ++ ) { if ( lo >= hi ) break; int mid = ( lo + hi + 1 ) / 2; if ( uv.y >= exactBreak( b0 + nU + 1 + mid ) ) lo = mid; else hi = mid - 1; }
    int iv = lo;
    float ua = exactBreak( b0 + iu ), ub = exactBreak( b0 + iu + 1 ), va = exactBreak( b0 + nU + 1 + iv ), vb = exactBreak( b0 + nU + 1 + iv + 1 );
    float s = ( uv.x - ua ) / ( ub - ua ), t = ( uv.y - va ) / ( vb - va );
    float bu[ PATCH_MAX_DEGREE + 1 ], du[ PATCH_MAX_DEGREE + 1 ], ddu[ PATCH_MAX_DEGREE + 1 ];
    float bv[ PATCH_MAX_DEGREE + 1 ], dv[ PATCH_MAX_DEGREE + 1 ], ddv[ PATCH_MAX_DEGREE + 1 ];
    exactBasis( p, s, bu, du, ddu ); exactBasis( q, t, bv, dv, ddv );
    // (the derivatives are in the patch's own parameters s, t: the normal's direction and the curvature do not depend on the scale)
    int base = first + ( iu * nV + iv ) * ( p + 1 ) * ( q + 1 );
    vec4 A = vec4( 0.0 ), Au = vec4( 0.0 ), Av = vec4( 0.0 ), Auu = vec4( 0.0 ), Auv = vec4( 0.0 ), Avv = vec4( 0.0 );
    for ( int i = 0; i <= PATCH_MAX_DEGREE; i ++ ) {
        if ( i > p ) break;
        for ( int j = 0; j <= PATCH_MAX_DEGREE; j ++ ) {
            if ( j > q ) break;
            vec4 P = exactTexel( exactPoints, base + i * ( q + 1 ) + j );
            A += bu[ i ] * bv[ j ] * P; Au += du[ i ] * bv[ j ] * P; Av += bu[ i ] * dv[ j ] * P;
            Auu += ddu[ i ] * bv[ j ] * P; Auv += du[ i ] * dv[ j ] * P; Avv += bu[ i ] * ddv[ j ] * P;
        }
    }
    float w = A.w;
    vec3 S = A.xyz / w;
    vec3 Su = ( Au.xyz - Au.w * S ) / w, Sv = ( Av.xyz - Av.w * S ) / w;
    vec3 Suu = ( Auu.xyz - 2.0 * Au.w * Su - Auu.w * S ) / w;
    vec3 Suv = ( Auv.xyz - Au.w * Sv - Av.w * Su - Auv.w * S ) / w;
    vec3 Svv = ( Avv.xyz - 2.0 * Av.w * Sv - Avv.w * S ) / w;
    vec3 c = cross( Su, Sv );
    float E = dot( Su, Su ), F = dot( Su, Sv ), G = dot( Sv, Sv );
    // a pole, or near a collapsed edge (Tolerances.ts, EXACT_POLE_SINE2 and EXACT_POLE_RATIO2)
    if ( dot( c, c ) <= EXACT_POLE_SINE2 * E * G || E <= EXACT_POLE_RATIO2 * G || G <= EXACT_POLE_RATIO2 * E ) return false;
    normal = normalize( c );
    float L = dot( Suu, normal ), M = dot( Suv, normal ), N = dot( Svv, normal );
    // E G - F^2 is |S_u x S_v|^2: taken from the cross product, with no subtraction of near-equal numbers
    mean = ( L * G - 2.0 * M * F + N * E ) / ( 2.0 * dot( c, c ) );
    return true;
}
`;

const VERTEX_DECLARATIONS = /* glsl */`
attribute vec2 exactUV;
attribute float exactFace;
varying vec2 vExactUV;
varying float vExactFace;
`;

/** The uniforms the exact shading's materials share: a view makes them once, and each part's exact data fills them. */
export type ExactUniforms = { [k : string] : THREE.IUniform };

/**
 * The uniforms of one view's exact shading, empty: its materials hold them for the view's life, so that a new part
 * changes only their values and never makes three.js compile the shaders again.
 */
export function exactUniforms() : ExactUniforms {
    return { exactPoints : { value : null }, exactFaces : { value : null }, exactBreaks : { value : null }, exactNormalMatrix : { value : new THREE.Matrix3() }, exactOn : { value : 0 } };
}

/** A part's exact data on the GPU: its packed faces, and how to free its textures. */
export interface ExactData { pack : PatchPack; dispose : () => void }

/** Puts a part's exact data into the view's uniforms as textures; null, and the uniforms off, when no face could be packed. */
export function exactData( exact : DrawExact, uniforms : ExactUniforms ) : ExactData | null {
    const pack = packPatches( exact.faces.map( f => f.surface ) );
    const set = ( name : string, value : unknown ) => { const u = uniforms[name]; if (u != null) u.value = value; };
    if (pack.packed == 0) { set( "exactOn", 0 ); return null; }
    const points = texture( pack.points, 4 ), faces = texture( pack.faces, 4 ), breaks = texture( pack.breaks, 1 );
    set( "exactPoints", points ); set( "exactFaces", faces ); set( "exactBreaks", breaks ); set( "exactOn", 1 );
    return { pack, dispose : () => {
        points.dispose(); faces.dispose(); breaks.dispose();
        set( "exactPoints", null ); set( "exactFaces", null ); set( "exactBreaks", null ); set( "exactOn", 0 );
    } };
}

/**
 * The corner attributes the exact shading reads, for a geometry whose vertices are one per triangle corner (in the
 * order of the part's index): `exactUV` (the corner's (u, v)) and `exactFace` (its triangle's B-rep face, -1 for none).
 */
export function exactAttributes( g : THREE.BufferGeometry, exact : DrawExact ) : void {
    const n = exact.brepFace.length, face = new Float32Array( 3 * n );
    for (let t = 0; t < n; t++) { const f = exact.brepFace[t] ?? 0xFFFFFFFF; face.fill( f == 0xFFFFFFFF || f >= exact.faces.length ? -1 : f, 3 * t, 3 * t + 3 ); }
    g.setAttribute( "exactUV", new THREE.BufferAttribute( exact.cornerUV, 2 ) );
    g.setAttribute( "exactFace", new THREE.BufferAttribute( face, 1 ) );
}

/**
 * Makes a lit material (three's standard or physical) shade with the exact normal: after three's own normal, the
 * pixel's exact normal, turned to the mesh normal's side, replaces it. The material must draw only geometries with
 * `exactAttributes`.
 */
export function exactLit( m : THREE.Material, uniforms : ExactUniforms ) : void {
    // after the material's own change of its shaders (a look's paint and grain, Looks.ts), kept in its program's key
    const before = m.onBeforeCompile.bind( m ), key = m.customProgramCacheKey.bind( m )();
    m.onBeforeCompile = ( shader, renderer ) => {
        before( shader, renderer );
        Object.assign( shader.uniforms, uniforms );
        shader.vertexShader = VERTEX_DECLARATIONS + shader.vertexShader.replace( "void main() {", "void main() {\n    vExactUV = exactUV; vExactFace = exactFace;" );
        shader.fragmentShader = "uniform mat3 exactNormalMatrix;\nvarying vec2 vExactUV;\nvarying float vExactFace;\n" + EVALUATE + shader.fragmentShader.replace( "#include <normal_fragment_begin>", `#include <normal_fragment_begin>
    {
        vec3 exactN; float exactH;
        if ( exactAt( vExactFace, vExactUV, exactN, exactH ) ) {
            vec3 e = normalize( exactNormalMatrix * exactN );
            // turned to the eye (vViewPosition points from the surface to it), not to the triangle's side: along a
            // silhouette the coarse mesh can show a back-facing triangle where the exact surface still faces the eye
            normal = dot( e, vViewPosition ) < 0.0 ? - e : e;
            nonPerturbedNormal = normal;
        }
    }` );
    };
    m.customProgramCacheKey = () => "nurbs-ts exact lit " + m.type + " " + key;
    m.needsUpdate = true;
}

/** The analysis material: zebra, curvature, or a data picture, from the exact evaluation where the shared uniforms hold a part's (`exactOn`), else the mesh normal. */
export function analysisMaterial( shared : ExactUniforms ) : THREE.ShaderMaterial {
    const uniforms : { [k : string] : THREE.IUniform } = { mode : { value : 0 }, stripes : { value : 12 }, curvatureScale : { value : 0.1 }, ...shared };
    return new THREE.ShaderMaterial( {
        uniforms, side : THREE.DoubleSide, toneMapped : false,
        vertexShader : VERTEX_DECLARATIONS + /* glsl */`
varying vec3 vViewNormal; varying vec3 vViewPos; varying vec3 vObjectNormal;
void main() {
    vExactUV = exactUV; vExactFace = exactFace;
    vec4 mv = modelViewMatrix * vec4( position, 1.0 );
    vViewPos = mv.xyz; vViewNormal = normalize( normalMatrix * normal ); vObjectNormal = normal;
    gl_Position = projectionMatrix * mv;
}`,
        fragmentShader : "uniform mat3 exactNormalMatrix;\nvarying vec2 vExactUV;\nvarying float vExactFace;\n" + EVALUATE + /* glsl */`
uniform int mode; uniform float stripes; uniform float curvatureScale; uniform int exactOn;
varying vec3 vViewNormal; varying vec3 vViewPos; varying vec3 vObjectNormal;
const float PI = 3.141592653589793;
// x in [0, 1] as 16 bits in two bytes (high, low)
vec2 pack16( float x ) { float A = floor( clamp( x, 0.0, 1.0 ) * 65535.0 + 0.5 ); return vec2( floor( A / 256.0 ), mod( A, 256.0 ) ) / 255.0; }
void main() {
    vec3 objN = normalize( vObjectNormal ), viewN = normalize( vViewNormal );
    float H = 0.0; bool exact = false;
    if ( exactOn == 1 ) {
        vec3 e; float h;
        if ( exactAt( vExactFace, vExactUV, e, h ) ) {
            float side = dot( e, objN ) < 0.0 ? -1.0 : 1.0;
            objN = side * e; viewN = normalize( exactNormalMatrix * objN ); H = side * h; exact = true;
        }
    }
    if ( mode == 3 ) {
        // the object-frame normal, octahedral (Meyer et al., "On floating-point normal vectors", Computer Graphics Forum
        // 29(4), 2010), 16 bits a coordinate: red and green the first, blue and alpha the second
        vec3 n = objN / ( abs( objN.x ) + abs( objN.y ) + abs( objN.z ) );
        vec2 o = n.z >= 0.0 ? n.xy : ( 1.0 - abs( n.yx ) ) * vec2( n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0 );
        gl_FragColor = vec4( pack16( o.x * 0.5 + 0.5 ), pack16( o.y * 0.5 + 0.5 ) );
        return;
    }
    if ( mode == 4 || mode == 5 ) {
        vec4 d;
        if ( exactOn == 0 || !exactDomain( vExactFace, d ) ) { gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 ); return; }
        // 4: (u, v) within the face's domain, 16 bits each; 5: the face's number + 1, 16 bits, and 255 in alpha
        if ( mode == 4 ) gl_FragColor = vec4( pack16( ( vExactUV.x - d.x ) / ( d.y - d.x ) ), pack16( ( vExactUV.y - d.z ) / ( d.w - d.z ) ) );
        else { float f = vExactFace + 1.0; gl_FragColor = vec4( mod( f, 256.0 ) / 255.0, floor( f / 256.0 ) / 255.0, 0.0, 1.0 ); }
        return;
    }
    // turned to the eye: the exact normal by itself (along a silhouette the coarse mesh can show a back-facing triangle
    // where the exact surface still faces the eye), the mesh normal by the triangle's side
    if ( exact ? dot( viewN, vViewPos ) > 0.0 : !gl_FrontFacing ) viewN = -viewN;
    vec3 colour;
    if ( mode == 2 ) {
        // the mean curvature, diverging: blue concave, white flat, red convex, at curvatureScale (1/mm) for the full colour.
        // With the outward normal the mean curvature is negative where the part bulges (a sphere's is -1/r), so convex is -H
        float k = clamp( -H / curvatureScale, -1.0, 1.0 );
        colour = k >= 0.0 ? mix( vec3( 0.95 ), vec3( 0.72, 0.2, 0.16 ), k ) : mix( vec3( 0.95 ), vec3( 0.18, 0.37, 0.7 ), -k );
        colour *= 0.55 + 0.45 * abs( viewN.z );
    } else {
        // zebra: the reflected view ray's angle round the view's vertical axis, as the viewer's zebra (Shading.ts)
        vec3 r = reflect( normalize( vViewPos ), viewN );
        float f = atan( r.x, -r.z ) / PI * stripes;
        float w = fwidth( f );
        float s = smoothstep( 0.5 - w, 0.5 + w, abs( fract( f ) - 0.5 ) * 2.0 );
        float shade = 0.35 + 0.65 * abs( viewN.z );
        colour = mix( vec3( 0.08, 0.09, 0.1 ), vec3( 0.97 ) * shade + 0.03, s );
    }
    gl_FragColor = vec4( colour, 1.0 );
}`,
    } );
}

/** The mode number of a shading in the analysis material (studio uses the lit materials). */
export const analysisMode = ( s : DrawShading ) : number => ({ studio : -1, zebra : 0, curvature : 2, normals : 3, parameters : 4, faces : 5 })[s];
