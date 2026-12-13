import { VIEW_NORMAL_LENGTH_TOL } from "../core/Constants.js";
import { GLTF } from "../scene/Gltf.js";
import type { Gltf, GltfExtras, GltfMaterial, GltfMesh, GltfNode, GltfPrimitive } from "../scene/Gltf.js";
import { MODEL_FRAME, Pack, SCENE_VERSION, Scenes } from "../scene/Scene.js";
import type { Scene } from "../scene/Scene.js";
import type { LayerKind, View, ViewLayer } from "./Inspect.js";

// An Inspect view as a glTF scene, and back to the arrays a viewer draws (#194, D-13, PD-17). The scene layer sits below
// `view` and knows nothing of Inspect, so this is the one function that turns a View into a scene (reading 3 of the
// owner's comment of 2026-12-10 on #194, issuecomment-7601860089). Every field of a View has its place in the glTF;
// docs/scene.md lists them. The glTF objects follow the glTF 2.0 Specification (The Khronos Group, 2021): a node per layer
// with a mesh of one primitive (POINTS, LINES or TRIANGLES), custom attributes that start with "_" for what glTF has no
// semantic for, and our own data in `extras` under the one key "nurbs-ts".

export { VIEW_NORMAL_LENGTH_TOL }; // named in core/Constants (#297): how far from 1 a view normal's length may be for NORMAL

/**
 * The value a non-finite number of a float attribute is written as, glTF having no NaN: the lowest float32
 * (-3.4028234663852886e38), which no field of a view reaches. It is named in the primitive's extras too, and read back as NaN.
 */
const NO_DATA = -3.4028234663852886e38;
// the most a float32 holds exactly as an integer: every item index below 2^24 (pick lists are float accessors, glTF having no signed 32-bit integers)
const MAX_PICK = 1 << 24;
// our data inside any extras
const NS = "nurbs-ts";

/** One scalar field of a layer as `ViewScene.read` gives it: the values (NaN where the view's were not finite), their unit, and whether the field is symmetric about 0. */
export interface ViewSceneField {
    values : Float32Array;
    unit : string;
    symmetric : boolean;
}

/** One layer as `ViewScene.read` gives it: the arrays the viewer draws (the form `viewer/worker.ts` posts today, `pick` now a Float32Array). */
export interface ViewSceneLayer {
    name : string;
    kind : LayerKind;
    color : string;
    visible : boolean;
    dashed : boolean;
    itemColors : boolean;
    /** Positions, x, y, z in a row: a Float32Array equal to `Math.fround` of the view's numbers. */
    pos : Float32Array;
    /** The segment or triangle indices; null when the layer has none (points, or lines and triangles taken in order). */
    idx : Uint32Array | null;
    /** The item index of each segment or triangle, as float32 (exact below 2^24); null when the layer has none. */
    pick : Float32Array | null;
    /** The normals, three per vertex (NaN where the view's were not finite); null when the layer has none. */
    nrm : Float32Array | null;
    fields : { [name : string] : ViewSceneField };
}

/** One pickable item as `ViewScene.read` gives it. */
export interface ViewSceneItem {
    label : string;
    type : string;
    facts : Array<[string, string]>;
    overlay : Array<ViewSceneLayer>;
}

/** A view as `ViewScene.read` gives it. */
export interface ViewSceneRead {
    title : string;
    kind : View["kind"];
    facts : Array<[string, string]>;
    layers : Array<ViewSceneLayer>;
    items : Array<ViewSceneItem>;
}

const KINDS : ReadonlyArray<LayerKind> = ["points", "lines", "mesh"];
const MODES : { [kind : string] : number } = { points : GLTF.POINTS, lines : GLTF.LINES, mesh : GLTF.TRIANGLES };
const VIEW_KINDS : ReadonlyArray<string> = ["curve", "surface", "brep", "mesh"];

// the three numbers' float32 values, and the length of the vector they make
const lengthOf = ( n : Float32Array, i : number ) => Math.sqrt( n[3 * i] * n[3 * i] + n[3 * i + 1] * n[3 * i + 1] + n[3 * i + 2] * n[3 * i + 2] );

