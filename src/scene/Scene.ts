import { Fdlibm } from "../core/Fdlibm.js";
import { GLTF } from "./Gltf.js";
import { BREP_EXTENSIONS, brepAccessorSlots, packBrep, readBrep } from "./Brep.js";
import type { SceneBrep } from "./Brep.js";
import type { Gltf, GltfAccessor, GltfBufferView, GltfExtras, GltfMaterial, GltfMesh, GltfNode, GltfObject, GltfPrimitive, MeshFeatures, StructuralMetadata } from "./Gltf.js";

// The scene (#194, D-20): what is shown, as glTF 2.0 itself. In memory a scene is the glTF JSON and its binary buffers
// as ArrayBuffers, so a worker hands the buffers to a page without copying them (D-11); on disk it is a .glb file, or a
// .gltf file and its .bin. This file imports nothing but core/Fdlibm (a material's colour needs its pow) and the glTF
// types: no engine, no view, no package, no framework (scripts/check-layers.mjs, SCENE_ALLOWED).
//
// Every typed array here is a view of the platform's byte order, which is little-endian on every machine this runs on
// (as test/support/engineHash.cjs says); glTF's is little-endian too, so a view and a file agree. A reader checks it.

/** The version of the scene's own conventions (the parts' layout, the extras under "nurbs-ts"). A reader refuses a higher one. */
export const SCENE_VERSION = 1;

/**
 * The model frame: the matrix of the root node, 16 numbers, column-major. It maps the engine's millimetres to glTF's
 * metres and the engine's z up to glTF's y up (x stays x, y becomes -z, z becomes y), so any glTF viewer shows a part
 * upright and at its size, while every position in the file stays the engine's number.
 */
// A unit conversion, not a tolerance: 1 / 1000 is the same double as the literal 0.001.
const METRES_PER_MM = 1 / 1000;
export const MODEL_FRAME : ReadonlyArray<number> = [METRES_PER_MM, 0, 0, 0, 0, 0, -METRES_PER_MM, 0, 0, METRES_PER_MM, 0, 0, 0, 0, 0, 1];

/**
 * The normal of a vertex whose triangles all have zero area and that the engine gave no exact normal: those triangles
 * draw no pixel, and glTF wants unit normals, so the vertex gets this unit vector (0, 0, 1).
 */
export const NO_NORMAL : readonly [number, number, number] = [0, 0, 1];

/** The key under which the scene keeps its own data inside any glTF `extras`, so it never collides with another tool's. */
const NS = "nurbs-ts";
// the most feature IDs a float32 attribute holds exactly: every integer below 2^24
const MAX_NAMES = 1 << 24;
// the line materials' colours: the trim-edge and seam layers of Inspect (src/view/Inspect.ts COLORS.trim and .seam)
const EDGE_COLOR = "#111827", SEAM_COLOR = "#0891b2";
// The editor's plain look (plainLook in editor/main.tsx: its --solid colour, roughness 0.45, metalness 0.15): what a face wears
// when no look names it, and the value of each field a look lacks. A copy by value, since the scene imports no editor file;
// the test of the scene's materials reads the editor's source for it.
const PLAIN_LOOK : SceneLook = { id : "plain", kind : "material", values : { color : "#8fa7bf", roughness : 0.45, metalness : 0.15 }, faces : [] };
// the alignment of every buffer view (EXT_structural_metadata asks 8; glTF asks 4 for vertex data)
const ALIGN = 8;

/** A scene: the glTF JSON, and its binary buffers as ArrayBuffers (`gltf.buffers[i].byteLength` is `buffers[i].byteLength`; no `uri` in memory). */
export interface Scene {
    gltf : Gltf;
    buffers : Array<ArrayBuffer>;
}

/** A look as the engine sends it: its values, and the names of the faces it covers. */
export interface SceneLook {
    id : string;
    kind : "material" | "band" | "motif";
    values : { [k : string] : number | string };
    faces : Array<string>;
}

/** Lines as arrays: positions (x, y, z in mm) and segment pairs of indices into them. */
export interface SceneLines {
    pos : Float32Array;
    idx : Uint32Array;
}

/**
 * What `Scenes.part` takes: the output's name, its mesh as the engine packs it (positions in mm, three indices and one
 * face index per triangle, the face names, nine normal floats per triangle), its edges and seams, and its looks.
 */
export interface ScenePartInput {
    id : string;
    mesh : { pos : Float32Array, idx : Uint32Array, face : Uint32Array, names : Array<string>, normal : Float32Array, uv? : Float32Array, brepFace? : Uint32Array };
    edges : SceneLines;
    seams : SceneLines;
    looks : Array<SceneLook>;
    /** The part's exact B-rep (#254), written as `KHR_brep` beside the mesh; none when absent. */
    brep? : SceneBrep;
}

/**
 * A part as a reader gets it: typed views of the scene's buffers (copies only where the file's layout cannot be viewed).
 * Positions are in mm in the model frame; normals are unit length; `vertices.face` is each vertex's face index into
 * `names`. `index` lists the triangles' vertices group by group (`groups`, in triangles).
 */
export interface ScenePart {
    id : string;
    /** The node's index in the scene. */
    node : number;
    /** The node's local transform, 16 numbers, column-major, relative to the model frame; the identity when it has none. */
    transform : Array<number>;
    /** The box of the vertices the triangles use, or null without triangles. */
    bounds : { min : [number, number, number], max : [number, number, number] } | null;
    /** The face names, each once, in the order of the face indices. */
    names : Array<string>;
    looks : Array<SceneLook>;
    vertices : { position : Float32Array, normal : Float32Array, face : Float32Array };
    index : Uint32Array;
    /** One group per triangle primitive: where it starts and how many triangles it has, and its material's index (or null). */
    groups : Array<{ start : number, count : number, material : number | null }>;
    /** The engine's exact normal at every triangle corner, 9 floats per triangle in the order of `index`, or null where the scene has none. */
    cornerNormals : Float32Array | null;
    edges : { position : Float32Array, index : Uint32Array } | null;
    seams : { position : Float32Array, index : Uint32Array } | null;
    /**
     * Each vertex's parameters (u, v) on the surface of its face, or null where the scene has none (#254): the
     * `_NURBS_UV` attribute. A vertex on a closed surface's seam has two (u, v), one per side: it keeps the one of the
     * corner that made it, and `cornerUV` has every corner's.
     */
    uv : Float32Array | null;
    /** The (u, v) at every triangle corner, 2 floats per corner in the order of `index`, or null where the scene has none. */
    cornerUV : Float32Array | null;
    /** Each triangle's face of `brep` (whose surface its corners' (u, v) are on), one per triangle in the order of `index` (0xFFFFFFFF: none), or null where the scene has none. */
    brepFace : Uint32Array | null;
    /** The part's exact B-rep (`KHR_brep` on its node), or null where the scene has none. */
    brep : SceneBrep | null;
}

/** The typed arrays an accessor can give. */
export type SceneArray = Float64Array | Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array | Int8Array;

// ---------------------------------------------------------------- helpers

const ours = ( o : GltfObject | undefined ) : GltfExtras => {
    const e = o?.extras?.[NS];
    return typeof e == "object" && e != null ? e as GltfExtras : {};
};

const align = ( n : number ) => Math.ceil( n / ALIGN ) * ALIGN;

const bytesOf = ( a : ArrayBufferView ) => new Uint8Array( a.buffer, a.byteOffset, a.byteLength );

const checkLittleEndian = () => {
    if (new Uint8Array( new Uint32Array( [1] ).buffer )[0] != 1) throw new Error( "Scenes: this platform is not little-endian" );
};

/** A growing binary buffer: every view starts at a multiple of 8 and is zero padded, none overlap. `ViewScene` packs its arrays with it too. */
export class Pack {
    public readonly views : Array<GltfBufferView> = [];
    public readonly accessors : Array<GltfAccessor> = [];
    private readonly pieces : Array<[number, Uint8Array]> = [];
    private size = 0;

    /** Adds the bytes of an array as a buffer view; returns its index. */
    public view( data : ArrayBufferView, target? : number ) : number {
        const at = align( this.size ), bytes = bytesOf( data );
        this.pieces.push( [at, bytes] );
        this.views.push( { buffer : 0, byteOffset : at, byteLength : bytes.byteLength, ...(target != null ? { target } : {}) } );
        this.size = at + bytes.byteLength;
        return this.views.length - 1;
    }

    public accessor( a : GltfAccessor ) : number { this.accessors.push( a ); return this.accessors.length - 1; }

    public byteLength() : number { return this.size; }

    public buffer() : ArrayBuffer {
        const out = new ArrayBuffer( this.size ), u = new Uint8Array( out );
        for (const [at, b] of this.pieces) u.set( b, at );
        return out;
    }
}

// the smallest and largest of each of three components over the used vertices
const boundsOf = ( pos : Float32Array, used : Uint32Array | null ) : { min : Array<number>, max : Array<number> } => {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const n = used != null ? used.length : pos.length / 3;
    for (let i = 0; i < n; i++) {
        const v = used != null ? used[i] : i;
        for (let c = 0; c < 3; c++) {
            const x = pos[3 * v + c];
            if (x < min[c]) min[c] = x;
            if (x > max[c]) max[c] = x;
        }
    }
    return { min, max };
};

const allFinite = ( a : Float32Array, what : string ) => {
    for (let i = 0; i < a.length; i++) if (!Number.isFinite( a[i] )) throw new Error( `Scenes.part: ${what}[${i}] is not finite` );
};

