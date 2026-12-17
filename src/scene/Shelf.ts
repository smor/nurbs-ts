import { Scenes } from "./Scene.js";
import type { Scene } from "./Scene.js";
import type { GltfNode, GltfPrimitive } from "./Gltf.js";
import { GLTF } from "./Gltf.js";

// The shelf (#194, the owner's decisions of 2026-12-03 and 2026-12-09): every output of a graph shown at once, side by
// side, as in a museum case, laid out on a glTF scene's part nodes. Moved here from editor/shelf.ts unchanged in its
// arithmetic, so the editor lays parts out exactly as before; the layout is written where glTF puts it, a `translation`
// on each part's node. Pure: no DOM, no three.js, no engine.
//
// A document may say where each output goes (`view.shelf`): rows (top to bottom) and columns (left to right) by key,
// and `place[output] = [rowKey, columnKey]`. Without it, outputs fill a grid in their order. Each row is as tall as
// its tallest piece, each column as wide as its widest, so pieces of very different sizes keep their true scale.

/** Where the document puts its outputs on the shelf. */
export interface ShelfSpec {
    rows : Array<{ key : string, label : string, note? : string }>;
    columns : Array<{ key : string, label : string }>;
    place : { [output : string] : [string, string] };
}

/** A piece's box, as built: x and y across, z up (mm, the model frame's units). */
export interface Box { min : [number, number, number], max : [number, number, number] }

/**
 * The layout: how far to move each piece, and where the row and column labels go. Each piece of `move` is an own key
 * (written with `define`), so a piece named `__proto__` (or `constructor`) is a key like any other.
 */
export interface ShelfLayout {
    move : { [output : string] : [number, number, number] };
    rows : Array<{ label : string, note? : string, z : number, height : number }>;
    columns : Array<{ label : string, x : number, width : number }>;
    size : [number, number];
}

/** The gap between pieces, as a share of the largest piece's size, and never under `minGap` (mm). */
export const GAP = 0.25;

/**
 * Lays the pieces out: each centred in its column on x and y, standing on its row's floor. Rows go down the z axis
 * from z = 0 (the first row is on top), columns along +x. Pieces with no place, or whose row or column is not in
 * `spec`, go after the last row, in a row of their own. Pieces are taken in the order of `boxes`: a `Map`'s insertion
 * order, or a record's keys (where JavaScript puts integer-like names such as "10" and "2" first, in numeric order;
 * pass a `Map` to keep another order, as `arrange` does with the scene's).
 *
 * @param boxes each piece's box, by its output's name
 * @param spec where the document puts its outputs, or null for a grid in their order
 * @param minGap the smallest gap between pieces, mm
 */