const ours = ( o : { extras? : GltfExtras } | undefined ) : GltfExtras => {
    const e = o?.extras?.[NS];
    return typeof e == "object" && e != null && !Array.isArray( e ) ? e as GltfExtras : {};
};

const isFacts = ( f : unknown ) : f is Array<[string, string]> =>
    Array.isArray( f ) && f.every( x => Array.isArray( x ) && x.length == 2 && typeof x[0] == "string" && typeof x[1] == "string" );

/**
 * An Inspect view as a glTF scene, and a scene back to what the viewer draws. Static members only.
 *
 * The scene of a view is the model frame (`MODEL_FRAME`, as every scene has) with a node per layer under it, in the
 * view's order, named for the layer. A layer's mesh has one primitive, POINTS, LINES or TRIANGLES, with POSITION, and
 * NORMAL (or `_VIEW_NORMAL`, see `VIEW_NORMAL_LENGTH_TOL`), `_FIELD_n` for its fields, and the layer's colour as its
 * material, so any glTF viewer shows the view. What glTF cannot hold goes in the extras: the title, kind, facts and items
 * of the view in the scene's, and the layer's kind, colour, `visible`, `dashed` and `itemColors` in the node's. The
 * overlay layers of the items are nodes of their own that no scene tree reaches.
 *
 * Limits: hidden layers are drawn by a generic viewer (KHR_node_visibility is not used); a layer with no vertices, or
 * with indices that are an empty list, is a node with no mesh and is read back empty; where a layer's normals are not
 * all unit length they travel as `_VIEW_NORMAL`, which a generic viewer ignores (it then computes its own normals).
 */
export class ViewScene {

    /**
     * The scene of a view. The arrays go in one ArrayBuffer, every one at a multiple of 8 bytes. Positions, normals and
     * fields are float32 (the view's numbers through `Math.fround`), indices UNSIGNED_INT, and `pick` a float32 accessor
     * named by the primitive's extras, one number per segment or triangle (item indices are exact in float32).
     *
     * A non-finite number in a normal or a field is written as -3.4028234663852886e38 (glTF has no NaN), which the
     * primitive's extras name and `read` turns back into NaN. A finite field value or `_VIEW_NORMAL` number that is that
     * marker in float32 is refused, since it would come back as NaN.
     *
     * Refuses what no viewer could draw, naming the layer and the problem: a non-finite position, positions that are
     * not three per vertex, normals or field values that are not as many as the vertices, indices that are not whole
     * numbers within the vertices or not a multiple of two (lines) or three (triangles), and a pick that is not a
     * whole number below 2^24, and a finite field value or normal number equal to the no-data marker.
     */
    public static of( view : View ) : Scene {
        const pack = new Pack(), materials : Array<GltfMaterial> = [], meshes : Array<GltfMesh> = [];
        const nodes : Array<GltfNode> = [{ name : "model frame", matrix : [...MODEL_FRAME], extras : { [NS] : { frame : true } } }];
        // one node per layer; a node of its own for each overlay layer, none of them in the scene's tree
        const node = ( l : ViewLayer, where : string ) : number => {
            const n : GltfNode = {
                name : l.name,
                extras : { [NS] : { layer : { kind : l.kind, color : l.color, visible : l.visible, dashed : !!l.dashed, itemColors : !!l.itemColors } } }
            };
            const prim = ViewScene.primitive( l, where, pack, materials );
            if (prim != null) { n.mesh = meshes.length; meshes.push( { name : l.name, primitives : [prim] } ); }
            nodes.push( n );
            return nodes.length - 1;
        };
        const top = view.layers.map( ( l, i ) => node( l, `layer ${i} "${l.name}"` ) );
        if (top.length > 0) nodes[0].children = top;
        const items = view.items.map( ( it, i ) => ( {
            label : it.label, type : it.type, facts : structuredClone( it.facts ),
            overlay : it.overlay.map( ( l, j ) => node( l, `item ${i} overlay ${j} "${l.name}"` ) )
        } ) );
        const gltf : Gltf = {
            asset : { version : "2.0", generator : "nurbs-ts", extras : { [NS] : { version : SCENE_VERSION } } },
            scene : 0,
            scenes : [{ nodes : [0], extras : { [NS] : { title : view.title, kind : view.kind, facts : structuredClone( view.facts ), items } } }],
            nodes,
            ...(meshes.length > 0 ? { meshes } : {}),
            ...(materials.length > 0 ? { materials } : {}),
            ...(pack.accessors.length > 0 ? { accessors : pack.accessors, bufferViews : pack.views, buffers : [{ byteLength : pack.byteLength() }] } : {})
        };
        return { gltf, buffers : pack.accessors.length > 0 ? [pack.buffer()] : [] };
    }

