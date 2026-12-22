// Looks in the 3D view (moved from editor/looks.ts by #195, as it was): each face's material (glTF's metallic-roughness:
// base colour, roughness, metalness, a clear coat for a glaze) and the paint over it, bands and friezes in the solid's own
// coordinates (the angle round its vertical axis, and the height as a fraction of its own), drawn by the shader. A coarse
// clay's grain is a speckle in colour and roughness. Nothing here changes what is built (docs/visual-programming.md, "Looks").
import * as THREE from "three";
import { partData } from "./Parts.js";
import { SVG_BASE, SVG_GLSL } from "./SvgMotifs.js";
import type { SvgAtlas } from "./SvgMotifs.js";
import type { DrawLook, DrawMaterial } from "./Types.js";

/** The motifs a frieze draws, by their number in the shaders (0 is a plain band; SVG motifs are numbered by `SvgMotifs`). */
const MOTIFS = ["band", "meander", "wave", "zigzag", "dots", "rays", "checker", "vine", "flower", "feather", "spiral"];
/** The built-in motifs' numbers past the plain band (1 to 10): every one a shader may be compiled for (`lookFunctions`). */
export const MOTIF_NUMBERS : ReadonlyArray<number> = MOTIFS.map( ( _, k ) => k ).filter( k => k > 0 );
/** The motif number that covers nothing: a motif not known, or an SVG with no cell to read. */
export const MOTIF_NONE = SVG_BASE - 1;

/**
 * A frieze's motif number in the shaders: a built-in motif's (an unknown name is drawn as the meander, as before), or for
 * "svg" what `svg` gives it (an atlas's cell, `SvgMotifs`), `MOTIF_NONE` with none.
 *
 * @param motif the look's `motif`
 * @param svg the motif number of its SVG, for "svg"
 */
function motifKind( motif : string, svg? : () => number ) : number {
    if (motif == "svg") return svg?.() ?? MOTIF_NONE;
    return Math.max( 1, MOTIFS.indexOf( motif ) );
}
/** The most paint layers a face wears (the last ones over it); the shaders' arrays are this long. */
export const LOOK_LAYERS = 8;
const MAX_LAYERS = LOOK_LAYERS;
// the number of layers as the shader's source writes it
const LAYERS = String( MAX_LAYERS );

/** What one face wears: its material (null: the plain one) and the paint over it, bottom layer first. */
export interface LookStyle { material : DrawLook["values"] | null; paint : Array<DrawLook> }
type Style = LookStyle;

/**
 * The looks' shader functions, shared by the mesh view's materials and the ray view (RayView), so that both paint a point
 * the same: a hash and a value noise for the grain, the motifs (each the share of one repeat it covers at (u, v), u across
 * the repeat and v across the band, both 0 to 1), `lookLayer` (one band or frieze over a colour, at the height h, a
 * fraction of the box's, and the angle a round its axis, in turns) and the grain on a colour and on a roughness. The
 * organic motifs (vine, flower, feather, spiral, from the exact view spike #614) are drawn from distances to simple
 * shapes, their edges softened over a few hundredths of the repeat. `lookSvg( kind, u, v )` must be declared before
 * (SvgMotifs' GLSL, or `LOOK_NO_SVG`).
 */
/**
 * The looks' GLSL for the motifs `kinds` only (null: every motif), so that a shader compiles no motif its part does not
 * wear (#650, slice 5: the rays' program, whose compile time grows with its code). `kinds` holds motif numbers; any number
 * past `MOTIF_NONE` stands for the SVG motifs (then `lookSvg` must be declared before). The functions are those of
 * `LOOK_FUNCTIONS`, which is this with every motif.
 *
 * @param kinds the motif numbers drawn, or null for all
 */
