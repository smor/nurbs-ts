import { GLTF } from "./Gltf.js";
import type { GltfAccessor } from "./Gltf.js";

// The exact B-rep of a part, as the draft glTF extension `KHR_brep` writes it (#254, #293). The owner's decision of
// 2026-12-16 on #293: follow `KHR_brep` as it stands (KhronosGroup/glTF pull request 2763, draft of 2026-12-08, with
// `KHR_brep_surface_nurbs` and `KHR_brep_curve_nurbs`), rather than an extension of our own. Every number of the geometry
// is a 64-bit float (`KHR_accessor_float64`): a reader that rebuilds the solid gets the numbers the kernel had, bit for
// bit. Counts and indices are UNSIGNED_INT, enumerations UNSIGNED_BYTE.
//
// How our closed shell maps onto the extension's radial-edge structure:
// - one B-rep per part, in a BrepArray of its own on the part's node (the node's mesh is then "an approximate
//   representation" of it, as the extension says);
// - two regions, each bounded by one shell: the infinite void (region 0, which the extension makes void) and the
//   solid. Each face has two face-uses, as the draft's concepts say ("each face is referenced by exactly two
//   face-uses"): one in the void's shell, one in the solid's, with opposite orientations. (The draft's loops are
//   counted per face, `N_loop = sum( faceLoopCount )`, while its traversal pseudo-code reads them per face-use: the
//   loops are written once per face, as the counts say);
// - a face's surface is NURBS, its loops are our loops (the outer loop first), its range is the surface's knot domain;
// - a face-use is SAME when the face's surface normal points into the region its shell bounds (the draft's words), so
//   a face whose normal points out of the solid (our `sameSense`) has a SAME face-use in the void's shell and an
//   OPPOSITE one in the solid's;
// - an edge-use is SAME when it runs with its edge's curve; its UV curve is the edge's p-curve in that face, over the
//   edge curve's own parameter; the two uses of an edge are each other's next radial use, and a use is entered from
//   its face's top (the side the surface normal points to) when it runs with the edge and the normal points into the
//   solid, or against the edge and the normal points out (the right-hand rule round the edge's curve).
//
// What the extension has no place for rides in the BrepArray's `extras["nurbs-ts"]`: each face's name (the part's face
// names, as the mesh's feature IDs give them) and each edge's own tolerance (an accessor of doubles), which can be
// smaller than the B-rep's one tolerance.
//
// Imports only the glTF types, like every scene file (scripts/check-layers.mjs, SCENE_ALLOWED).

/** A NURBS curve with plain arrays: `points` holds `dim` numbers per control point, not weighted; `knots` lists every knot with its multiplicity. */
export interface SceneCurve {
    degree : number;
    knots : ArrayLike<number>;
    points : ArrayLike<number>;
    weights : ArrayLike<number>;
}

/** A NURBS surface with plain arrays: `countU` rows of `countV` control points, 3 numbers each, not weighted (row-major, as `KHR_brep_surface_nurbs` lists them). */
export interface SceneSurface {
    degreeU : number;
    degreeV : number;
    countU : number;
    countV : number;
    knotsU : ArrayLike<number>;
    knotsV : ArrayLike<number>;
    points : ArrayLike<number>;
    weights : ArrayLike<number>;
}

/** One use of an edge by a loop: the edge, whether the loop runs with its curve, and the edge's curve in the face's parameters (u, v). */
export interface SceneEdgeUse {
    edge : number;
    forward : boolean;
    uv : SceneCurve;
}

/** A closed shell of trimmed NURBS faces, as `Scenes.part` takes it and `Scenes.parts` gives it back. */
export interface SceneBrep {
    /** The B-rep's tolerance: the largest gap between connected entities (mm). */
    tolerance : number;
    /** The vertices, 3 numbers each (mm, in the part's frame). */
    vertices : ArrayLike<number>;
    /** Each edge: its 3D curve from its start vertex to its end vertex, over the curve's whole knot domain, and its own tolerance. */
    edges : Array<{ curve : SceneCurve, start : number, end : number, tolerance : number }>;
    /** Each face: its surface, whether the surface's normal points out of the solid, its name, and its loops (the outer one first). */
    faces : Array<{ surface : SceneSurface, sameSense : boolean, name : string, loops : Array<Array<SceneEdgeUse>> }>;
}