const checkLines = ( l : SceneLines, what : string ) => {
    if (l.idx.length % 2 != 0) throw new Error( `Scenes.part: ${what} indices are not in pairs` );
    if (l.pos.length % 3 != 0) throw new Error( `Scenes.part: ${what} positions are not in threes` );
    const n = l.pos.length / 3;
    for (let i = 0; i < l.idx.length; i++) if (l.idx[i] >= n) throw new Error( `Scenes.part: ${what} index ${i} is out of range` );
    allFinite( l.pos, what + " positions" );
};

// The working arrays of `Scenes.part` (#194): every array it computes on the way to its scene's buffer is a view of one
// of these, grown when a part needs more (they keep the size of the largest part made so far), since `Pack.buffer` copies
// what the scene keeps before `Scenes.part` returns and nothing else holds them. Fresh arrays for each part were about
// 5 MB of ArrayBuffers on each edit of the editor's box sample, made and dropped twice an edit (the result's scene and
// its refined scene), and their collection fell in the next edit; as `Meshes`' working buffers (src/engine/Meshes.ts).
// `Scenes.part` runs to its end without calling itself, so no two parts share them at once.
const WORK = new Map<string, ArrayBuffer>();
type Typed = Int32Array | Uint32Array | Float32Array | Uint8Array;
const work = <T extends Typed>( slot : string, make : new ( b : ArrayBuffer, offset : number, length : number ) => T, bytesPer : number, length : number ) : T => {
    let b = WORK.get( slot );
    const bytes = bytesPer * length;
    if (b == null || b.byteLength < bytes) { b = new ArrayBuffer( Math.max( bytes, 2 * (b?.byteLength ?? 0) ) ); WORK.set( slot, b ); }
    return new make( b, 0, length );
};

// what a part's triangles make: the vertices split per face (PD-16) and the triangles grouped by material (PD-3)
interface Built {
    nVertices : number;
    position : Float32Array;
    normal : Float32Array;
    face : Float32Array;
    /** For each triangle of the engine, its three new vertex indices. */
    out : Uint32Array;
    /** For each new vertex, the engine corner (3 * triangle + k) that made it. */
    from : Uint32Array;
}

/**
 * Splits the vertices per face as the editor's `toGeometry` does (editor/main.tsx): one vertex per face name index and
 * engine vertex, made in the order the triangles, in their own order, first meet it; its normal is the engine's at the
 * corner that made it when that is not (0, 0, 0), else what three.js `computeVertexNormals` gives (PD-16).
 */
const split = ( mesh : ScenePartInput["mesh"] ) : Built => {
    const { pos, idx, face, normal } = mesh, nTri = face.length, nPos = pos.length / 3;
    // the split vertices of each mesh vertex, one per face it is on, as a list through typed arrays: `first[v]` is the
    // latest split vertex made from v (-1: none yet), `next[m]` the one made before m from the same vertex, `from[m]`
    // the corner that made m (its face is that corner's triangle's). The split vertices are numbered in the order their
    // first corner comes. Every array is then made at its final size (#194: on the pottery shelf, arrays sized for
    // every corner and then copied were about 650 MB a request, and their collection fell outside the timed scene).
    // (working arrays: `first` is filled here, and every entry of the others that is read is written first)
    const first = work( "first", Int32Array, 4, nPos ).fill( -1 ), next = work( "next", Int32Array, 4, idx.length ), from = work( "from", Uint32Array, 4, idx.length );
    const out = work( "out", Uint32Array, 4, idx.length );
    let n = 0;
    for (let t = 0; t < nTri; t++) for (let k = 0; k < 3; k++) {
        const v = idx[3 * t + k], f = face[t];
        let m = first[v];
        while (m >= 0 && face[(from[m] - from[m] % 3) / 3] != f) m = next[m];
        if (m < 0) { m = n++; from[m] = 3 * t + k; next[m] = first[v]; first[v] = m; }
        out[3 * t + k] = m;
    }
    // (every entry of position, vnormal and vface is written below; given is cleared, as a new array would be)
    const position = work( "position", Float32Array, 4, 3 * n ), vnormal = work( "vnormal", Float32Array, 4, 3 * n ), vface = work( "vface", Float32Array, 4, n ), given = work( "given", Uint8Array, 1, n ).fill( 0 );
    for (let m = 0; m < n; m++) {
        const c = from[m], t = (c - c % 3) / 3, v = idx[c];
        position[3 * m] = pos[3 * v]; position[3 * m + 1] = pos[3 * v + 1]; position[3 * m + 2] = pos[3 * v + 2];
        vface[m] = face[t];
        const x = normal[3 * c], y = normal[3 * c + 1], z = normal[3 * c + 2];
        // the engine's exact normal where it has one: (0, 0, 0) and -0 both mean none, as in the editor
        if (x != 0 || y != 0 || z != 0) { vnormal[3 * m] = x; vnormal[3 * m + 1] = y; vnormal[3 * m + 2] = z; given[m] = 1; }
    }
    // three.js computeVertexNormals on the split vertices: for each triangle in order, the cross product
    // (c - b) x (a - b) of its float32 corners added to each vertex's sum, every sum rounded to float32 after each
    // addition (it lives in a Float32Array); then each sum scaled by 1 / its length. Math.sqrt and Math.fround are
    // exact IEEE operations, so the result is the same on every engine. The sums are read before any is written, as
    // three does, so a triangle that repeats a vertex adds to it once.
    const sums = work( "sums", Float32Array, 4, 3 * n ).fill( 0 );
    for (let t = 0; t < nTri; t++) {
        const a = out[3 * t], b = out[3 * t + 1], c = out[3 * t + 2];
        const cbx = position[3 * c] - position[3 * b], cby = position[3 * c + 1] - position[3 * b + 1], cbz = position[3 * c + 2] - position[3 * b + 2];
        const abx = position[3 * a] - position[3 * b], aby = position[3 * a + 1] - position[3 * b + 1], abz = position[3 * a + 2] - position[3 * b + 2];
        const nx = cby * abz - cbz * aby, ny = cbz * abx - cbx * abz, nz = cbx * aby - cby * abx;
        const ax = sums[3 * a] + nx, ay = sums[3 * a + 1] + ny, az = sums[3 * a + 2] + nz;
        const bx = sums[3 * b] + nx, by = sums[3 * b + 1] + ny, bz = sums[3 * b + 2] + nz;
        const cx = sums[3 * c] + nx, cy = sums[3 * c + 1] + ny, cz = sums[3 * c + 2] + nz;
        sums[3 * a] = ax; sums[3 * a + 1] = ay; sums[3 * a + 2] = az;
        sums[3 * b] = bx; sums[3 * b + 1] = by; sums[3 * b + 2] = bz;
        sums[3 * c] = cx; sums[3 * c + 1] = cy; sums[3 * c + 2] = cz;
    }
    for (let m = 0; m < n; m++) {
        if (given[m] == 1) continue;
        const x = sums[3 * m], y = sums[3 * m + 1], z = sums[3 * m + 2], len = Math.sqrt( x * x + y * y + z * z );
        if (len == 0) { vnormal[3 * m] = NO_NORMAL[0]; vnormal[3 * m + 1] = NO_NORMAL[1]; vnormal[3 * m + 2] = NO_NORMAL[2]; continue; }
        const s = 1 / len;
        vnormal[3 * m] = x * s; vnormal[3 * m + 1] = y * s; vnormal[3 * m + 2] = z * s;
    }
    return { nVertices : n, position, normal : vnormal, face : vface, out, from };
};

// ---------------------------------------------------------------- reading helpers

const viewBytes = ( scene : Scene, view : number, what : string ) : Uint8Array => {
    const v = scene.gltf.bufferViews?.[view];
    if (v == null) throw new Error( `Scenes: ${what}: bufferView ${view} does not exist` );
    const b = scene.buffers[v.buffer];
    if (b == null) throw new Error( `Scenes: ${what}: buffer ${v.buffer} does not exist` );
    return new Uint8Array( b, v.byteOffset ?? 0, v.byteLength );
};

// the bits of a float array, to compare and copy floats exactly (-0 and 0 stay apart)
const bitsOf = ( a : Float32Array ) => new Uint32Array( a.buffer, a.byteOffset, a.length );

// Every corner's value, `dim` floats per corner in the order of `index`: its vertex's, except at the corners that `own`
// lists (`corners`, increasing corner numbers, and `own[key]`, the value at each): the corner normals (a mesh's
// extras["nurbs-ts"].cornerNormals, key "normals") and the corner (u, v) (cornerUV, key "uvs"). Refuses lists of
// different lengths, a corner out of range or out of order, and a vertex array that is not one per vertex.
/** A triangle on no face of the part's B-rep, in `brepFaces` (the maximum of UNSIGNED_INT, as KHR_brep's "none"). */
const NO_BREP_FACE = 0xFFFFFFFF;
/** `a[i]`, or 0 past its end: for the integer and bit arrays below, whose indices are in range or checked first. */
const int = ( a : ArrayLike<number>, i : number ) : number => a[i] ?? 0;