export function lookFunctions( kinds : ReadonlySet<number> | null ) : string {
    // (the plain band, 0, always: an SVG whose atlas has no canvas, and a layer of no motif, are drawn as one)
    const has = ( k : number ) => kinds == null || k == 0 || kinds.has( k );
    const svg = kinds == null || [...kinds].some( k => k > MOTIF_NONE );
    const organic = [7, 8, 9, 10].some( has );
    return /* glsl */`
float lookHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float lookNoise( vec3 p ) {
    vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
    return mix( mix( mix( lookHash( i ), lookHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( lookHash( i + vec3( 0, 1, 0 ) ), lookHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
                mix( mix( lookHash( i + vec3( 0, 0, 1 ) ), lookHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( lookHash( i + vec3( 0, 1, 1 ) ), lookHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
${has( 1 ) ? MEANDER_GLSL : ""}${organic ? ORGANIC_GLSL : ""}${has( 7 ) ? VINE_GLSL : ""}${has( 8 ) ? FLOWER_GLSL : ""}${has( 9 ) ? FEATHER_GLSL : ""}${has( 10 ) ? SPIRAL_GLSL : ""}
// how much of a motif covers (u, v): u across one repeat, v across the band, both 0 to 1
float lookMotif( int kind, float u, float v ) {
${MOTIF_LINES.filter( ( _, k ) => has( k ) ).join( "\n" )}
${svg ? `    if (kind >= ${String( MOTIF_NONE + 1 )}) return lookSvg( kind, u, v );` : ""}
    return 0.0;
}
// one band or frieze (its colour, its motif, its span: from, to, repeats) over a colour, at the height h (a fraction of
// the box's) and the angle a round its axis (turns, 0 to 1)
vec3 lookLayer( vec3 base, vec3 colour, int kind, vec3 span, float h, float a ) {
    // a band that reaches the foot or the top takes in the flat face there (no flicker at exactly 0 or 1)
    float f = span.x <= 0.001 ? -1.0 : span.x, t = span.y >= 0.999 ? 2.0 : span.y;
    if (h < f || h > t) return base;
    float m = lookMotif( kind, fract( a * span.z ), clamp( ( h - span.x ) / max( span.y - span.x, 1e-6 ), 0.0, 1.0 ) );
    return mix( base, colour, m );
}
// a coarse clay's speckle on a colour, and on a roughness, at the point p (mm), for a grain from 0 to 1
vec3 lookGrain( vec3 base, vec3 p, float grain ) {
    if (grain <= 0.0) return base;
    float n = lookNoise( p * 1.7 ) * 0.6 + lookNoise( p * 6.0 ) * 0.4;
    return base * ( 1.0 - grain * 0.35 * ( n - 0.5 ) - grain * 0.25 * step( 0.92, lookHash( floor( p * 3.0 ) ) ) );
}
float lookGrainRoughness( float roughness, vec3 p, float grain ) { return clamp( roughness + grain * 0.2 * ( lookNoise( p * 2.3 ) - 0.5 ), 0.04, 1.0 ); }
`;
}
// each built-in motif's line of lookMotif, by its number
const MOTIF_LINES = [
    `    if (kind == 0) return 1.0;`,
    `    if (kind == 1) return lookMeander( u, v );`,
    `    if (kind == 2) return 1.0 - smoothstep( 0.08, 0.12, abs( v - 0.5 - 0.3 * sin( 6.2831853 * u ) ) );`,
    `    if (kind == 3) return 1.0 - smoothstep( 0.08, 0.12, abs( v - 0.15 - 0.7 * abs( 2.0 * u - 1.0 ) ) );`,
    `    if (kind == 4) return 1.0 - smoothstep( 0.28, 0.32, length( vec2( u - 0.5, v - 0.5 ) ) );`,
    `    if (kind == 5) return step( v, 1.0 - abs( 2.0 * u - 1.0 ) );`,
    `    if (kind == 6) return mod( floor( u * 2.0 ) + floor( v * 2.0 ), 2.0 );`,
    `    if (kind == 7) return lookVine( u, v );`,
    `    if (kind == 8) return lookFlower( u, v );`,
    `    if (kind == 9) return lookFeather( u, v );`,
    `    if (kind == 10) return lookSpiral( u, v );`
];
const MEANDER_GLSL = /* glsl */`// a Greek key, 6 cells wide and 5 high: the line's cells, bottom row first
float lookMeander( float u, float v ) {
    int x = int( floor( u * 6.0 ) ), y = int( floor( v * 5.0 ) );
    int rows[5] = int[5]( 63, 33, 45, 41, 47 );
    return float( ( rows[clamp( y, 0, 4 )] >> ( 5 - clamp( x, 0, 5 ) ) ) & 1 );
}
`;
const ORGANIC_GLSL = /* glsl */`// how much of a filled shape covers a point at signed distance d from its edge (negative inside)
float lookFill( float d ) { return 1.0 - smoothstep( -0.01, 0.01, d ); }
// a leaf: a lens of half-length l and half-width w, its axis at angle a, from c
float lookLeaf( vec2 p, vec2 c, float a, float l, float w ) {
    vec2 q = p - c, r = vec2( cos( a ) * q.x + sin( a ) * q.y, -sin( a ) * q.x + cos( a ) * q.y );
    float t = clamp( r.x / l, -1.0, 1.0 );
    // (outside its length, nothing: the step lifts the distance past the edge)
    return lookFill( abs( r.y ) - w * ( 1.0 - t * t ) + step( l, abs( r.x ) ) );
}
`;
const VINE_GLSL = /* glsl */`// a vine: a stem waving once across the repeat, a leaf above it and one below
float lookVine( float u, float v ) {
    float stem = 1.0 - smoothstep( 0.03, 0.05, abs( v - 0.5 - 0.22 * sin( 6.2831853 * u ) ) );
    float up = lookLeaf( vec2( u, v ), vec2( 0.3, 0.86 ), 0.5, 0.17, 0.08 ), down = lookLeaf( vec2( u, v ), vec2( 0.8, 0.14 ), 0.5, 0.17, 0.08 );
    return max( stem, max( up, down ) );
}
`;
const FLOWER_GLSL = /* glsl */`// a flower on its stem: five petals round a heart, two leaves on the stem
float lookFlower( float u, float v ) {
    vec2 q = vec2( u - 0.5, v - 0.66 );
    float r = length( q ), a = atan( q.y, q.x );
    float petals = lookFill( r - 0.26 * ( 0.55 + 0.45 * abs( cos( 2.5 * a ) ) ) ), heart = lookFill( r - 0.06 );
    float stem = ( 1.0 - smoothstep( 0.02, 0.035, abs( u - 0.5 ) ) ) * step( v, 0.5 );
    float leaves = max( lookLeaf( vec2( u, v ), vec2( 0.62, 0.22 ), 0.7, 0.13, 0.05 ), lookLeaf( vec2( u, v ), vec2( 0.38, 0.3 ), -0.7, 0.13, 0.05 ) );
    return max( max( petals * ( 1.0 - heart ) + heart, stem ), leaves );
}
`;
const FEATHER_GLSL = /* glsl */`// a peacock feather's eye: a full eye, a ring round it and an outline, over a shaft
float lookFeather( float u, float v ) {
    float d = length( vec2( ( u - 0.5 ) / 0.36, ( v - 0.58 ) / 0.42 ) );
    float eye = lookFill( d - 0.3 ), ring = lookFill( abs( d - 0.58 ) - 0.08 ), outline = lookFill( abs( d - 0.9 ) - 0.04 );
    float shaft = ( 1.0 - smoothstep( 0.015, 0.03, abs( u - 0.5 ) ) ) * step( v, 0.2 );
    return max( max( eye, ring ), max( outline, shaft ) );
}
`;
const SPIRAL_GLSL = /* glsl */`// a whiplash scroll: a logarithmic spiral r = 0.04 e^(0.2 theta) curling in from the band's middle, as the curves of art
// nouveau's whiplash ornaments, its tail running on to the next repeat along the band's foot
float lookSpiral( float u, float v ) {
    vec2 q = vec2( u - 0.5, v - 0.55 );
    float r = max( length( q ), 1e-4 ), a = atan( q.y, q.x );
    float s = ( log( r / 0.04 ) / 0.2 - a ) / 6.2831853;
    float curl = ( 1.0 - smoothstep( 0.07, 0.12, abs( fract( s ) - 0.5 ) ) ) * step( r, 0.4 ) * step( 0.03, r );
    float tail = 1.0 - smoothstep( 0.025, 0.045, abs( v - 0.15 - 0.1 * sin( 6.2831853 * ( u + 0.25 ) ) ) );
    return max( curl, tail );
}
`;
const LOOK_FUNCTIONS = lookFunctions( null );