export function layout( boxes : { [output : string] : Box } | ReadonlyMap<string, Box>, spec : ShelfSpec | null, minGap = 5 ) : ShelfLayout {
    const entries : Array<[string, Box]> = boxes instanceof Map ? [...(boxes as ReadonlyMap<string, Box>)] : Object.entries( boxes as { [output : string] : Box } );
    const names = entries.map( e => e[0] );
    const size = ( b : Box ) : [number, number, number] => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
    const largest = Math.max( 1, ...entries.map( e => Math.max( ...size( e[1] ) ) ) );
    const gap = Math.max( minGap, GAP * largest );
    let rows : Array<{ key : string, label : string, note? : string }>, columns : Array<{ key : string, label : string }>;
    // (by name, in a Map: a name such as "__proto__" is a key like any other)
    const at = new Map<string, [number, number]>();
    if (spec != null) {
        rows = spec.rows.slice(); columns = spec.columns.slice();
        const place : { [output : string] : [string, string] | undefined } = spec.place, extra : Array<string> = [];
        for (const n of names) {
            // (own keys only: "constructor" or "__proto__" must not find Object.prototype's)
            const p = Object.prototype.hasOwnProperty.call( place, n ) ? place[n] : undefined;
            const r = p == null ? -1 : rows.findIndex( x => x.key == p[0] ), c = p == null ? -1 : columns.findIndex( x => x.key == p[1] );
            if (r < 0 || c < 0) extra.push( n ); else at.set( n, [r, c] );
        }
        if (extra.length > 0) {
            rows.push( { key : "", label : "" } );
            extra.forEach( ( n, i ) => {
                while (columns.length <= i) columns.push( { key : "", label : "" } );
                at.set( n, [rows.length - 1, i] );
            } );
        }
    } else {
        const k = Math.max( 1, Math.ceil( Math.sqrt( names.length ) ) );
        rows = Array.from( { length : Math.ceil( names.length / k ) }, () => ({ key : "", label : "" }) );
        columns = Array.from( { length : Math.min( k, names.length ) }, () => ({ key : "", label : "" }) );
        names.forEach( ( n, i ) => { at.set( n, [Math.floor( i / k ), i % k] ); } );
    }
    // every piece has its cell: [row, column, box], in the order of names
    const cells : Array<[string, number, number, Box]> = [];
    for (const [n, b] of entries) {
        const p = at.get( n );
        if (p == null) throw new Error( `Shelf.layout: "${n}" was given no place` );
        cells.push( [n, p[0], p[1], b] );
    }
    const height = rows.map( () => 0 ), width = columns.map( () => 0 );
    // (a cell's row and column are rows' and columns' indices, so these reads are in bounds)
    const of = ( a : ReadonlyArray<number | undefined>, i : number ) : number => {
        const v = a[i];
        if (v == null) throw new Error( `Shelf.layout: no row or column ${String( i )}` );
        return v;
    };
    for (const [, r, c, b] of cells) {
        const s = size( b );
        height[r] = Math.max( of( height, r ), s[2] );
        width[c] = Math.max( of( width, c ), s[0], s[1] );
    }
    // empty rows and columns (no piece built yet) keep a little room, so the grid does not jump much as pieces arrive
    const xs : Array<number> = [], zs : Array<number> = [];
    let x = 0;
    for (const w of width) { xs.push( x ); x += (w || largest * 0.3) + gap; }
    let z = 0;
    for (const h of height) { z -= (h || largest * 0.3); zs.push( z ); z -= gap; }
    const move : ShelfLayout["move"] = {};
    for (const [n, r, c, b] of cells) {
        const cx = of( xs, c ) + (of( width, c ) || largest * 0.3) / 2;
        define( move, n, [cx - (b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, of( zs, r ) - b.min[2]] );
    }
    return {
        move,
        rows : rows.map( ( r, i ) => ({ label : r.label, ...(r.note != null ? { note : r.note } : {}), z : of( zs, i ), height : of( height, i ) || largest * 0.3 }) ),
        columns : columns.map( ( c, i ) => ({ label : c.label, x : of( xs, i ), width : of( width, i ) || largest * 0.3 }) ),
        size : [x - gap, -(z + gap)],
    };
}

// sets a record's own key, even "__proto__" (an assignment would set the record's prototype instead)
function define<T>( record : { [key : string] : T }, key : string, value : T ) : void {
    Object.defineProperty( record, key, { value, enumerable : true, writable : true, configurable : true } );
}

// the scene's own key in a glTF object's extras (as in Scene.ts)
const NS = "nurbs-ts";
const isPart = ( n : GltfNode ) => { const e = n.extras?.[NS]; return typeof e == "object" && e != null && (e as { part? : unknown }).part === true; };
const isFaces = ( p : GltfPrimitive ) => {
    const e = p.extras?.[NS], role = typeof e == "object" && e != null ? (e as { role? : unknown }).role : undefined;
    return (p.mode ?? GLTF.TRIANGLES) == GLTF.TRIANGLES && role != "edges" && role != "seams";
};

/**
 * Each part's box in a scene, as the shelf lays it out (#194, SCN-03): its `bounds` as `Scenes.parts` gives it (the
 * POSITION accessor's min and max, the box of the drawn vertices), read without reading the part's arrays, by its
 * node's name (each an own key, "__proto__" included), and `order`, their names in the scene's order (a record lists integer-like
 * names first); a part with no triangles has none and is listed in `empty`. `Shelf.layout` on these boxes, as a `Map`
 * in `order`, is the layout `arrange` writes, so a view that receives its parts one at a time can read each part's box
 * once, when it arrives, and lay them all out again without merging their scenes (the editor's shelf, whose merge of
 * every part on every arrival grew with the square of their number). Refuses a part node with a `matrix`, a `rotation`
 * or a `scale` (its box in the model frame would not be its bounds), and two parts of one name.
 *
 * @param scene a scene with parts (one part's scene from the engine, or several merged)
 */
function boxes( scene : Scene ) : { boxes : { [output : string] : Box }, order : Array<string>, empty : Array<string> } {
    const { boxes : b, empty } = partBoxes( scene, scene.gltf );
    const record : { [output : string] : Box } = {};
    for (const [n, box] of b) define( record, n, box );
    return { boxes : record, order : [...b.keys()], empty };
}

// the part nodes of a glTF (this scene's, or the copy arrange writes into), each with its box, in the scene's order
// (a Map, not a record: it keeps that order for names such as "10" and "2", and takes "__proto__" as any name)
function partBoxes( scene : Scene, gltf : Scene["gltf"] ) : { boxes : Map<string, Box>, at : Map<string, GltfNode>, empty : Array<string> } {
    // (a node's index comes from the file, so it may name no node)
    const nodes : ReadonlyArray<GltfNode | undefined> = gltf.nodes ?? [];
    const found : Array<number> = [], seen = new Set<number>();
    const walk = ( n : number ) => {
        const node = nodes[n];
        if (seen.has( n ) || node == null) return;
        seen.add( n );
        if (isPart( node )) found.push( n );
        for (const c of node.children ?? []) walk( c );
    };
    for (const n of gltf.scenes?.[gltf.scene ?? 0]?.nodes ?? []) walk( n );
    const boxes = new Map<string, Box>(), at = new Map<string, GltfNode>(), empty : Array<string> = [];
    for (const i of found) {
        const node = nodes[i];
        if (node == null) continue; // (found holds only nodes that exist)
        const name = node.name ?? "";
        if (node.matrix != null || node.rotation != null || node.scale != null) throw new Error( `Shelf.arrange: part "${name}" (node ${String( i )}) has a matrix, a rotation or a scale` );
        if (at.has( name ) || empty.includes( name )) throw new Error( `Shelf.arrange: two parts are named "${name}"` );
        const prim = node.mesh != null ? gltf.meshes?.[node.mesh]?.primitives.find( isFaces ) : undefined;
        const pos = prim?.attributes["POSITION"];
        if (pos == null) { empty.push( name ); continue; }
        const a = gltf.accessors?.[pos];
        if (a == null) throw new Error( `Shelf.arrange: part "${name}": accessor ${String( pos )} does not exist` );
        let box : Box;
        const lo : ReadonlyArray<number | undefined> = a.min ?? [], hi : ReadonlyArray<number | undefined> = a.max ?? [];
        const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
        if (lo.length == 3 && hi.length == 3 && x0 != null && y0 != null && z0 != null && x1 != null && y1 != null && z1 != null) box = { min : [x0, y0, z0], max : [x1, y1, z1] };
        else {
            // (a file from another tool may leave them out: the box of the vertices, as Scenes.parts makes it)
            const p = Scenes.array( scene, pos ), min : Box["min"] = [Infinity, Infinity, Infinity], max : Box["max"] = [-Infinity, -Infinity, -Infinity];
            for (const [k, x] of p.entries()) { const c = (k % 3) as 0 | 1 | 2; if (x < min[c]) min[c] = x; if (x > max[c]) max[c] = x; }
            box = { min, max };
        }
        boxes.set( name, box ); at.set( name, node );
    }
    return { boxes, at, empty };
}

/**
 * The shelf's layout of a scene's parts (#194, SCN-03): `layout` on each part's box, written as a `translation` on the
 * part's node. Works on a scene with several parts (`Scenes.merge` of the engine's part replies). Each part's box is
 * its `bounds` as `Scenes.parts` gives it (the POSITION accessor's min and max, the box of the drawn vertices), read
 * without reading the part's arrays; a part with no triangles has none, is left in place and is listed in `empty`.
 *
 * Returns a new scene with the same `buffers` (no byte copied) and a copy of the glTF JSON (`structuredClone`) in which
 * each placed part's node has `translation` = its move, in millimetres under the model frame, every other field of
 * every object kept (extras and extensions included). Parts are laid out in the scene's order. Refuses a part node
 * with a `matrix`, a `rotation` or a `scale` (its box in the model frame would not be its bounds), and two parts of one
 * name; a `translation` already there is replaced.
 *
 * @param scene the scene of the parts
 * @param spec where the document puts its outputs (`view.shelf`), or null for a grid in their order
 */
export function arrange( scene : Scene, spec : ShelfSpec | null ) : { scene : Scene, layout : ShelfLayout, empty : Array<string> } {
    const gltf = structuredClone( scene.gltf ), { boxes, at, empty } = partBoxes( scene, gltf );
    const L = layout( boxes, spec );
    for (const [name, node] of at) {
        const m = Object.prototype.hasOwnProperty.call( L.move, name ) ? L.move[name] : undefined;
        if (m != null) node.translation = [m[0], m[1], m[2]];
    }
    return { scene : { gltf, buffers : scene.buffers.slice() }, layout : L, empty };
}

/** The shelf, as one object for the library's index: `Shelf.layout`, `Shelf.boxes`, `Shelf.arrange` and `Shelf.GAP` (see each). */
export const Shelf = { layout, boxes, arrange, GAP } as const;
