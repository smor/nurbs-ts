// The looks of a ray view's part (#650, slice 5): the texture the ray program reads each face's look from, and what those
// looks use, which the program is compiled for. No WebGL here (a test reads it in Node).
import * as THREE from "three";
import { LOOK_LAYERS, LOOK_NO_SVG, MOTIF_NONE, layerKind, lookFunctions, lookStyles } from "./Looks.js";
import { SVG_GLSL } from "./SvgMotifs.js";
import type { SvgAtlas } from "./SvgMotifs.js";
import type { DrawLook, DrawMaterial } from "./Types.js";

/**
 * The rows of the looks' texture (`lookData`): a row of each leaf's first face and face count, a row of each face's style
 * plus one (0: none), then a column per style: its material's colour (linear, alpha 1 when it has a material), its
 * roughness, metalness, glaze and grain, its number of paint layers, and two rows per layer (colour and motif; from, to,
 * repeats); last, a row of each leaf's own box for its paint (`LOOK_BOX_ROW`: a shelf's piece, #650 slice 6: centre x, y,
 * bottom, top; top not above bottom when the leaf has none, and the box given to `looks` places its paint).
 */
/** A leaf's box (mm), as `RayView`'s `RayBox`, which imports this module. */
type LeafBox = { min : readonly [number, number, number], max : readonly [number, number, number] };
export const LOOK_BOX_ROW = 5 + 2 * LOOK_LAYERS, LOOK_ROWS = LOOK_BOX_ROW + 1;

/**
 * What the looks of a plan's faces use, which the ray program is compiled for (#650, slice 5): any look at all, a glaze
 * (three's clear coat), a grain, the most paint layers a face wears, and the motif numbers drawn (any past `MOTIF_NONE`
 * meaning SVG motifs). A part that wears none of these compiles none of their code, and the program is drawn no slower
 * than slice 4's plain one where its looks are plain; a look that adds one compiles the program again, in the background.
 */
export interface LookFeatures { looked : boolean; coat : boolean; grain : boolean; layers : number; kinds : Array<number> }
export const PLAIN_FEATURES : LookFeatures = { looked : false, coat : false, grain : false, layers : 0, kinds : [] };
/** The features as a program's key (`featureKey`), and as its defines (`featureDefines`). */
export const featureKey = ( f : LookFeatures ) : string => f.looked ? ` looks ${f.coat ? "c" : ""}${f.grain ? "g" : ""}${String( f.layers )} ${f.kinds.join( "," )}` : "";
export const featureDefines = ( f : LookFeatures ) : string => (f.looked ? "#define RAY_LOOKS\n" : "") + (f.grain ? "#define RAY_GRAIN\n" : "") + `#define RAY_LAYERS ${String( f.layers )}\n`;

/**
 * The looks' texture for a plan's faces (`LOOK_ROWS` rows; see there), its width, and what its looks use; `leafBoxes`,
 * each leaf's own box for its paint on a shelf (none: the part's box places every leaf's).
 * Colours are linear, as three's materials take a CSS colour (`THREE.Color`).
 */
export function lookData( faces : ReadonlyArray<ReadonlyArray<string>>, looks : ReadonlyArray<DrawLook>, plain : DrawMaterial, svg : SvgAtlas, leafBoxes : ReadonlyArray<LeafBox | null> = [] ) : { data : Float32Array, width : number, features : LookFeatures } {
    const { styles, of } = lookStyles( faces, looks );
    const total = faces.reduce( ( n, f ) => n + f.length, 0 ), width = Math.max( 1, faces.length, total, styles.length );
    const data = new Float32Array( 4 * width * LOOK_ROWS );
    const put = ( column : number, row : number, v : ArrayLike<number> ) => { for (let k = 0; k < v.length; k++) data[4 * (row * width + column) + k] = v[k] ?? 0; };
    let first = 0;
    leafBoxes.forEach( ( b, leaf ) => { if (b != null && leaf < width) put( leaf, LOOK_BOX_ROW, [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.min[2], b.max[2]] ); } );
    of.forEach( ( fs, leaf ) => {
        put( leaf, 0, [first, fs.length] );
        fs.forEach( ( st, f ) => { put( first + f, 1, [st + 1] ); } );
        first += fs.length;
    } );
    const colour = ( c : number | string | undefined, or : string ) => { const k = new THREE.Color( String( c ?? or ) ); return [k.r, k.g, k.b]; };
    const f : LookFeatures = { looked : styles.length > 0, coat : false, grain : false, layers : 0, kinds : [] }, kinds = new Set<number>();
    styles.forEach( ( st, i ) => {
        const v = st.material;
        if (v != null) {
            if (Number( v.clearcoat ?? 0 ) > 0) f.coat = true;
            if (Number( v.grain ?? 0 ) > 0) f.grain = true;
            put( i, 2, [...colour( v.color, plain.color ), 1] );
            put( i, 3, [Number( v.roughness ?? plain.roughness ), Number( v.metalness ?? plain.metalness ), Number( v.clearcoat ?? 0 ), Number( v.grain ?? 0 )] );
        }
        const layers = st.paint.slice( -LOOK_LAYERS );
        put( i, 4, [layers.length] );
        f.layers = Math.max( f.layers, layers.length );
        layers.forEach( ( l, k ) => {
            const kind = layerKind( l, svg );
            // every number the texture holds is compiled in (an SVG whose atlas has no canvas is drawn as a band, 0), the SVG
            // motifs as one (their cells' numbers change as SVGs come and go, not their code); and an SVG motif's code whether
            // or not its cell is drawn yet
            kinds.add( kind > MOTIF_NONE ? MOTIF_NONE + 1 : kind );
            if (l.kind != "band" && String( l.values.motif ) == "svg") kinds.add( MOTIF_NONE + 1 );
            put( i, 5 + 2 * k, [...colour( l.values.color, "#000000" ), kind] );
            put( i, 6 + 2 * k, [Number( l.values.from ?? 0 ), Number( l.values.to ?? 0 ), Math.max( 1, Math.round( Number( l.values.count ?? 1 ) ) )] );
        } );
    } );
    f.kinds = [...kinds].sort( ( a, b ) => a - b );
    return { data, width, features : f };
}


/**
 * The looks' GLSL the ray program is compiled with, for the features `f`: the SVG motifs' functions where a look draws one
 * (else `LOOK_NO_SVG`), and the looks' functions for the motifs worn (`lookFunctions`), none where no face wears a look.
 */
export function lookGlsl( f : LookFeatures ) : string {
    return `${f.kinds.some( k => k > MOTIF_NONE ) ? SVG_GLSL : LOOK_NO_SVG}\n${f.looked ? lookFunctions( new Set( f.kinds ) ) : ""}`;
}