/** The GLSL of `lookSvg` for a shader that reads no SVG motif: every SVG covers nothing. */
export const LOOK_NO_SVG = /* glsl */`
float lookSvg( int kind, float u, float v ) { return 0.0; }
`;

const glslCommon = ( svg : boolean ) => /* glsl */`
varying vec3 vObj;
uniform int uLayers;
uniform int uKind[${LAYERS}];
uniform vec3 uPaint[${LAYERS}];
uniform vec3 uSpan[${LAYERS}];
uniform vec4 uBox;
uniform float uGrain;
${svg ? SVG_GLSL : LOOK_NO_SVG}
${LOOK_FUNCTIONS}
vec3 lookPaint( vec3 base ) {
    float h = ( vObj.z - uBox.z ) / max( uBox.w - uBox.z, 1e-6 );
    float a = atan( vObj.y - uBox.y, vObj.x - uBox.x ) / 6.2831853 + 0.5;
    base = lookGrain( base, vObj, uGrain );
    for (int i = 0; i < ${LAYERS}; i++) {
        if (i >= uLayers) break;
        base = lookLayer( base, uPaint[i], uKind[i], uSpan[i], h, a );
    }
    return base;
}
`;

/**
 * A paint layer's motif number in the shaders (0 for a band, or for no layer): an SVG motif's cell in `svg`'s atlas
 * (`MOTIF_NONE` without one), added to it unless `kept` (then only an SVG the atlas keeps has a cell).
 */