/** The extensions a scene with a B-rep lists in `extensionsUsed` (none is required: the mesh beside it stays the fallback). */
export const BREP_EXTENSIONS = ["KHR_brep", "KHR_brep_surface_nurbs", "KHR_brep_curve_nurbs", "KHR_accessor_float64"] as const;

const NS = "nurbs-ts";
const VOID = 0, SOLID = 1, SAME = 0, OPPOSITE = 1, TOP = 0, BOTTOM = 1, POINT = 1;

/** What a B-rep's arrays are written with: a buffer view per array, then an accessor on it (`Pack` in Scene.ts). */
export interface BrepPacker {
    view( data : ArrayBufferView ) : number;
    accessor( a : GltfAccessor ) : number;
}

/** `a[i]`, or NaN past its end: a reading that every check below then refuses. */
const num = ( a : ArrayLike<number>, i : number ) : number => a[i] ?? NaN;
/** `a[i]` as an index into something else, which must be there. */
const item = <T>( a : ArrayLike<T>, i : number, what : string ) : T => {
    const v = a[i];
    if (v === undefined) throw new Error( `${what}: index ${String( i )} is past the end` );
    return v;
};

const finite = ( a : ArrayLike<number>, what : string ) => {
    for (let i = 0; i < a.length; i++) if (!Number.isFinite( a[i] )) throw new Error( `Scenes.part: brep ${what}[${String( i )}] is not finite` );
};

const checkCurve = ( c : SceneCurve, dim : number, what : string ) => {
    const n = c.weights.length;
    if (!Number.isInteger( c.degree ) || c.degree < 1 || n < c.degree + 1) throw new Error( `Scenes.part: brep ${what} has degree ${String( c.degree )} and ${String( n )} control points` );
    if (c.points.length != dim * n) throw new Error( `Scenes.part: brep ${what} has ${String( c.points.length )} coordinates for ${String( n )} control points of dimension ${String( dim )}` );
    if (c.knots.length != n + c.degree + 1) throw new Error( `Scenes.part: brep ${what} has ${String( c.knots.length )} knots, not ${String( n + c.degree + 1 )}` );
    finite( c.points, what + " points" ); finite( c.knots, what + " knots" ); finite( c.weights, what + " weights" );
    for (let i = 0; i < n; i++) if (!(num( c.weights, i ) > 0)) throw new Error( `Scenes.part: brep ${what} weight ${String( i )} is not positive` );
};

/**
 * Writes a B-rep's arrays and returns the BrepArray object of `KHR_brep` (with its two inner extensions and our extras),
 * whose numbers are accessor indices of `pack`. Every geometric number is written as a double.
 */