    // the primitive of a layer (null when it draws nothing), its accessors added to the pack
    private static primitive( l : ViewLayer, where : string, pack : Pack, materials : Array<GltfMaterial> ) : GltfPrimitive | null {
        const refuse = ( why : string ) : never => { throw new Error( `ViewScene.of: ${where}: ${why}` ); };
        if (!KINDS.includes( l.kind )) refuse( `the kind "${String( l.kind )}" is not points, lines or mesh` );
        if (l.positions.length % 3 != 0) refuse( "positions are not three per vertex" );
        const nVert = l.positions.length / 3;
        if (nVert == 0) return null;
        const pos = new Float32Array( l.positions );
        // the box in six numbers, each coordinate read once (`?? NaN` only types the read: the index is in range, and a NaN
        // would be refused as not finite)
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
            const x = pos[i] ?? NaN, y = pos[i + 1] ?? NaN, z = pos[i + 2] ?? NaN;
            if (!Number.isFinite( x )) refuse( `positions[${String( i )}] is not a finite float32 number` );
            if (!Number.isFinite( y )) refuse( `positions[${String( i + 1 )}] is not a finite float32 number` );
            if (!Number.isFinite( z )) refuse( `positions[${String( i + 2 )}] is not a finite float32 number` );
            if (x < x0) x0 = x; if (x > x1) x1 = x;
            if (y < y0) y0 = y; if (y > y1) y1 = y;
            if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
        const min = [x0, y0, z0], max = [x1, y1, z1];
        const per = l.kind == "lines" ? 2 : l.kind == "mesh" ? 3 : 1;
        const indexed = l.indices != null && l.indices.length > 0;
        if (l.indices != null && l.indices.length == 0 && l.kind != "points") return null; // no segment or triangle: nothing to draw
        let index : Uint32Array | null = null;
        if (indexed) {
            if (l.indices!.length % per != 0) refuse( `indices are not ${per} per ${l.kind == "lines" ? "segment" : l.kind == "mesh" ? "triangle" : "point"}` );
            // each index as the Uint32Array constructor converts it (`>>> 0`), checked against what it was given, in one pass
            const given = l.indices!;
            index = new Uint32Array( given.length );
            for (let i = 0; i < given.length; i++) {
                const x = given[i], u = x >>> 0;
                if (u != x || u >= nVert) refuse( `indices[${i}] is not a whole number below the ${nVert} vertices` );
                index[i] = u;
            }
        } else if (nVert % per != 0) refuse( `${nVert} vertices are not ${per} per ${l.kind == "lines" ? "segment" : "triangle"} and the layer has no indices` );

        const attributes : { [semantic : string] : number } = {};
        const array = ( data : Float32Array, type : string, withBounds? : boolean ) => pack.accessor( {
            bufferView : pack.view( data, GLTF.ARRAY_BUFFER ), componentType : GLTF.FLOAT, count : data.length / GLTF.COMPONENTS[type], type,
            ...(withBounds ? { min, max } : {})
        } );
        attributes["POSITION"] = array( pos, "VEC3", true );

        const extras : GltfExtras = {};
        if (l.normals != null && l.normals.length > 0) {
            if (l.normals.length != l.positions.length) refuse( `${l.normals.length} normal numbers for ${nVert} vertices` );
            const nrm = new Float32Array( l.normals );
            let unit = true;
            for (let i = 0; i < nVert && unit; i++) { const len = lengthOf( nrm, i ); unit = Number.isFinite( len ) && Math.abs( len - 1 ) < VIEW_NORMAL_LENGTH_TOL; }
            if (unit) attributes["NORMAL"] = array( nrm, "VEC3" );
            else {
                for (let i = 0; i < nrm.length; i++) if (nrm[i] == NO_DATA) refuse( `normals[${i}] is ${l.normals[i]}, the marker of no data, which would read back as NaN` );
                attributes["_VIEW_NORMAL"] = array( nrm.map( x => Number.isFinite( x ) ? x : NO_DATA ), "VEC3" );
                extras["noData"] = NO_DATA;
            }
        }
        const fields = Object.entries( l.fields ?? {} );
        if (fields.length > 0) {
            extras["fields"] = fields.map( ( [name, f], n ) => {
                if (f.values.length != nVert) refuse( `field "${name}" has ${f.values.length} values for ${nVert} vertices` );
                // a finite value that is the marker once in float32 would read back as NaN: refused, never changed; a value
                // that is not finite in float32 is written as the marker. One plain loop: Float32Array.from with a mapping
                // function was two thirds of the viewer's scene time (02-08 on #194)
                const values = f.values, out = new Float32Array( nVert );
                for (let i = 0; i < nVert; i++) {
                    const x = values[i], r = Math.fround( x );
                    if (r == NO_DATA) refuse( `field "${name}" value ${i} is ${x}, the marker of no data, which would read back as NaN` );
                    out[i] = Number.isFinite( r ) ? x : NO_DATA;
                }
                attributes[`_FIELD_${n}`] = array( out, "SCALAR" );
                return { name, unit : f.unit, symmetric : f.symmetric };
            } );
            extras["noData"] = NO_DATA;
        }
        if (l.pick != null && l.pick.length > 0) {
            const given = l.pick, pick = new Float32Array( given.length );
            for (let i = 0; i < given.length; i++) {
                const x = given[i];
                if (!Number.isInteger( x ) || Math.abs( x ) >= MAX_PICK) refuse( `pick[${i}] is not a whole number below 2^24` );
                pick[i] = x;
            }
            extras["pick"] = pack.accessor( { bufferView : pack.view( pick ), componentType : GLTF.FLOAT, count : pick.length, type : "SCALAR", name : "pick" } );
        }
        const prim : GltfPrimitive = { attributes, mode : MODES[l.kind] };
        if (index != null) prim.indices = pack.accessor( { bufferView : pack.view( index, GLTF.ELEMENT_ARRAY_BUFFER ), componentType : GLTF.UNSIGNED_INT, count : index.length, type : "SCALAR" } );
        const rgb = Scenes.linearColor( l.color );
        const material : GltfMaterial = { name : l.name, pbrMetallicRoughness : { ...(rgb != null ? { baseColorFactor : [...rgb, 1] } : {}), metallicFactor : 0, roughnessFactor : 1 }, extras : { [NS] : { color : l.color } } };
        if (l.kind == "mesh") material.doubleSided = true; // surfaces are seen from both sides
        materials.push( material );
        prim.material = materials.length - 1;
        if (Object.keys( extras ).length > 0) prim.extras = { [NS]: extras };
        return prim;
    }