export const layerKind = ( l : DrawLook | undefined, svg? : SvgAtlas | null, kept = false ) : number => l == null || l.kind == "band" ? 0 :
    motifKind( String( l.values.motif ), svg == null ? undefined : () => kept ? svg.find( String( l.values.svg ?? "" ) ) : svg.motif( String( l.values.svg ?? "" ) ) );

// a material for one style: physical, with the paint and the grain in its shader
function material( style : Style, box : THREE.Box3, fallback : DrawMaterial, svg : SvgAtlas | null ) : THREE.MeshPhysicalMaterial {
    const v = style.material;
    const m = new THREE.MeshPhysicalMaterial( {
        color : new THREE.Color( String( v?.color ?? fallback.color ) ),
        roughness : Number( v?.roughness ?? fallback.roughness ), metalness : Number( v?.metalness ?? fallback.metalness ),
        clearcoat : Number( v?.clearcoat ?? 0 ), clearcoatRoughness : 0.08, vertexColors : true,
    } );
    const layers = style.paint.slice( -MAX_LAYERS );
    const c = new THREE.Vector3(), s = new THREE.Vector3();
    box.getCenter( c ); box.getSize( s );
    const uniforms = {
        uLayers : { value : layers.length },
        uKind : { value : Array.from( { length : MAX_LAYERS }, ( _, i ) => layerKind( layers[i], svg ) ) },
        uPaint : { value : Array.from( { length : MAX_LAYERS }, ( _, i ) => { const col = new THREE.Color( String( layers[i]?.values.color ?? "#000000" ) ); return new THREE.Vector3( col.r, col.g, col.b ); } ) },
        uSpan : { value : Array.from( { length : MAX_LAYERS }, ( _, i ) => new THREE.Vector3( Number( layers[i]?.values.from ?? 0 ), Number( layers[i]?.values.to ?? 0 ), Math.max( 1, Math.round( Number( layers[i]?.values.count ?? 1 ) ) ) ) ) },
        uBox : { value : new THREE.Vector4( c.x, c.y, box.min.z, box.max.z ) },
        uGrain : { value : Number( v?.grain ?? 0 ) },
    };
    // a style with an SVG motif reads the view's atlas (its uniforms are the atlas's own, the same as it grows)
    const atlas = svg != null && layers.some( l => l.kind != "band" && l.values.motif == "svg" ) ? svg : null, reads = atlas != null;
    m.onBeforeCompile = shader => {
        Object.assign( shader.uniforms, uniforms, atlas?.uniforms ?? {} );
        shader.vertexShader = shader.vertexShader.replace( "#include <common>", "#include <common>\nvarying vec3 vObj;" )
            .replace( "#include <begin_vertex>", "#include <begin_vertex>\nvObj = position;" );
        shader.fragmentShader = shader.fragmentShader.replace( "#include <common>", "#include <common>\n" + glslCommon( reads ) )
            .replace( "#include <color_fragment>", "diffuseColor.rgb = lookPaint( diffuseColor.rgb );\n#include <color_fragment>" )
            .replace( "#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = lookGrainRoughness( roughnessFactor, vObj, uGrain );" );
    };
    // an SVG motif's number is its cell in the atlas now, which changes when the view's SVGs change (`SvgAtlas.keep`): read
    // again before each draw
    if (atlas != null) {
        let seen = -1;
        m.onBeforeRender = () => {
            if (atlas.version() == seen) return;
            seen = atlas.version();
            // (`find`: a material drawn once more before its view moves on never puts its SVG back in the atlas)
            layers.forEach( ( l, i ) => { uniforms.uKind.value[i] = layerKind( l, atlas, true ); } );
        };
    }
    // one program for every style, and one for those that read SVG motifs: the values are uniforms
    m.customProgramCacheKey = () => reads ? "look svg" : "look";
    return m;
}

/**
 * Dresses a geometry (from the editor's `toGeometry`: a face index per triangle in `userData.face`, names in
 * `userData.names`) in its looks: its triangles regrouped by what they wear, one material per group. Without looks,
 * the view's own material. The triangles' faces (`userData.face`) are reordered with them, so picking still works.
 * SVG motifs are drawn from `svg`, the view's atlas (none without it).
 */