const cornerValuesOf = ( scene : Scene, own : { [k : string] : unknown }, key : string, index : Uint32Array, perVertex : Float32Array, nVertices : number, dim : number, what : string ) : Float32Array => {
    if (perVertex.length != dim * nVertices) throw new Error( `${what}: the part's ${key == "normals" ? "NORMAL" : "_NURBS_UV"} is not one per vertex` );
    const out = new Float32Array( dim * index.length ), o = bitsOf( out ), n = bitsOf( perVertex );
    for (let c = 0; c < index.length; c++) { const v = dim * int( index, c ); for (let j = 0; j < dim; j++) o[dim * c + j] = int( n, v + j ); }
    const cs = own["corners"], vs = own[key];
    if (cs == null && vs == null) return out;
    if (typeof cs != "number" || typeof vs != "number") throw new Error( `${what}: corners and ${key} come together` );
    const corners = Scenes.array( scene, cs ), values = floatsOf( scene, vs, `${what}: ${key}` );
    if (!(corners instanceof Uint32Array) || scene.gltf.accessors![cs].type != "SCALAR") throw new Error( `${what}: the corners are not SCALAR UNSIGNED_INT` );
    if (values.length != dim * corners.length) throw new Error( `${what}: ${corners.length} corners, ${values.length / dim} ${key}` );
    const vb = bitsOf( values );
    for (let i = 0; i < corners.length; i++) {
        const c = corners[i];
        if (c >= index.length) throw new Error( `${what}: corner ${c} is out of range` );
        if (i > 0 && c <= corners[i - 1]) throw new Error( `${what}: the corners are not in increasing order` );
        for (let j = 0; j < dim; j++) o[dim * c + j] = int( vb, dim * i + j );
    }
    return out;
};

const floatsOf = ( scene : Scene, accessor : number, what : string ) : Float32Array => {
    const a = Scenes.array( scene, accessor );
    if (!(a instanceof Float32Array)) throw new Error( `Scenes.parts: ${what} is not FLOAT` );
    return a;
};

const indicesOf = ( scene : Scene, prim : GltfPrimitive, count : number ) : Uint32Array => {
    if (prim.indices == null) return Uint32Array.from( { length : count }, ( _, i ) => i );
    const a = Scenes.array( scene, prim.indices );
    return a instanceof Uint32Array ? a : Uint32Array.from( a );
};

const namesOf = ( scene : Scene, prim : GltfPrimitive ) : Array<string> => {
    const f = ( prim.extensions?.["EXT_mesh_features"] as MeshFeatures | undefined )?.featureIds?.[0];
    if (f?.propertyTable == null) return [];
    const table = ( scene.gltf.extensions?.["EXT_structural_metadata"] as StructuralMetadata | undefined )?.propertyTables?.[f.propertyTable];
    const p = table?.properties?.["name"];
    if (table == null || p == null || p.stringOffsets == null) return [];
    // the offsets' type is a field of the property table's property (default UINT32), not of the schema's class
    const type = p.stringOffsetType ?? "UINT32", Offsets = ( { UINT8 : Uint8Array, UINT16 : Uint16Array, UINT32 : Uint32Array } as { [k : string] : typeof Uint8Array | typeof Uint16Array | typeof Uint32Array } )[type];
    if (Offsets == null) throw new Error( `Scenes.parts: the face names' offsets have the type ${type}, which is not read` );
    const values = viewBytes( scene, p.values, "face names" ), ob = viewBytes( scene, p.stringOffsets, "face name offsets" );
    const width = Offsets.BYTES_PER_ELEMENT;
    if (ob.byteLength < width * (table.count + 1)) throw new Error( "Scenes.parts: the face names' offsets are too short for their count" );
    const offsets = ob.byteOffset % width == 0 ? new Offsets( ob.buffer as ArrayBuffer, ob.byteOffset, table.count + 1 ) : new Offsets( ob.slice( 0, width * (table.count + 1) ).buffer as ArrayBuffer );
    // ignoreBOM: a name may start with U+FEFF, which the default decoder takes for a byte order mark and drops
    const names : Array<string> = [], dec = new TextDecoder( "utf-8", { ignoreBOM : true } );
    for (let i = 0; i < table.count; i++) {
        if (offsets[i + 1] < offsets[i] || offsets[i + 1] > values.byteLength) throw new Error( `Scenes.parts: face name ${i} lies outside its bytes` );
        names.push( dec.decode( values.subarray( offsets[i], offsets[i + 1] ) ) );
    }
    return names;
};