    /**
     * The view of a scene `ViewScene.of` wrote, in the form `viewer/worker.ts` posts today: `title`, `kind`, `facts`,
     * `layers` and `items`, each layer with `pos` (Float32Array), `idx` (Uint32Array or null), `pick` (Float32Array or
     * null), `nrm` (Float32Array or null) and `fields` with `values`, `unit` and `symmetric`. The arrays are views of the
     * scene's buffer (nothing is copied), except a normal list or a field that held a non-finite number, which is copied
     * once to put NaN back. A layer with no mesh reads back with empty arrays.
     *
     * The nodes of parts (`extras["nurbs-ts"].part`, which `Scenes.merge` puts after a view) are not layers and are passed by.
     * Refuses a scene that is not a view (no view data in the scene's extras, or a node with no layer data), one written
     * by a newer version of the scene's conventions, and an accessor `Scenes.array` refuses.
     */
    public static read( scene : Scene ) : ViewSceneRead {
        const g = scene.gltf, version = ours( g.asset )["version"];
        if (typeof version == "number" && version > SCENE_VERSION) throw new Error( `ViewScene.read: the scene is version ${version}; this reader knows up to ${SCENE_VERSION}` );
        const v = ours( g.scenes?.[g.scene ?? 0] );
        if (typeof v["title"] != "string" || !VIEW_KINDS.includes( v["kind"] as string ) || !isFacts( v["facts"] ) || !Array.isArray( v["items"] ))
            throw new Error( "ViewScene.read: the scene holds no view (its extras have no title, kind, facts and items)" );
        const root = g.nodes?.[g.scenes?.[g.scene ?? 0]?.nodes?.[0] ?? 0];
        // (a part that Scenes.merge put after the view, under the same frame, is no layer: Scenes.parts reads it)
        const layers = ( root?.children ?? [] ).filter( n => ours( g.nodes?.[n] )["part"] !== true ).map( n => ViewScene.layer( scene, n ) );
        const items = ( v["items"] as Array<GltfExtras> ).map( ( it, i ) => {
            if (typeof it["label"] != "string" || typeof it["type"] != "string" || !isFacts( it["facts"] ) || !Array.isArray( it["overlay"] ))
                throw new Error( `ViewScene.read: item ${i} of the scene's extras is not a label, type, facts and overlay` );
            return { label : it["label"], type : it["type"], facts : structuredClone( it["facts"] ), overlay : (it["overlay"] as Array<number>).map( n => ViewScene.layer( scene, n ) ) };
        } );
        return { title : v["title"] as string, kind : v["kind"] as View["kind"], facts : structuredClone( v["facts"] as Array<[string, string]> ), layers, items };
    }