export function dress( g : THREE.BufferGeometry, looks : Array<DrawLook> | undefined, plain : THREE.Material,
    fallback : DrawMaterial, svg : SvgAtlas | null = null ) : THREE.Material | Array<THREE.Material> {
    const kept = g.userData as { looks? : Array<THREE.Material> };
    for (const m of kept.looks ?? []) m.dispose();
    kept.looks = [];
    g.clearGroups();
    const u = partData( g );
    const index = g.getIndex();
    if (looks == null || looks.length == 0 || u == null || index == null) return plain;
    const names = u.names, faces = u.face;
    // each face's style: the last material over it, and every paint over it in order
    const styleOf = new Map<string, Style>();
    for (const l of looks) for (const f of l.faces) {
        const s = styleOf.get( f ) ?? { material : null, paint : [] };
        if (l.kind == "material") s.material = l.values; else s.paint.push( l );
        styleOf.set( f, s );
    }
    const keyOf = ( s : Style | undefined ) => s == null ? "" : JSON.stringify( [s.material, s.paint.map( p => p.values )] );
    const faceKey = names.map( n => keyOf( styleOf.get( n ) ) );
    const keys = [...new Set( faceKey )];
    // the triangles in groups, a group per style
    const tri = faces.length, idx = index.array, order = Array.from( { length : tri }, ( _, t ) => t );
    const k = ( t : number ) => keys.indexOf( faceKey[faces[t] ?? 0] ?? "" );
    const rank = order.map( k );
    const at = ( t : number ) => rank[t] ?? 0;
    order.sort( (a, b) => at( a ) - at( b ) || a - b );
    const out = new Uint32Array( idx.length ), face = new Uint32Array( tri );
    order.forEach( ( t, i ) => { out[3 * i] = idx[3 * t] ?? 0; out[3 * i + 1] = idx[3 * t + 1] ?? 0; out[3 * i + 2] = idx[3 * t + 2] ?? 0; face[i] = faces[t] ?? 0; } );
    g.setIndex( new THREE.BufferAttribute( out, 1 ) );
    u.face = face;
    if (g.boundingBox == null) g.computeBoundingBox();
    const box = g.boundingBox ?? new THREE.Box3();
    const mats : Array<THREE.Material> = keys.map( key => {
        const style = key == "" ? undefined : styleOf.get( names[faceKey.indexOf( key )] ?? "" );
        return style == null ? plain : material( style, box, fallback, svg );
    } );
    let start = 0;
    keys.forEach( ( _, m ) => { const n = order.filter( t => at( t ) == m ).length; g.addGroup( start * 3, n * 3, m ); start += n; } );
    kept.looks = mats.filter( m => m !== plain );
    return mats;
}

// a face's name without the piece the exact part may split it into ("base.+z#2": "base.+z")
const wholeFace = ( name : string ) : string => name.replace( /#\d+$/, "" );

/**
 * The looks of a part drawn by rays (#650, slice 5): each face of each leaf (named as the built part names it, by
 * `RayPlan.faces`) given the style the scene's looks give that face, as `dress` takes them (its last material, every paint
 * over it in order). A look's face split into pieces by the exact part ("base.+z#2") covers the ray's whole face
 * ("base.+z"). Faces that wear the same are given one style.
 *
 * @param faces each leaf's face names
 * @param looks the scene's looks (by the built part's face names)
 * @returns the styles, and for each leaf the index of each face's style (-1: no look, the plain material)
 */
export function lookStyles( faces : ReadonlyArray<ReadonlyArray<string>>, looks : ReadonlyArray<DrawLook> ) : { styles : Array<LookStyle>, of : Array<Array<number>> } {
    const byName = new Map<string, Style>();
    for (const l of looks) for (const f of new Set( l.faces.map( wholeFace ) )) {
        const s = byName.get( f ) ?? { material : null, paint : [] };
        if (l.kind == "material") s.material = l.values; else s.paint.push( l );
        byName.set( f, s );
    }
    const styles : Array<LookStyle> = [], keys = new Map<string, number>();
    const of = faces.map( names => names.map( n => {
        const s = byName.get( wholeFace( n ) );
        if (s == null) return -1;
        const key = JSON.stringify( [s.material, s.paint.map( p => [p.kind, p.values] )] );
        let i = keys.get( key );
        if (i == null) { i = styles.length; styles.push( s ); keys.set( key, i ); }
        return i;
    } ) );
    return { styles, of };
}