const matrixOf = ( n : GltfNode ) : Array<number> => {
    if (n.matrix != null) return n.matrix.slice();
    const t = n.translation ?? [0, 0, 0], [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], s = n.scale ?? [1, 1, 1];
    return [
        (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
        2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
        2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
        t[0], t[1], t[2], 1
    ];
};

// every number in the JSON must be finite: JSON has no NaN or infinity (and writes -0 as 0)
const checkFinite = ( v : unknown, path : string ) => {
    if (typeof v == "number") { if (!Number.isFinite( v )) throw new Error( `Scenes: ${path} is not finite` ); }
    else if (Array.isArray( v )) v.forEach( ( x, i ) => checkFinite( x, `${path}[${i}]` ) );
    else if (v != null && typeof v == "object") for (const [k, x] of Object.entries( v )) checkFinite( x, `${path}.${k}` );
};

// the glTF a file holds: the scene's buffers joined into one, each at a multiple of 8, the views moved with them
const joined = ( scene : Scene, uri : string | null ) : { gltf : Gltf, bin : Uint8Array | null } => {
    const g = structuredClone( scene.gltf );
    scene.buffers.forEach( ( b, i ) => {
        if (g.buffers?.[i]?.byteLength != b.byteLength) throw new Error( `Scenes: buffer ${i} has ${b.byteLength} bytes but the glTF says ${g.buffers?.[i]?.byteLength}` );
    } );
    if ((g.buffers?.length ?? 0) != scene.buffers.length) throw new Error( "Scenes: the glTF and the scene list different numbers of buffers" );
    checkFinite( g, "gltf" );
    if (scene.buffers.length == 0) { delete g.buffers; return { gltf : g, bin : null }; }
    let bin : Uint8Array;
    if (scene.buffers.length == 1) bin = new Uint8Array( scene.buffers[0] );
    else {
        // a buffer's own fields (its extras, extensions, name) have no place in the one buffer of the file: refused, never dropped
        g.buffers!.forEach( ( b, i ) => {
            for (const k of Object.keys( b )) if (k != "byteLength")
                throw new Error( `Scenes: buffer ${i} has ${k}, which cannot be kept when ${scene.buffers.length} buffers are joined into one` );
        } );
        const base = [0];
        scene.buffers.forEach( ( b, i ) => base.push( align( base[i] + b.byteLength ) ) );
        const total = base[scene.buffers.length - 1] + scene.buffers[scene.buffers.length - 1].byteLength;
        bin = new Uint8Array( total );
        scene.buffers.forEach( ( b, i ) => bin.set( new Uint8Array( b ), base[i] ) );
        for (const v of g.bufferViews ?? []) { v.byteOffset = base[v.buffer] + (v.byteOffset ?? 0); v.buffer = 0; }
        g.buffers = [{ byteLength : total }];
    }
    if (uri != null) g.buffers![0].uri = uri;
    return { gltf : g, bin };
};

// a glTF and its first buffer's bytes as a scene, after the checks every reader makes
const read = ( gltf : Gltf, bin : Uint8Array | null, what : string ) : Scene => {
    if (gltf == null || typeof gltf != "object" || gltf.asset == null || typeof gltf.asset.version != "string")
        throw new Error( `${what}: not a glTF (no asset.version)` );
    if (!/^2(\.|$)/.test( gltf.asset.version )) throw new Error( `${what}: glTF version ${gltf.asset.version} is not 2.x` );
    if (gltf.asset.minVersion != null) {
        const [maj, min] = gltf.asset.minVersion.split( "." ).map( Number );
        if (!(maj < 2 || (maj == 2 && (min ?? 0) == 0))) throw new Error( `${what}: needs glTF ${gltf.asset.minVersion}, newer than 2.0` );
    }
    const bufs = gltf.buffers ?? [], buffers : Array<ArrayBuffer> = [];
    if (bufs.length > 1) throw new Error( `${what}: ${bufs.length} buffers; one is supported` );
    bufs.forEach( ( b, i ) => {
        if (bin == null) throw new Error( `${what}: buffer ${i} has no bytes` );
        wholeBytes( `${what}: buffer ${i}`, b );
        if (!(b.byteLength >= 1) || b.byteLength > bin.byteLength) throw new Error( `${what}: buffer ${i} says ${b.byteLength} bytes, the file holds ${bin.byteLength}` );
        buffers.push( bin.buffer.slice( bin.byteOffset, bin.byteOffset + b.byteLength ) as ArrayBuffer );
        delete b.uri;
    } );
    (gltf.bufferViews ?? []).forEach( ( v, i ) => {
        const b = buffers[v.buffer];
        if (b == null) throw new Error( `${what}: bufferView ${i} reads buffer ${v.buffer}, which does not exist` );
        wholeBytes( `${what}: bufferView ${i}`, v );
        if (!(v.byteLength >= 1) || (v.byteOffset ?? 0) < 0 || (v.byteOffset ?? 0) + v.byteLength > b.byteLength) throw new Error( `${what}: bufferView ${i} lies outside buffer ${v.buffer}` );
    } );
    (gltf.accessors ?? []).forEach( ( a, i ) => {
        const comps = GLTF.COMPONENTS[a.type], size = GLTF.BYTES[a.componentType];
        if (comps == null) throw new Error( `${what}: accessor ${i} has the unknown type ${a.type}` );
        if (size == null) throw new Error( `${what}: accessor ${i} has the unknown component type ${a.componentType}` );
        if (!Number.isInteger( a.count ) || a.count < 0) throw new Error( `${what}: accessor ${i} has the count ${a.count}` );
        refusePadded( what, i, a );
        if (a.bufferView == null) return;
        const v = gltf.bufferViews?.[a.bufferView];
        if (v == null) throw new Error( `${what}: accessor ${i} reads bufferView ${a.bufferView}, which does not exist` );
        wholeBytes( `${what}: accessor ${i}`, a );
        const elem = comps * size, stride = v.byteStride ?? elem;
        if (stride < elem) throw new Error( `${what}: accessor ${i}: the stride ${stride} is smaller than its elements` );
        const need = a.count == 0 ? 0 : (a.byteOffset ?? 0) + stride * (a.count - 1) + elem;
        if (need > v.byteLength) throw new Error( `${what}: accessor ${i} needs ${need} bytes of bufferView ${a.bufferView}, which has ${v.byteLength}` );
    } );
    return { gltf, buffers };
};

// glTF starts every column of a matrix at a multiple of 4 bytes (glTF 2.0, 3.6.2.4 "Data Alignment"): a MAT2 of 1-byte
// components, and a MAT3 of 1- or 2-byte components, have padding after each column, which a reader of contiguous
// components would take for numbers. Those accessors are refused rather than misread; a MAT2 of 2-byte and a MAT4 of
// any components have no padding.
const PADDED : { [type : string] : ReadonlyArray<number> } = { MAT2 : [1], MAT3 : [1, 2] };
const COMPONENT_NAMES : { [componentType : number] : string } = { 5120 : "BYTE", 5121 : "UNSIGNED_BYTE", 5122 : "SHORT", 5123 : "UNSIGNED_SHORT", 5125 : "UNSIGNED_INT", 5126 : "FLOAT", 5130 : "DOUBLE" };
const refusePadded = ( what : string, i : number, a : GltfAccessor ) : void => {
    if (PADDED[a.type]?.includes( GLTF.BYTES[a.componentType] ) === true)
        throw new Error( `${what}: accessor ${i} is a ${a.type} of ${COMPONENT_NAMES[a.componentType]}, whose columns glTF pads to 4 bytes; it is not read` );
};

// A byte position or length in a glTF file is a whole number of bytes, never negative: a negative `byteOffset` would read
// the bytes of another view, a fractional one a typed array of the wrong place. Refuses the field that is not one.
const wholeBytes = ( where : string, o : { byteOffset? : number, byteLength? : number, byteStride? : number } ) : void => {
    for (const k of ["byteOffset", "byteLength", "byteStride"] as const) {
        const x = o[k];
        if (x !== undefined && !(Number.isInteger( x ) && x >= 0)) throw new Error( `${where}: ${k} ${x} is not a whole number of bytes, zero or more` );
    }
};

// ---------------------------------------------------------------- Scenes

/**
 * The scene, as glTF 2.0 (#194): builds a part from the engine's mesh, reads parts back, joins scenes, and writes and
 * reads .glb and .gltf files. Pure (no DOM, no worker globals). Every member is static and names the class, never
 * `this`, so each still works detached.
 *
 * A scene has one root node, the model frame (`MODEL_FRAME`), and a node per part, named for its output, whose mesh
 * has the triangles, the edges and the seams as primitives. Face names ride on EXT_mesh_features and
 * EXT_structural_metadata; every triangle corner's exact normal rides in the mesh's `extras["nurbs-ts"].cornerNormals`
 * (the corners whose normal is not their vertex's NORMAL, and their normals); looks are materials (band and motif looks stay in the mesh's extras).
 */
export class Scenes {

    /**
     * The one-part scene of an engine mesh. The vertices are split per face as the editor splits them, so every
     * face keeps its own normals; NORMAL is what the editor draws (the engine's exact normal at the corner that made
     * the vertex, or the average three.js gives where there is none), and the engine's exact normal at every corner
     * is kept bit for bit: NORMAL where they agree, the corner normals' accessors where they do not. The inputs are
     * read, never changed.
     *
     * Refuses an index list that is not three per triangle, a face list that is not one per triangle, a normal list
     * that is not nine per triangle, an index out of range, more than 2^24 names, and a non-finite number.
     */
    public static part( input : ScenePartInput ) : Scene {
        checkLittleEndian();
        const { mesh, edges, seams } = input, { pos, idx, face, names, normal } = mesh;
        if (idx.length % 3 != 0) throw new Error( "Scenes.part: idx is not three per triangle" );
        const nTri = idx.length / 3;
        if (face.length != nTri) throw new Error( "Scenes.part: face is not one per triangle" );
        if (normal.length != 9 * nTri) throw new Error( "Scenes.part: normal is not nine per triangle" );
        if (mesh.uv != null && mesh.uv.length != 6 * nTri) throw new Error( "Scenes.part: uv is not six per triangle" );
        if (mesh.brepFace != null && mesh.brepFace.length != nTri) throw new Error( "Scenes.part: brepFace is not one per triangle" );
        if (pos.length % 3 != 0) throw new Error( "Scenes.part: pos is not three per vertex" );
        if (names.length > MAX_NAMES) throw new Error( `Scenes.part: ${names.length} face names; at most ${MAX_NAMES} are kept` );
        const nPos = pos.length / 3;
        for (let i = 0; i < idx.length; i++) if (idx[i] >= nPos) throw new Error( `Scenes.part: idx[${i}] is out of range` );
        for (let t = 0; t < nTri; t++) if (face[t] >= names.length) throw new Error( `Scenes.part: face[${t}] is not a name` );
        allFinite( pos, "pos" ); allFinite( normal, "normal" );
        checkLines( edges, "edges" ); checkLines( seams, "seams" );

        const pack = new Pack(), primitives : Array<GltfPrimitive> = [], materials : Array<GltfMaterial> = [];
        const used = new Set<string>();
        const meshExtras : GltfExtras = { looks : structuredClone( input.looks ) };
        const propertyTables : StructuralMetadata["propertyTables"] = [];

        if (nTri > 0) {
            used.add( "EXT_mesh_features" ).add( "EXT_structural_metadata" );
            const b = split( mesh );
            // the material each name wears: the last look of kind "material" over it, as editor/looks.ts dress takes it
            const nameAt = new Map<string, number>( names.map( ( n, i ) => [n, i] as [string, number] ) ), matOf = new Int32Array( names.length ).fill( -1 );
            input.looks.forEach( ( l, i ) => { if (l.kind == "material") for (const f of l.faces) { const k = nameAt.get( f ); if (k != null) matOf[k] = i; } } );
            // triangle groups, in the order their first triangle comes; inside a group the triangles keep their order
            const groupAt = new Map<number, number>(), groupMat : Array<number> = [], gOf = work( "group of", Uint32Array, 4, nTri ), counts : Array<number> = [];
            for (let t = 0; t < nTri; t++) {
                const m = matOf[face[t]];
                let g = groupAt.get( m );
                if (g == null) { g = groupMat.length; groupAt.set( m, g ); groupMat.push( m ); counts.push( 0 ); }
                gOf[t] = g; counts[g]++;
            }
            const start = [0]; counts.forEach( ( c, g ) => start.push( start[g] + c ) );
            // (working arrays, every entry written here)
            const cursor = start.slice(), index = work( "index", Uint32Array, 4, idx.length ), from = work( "triangle from", Uint32Array, 4, nTri );
            for (let t = 0; t < nTri; t++) {
                const s = cursor[gOf[t]]++;
                index[3 * s] = b.out[3 * t]; index[3 * s + 1] = b.out[3 * t + 1]; index[3 * s + 2] = b.out[3 * t + 2];
                from[s] = t;
            }
            // the corners whose exact normal is not, bit for bit, the NORMAL of their vertex, in the order of `index`
            // (#194: 0.5% of the pottery shelf's 25.5 M corners; every corner's normal in full was two thirds of its
            // scene's bytes)
            const exact = bitsOf( normal ), drawn = bitsOf( b.normal ), odd : Array<number> = [];
            for (let s = 0; s < nTri; s++) for (let k = 0; k < 3; k++) {
                const c = 9 * from[s] + 3 * k, v = 3 * index[3 * s + k];
                if (exact[c] != drawn[v] || exact[c + 1] != drawn[v + 1] || exact[c + 2] != drawn[v + 2]) odd.push( 3 * s + k );
            }
            // vertices
            const bb = boundsOf( b.position, null );
            const aPos = pack.accessor( { bufferView : pack.view( b.position, GLTF.ARRAY_BUFFER ), componentType : GLTF.FLOAT, count : b.nVertices, type : "VEC3", min : bb.min, max : bb.max } );
            const aNrm = pack.accessor( { bufferView : pack.view( b.normal, GLTF.ARRAY_BUFFER ), componentType : GLTF.FLOAT, count : b.nVertices, type : "VEC3" } );
            const aFace = pack.accessor( { bufferView : pack.view( b.face, GLTF.ARRAY_BUFFER ), componentType : GLTF.FLOAT, count : b.nVertices, type : "SCALAR" } );
            // each vertex's (u, v), from the corner that made it, and the corners whose (u, v) is not, bit for bit, their
            // vertex's (a seam's other side, #254), as the corner normals do
            let aUV : number | null = null;
            const uv = mesh.uv;
            if (uv != null) {
                const vuv = new Float32Array( 2 * b.nVertices ), cb = bitsOf( uv ), vb = bitsOf( vuv );
                for (let m = 0; m < b.nVertices; m++) { const c = int( b.from, m ); vb[2 * m] = int( cb, 2 * c ); vb[2 * m + 1] = int( cb, 2 * c + 1 ); }
                const oddUV : Array<number> = [];
                for (let s = 0; s < nTri; s++) for (let k = 0; k < 3; k++) {
                    const c = 2 * (3 * int( from, s ) + k), v = 2 * int( index, 3 * s + k );
                    if (cb[c] != vb[v] || cb[c + 1] != vb[v + 1]) oddUV.push( 3 * s + k );
                }
                aUV = pack.accessor( { bufferView : pack.view( vuv, GLTF.ARRAY_BUFFER ), componentType : GLTF.FLOAT, count : b.nVertices, type : "VEC2" } );
                if (oddUV.length > 0) {
                    const values = new Uint32Array( 2 * oddUV.length );
                    oddUV.forEach( ( c, i ) => { const e = 2 * (3 * int( from, (c - c % 3) / 3 ) + c % 3); values[2 * i] = int( cb, e ); values[2 * i + 1] = int( cb, e + 1 ); } );
                    meshExtras["cornerUV"] = {
                        corners : pack.accessor( { bufferView : pack.view( Uint32Array.from( oddUV ) ), componentType : GLTF.UNSIGNED_INT, count : oddUV.length, type : "SCALAR", name : "corner uv: corners" } ),
                        uvs : pack.accessor( { bufferView : pack.view( new Float32Array( values.buffer ) ), componentType : GLTF.FLOAT, count : oddUV.length, type : "VEC2", name : "corner uv: uvs" } )
                    };
                }
            }
            const vIndex = pack.view( index, GLTF.ELEMENT_ARRAY_BUFFER );
            const own : { corners? : number, normals? : number } = {};
            if (odd.length > 0) {
                const corners = Uint32Array.from( odd ), values = new Uint32Array( 3 * odd.length );
                odd.forEach( ( c, i ) => { const e = 9 * from[(c - c % 3) / 3] + 3 * (c % 3); values[3 * i] = exact[e]; values[3 * i + 1] = exact[e + 1]; values[3 * i + 2] = exact[e + 2]; } );
                own.corners = pack.accessor( { bufferView : pack.view( corners ), componentType : GLTF.UNSIGNED_INT, count : odd.length, type : "SCALAR", name : "corner normals: corners" } );
                own.normals = pack.accessor( { bufferView : pack.view( values ), componentType : GLTF.FLOAT, count : odd.length, type : "VEC3", name : "corner normals: normals" } );
            }
            meshExtras["cornerNormals"] = own;
            // each triangle's face of the B-rep, in the order of `index` (#254)
            if (mesh.brepFace != null) {
                const bf = new Uint32Array( nTri );
                for (let s = 0; s < nTri; s++) bf[s] = int( mesh.brepFace, int( from, s ) );
                meshExtras["brepFaces"] = pack.accessor( { bufferView : pack.view( bf ), componentType : GLTF.UNSIGNED_INT, count : nTri, type : "SCALAR", name : "brep face of each triangle" } );
            }
            // the names, once each, as UTF-8 and the offsets of each in it (EXT_structural_metadata STRING)
            const enc = new TextEncoder(), encoded = names.map( n => enc.encode( n ) ), offsets = new Uint32Array( names.length + 1 );
            encoded.forEach( ( e, i ) => { offsets[i + 1] = offsets[i] + e.length; } );
            const values = new Uint8Array( Math.max( 1, offsets[names.length] ) );
            encoded.forEach( ( e, i ) => values.set( e, offsets[i] ) );
            propertyTables.push( { name : input.id, class : "face", count : names.length, properties : { name : { values : pack.view( values ), stringOffsets : pack.view( offsets ) } } } );
            // the primitives
            const matIndex = new Map<number, number>();
            groupMat.forEach( ( m, g ) => {
                const prim : GltfPrimitive = {
                    attributes : { POSITION : aPos, NORMAL : aNrm, _FEATURE_ID_0 : aFace, ...(aUV != null ? { _NURBS_UV : aUV } : {}) },
                    indices : pack.accessor( { bufferView : vIndex, byteOffset : 4 * 3 * start[g], componentType : GLTF.UNSIGNED_INT, count : 3 * counts[g], type : "SCALAR" } ),
                    mode : GLTF.TRIANGLES,
                    extensions : { EXT_mesh_features : { featureIds : [{ featureCount : names.length, attribute : 0, propertyTable : 0, label : "face" }] } as MeshFeatures },
                    extras : { [NS] : { role : "faces" } }
                };
                // every triangle group has a material: glTF's default (metallic 1, roughness 1) would draw a face with no look as a
                // black metal, so a face with none wears the editor's plain look
                let k = matIndex.get( m );
                if (k == null) {
                    k = materials.length; matIndex.set( m, k );
                    // (the implicit one is marked as a role, not as a look: no look of the part is named "plain" by it)
                    materials.push( m >= 0 ? Scenes.material( input.looks[m], used ) : { ...Scenes.material( PLAIN_LOOK, used ), extras : { [NS] : { role : "plain" } } } );
                }
                prim.material = k;
                primitives.push( prim );
            } );
        }
        // the lines: each its own positions and segment pairs
        const lines = ( l : SceneLines, role : "edges" | "seams", color : string ) => {
            if (l.idx.length == 0) return;
            const bb = boundsOf( l.pos, null );
            const a = pack.accessor( { bufferView : pack.view( l.pos, GLTF.ARRAY_BUFFER ), componentType : GLTF.FLOAT, count : l.pos.length / 3, type : "VEC3", min : bb.min, max : bb.max } );
            const i = pack.accessor( { bufferView : pack.view( l.idx, GLTF.ELEMENT_ARRAY_BUFFER ), componentType : GLTF.UNSIGNED_INT, count : l.idx.length, type : "SCALAR" } );
            materials.push( { name : role, pbrMetallicRoughness : { baseColorFactor : [...(Scenes.linearColor( color ) as Array<number>), 1], metallicFactor : 0, roughnessFactor : 1 }, extras : { [NS] : { role } } } );
            primitives.push( { attributes : { POSITION : a }, indices : i, mode : GLTF.LINES, material : materials.length - 1, extras : { [NS] : { role } } } );
        };
        lines( edges, "edges", EDGE_COLOR );
        lines( seams, "seams", SEAM_COLOR );

        const part : GltfNode = { name : input.id, extras : { [NS] : { part : true } } };
        // the exact B-rep beside the mesh (#254): a BrepArray of its own, instantiated by the part's node
        const brepArrays : Array<{ [k : string] : unknown }> = [];
        if (input.brep != null) {
            brepArrays.push( packBrep( input.brep, pack ) );
            part.extensions = { KHR_brep : { brepArray : 0 } };
            for (const e of BREP_EXTENSIONS) used.add( e );
        }
        const meshes : Array<GltfMesh> = [];
        if (primitives.length > 0) { part.mesh = 0; meshes.push( { name : input.id, primitives, extras : { [NS] : meshExtras } } ); }
        const gltf : Gltf = {
            asset : { version : "2.0", generator : "nurbs-ts", extras : { [NS] : { version : SCENE_VERSION } } },
            ...(used.size > 0 ? { extensionsUsed : [...used] } : {}),
            scene : 0,
            scenes : [{ nodes : [0] }],
            nodes : [{ name : "model frame", matrix : [...MODEL_FRAME], children : [1], extras : { [NS] : { frame : true } } }, part],
            ...(meshes.length > 0 ? { meshes } : {}),
            ...(materials.length > 0 ? { materials } : {}),
            ...(pack.accessors.length > 0 ? { accessors : pack.accessors, bufferViews : pack.views, buffers : [{ byteLength : pack.byteLength() }] } : {}),
            ...(propertyTables.length > 0 || brepArrays.length > 0 ? { extensions : {
                ...(propertyTables.length > 0 ? { EXT_structural_metadata : {
                    schema : { id : "nurbs_ts_scene", classes : { face : { name : "Face", properties : { name : { type : "STRING" } } } } },
                    propertyTables
                } as StructuralMetadata } : {}),
                ...(brepArrays.length > 0 ? { KHR_brep : { brepArrays } } : {})
            } } : {})
        };
        return { gltf, buffers : pack.accessors.length > 0 ? [pack.buffer()] : [] };
    }

    // a material look as a glTF material (PD-3); the extension it needs goes into `used`
    private static material( l : SceneLook, used : Set<string> ) : GltfMaterial {
        // A value a look lacks (or that is no colour or no number) is the plain look's, as the editor's dress does value by
        // value; a number outside [0,1] is clamped to it. The three factors are always written, because glTF's own defaults
        // (white, metallic 1, roughness 1) are not the editor's.
        const v = l.values, plain = PLAIN_LOOK.values;
        const rgb = ( typeof v["color"] == "string" ? Scenes.linearColor( v["color"] ) : null ) ?? Scenes.linearColor( plain["color"] as string ) as [number, number, number];
        const unit = ( x : number | string | undefined, fallback : number ) => typeof x == "number" && Number.isFinite( x ) ? Math.min( 1, Math.max( 0, x ) ) : fallback;
        const pbr : NonNullable<GltfMaterial["pbrMetallicRoughness"]> = {
            baseColorFactor : [...rgb, 1],
            metallicFactor : unit( v["metalness"], plain["metalness"] as number ),
            roughnessFactor : unit( v["roughness"], plain["roughness"] as number )
        };
        const m : GltfMaterial = { name : l.id, pbrMetallicRoughness : pbr, extras : { [NS] : { look : l.id } } };
        const coat = v["clearcoat"];
        if (typeof coat == "number" && Number.isFinite( coat ) && coat > 0) {
            m.extensions = { KHR_materials_clearcoat : { clearcoatFactor : Math.min( 1, coat ) } };
            used.add( "KHR_materials_clearcoat" );
        }
        return m;
    }

    /**
     * Every part of a scene: the part nodes reached from the scene's root, with typed views of the buffers (see
     * `ScenePart`). Refuses a scene written by a newer version of the scene's conventions.
     */
    public static parts( scene : Scene ) : Array<ScenePart> {
        const g = scene.gltf, version = ours( g.asset )["version"];
        if (typeof version == "number" && version > SCENE_VERSION) throw new Error( `Scenes.parts: the scene is version ${version}; this reader knows up to ${SCENE_VERSION}` );
        const found : Array<number> = [], seen = new Set<number>();
        const walk = ( n : number ) => {
            if (seen.has( n ) || g.nodes?.[n] == null) return;
            seen.add( n );
            if (ours( g.nodes[n] )["part"] === true) found.push( n );
            for (const c of g.nodes[n].children ?? []) walk( c );
        };
        for (const n of g.scenes?.[g.scene ?? 0]?.nodes ?? []) walk( n );
        return found.map( n => Scenes.partAt( scene, n ) );
    }

    private static partAt( scene : Scene, node : number ) : ScenePart {
        const g = scene.gltf, n = g.nodes![node], mesh = n.mesh != null ? g.meshes?.[n.mesh] : undefined;
        const prims = mesh?.primitives ?? [], role = ( p : GltfPrimitive ) => ours( p )["role"];
        const tris = prims.filter( p => (p.mode ?? GLTF.TRIANGLES) == GLTF.TRIANGLES && role( p ) != "edges" && role( p ) != "seams" );
        const part : ScenePart = {
            id : n.name ?? "", node, transform : matrixOf( n ), bounds : null, names : [], looks : (ours( mesh )["looks"] as Array<SceneLook> | undefined) ?? [],
            vertices : { position : new Float32Array( 0 ), normal : new Float32Array( 0 ), face : new Float32Array( 0 ) },
            index : new Uint32Array( 0 ), groups : [], cornerNormals : null, edges : null, seams : null, uv : null, cornerUV : null, brepFace : null, brep : null
        };
        const kb = ( n.extensions?.["KHR_brep"] as { brepArray? : unknown } | undefined )?.brepArray;
        if (kb !== undefined) {
            const arrays = ( g.extensions?.["KHR_brep"] as { brepArrays? : Array<{ [k : string] : unknown }> } | undefined )?.brepArrays;
            const o = typeof kb == "number" ? arrays?.[kb] : undefined;
            if (o == null) throw new Error( `Scenes.parts: node ${String( node )} names brepArray ${JSON.stringify( kb )}, which does not exist` );
            part.brep = readBrep( o, k => Scenes.array( scene, k ) );
        }
        if (tris.length > 0) {
            const first = tris[0], posAcc = first.attributes["POSITION"];
            part.vertices.position = floatsOf( scene, posAcc, "POSITION" );
            if (first.attributes["NORMAL"] != null) part.vertices.normal = floatsOf( scene, first.attributes["NORMAL"], "NORMAL" );
            const fid = first.attributes["_FEATURE_ID_0"];
            if (fid != null) { const f = Scenes.array( scene, fid ); part.vertices.face = f instanceof Float32Array ? f : Float32Array.from( f ); }
            const a = g.accessors![posAcc];
            part.bounds = a.min != null && a.max != null && a.min.length == 3 && a.max.length == 3
                ? { min : [a.min[0], a.min[1], a.min[2]], max : [a.max[0], a.max[1], a.max[2]] }
                : (() => { const b = boundsOf( part.vertices.position, null ); return { min : b.min as [number, number, number], max : b.max as [number, number, number] }; })();
            part.names = namesOf( scene, first );
            // one view over the indices when the primitives' lie one after another, else a copy
            const arrays = tris.map( p => indicesOf( scene, p, g.accessors![posAcc].count ) );
            const contiguous = arrays.every( ( x, i ) => i == 0 || (x.buffer === arrays[0].buffer && x.byteOffset == arrays[i - 1].byteOffset + arrays[i - 1].byteLength) );
            if (contiguous) part.index = arrays.length == 1 ? arrays[0] : new Uint32Array( arrays[0].buffer, arrays[0].byteOffset, arrays.reduce( ( s, x ) => s + x.length, 0 ) );
            else { part.index = new Uint32Array( arrays.reduce( ( s, x ) => s + x.length, 0 ) ); let o = 0; for (const x of arrays) { part.index.set( x, o ); o += x.length; } }
            let at = 0;
            tris.forEach( ( p, i ) => { part.groups.push( { start : at, count : arrays[i].length / 3, material : p.material ?? null } ); at += arrays[i].length / 3; } );
            const c = ours( mesh )["cornerNormals"];
            // (a number is the layout of PR 1 of #194, an accessor of every corner, never released: refused, not misread)
            if (c !== undefined && (typeof c != "object" || c == null || Array.isArray( c ))) throw new Error( "Scenes.parts: the corner normals are not { corners, normals }" );
            if (c !== undefined) part.cornerNormals = cornerValuesOf( scene, c as { [k : string] : unknown }, "normals", part.index, part.vertices.normal, g.accessors![posAcc].count, 3, "Scenes.parts: corner normals" );
            // each triangle's B-rep face, which a mesh can carry with or without (u, v)
            const bfa = ours( mesh )["brepFaces"];
            if (typeof bfa == "number") {
                const bf = Scenes.array( scene, bfa );
                if (!(bf instanceof Uint32Array) || bf.length * 3 != part.index.length) throw new Error( "Scenes.parts: the brep faces are not UNSIGNED_INT, one per triangle" );
                const nb = part.brep?.faces.length ?? 0;
                for (let t = 0; t < bf.length; t++) { const f = int( bf, t ); if (f != NO_BREP_FACE && f >= nb) throw new Error( `Scenes.parts: triangle ${String( t )} names B-rep face ${String( f )}, which the part does not have` ); }
                part.brepFace = bf;
            }
            const uvAcc = (first.attributes as { [semantic : string] : number | undefined })["_NURBS_UV"];
            if (uvAcc !== undefined) {
                part.uv = floatsOf( scene, uvAcc, "_NURBS_UV" );
                const cu = ours( mesh )["cornerUV"];
                if (cu !== undefined && (typeof cu != "object" || cu == null || Array.isArray( cu ))) throw new Error( "Scenes.parts: the corner (u, v) are not { corners, uvs }" );
                part.cornerUV = cornerValuesOf( scene, ( cu ?? {} ) as { [k : string] : unknown }, "uvs", part.index, part.uv, part.vertices.position.length / 3, 2, "Scenes.parts: corner (u, v)" );
            }
        }
        for (const kind of ["edges", "seams"] as const) {
            const p = prims.find( q => role( q ) == kind );
            if (p == null || p.attributes["POSITION"] == null) continue;
            const position = floatsOf( scene, p.attributes["POSITION"], kind + " POSITION" );
            part[kind] = { position, index : indicesOf( scene, p, position.length / 3 ) };
        }
        return part;
    }

    /**
     * An accessor as a typed array viewing its buffer, without a copy, when it is tightly packed and aligned; else a
     * copy into a buffer of its own (a stride, or a file from another tool). Refuses a sparse accessor, one without a
     * buffer view, an unknown component type and one that reaches outside its bytes.
     *
     * @param scene the scene
     * @param accessor the accessor's index
     */
    public static array( scene : Scene, accessor : number ) : SceneArray {
        checkLittleEndian();
        const a = scene.gltf.accessors?.[accessor];
        if (a == null) throw new Error( `Scenes.array: accessor ${accessor} does not exist` );
        if (a.sparse != null) throw new Error( `Scenes.array: accessor ${accessor} is sparse` );
        const comps = GLTF.COMPONENTS[a.type], size = GLTF.BYTES[a.componentType];
        if (comps == null || size == null) throw new Error( `Scenes.array: accessor ${accessor} has an unknown type or component type` );
        refusePadded( "Scenes.array", accessor, a );
        if (a.bufferView == null) throw new Error( `Scenes.array: accessor ${accessor} has no bufferView` );
        const v = scene.gltf.bufferViews?.[a.bufferView];
        if (v == null) throw new Error( `Scenes.array: bufferView ${a.bufferView} does not exist` );
        const buffer = scene.buffers[v.buffer];
        if (buffer == null) throw new Error( `Scenes.array: buffer ${v.buffer} does not exist` );
        wholeBytes( `Scenes.array: bufferView ${a.bufferView}`, v );
        wholeBytes( `Scenes.array: accessor ${accessor}`, a );
        const elem = comps * size, stride = v.byteStride ?? elem, vOff = v.byteOffset ?? 0, off = vOff + (a.byteOffset ?? 0);
        const need = a.count == 0 ? 0 : (a.byteOffset ?? 0) + stride * (a.count - 1) + elem;
        if (stride < elem || need > v.byteLength || vOff + v.byteLength > buffer.byteLength) throw new Error( `Scenes.array: accessor ${accessor} reaches outside its bytes` );
        const make = ( b : ArrayBuffer, o : number ) : SceneArray => {
            const n = a.count * comps;
            switch (a.componentType) {
                case GLTF.DOUBLE : return new Float64Array( b, o, n );
                case GLTF.FLOAT : return new Float32Array( b, o, n );
                case GLTF.UNSIGNED_INT : return new Uint32Array( b, o, n );
                case GLTF.UNSIGNED_SHORT : return new Uint16Array( b, o, n );
                case GLTF.UNSIGNED_BYTE : return new Uint8Array( b, o, n );
                case GLTF.SHORT : return new Int16Array( b, o, n );
                default : return new Int8Array( b, o, n );
            }
        };
        if (stride == elem && off % size == 0) return make( buffer, off );
        const copy = new Uint8Array( a.count * elem ), src = new Uint8Array( buffer );
        for (let i = 0; i < a.count; i++) copy.set( src.subarray( off + i * stride, off + i * stride + elem ), i * elem );
        return make( copy.buffer, 0 );
    }

    /**
     * One scene holding the parts of all, under the first one's model frame. Every index (nodes, meshes, materials,
     * accessors, buffer views, buffers, property tables, and our own accessor index in a mesh's extras) is offset; the
     * ArrayBuffers are listed, not copied. Each scene must have the model frame as its node 0, as `Scenes.part` makes it.
     *
     * Every field and extension of every object of the scenes' meshes, nodes, materials, accessors, buffer views and buffers
     * is kept as it is (SCN-03). What merge has no rule to join, it refuses rather than drops: a later scene that has
     * textures, images, samplers, cameras, skins or animations (their indices, in nodes and materials, would need offsets
     * that are not written), a sparse accessor (its buffer views are not offset), a second glTF scene, a view's items (a `ViewScene`'s item and overlay indices name its own
     * nodes: a view can be the first scene only), or another version of the scene's conventions than the first's.
     * The first scene is taken whole, whatever it holds. A primitive's own `pick` accessor index (a view layer's) is offset
     * with the accessors. At the top (the asset, the
     * glTF's own `extras` and `extensions`, the glTF scene and the model frame), where the scenes meet, a later scene's
     * extras key or extension that the first has none of is added, and the first scene's value wins where both hold one:
     * an extension's data has no general merge. `extensionsUsed` and `extensionsRequired` are the unions.
     */
    public static merge( scenes : Array<Scene> ) : Scene {
        if (scenes.length == 0) throw new Error( "Scenes.merge: no scenes" );
        const out : Scene = { gltf : structuredClone( scenes[0].gltf ), buffers : [...scenes[0].buffers] };
        const g = out.gltf;
        const frame = ( s : Scene, i : number ) => {
            const root = s.gltf.nodes?.[0];
            const listed = s.gltf.scenes?.[s.gltf.scene ?? 0]?.nodes;
            if (root == null || ours( root )["frame"] !== true || listed == null || listed.length != 1 || listed[0] != 0)
                throw new Error( `Scenes.merge: scene ${i} does not have the model frame as its node 0` );
            return root;
        };
        // every node's B-rep reference resolved in its own scene, before the tables join and a dangling one could land on
        // another scene's B-rep (#254)
        scenes.forEach( ( s, i ) => {
            // and every accessor the exact data names held by its own scene, which merge offsets without looking
            const nAcc = s.gltf.accessors?.length ?? 0;
            const local = ( x : unknown, what : string ) => {
                if (x !== undefined && (typeof x != "number" || !Number.isInteger( x ) || x < 0 || x >= nAcc))
                    throw new Error( `Scenes.merge: scene ${String( i )}'s ${what} names accessor ${JSON.stringify( x )}, which it does not hold` );
            };
            for (const m of s.gltf.meshes ?? []) {
                const mine = ours( m ), cu = mine["cornerUV"] as { [k : string] : unknown } | undefined;
                local( mine["brepFaces"], "brepFaces" );
                if (typeof cu == "object") { local( cu["corners"], "cornerUV.corners" ); local( cu["uvs"], "cornerUV.uvs" ); }
            }
            for (const o of ( s.gltf.extensions?.["KHR_brep"] as { brepArrays? : Array<{ [k : string] : unknown }> } | undefined )?.brepArrays ?? [])
                for (const [obj, k] of brepAccessorSlots( o )) local( obj[k], "brepArray." + k );
            const count = ( s.gltf.extensions?.["KHR_brep"] as { brepArrays? : Array<unknown> } | undefined )?.brepArrays?.length ?? 0;
            (s.gltf.nodes ?? []).forEach( ( n, k ) => {
                const kb = n.extensions?.["KHR_brep"] as { brepArray? : unknown } | undefined;
                if (kb == null) return;
                const at = kb.brepArray;
                if (typeof at != "number" || !Number.isInteger( at ) || at < 0 || at >= count)
                    throw new Error( `Scenes.merge: scene ${String( i )} node ${String( k )} names brepArray ${JSON.stringify( at )}, which it does not hold` );
            } );
        } );
        frame( scenes[0], 0 );
        const version = ours( scenes[0].gltf.asset )["version"];
        g.nodes = g.nodes ?? []; g.meshes = g.meshes ?? []; g.materials = g.materials ?? []; g.accessors = g.accessors ?? []; g.bufferViews = g.bufferViews ?? []; g.buffers = g.buffers ?? [];
        const used = new Set( g.extensionsUsed ?? [] ), required = new Set( g.extensionsRequired ?? [] );
        // what a later scene holds at the top that the first does not (an extras key, an extension): kept, the first scene's
        // value winning where both hold one. Own properties are defined, never assigned, so a key `__proto__` stays a field (T-02-04).
        const adopt = ( into : GltfObject | undefined, from : GltfObject | undefined ) => {
            if (into == null || from == null) return;
            for (const field of ["extras", "extensions"] as const) {
                const src = from[field];
                if (src == null) continue;
                const dst = ( into[field] = into[field] ?? {} ) as { [k : string] : unknown };
                for (const [k, v] of Object.entries( src ))
                    if (!Object.prototype.hasOwnProperty.call( dst, k )) Object.defineProperty( dst, k, { value : v, enumerable : true, writable : true, configurable : true } );
            }
        };
        const md = ( x : Gltf ) => x.extensions?.["EXT_structural_metadata"] as StructuralMetadata | undefined;
        for (let i = 1; i < scenes.length; i++) {
            const s = scenes[i], h = structuredClone( s.gltf ), root = frame( s, i );
            // what merge has no rule for is refused, never dropped
            for (const k of ["textures", "images", "samplers", "cameras", "skins", "animations"] as const)
                if (( ( h as unknown as { [k : string] : Array<unknown> | undefined } )[k] ?? [] ).length > 0) throw new Error( `Scenes.merge: scene ${i} has ${k}, which merge does not join` );
            if (( h.scenes ?? [] ).length > 1) throw new Error( `Scenes.merge: scene ${i} has ${h.scenes!.length} glTF scenes; merge joins the one it shows` );
            if (ours( h.scenes?.[h.scene ?? 0] )["items"] != null) throw new Error( `Scenes.merge: scene ${i} is a view with items, whose indices name its own nodes; a view can only be the first scene` );
            const other = ours( h.asset )["version"];
            if (other !== version) throw new Error( `Scenes.merge: scene ${i} is version ${other}, scene 0 is version ${version}` );
            (h.accessors ?? []).forEach( ( a, k ) => {
                if (a.sparse != null) throw new Error( `Scenes.merge: scene ${i}: accessor ${k} is sparse, whose buffer views merge does not offset` );
            } );
            const nBase = g.nodes.length, mBase = g.meshes.length, matBase = g.materials.length, aBase = g.accessors.length, vBase = g.bufferViews.length, bBase = g.buffers.length;
            const tables = md( g )?.propertyTables.length ?? 0;
            const reach = ( c : number ) => nBase + c - 1;
            for (const a of h.accessors ?? []) if (a.bufferView != null) a.bufferView += vBase;
            for (const v of h.bufferViews ?? []) v.buffer += bBase;
            for (const m of h.meshes ?? []) {
                for (const p of m.primitives) {
                    for (const k of Object.keys( p.attributes )) p.attributes[k] += aBase;
                    if (p.indices != null) p.indices += aBase;
                    if (p.material != null) p.material += matBase;
                    const own = ours( p );
                    if (typeof own["pick"] == "number") own["pick"] += aBase;
                    for (const f of (p.extensions?.["EXT_mesh_features"] as MeshFeatures | undefined)?.featureIds ?? []) if (f.propertyTable != null) f.propertyTable += tables;
                }
                const mine = ours( m );
                if (typeof mine["brepFaces"] == "number") mine["brepFaces"] += aBase;
                for (const [key, keys] of [["cornerNormals", ["corners", "normals"]], ["cornerUV", ["corners", "uvs"]]] as const) {
                    const cn = mine[key] as { [k : string] : unknown } | undefined;
                    if (typeof cn == "object" && cn != null) for (const k of keys) { const x = cn[k]; if (typeof x == "number") cn[k] = x + aBase; }
                }
            }
            // the B-reps (#254): their arrays join the first scene's, each accessor index offset, and each node's index into them
            const breps = ( h.extensions?.["KHR_brep"] as { brepArrays? : Array<{ [k : string] : unknown }> } | undefined )?.brepArrays ?? [];
            for (const o of breps) for (const [obj, k] of brepAccessorSlots( o )) obj[k] = ( obj[k] as number ) + aBase;
            const into = g.extensions?.["KHR_brep"] as { brepArrays? : Array<{ [k : string] : unknown }> } | undefined;
            const kBase = into?.brepArrays?.length ?? 0;
            const nodes = (h.nodes ?? []).slice( 1 );
            for (const n of nodes) {
                const kb = n.extensions?.["KHR_brep"] as { brepArray? : unknown } | undefined;
                if (kb != null && typeof kb.brepArray == "number") kb.brepArray += kBase;
                if (n.mesh != null) n.mesh += mBase;
                if (n.children != null) n.children = n.children.map( reach );
            }
            const meta = md( h );
            for (const t of meta?.propertyTables ?? []) for (const p of Object.values( t.properties )) { p.values += vBase; if (p.stringOffsets != null) p.stringOffsets += vBase; }
            if (meta != null) {
                const into = md( g );
                if (into == null) { g.extensions = { ...g.extensions, EXT_structural_metadata : meta }; } else into.propertyTables.push( ...meta.propertyTables );
            }
            if (breps.length > 0) {
                if (into?.brepArrays != null) into.brepArrays.push( ...breps );
                else g.extensions = { ...g.extensions, KHR_brep : { ...(into ?? {}), brepArrays : breps } };
            }
            adopt( g, h ); adopt( g.asset, h.asset ); adopt( g.scenes?.[g.scene ?? 0], h.scenes?.[h.scene ?? 0] ); adopt( g.nodes[0], h.nodes?.[0] );
            g.nodes[0].children = [...(g.nodes[0].children ?? []), ...(root.children ?? []).map( reach )];
            g.nodes.push( ...nodes ); g.meshes.push( ...(h.meshes ?? []) ); g.materials.push( ...(h.materials ?? []) );
            g.accessors.push( ...(h.accessors ?? []) ); g.bufferViews.push( ...(h.bufferViews ?? []) ); g.buffers.push( ...(h.buffers ?? []) );
            out.buffers.push( ...s.buffers );
            for (const e of h.extensionsUsed ?? []) used.add( e );
            for (const e of h.extensionsRequired ?? []) required.add( e );
        }
        if (used.size > 0) g.extensionsUsed = [...used];
        if (required.size > 0) g.extensionsRequired = [...required];
        if (g.meshes.length == 0) delete g.meshes;
        if (g.materials.length == 0) delete g.materials;
        if (g.accessors.length == 0) delete g.accessors;
        if (g.bufferViews.length == 0) delete g.bufferViews;
        if (g.buffers.length == 0) delete g.buffers;
        return out;
    }

    /** The scene's ArrayBuffers, each once: the list to hand to `postMessage` as its transfer list. */
    public static transfer( scene : Scene ) : Array<ArrayBuffer> {
        return [...new Set( scene.buffers )];
    }

    /**
     * The scene as one .glb file: the 12-byte header, the JSON chunk padded with spaces to 4 bytes and the BIN chunk
     * padded with zeros to 4 bytes. A scene of several buffers has them put one after another at multiples of 8, and
     * a buffer of such a scene with a field other than `byteLength` (extras, extensions, a name) is refused, naming the field. The
     * JSON is `JSON.stringify` of the object as it is, so the same scene gives the same bytes. glTF forbids NaN and
     * infinities: a non-finite number in the JSON is refused, naming its path; JSON has no -0, so one is written as 0
     * (an accessor's bytes keep -0 bit for bit).
     */
    public static toGlb( scene : Scene ) : Uint8Array {
        const { gltf, bin } = joined( scene, null );
        const json = new TextEncoder().encode( JSON.stringify( gltf ) ), jLen = Math.ceil( json.length / 4 ) * 4;
        const bLen = bin == null ? 0 : Math.ceil( bin.length / 4 ) * 4;
        const total = 12 + 8 + jLen + (bin == null ? 0 : 8 + bLen);
        const out = new Uint8Array( total ), dv = new DataView( out.buffer );
        dv.setUint32( 0, 0x46546C67, true ); dv.setUint32( 4, 2, true ); dv.setUint32( 8, total, true );
        dv.setUint32( 12, jLen, true ); dv.setUint32( 16, 0x4E4F534A, true );
        out.fill( 0x20, 20, 20 + jLen ); out.set( json, 20 );
        if (bin != null) {
            const at = 20 + jLen;
            dv.setUint32( at, bLen, true ); dv.setUint32( at + 4, 0x004E4942, true );
            out.set( bin, at + 8 );
        }
        return out;
    }

    /**
     * A scene from the bytes of a .glb file. Checks the header (magic, version 2, length) and the chunks (JSON first,
     * then an optional BIN; types, lengths and padding), that every buffer lies within the bytes given, every view
     * within its buffer and every accessor within its view, with a known component type and type, and that the glTF's
     * version is 2.x. It keeps every field it does not know. Each refusal names the object and why.
     */
    public static fromGlb( bytes : ArrayBuffer | Uint8Array ) : Scene {
        const u = bytes instanceof Uint8Array ? bytes : new Uint8Array( bytes ), dv = new DataView( u.buffer, u.byteOffset, u.byteLength );
        if (u.byteLength < 20) throw new Error( "Scenes.fromGlb: fewer than 20 bytes, not a .glb" );
        if (dv.getUint32( 0, true ) != 0x46546C67) throw new Error( "Scenes.fromGlb: the magic is not glTF" );
        if (dv.getUint32( 4, true ) != 2) throw new Error( `Scenes.fromGlb: container version ${dv.getUint32( 4, true )}, not 2` );
        const total = dv.getUint32( 8, true );
        // the whole of the bytes given is the file: bytes after the declared length are refused, not ignored
        if (total != u.byteLength || total < 20) throw new Error( `Scenes.fromGlb: the header says ${total} bytes, ${u.byteLength} given` );
        let at = 12, json : Gltf | null = null, bin : Uint8Array | null = null;
        while (at < total) {
            if (at + 8 > total) throw new Error( "Scenes.fromGlb: a chunk header runs past the end" );
            const len = dv.getUint32( at, true ), type = dv.getUint32( at + 4, true );
            if (len % 4 != 0) throw new Error( `Scenes.fromGlb: the chunk at ${at} has length ${len}, not a multiple of 4` );
            if (at + 8 + len > total) throw new Error( `Scenes.fromGlb: the chunk at ${at} runs past the end` );
            const data = u.subarray( at + 8, at + 8 + len );
            if (json == null) {
                if (type != 0x4E4F534A) throw new Error( "Scenes.fromGlb: the first chunk is not JSON" );
                try { json = JSON.parse( new TextDecoder( "utf-8", { fatal : true } ).decode( data ) ) as Gltf; }
                catch (e) { throw Object.assign( new Error( `Scenes.fromGlb: the JSON chunk does not parse: ${e instanceof Error ? e.message : String( e )}` ), { cause : e } ); }
            } else if (type == 0x004E4942 && bin == null) bin = data;
            at += 8 + len;
        }
        if (json == null) throw new Error( "Scenes.fromGlb: no JSON chunk" );
        return read( json, bin, "Scenes.fromGlb" );
    }

    /**
     * The scene as a .gltf file and its .bin: `json` is the text with `buffers[0].uri` set to `binName`, `bin` the bytes.
     * Same rules as `toGlb` for numbers and for several buffers.
     *
     * @param scene the scene
     * @param binName the name the .bin file will have, where the .gltf finds it
     */
    public static toGltf( scene : Scene, binName : string ) : { json : string, bin : Uint8Array } {
        const { gltf, bin } = joined( scene, binName );
        return { json : JSON.stringify( gltf ), bin : bin ?? new Uint8Array( 0 ) };
    }

    /** A scene from a .gltf file's text and its .bin's bytes; the checks of `fromGlb`. The buffer's `uri` is dropped (in memory a buffer has none). */
    public static fromGltf( json : string, bin : ArrayBuffer | Uint8Array ) : Scene {
        let g : Gltf;
        try { g = JSON.parse( json ) as Gltf; }
        catch (e) { throw Object.assign( new Error( `Scenes.fromGltf: the JSON does not parse: ${e instanceof Error ? e.message : String( e )}` ), { cause : e } ); }
        return read( g, bin instanceof Uint8Array ? bin : new Uint8Array( bin ), "Scenes.fromGltf" );
    }

    /**
     * "#rrggbb" as the linear [r, g, b] that glTF's `baseColorFactor` wants, by the sRGB transfer function of
     * IEC 61966-2-1:1999 (linear below 0.04045, else ((c + 0.055) / 1.055) ^ 2.4); null for anything else.
     */
    public static linearColor( hex : string ) : [number, number, number] | null {
        if (!/^#[0-9a-fA-F]{6}$/.test( hex )) return null;
        const lin = ( s : string ) => { const c = parseInt( s, 16 ) / 255; return c <= 0.04045 ? c / 12.92 : Fdlibm.pow( (c + 0.055) / 1.055, 2.4 ); };
        return [lin( hex.slice( 1, 3 ) ), lin( hex.slice( 3, 5 ) ), lin( hex.slice( 5, 7 ) )];
    }
}