    // the layer of a node
    private static layer( scene : Scene, n : number ) : ViewSceneLayer {
        const g = scene.gltf, node = g.nodes?.[n], meta = ours( node )["layer"] as GltfExtras | undefined;
        if (node == null || meta == null || typeof meta != "object") throw new Error( `ViewScene.read: node ${n} holds no layer` );
        const kind = meta["kind"] as LayerKind;
        if (!KINDS.includes( kind ) || typeof meta["color"] != "string" || typeof meta["visible"] != "boolean")
            throw new Error( `ViewScene.read: node ${n} (${node.name ?? ""}) has a layer record that is not a kind, a colour and visible` );
        const out : ViewSceneLayer = {
            name : node.name ?? "", kind, color : meta["color"], visible : meta["visible"], dashed : meta["dashed"] === true, itemColors : meta["itemColors"] === true,
            pos : new Float32Array( 0 ), idx : null, pick : null, nrm : null, fields : {}
        };
        const prim = node.mesh != null ? g.meshes?.[node.mesh]?.primitives[0] : undefined;
        if (prim == null) { if (kind != "points") out.idx = new Uint32Array( 0 ); return out; }
        const floats = ( accessor : number, what : string ) : Float32Array => {
            const a = Scenes.array( scene, accessor );
            if (!(a instanceof Float32Array)) throw new Error( `ViewScene.read: node ${n} (${node.name ?? ""}): ${what} is not float32` );
            return a;
        };
        // the copy that puts NaN back, made only when the array holds the no-data value
        const restored = ( a : Float32Array, noData : number ) : Float32Array => a.includes( noData ) ? a.map( x => x == noData ? NaN : x ) : a;
        const meta2 = ours( prim ), noData = typeof meta2["noData"] == "number" ? meta2["noData"] : NO_DATA;
        out.pos = floats( prim.attributes["POSITION"], "POSITION" );
        if (prim.indices != null) {
            const i = Scenes.array( scene, prim.indices );
            out.idx = i instanceof Uint32Array ? i : Uint32Array.from( i );
        }
        if (prim.attributes["NORMAL"] != null) out.nrm = floats( prim.attributes["NORMAL"], "NORMAL" );
        else if (prim.attributes["_VIEW_NORMAL"] != null) out.nrm = restored( floats( prim.attributes["_VIEW_NORMAL"], "_VIEW_NORMAL" ), noData );
        if (typeof meta2["pick"] == "number") out.pick = floats( meta2["pick"], "pick" );
        const fields = Array.isArray( meta2["fields"] ) ? meta2["fields"] as Array<GltfExtras> : [];
        out.fields = Object.fromEntries( fields.map( ( f, k ) => [f["name"] as string, {
            values : restored( floats( prim.attributes[`_FIELD_${k}`], `_FIELD_${k}` ), noData ), unit : f["unit"] as string, symmetric : f["symmetric"] === true
        }] ) );
        return out;
    }
}