export const packBrep = ( b : SceneBrep, pack : BrepPacker ) : { [k : string] : unknown } => {
    const nv = b.vertices.length / 3;
    if (!Number.isInteger( nv )) throw new Error( "Scenes.part: brep vertices are not three numbers each" );
    if (!(b.tolerance >= 0)) throw new Error( `Scenes.part: brep tolerance ${String( b.tolerance )} is not zero or more` );
    finite( b.vertices, "vertices" );
    b.edges.forEach( ( e, i ) => {
        checkCurve( e.curve, 3, `edge ${String( i )}` );
        if (!(e.start < nv && e.end < nv && e.start >= 0 && e.end >= 0)) throw new Error( `Scenes.part: brep edge ${String( i )} names a vertex that does not exist` );
        if (!(e.tolerance >= 0)) throw new Error( `Scenes.part: brep edge ${String( i )} tolerance ${String( e.tolerance )} is not zero or more` );
    } );
    // every edge used once each way (twice by one face for a seam): a closed shell
    const forward = new Uint32Array( b.edges.length ), reversed = new Uint32Array( b.edges.length );
    b.faces.forEach( ( f, i ) => {
        const s = f.surface, n = s.countU * s.countV;
        if (!Number.isInteger( s.degreeU ) || !Number.isInteger( s.degreeV ) || s.degreeU < 1 || s.degreeV < 1 || s.countU < s.degreeU + 1 || s.countV < s.degreeV + 1)
            throw new Error( `Scenes.part: brep face ${String( i )}'s surface has degrees ${String( s.degreeU )}, ${String( s.degreeV )} and ${String( s.countU )} x ${String( s.countV )} control points` );
        if (s.points.length != 3 * n || s.weights.length != n) throw new Error( `Scenes.part: brep face ${String( i )}'s surface has the wrong number of points or weights` );
        if (s.knotsU.length != s.countU + s.degreeU + 1 || s.knotsV.length != s.countV + s.degreeV + 1) throw new Error( `Scenes.part: brep face ${String( i )}'s surface has the wrong number of knots` );
        finite( s.points, `face ${String( i )} points` ); finite( s.knotsU, `face ${String( i )} knots u` ); finite( s.knotsV, `face ${String( i )} knots v` ); finite( s.weights, `face ${String( i )} weights` );
        for (let k = 0; k < n; k++) if (!(num( s.weights, k ) > 0)) throw new Error( `Scenes.part: brep face ${String( i )} weight ${String( k )} is not positive` );
        if (f.loops.length == 0) throw new Error( `Scenes.part: brep face ${String( i )} has no loop` );
        f.loops.forEach( ( l, j ) => {
            if (l.length == 0) throw new Error( `Scenes.part: brep face ${String( i )} loop ${String( j )} has no edge` );
            l.forEach( ( u, k ) => {
                if (!(u.edge >= 0 && u.edge < b.edges.length)) throw new Error( `Scenes.part: brep face ${String( i )} loop ${String( j )} names edge ${String( u.edge )}, which does not exist` );
                checkCurve( u.uv, 2, `face ${String( i )} loop ${String( j )} use ${String( k )} uv` );
                const count = u.forward ? forward : reversed;
                count[u.edge] = num( count, u.edge ) + 1;
            } );
        } );
    } );
    forward.forEach( ( f, i ) => { const r = num( reversed, i ); if (f != 1 || r != 1) throw new Error( `Scenes.part: brep edge ${String( i )} is used ${String( f )} times forward and ${String( r )} times reversed; a closed shell uses it once each way` ); } );

    const ints = ( a : ArrayLike<number> ) => Uint32Array.from( a ), bytes = ( a : ArrayLike<number> ) => Uint8Array.from( a );
    const scalar = ( data : Uint32Array | Uint8Array | Float64Array, name : string ) => pack.accessor( {
        bufferView : pack.view( data ), count : data.length, type : "SCALAR", name,
        componentType : data instanceof Float64Array ? GLTF.DOUBLE : data instanceof Uint8Array ? GLTF.UNSIGNED_BYTE : GLTF.UNSIGNED_INT
    } );
    const vec = ( data : Float64Array | Uint32Array, type : "VEC2" | "VEC3", name : string ) => pack.accessor( {
        bufferView : pack.view( data ), count : data.length / (type == "VEC2" ? 2 : 3), type, name,
        componentType : data instanceof Float64Array ? GLTF.DOUBLE : GLTF.UNSIGNED_INT
    } );
    const doubles = ( parts : Array<ArrayLike<number>> ) => {
        const out = new Float64Array( parts.reduce( ( s, p ) => s + p.length, 0 ) );
        let o = 0;
        for (const p of parts) { out.set( Array.from( p ), o ); o += p.length; }
        return out;
    };
    // the box of the vertices and of every control point (rational pieces lie in the hull of their points)
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    const grow = ( p : ArrayLike<number> ) => {
        for (let i = 0; i < p.length; i += 3) for (let c = 0; c < 3; c++) { const x = num( p, i + c ); min[c] = Math.min( num( min, c ), x ); max[c] = Math.max( num( max, c ), x ); }
    };
    grow( b.vertices );
    for (const e of b.edges) grow( e.curve.points );
    for (const f of b.faces) grow( f.surface.points );
    if (!(num( min, 0 ) <= num( max, 0 ))) { min.fill( 0 ); max.fill( 0 ); }

    const loops = b.faces.flatMap( f => f.loops ), all = loops.flat();
    // radial cycles: the uses of each edge, in the order the loops list them, each pointing to the next
    const usesOf = b.edges.map( () => [] as Array<number> );
    all.forEach( ( u, i ) => item( usesOf, u.edge, "Scenes.part: brep edge-use" ).push( i ) );
    const next = new Uint32Array( all.length );
    for (const list of usesOf) list.forEach( ( u, k ) => { next[u] = num( list, (k + 1) % list.length ); } );
    const senseOfUse : Array<boolean> = [];
    for (const f of b.faces) for (const l of f.loops) for (let k = 0; k < l.length; k++) senseOfUse.push( f.sameSense );

    const surfaces = b.faces.map( f => f.surface ), curves = b.edges.map( e => e.curve ), uvs = all.map( u => u.uv );
    const brepArray = {
        brepTolerance : scalar( Float64Array.of( b.tolerance ), "brep tolerance" ),
        brepExtent : vec( Float64Array.from( [...min, ...max] ), "VEC3", "brep extent" ),
        brepRegionCount : scalar( Uint8Array.of( 2 ), "brep region count" ),
        regionShellCount : scalar( Uint32Array.of( 1, 1 ), "region shell count" ),
        regionType : scalar( Uint8Array.of( VOID, SOLID ), "region type" ),
        shellFaceuseCount : scalar( Uint32Array.of( b.faces.length, b.faces.length ), "shell face-use count" ),
        faceuseFaceIndex : scalar( ints( [...b.faces.map( ( _, i ) => i ), ...b.faces.map( ( _, i ) => i )] ), "face-use face" ),
        faceuseOrientation : scalar( bytes( [...b.faces.map( f => f.sameSense ? SAME : OPPOSITE ), ...b.faces.map( f => f.sameSense ? OPPOSITE : SAME )] ), "face-use orientation" ),
        faceLoopCount : scalar( ints( b.faces.map( f => f.loops.length ) ), "face loop count" ),
        faceRange : vec( doubles( surfaces.map( s => [num( s.knotsU, 0 ), num( s.knotsV, 0 ), num( s.knotsU, s.knotsU.length - 1 ), num( s.knotsV, s.knotsV.length - 1 )] ) ), "VEC2", "face range" ),
        loopEdgeuseCount : scalar( ints( loops.map( l => l.length ) ), "loop edge-use count" ),
        edgeuseEdgeIndex : scalar( ints( all.map( u => u.edge ) ), "edge-use edge" ),
        edgeuseOrientation : scalar( bytes( all.map( u => u.forward ? SAME : OPPOSITE ) ), "edge-use orientation" ),
        edgeuseRadialEntryType : scalar( bytes( all.map( ( u, i ) => u.forward != senseOfUse[i] ? TOP : BOTTOM ) ), "edge-use radial entry" ),
        edgeuseNextRadialEdgeuseIndex : scalar( next, "edge-use next radial" ),
        edgeRange : vec( doubles( curves.map( c => [num( c.knots, 0 ), num( c.knots, c.knots.length - 1 )] ) ), "VEC2", "edge range" ),
        edgeVertexIndices : vec( ints( b.edges.flatMap( e => [e.start, e.end] ) ), "VEC2", "edge vertices" ),
        vertexPointType : scalar( new Uint8Array( nv ).fill( POINT ), "vertex point type" ),
        vertexPointPosition : vec( Float64Array.from( b.vertices ), "VEC3", "vertex position" ),
        extensions : {
            KHR_brep_surface_nurbs : {
                surfaceNurbsVertexCountU : scalar( ints( surfaces.map( s => s.countU ) ), "surface count u" ),
                surfaceNurbsVertexCountV : scalar( ints( surfaces.map( s => s.countV ) ), "surface count v" ),
                surfaceNurbsControlVertices : vec( doubles( surfaces.map( s => s.points ) ), "VEC3", "surface control vertices" ),
                surfaceNurbsOrderU : scalar( ints( surfaces.map( s => s.degreeU + 1 ) ), "surface order u" ),
                surfaceNurbsOrderV : scalar( ints( surfaces.map( s => s.degreeV + 1 ) ), "surface order v" ),
                surfaceNurbsKnotsU : scalar( doubles( surfaces.map( s => s.knotsU ) ), "surface knots u" ),
                surfaceNurbsKnotsV : scalar( doubles( surfaces.map( s => s.knotsV ) ), "surface knots v" ),
                surfaceNurbsWeights : scalar( doubles( surfaces.map( s => s.weights ) ), "surface weights" )
            },
            KHR_brep_curve_nurbs : {
                edgeCurveNurbsVertexCount : scalar( ints( curves.map( c => c.weights.length ) ), "edge curve count" ),
                edgeCurveNurbsControlVertices : vec( doubles( curves.map( c => c.points ) ), "VEC3", "edge curve control vertices" ),
                edgeCurveNurbsOrder : scalar( ints( curves.map( c => c.degree + 1 ) ), "edge curve order" ),
                edgeCurveNurbsKnots : scalar( doubles( curves.map( c => c.knots ) ), "edge curve knots" ),
                edgeCurveNurbsWeights : scalar( doubles( curves.map( c => c.weights ) ), "edge curve weights" ),
                uvCurveNurbsVertexCount : scalar( ints( uvs.map( c => c.weights.length ) ), "uv curve count" ),
                uvCurveNurbsControlVertices : vec( doubles( uvs.map( c => c.points ) ), "VEC2", "uv curve control vertices" ),
                uvCurveNurbsOrder : scalar( ints( uvs.map( c => c.degree + 1 ) ), "uv curve order" ),
                uvCurveNurbsKnots : scalar( doubles( uvs.map( c => c.knots ) ), "uv curve knots" ),
                uvCurveNurbsWeights : scalar( doubles( uvs.map( c => c.weights ) ), "uv curve weights" )
            }
        },
        extras : { [NS] : {
            faceNames : b.faces.map( f => f.name ),
            edgeTolerance : scalar( Float64Array.from( b.edges.map( e => e.tolerance ) ), "edge tolerance" )
        } }
    };
    return brepArray;
};

/** The accessor indices a BrepArray object holds (its own properties, its two inner extensions', our extras'), as [object, key] pairs. */
export const brepAccessorSlots = ( o : { [k : string] : unknown } ) : Array<[{ [k : string] : unknown }, string]> => {
    const slots : Array<[{ [k : string] : unknown }, string]> = [];
    const take = ( x : unknown ) => {
        if (typeof x != "object" || x == null) return;
        const r = x as { [k : string] : unknown };
        for (const k of Object.keys( r )) if (typeof r[k] == "number") slots.push( [r, k] );
    };
    take( o );
    const ext = o["extensions"] as { [k : string] : unknown } | undefined;
    take( ext?.["KHR_brep_surface_nurbs"] ); take( ext?.["KHR_brep_curve_nurbs"] );
    take( ( o["extras"] as { [k : string] : unknown } | undefined )?.[NS] );
    return slots;
};

/**
 * Reads back a BrepArray written by `packBrep` (one B-rep, a void and a solid region of one shell each, face-use i of
 * each shell on face i, opposite in the two): `array` reads an accessor as a
 * typed array. Refuses the layouts `packBrep` does not write (several B-reps, more shells, wire edges, loops of one
 * vertex, other surface or curve types) rather than misreading them.
 */
export const readBrep = ( o : { [k : string] : unknown }, array : ( accessor : number ) => ArrayLike<number> ) : SceneBrep => {
    const what = "Scenes.parts: KHR_brep";
    const maybe = ( from : { [k : string] : unknown } | undefined, k : string ) : ArrayLike<number> | null => {
        const i = from?.[k];
        return typeof i == "number" ? array( i ) : null;
    };
    const at = ( from : { [k : string] : unknown } | undefined, k : string ) : ArrayLike<number> => {
        const a = maybe( from, k );
        if (a == null) throw new Error( `${what}: ${k} is missing` );
        return a;
    };
    const ext = ( o["extensions"] ?? {} ) as { [k : string] : { [k : string] : unknown } | undefined };
    const S = ext["KHR_brep_surface_nurbs"], C = ext["KHR_brep_curve_nurbs"];
    const own = ( o["extras"] as { [k : string] : { [k : string] : unknown } | undefined } | undefined )?.[NS];
    const regions = at( o, "brepRegionCount" );
    if (regions.length != 1) throw new Error( `${what}: ${String( regions.length )} B-reps in one array; one is read` );
    const shells = at( o, "regionShellCount" );
    if (shells.length != 2 || shells[0] != 1 || shells[1] != 1) throw new Error( `${what}: the regions are not a void and a solid of one shell each` );
    const types = at( o, "regionType" );
    if (types[0] != VOID || types[1] != SOLID) throw new Error( `${what}: the regions are not a void and a solid` );
    for (const k of ["shellWireEdgeCount", "shellPointType", "loopVertexIndex", "faceSurfaceType", "edgeCurveType"])
        if (o[k] != null) { const a = array( o[k] as number ); for (let i = 0; i < a.length; i++) if (a[i] != 0) throw new Error( `${what}: ${k} is not read` ); }
    const perShell = at( o, "shellFaceuseCount" ), nFaces = num( perShell, 0 );
    if (perShell.length != 2 || perShell[1] != nFaces) throw new Error( `${what}: the two shells do not use the same faces` );
    const faceOf = at( o, "faceuseFaceIndex" ), orient = at( o, "faceuseOrientation" );
    const loopCount = at( o, "faceLoopCount" ), useCount = at( o, "loopEdgeuseCount" );
    const useEdge = at( o, "edgeuseEdgeIndex" ), useOrient = at( o, "edgeuseOrientation" );
    const edgeVerts = at( o, "edgeVertexIndices" ), vertices = at( o, "vertexPointPosition" );
    // every count a whole number, and the counts adding up to the arrays they index, before anything is built from them
    const total = ( a : ArrayLike<number>, k : string ) => {
        let t = 0;
        for (let i = 0; i < a.length; i++) { const x = num( a, i ); if (!Number.isInteger( x ) || x < 0) throw new Error( `${what}: ${k}[${String( i )}] is not a count` ); t += x; }
        return t;
    };
    if (faceOf.length != 2 * nFaces || orient.length != 2 * nFaces) throw new Error( `${what}: the face-uses are not two per face` );
    if (loopCount.length != nFaces) throw new Error( `${what}: ${String( loopCount.length )} faces have loop counts, for ${String( nFaces )} faces` );
    if (total( loopCount, "faceLoopCount" ) != useCount.length) throw new Error( `${what}: the faces' loop counts do not add up to the loops` );
    const nUses = total( useCount, "loopEdgeuseCount" );
    if (nUses != useEdge.length || nUses != useOrient.length) throw new Error( `${what}: the loops' edge-use counts do not add up to the edge-uses` );
    const tol = num( at( o, "brepTolerance" ), 0 );
    const names = ( own?.["faceNames"] ?? [] ) as Array<string>, edgeTol = maybe( own, "edgeTolerance" );
    // the curves of a list, one after another: counts, orders, then flat points, knots and weights
    const curves = ( prefix : string, dim : number, from : { [k : string] : unknown } | undefined ) : Array<SceneCurve> => {
        const n = at( from, prefix + "VertexCount" ), ord = at( from, prefix + "Order" );
        const pts = at( from, prefix + "ControlVertices" ), knots = at( from, prefix + "Knots" ), w = at( from, prefix + "Weights" );
        const nPoints = total( n, prefix + "VertexCount" ), nKnots = nPoints + total( ord, prefix + "Order" );
        if (ord.length != n.length || pts.length != dim * nPoints || w.length != nPoints || knots.length != nKnots)
            throw new Error( `${what}: ${prefix}'s counts do not add up to its points, weights and knots` );
        const out : Array<SceneCurve> = [];
        let p = 0, k = 0;
        for (let i = 0; i < n.length; i++) {
            const m = num( n, i ), d = num( ord, i ) - 1;
            out.push( { degree : d, points : Array.prototype.slice.call( pts, dim * p, dim * (p + m) ) as Array<number>, weights : Array.prototype.slice.call( w, p, p + m ) as Array<number>, knots : Array.prototype.slice.call( knots, k, k + m + d + 1 ) as Array<number> } );
            p += m; k += m + d + 1;
        }
        return out;
    };
    const edgeCurves = curves( "edgeCurveNurbs", 3, C ), uvCurves = curves( "uvCurveNurbs", 2, C );
    if (uvCurves.length != nUses) throw new Error( `${what}: ${String( uvCurves.length )} (u, v) curves for ${String( nUses )} edge-uses` );
    if (edgeVerts.length != 2 * edgeCurves.length) throw new Error( `${what}: the edges' vertices are not two per edge` );
    for (let i = 0; i < nUses; i++) if (!(num( useEdge, i ) < edgeCurves.length)) throw new Error( `${what}: edge-use ${String( i )} names an edge that does not exist` );
    const cu = at( S, "surfaceNurbsVertexCountU" ), cv = at( S, "surfaceNurbsVertexCountV" ), ou = at( S, "surfaceNurbsOrderU" ), ov = at( S, "surfaceNurbsOrderV" );
    const sp = at( S, "surfaceNurbsControlVertices" ), ku = at( S, "surfaceNurbsKnotsU" ), kv = at( S, "surfaceNurbsKnotsV" ), sw = at( S, "surfaceNurbsWeights" );
    {
        total( cu, "surfaceNurbsVertexCountU" ); total( cv, "surfaceNurbsVertexCountV" ); total( ou, "surfaceNurbsOrderU" ); total( ov, "surfaceNurbsOrderV" );
        let np = 0, nu = 0, nv = 0;
        for (let i = 0; i < cu.length; i++) { np += num( cu, i ) * num( cv, i ); nu += num( cu, i ) + num( ou, i ); nv += num( cv, i ) + num( ov, i ); }
        if (cv.length != cu.length || ou.length != cu.length || ov.length != cu.length || cu.length != nFaces || sp.length != 3 * np || sw.length != np || ku.length != nu || kv.length != nv)
            throw new Error( `${what}: the surfaces' counts do not add up to their points, weights and knots, one surface per face` );
    }
    const surfaces : Array<SceneSurface> = [];
    let p = 0, a = 0, c = 0;
    for (let i = 0; i < cu.length; i++) {
        const nu = num( cu, i ), nv = num( cv, i ), du = num( ou, i ) - 1, dv = num( ov, i ) - 1;
        surfaces.push( {
            degreeU : du, degreeV : dv, countU : nu, countV : nv,
            points : Array.prototype.slice.call( sp, 3 * p, 3 * (p + nu * nv) ) as Array<number>, weights : Array.prototype.slice.call( sw, p, p + nu * nv ) as Array<number>,
            knotsU : Array.prototype.slice.call( ku, a, a + nu + du + 1 ) as Array<number>, knotsV : Array.prototype.slice.call( kv, c, c + nv + dv + 1 ) as Array<number>
        } );
        p += nu * nv; a += nu + du + 1; c += nv + dv + 1;
    }
    const edges = edgeCurves.map( ( curve, i ) => ({ curve, start : num( edgeVerts, 2 * i ), end : num( edgeVerts, 2 * i + 1 ), tolerance : edgeTol?.[i] ?? tol }) );
    // the faces in face-use order (`packBrep` writes face-use i on face i), their loops and uses in order
    const facesByIndex : SceneBrep["faces"] = [];
    let loop = 0, use = 0;
    for (let f = 0; f < loopCount.length; f++) {
        const loops : Array<Array<SceneEdgeUse>> = [];
        for (let l = 0; l < num( loopCount, f ); l++, loop++) {
            const list : Array<SceneEdgeUse> = [];
            for (let u = 0; u < num( useCount, loop ); u++, use++) list.push( { edge : num( useEdge, use ), forward : useOrient[use] == SAME, uv : item( uvCurves, use, what ) } );
            loops.push( list );
        }
        facesByIndex.push( { surface : item( surfaces, f, what ), sameSense : false, name : names[f] ?? "", loops } );
    }
    if (nFaces != facesByIndex.length) throw new Error( `${what}: ${String( nFaces )} face-uses per shell for ${String( facesByIndex.length )} faces` );
    for (let u = 0; u < nFaces; u++) {
        if (faceOf[u] != u || faceOf[nFaces + u] != u || orient[u] == orient[nFaces + u]) throw new Error( `${what}: face-use ${String( u )} of each shell is not face ${String( u )}, once each way` );
        item( facesByIndex, u, what ).sameSense = orient[nFaces + u] == OPPOSITE;
    }
    return { tolerance : tol, vertices : Array.from( vertices ), edges, faces : facesByIndex };
};
