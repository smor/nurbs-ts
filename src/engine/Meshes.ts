import { Eval } from "../eval/Eval.js";
import { ShellBuilder } from "../solid/BrepShell.js";
import type { TriMesh } from "../solid/TriMesh.js";
import type { Graph, GraphResult } from "../model/Graph.js";
import { Fdlibm } from "../core/Fdlibm.js";

/**
 * The exact surface normal at a triangle corner: `at( t, k )` gives the normal at corner k of triangle t, or null
 * where none could be had.
 */
export type CornerNormal = ( t : number, k : number ) => Array<number> | null;

/**
 * A mesh as transferable arrays: positions, triangles, for each triangle the index of its face name in `names`, and
 * for each triangle corner the exact normal of its face's surface there (0, 0, 0 where none could be had: the viewer
 * then averages the triangles'). `transfer` lists the buffers, to hand to `postMessage`.
 */
export interface PackedMesh {
    pos : Float32Array;
    idx : Uint32Array;
    face : Uint32Array;
    names : Array<string>;
    normal : Float32Array;
    transfer : Array<ArrayBuffer>;
}

// A surface's normal, or null where it has none: at a point the surface collapses to (the centre of a turned cap),
// whose normal is then taken at the triangle's middle instead.
const DEGENERATE = 1e-12;
const normalAt = ( s : Parameters<typeof Eval.rationalSurfaceNormal>[0], uv : ArrayLike<number> ) : Array<number> | null => {
    const n = Eval.rationalSurfaceNormal( s, uv[0], uv[1] );
    return Fdlibm.hypot( n[0], n[1], n[2] ) > DEGENERATE ? n : null;
};

/**
 * How `Meshes.pack`, `Meshes.analysis` and `Meshes.view` give their arrays: `reuse` writes them into working buffers kept
 * from one such call to the next, which the next call with `reuse` overwrites, instead of new ones (`transfer` is then
 * empty, since the buffers stay here). The engine packs with `reuse`: since ENGINE_PROTOCOL 2 its packed mesh only feeds
 * `Scenes.part`, which copies it into the scene's own buffer at once (#194). Fresh arrays for every output were about
 * 430 MB of ArrayBuffers on each edit of the pottery shelf, which survived into V8's old generation while the scene was
 * made from them, and their external memory started full collections of a heap of several GB (02-07 on #194).
 */
export interface PackOptions {
    /** Write into the working buffers (valid until the next packing with `reuse`), not into new arrays. */
    reuse? : boolean;
    /**
     * Keep the corner normals of the analysis or view mesh with the result, and take them from there when the same
     * result is packed again on the same surfaces (`Meshes.analysis`, `Meshes.view`; `pack` ignores it). The bytes are
     * the same either way.
     */
    keep? : boolean;
}

// The corner normals of the meshes packed with `keep` (36 bytes a triangle), with the numbers of the surfaces they were
// computed on: an analysis mesh's by its result, a view mesh's by its export mesh, which the graph keeps per result
// (Graph.exportMesh). The exact normal at every corner is most of the cost of packing a mesh (Newton projections and
// surface derivatives: 19 s of each edit of the pottery shelf, in Node, for its 72 outputs the edit did not change,
// 02-08 on #194), and a result taken from the graph's cache has the same corners as before. Kept in WeakMaps, a result's
// normals go when the graph's cache lets the result go. The check of the surfaces is exact: building a result's exact
// shell moves some of its surfaces' control points (#220), which changes its analysis normals afterwards.
interface Kept {
    surfaces : Float64Array;
    normal : Float32Array;
}
const KEPT_ANALYSIS = new WeakMap<object, Kept>(), KEPT_VIEW = new WeakMap<object, Kept>();

type Faces = GraphResult["result"]["faces"];

// every number the faces' surfaces are evaluated from (degrees, knots, homogeneous control points), with their counts
const surfaceNumbers = ( faces : Faces ) : Float64Array => {
    const out : Array<number> = [faces.length];
    for (const f of faces) {
        const s = f.surface;
        out.push( s.degreeU, s.degreeV, s.knotsU.length, ...s.knotsU, s.knotsV.length, ...s.knotsV, s.controlPoints.length );
        for (const row of s.controlPoints) {
            out.push( row.length );
            for (const q of row) { out.push( q.length ); for (const x of q) out.push( x ); }
        }
    }
    return Float64Array.from( out );
};

// the same numbers, bit for bit (Object.is: -0 is not 0)
const sameNumbers = ( a : Float64Array, b : Float64Array ) : boolean => a.length == b.length && a.every( ( x, i ) => Object.is( x, b[i] ) );

// `Meshes.pack`, with the corner normals kept under `key` when `options.keep` asks for it: taken from there when they were
// computed on the same surfaces, computed by `at` and kept otherwise
const packKept = ( kept : WeakMap<object, Kept>, key : object, faces : Faces, m : TriMesh, faceNames : Array<string>, at : CornerNormal, options : PackOptions ) : PackedMesh => {
    if (options.keep !== true) return Meshes.pack( m, faceNames, at, options );
    const surfaces = surfaceNumbers( faces ), k = kept.get( key );
    if (k != null && k.normal.length == 9 * m.triangles.length && sameNumbers( k.surfaces, surfaces )) {
        const p = Meshes.pack( m, faceNames, () => null, options );
        p.normal.set( k.normal );
        return p;
    }
    const p = Meshes.pack( m, faceNames, at, options );
    kept.set( key, { surfaces, normal : p.normal.slice() } );
    return p;
};

// the working buffers of `reuse`, grown when a mesh needs more (they keep the size of the largest mesh packed so far)
const WORK = new Map<string, ArrayBuffer>();
const work = ( slot : string, bytes : number ) : ArrayBuffer => {
    let b = WORK.get( slot );
    if (b == null || b.byteLength < bytes) { b = new ArrayBuffer( Math.max( bytes, 2 * (b?.byteLength ?? 0) ) ); WORK.set( slot, b ); }
    return b;
};

/**
 * The meshes of a graph evaluation as a view takes them, and the STL file of one: packed arrays with a face name per
 * triangle and the exact surface normal at every triangle corner. Pure (no DOM, no worker globals), so a page, a
 * worker and a Node script run the same code. Every member is static and names the class, never `this`, so each still
 * works detached as a plain function (`const { analysis } = Meshes`).
 */
export class Meshes {

    /** The display mesh's tolerance: the "view" preset, 0.1 mm and normals within 20 degrees between neighbours. */
    public static readonly DISPLAY = "view";

    /**
     * How far a view mesh vertex may be from its projection on its face, in mm: its chordal tolerance is 0.1 at most
     * between vertices, and vertices lie on the faces.
     */
    public static readonly ON_FACE = 0.05;

    /**
     * Packs a triangle mesh into transferable arrays. The face name of triangle i is `faceNames[i]`, and `at` gives the
     * exact normal at each corner, which is turned to point outward, along the triangle's own normal.
     *
     * @param m the mesh
     * @param faceNames for each triangle, the name of its face
     * @param at the exact surface normal at a triangle corner, or null where none could be had
     * @param options `reuse`: the arrays are working buffers that the next packing with `reuse` overwrites (`PackOptions`)
     */
    public static pack( m : TriMesh, faceNames : Array<string>, at : CornerNormal, options : PackOptions = {} ) : PackedMesh {
        const nv = m.vertices.length, nt = m.triangles.length, reuse = options.reuse === true;
        const pos = reuse ? new Float32Array( work( "pos", 12 * nv ), 0, 3 * nv ) : new Float32Array( 3 * nv );
        const idx = reuse ? new Uint32Array( work( "idx", 12 * nt ), 0, 3 * nt ) : new Uint32Array( 3 * nt );
        const face = reuse ? new Uint32Array( work( "face", 4 * nt ), 0, nt ) : new Uint32Array( nt );
        // (a corner with no normal stays 0, 0, 0: a working buffer is cleared first)
        const normal = reuse ? new Float32Array( work( "normal", 36 * nt ), 0, 9 * nt ).fill( 0 ) : new Float32Array( 9 * nt );
        m.vertices.forEach( (v, i) => { pos[3 * i] = v[0]; pos[3 * i + 1] = v[1]; pos[3 * i + 2] = v[2]; } );
        m.triangles.forEach( (q, i) => {
            idx[3 * i] = q[0]; idx[3 * i + 1] = q[1]; idx[3 * i + 2] = q[2];
            // the triangle's own normal, to point each surface normal outward (a face may run against its surface)
            const a = m.vertices[q[0]], b = m.vertices[q[1]], c = m.vertices[q[2]];
            const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const tn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            for (let k = 0; k < 3; k++) {
                const n = at( i, k );
                if (n == null) continue;
                const len = Fdlibm.hypot( n[0], n[1], n[2] );
                if (!(len > 1e-12)) continue;
                const sign = n[0] * tn[0] + n[1] * tn[1] + n[2] * tn[2] < 0 ? -1 / len : 1 / len;
                normal[9 * i + 3 * k] = n[0] * sign; normal[9 * i + 3 * k + 1] = n[1] * sign; normal[9 * i + 3 * k + 2] = n[2] * sign;
            }
        } );
        const names : Array<string> = [], ix = new Map<string, number>();
        faceNames.forEach( ( n, i ) => {
            let k = ix.get( n );
            if (k == null) { k = names.length; names.push( n ); ix.set( n, k ); }
            face[i] = k;
        } );
        return { pos, idx, face, names, normal, transfer : reuse ? [] : [pos.buffer, idx.buffer, face.buffer, normal.buffer] as Array<ArrayBuffer> };
    }

    /**
     * The analysis mesh of a result: the Booleans' own mesh, packed with the exact normals of its faces' surfaces (the
     * Booleans keep each corner's parameters on its face's surface).
     *
     * @param r the result
     * @param options `reuse`: into working buffers; `keep`: the corner normals kept with the result (`PackOptions`)
     */
    public static analysis( r : GraphResult, options : PackOptions = {} ) : PackedMesh {
        const R = r.result;
        return packKept( KEPT_ANALYSIS, R, R.faces, R.mesh, R.faceOf.map( f => r.faceNames[f] ), ( t, k ) => {
            const uv = R.cornerUV[t], s = R.faces[R.faceOf[t]].surface;
            if (uv == null) return null;
            return normalAt( s, uv[k] ) ?? normalAt( s, [(uv[0][0] + uv[1][0] + uv[2][0]) / 3, (uv[0][1] + uv[1][1] + uv[2][1]) / 3] );
        }, options );
    }

    /**
     * The view mesh of a result: its exact shell tessellated within the display tolerance (`Meshes.DISPLAY`), with far
     * fewer triangles than the analysis mesh, or null when the exact shell cannot be meshed (the analysis mesh then
     * stays). Its vertices lie on the exact faces: each is projected on its face's surface, from the last one's
     * parameters, for the normal there. `deviation` is the largest deviation from the exact faces measured, or null.
     *
     * @param graph the graph that evaluated `r`
     * @param r the result
     * @param options `reuse`: into working buffers; `keep`: the corner normals kept with the export mesh (`PackOptions`)
     */
    public static view( graph : Graph, r : GraphResult, options : PackOptions = {} ) : ( PackedMesh & { deviation : number | null } ) | null {
        let e;
        try { e = graph.exportMesh( r, Meshes.DISPLAY ); } catch { return null; }
        const proj = new Map<number, ReturnType<typeof ShellBuilder.projector>>(), last = new Map<number, [number, number]>(), done = new Map<string, Array<number>>();
        const m = e.mesh;
        return { ...packKept( KEPT_VIEW, e, r.result.faces, m, e.faceNames, ( t, k ) => {
            // by the face itself, not its name: two faces can share one (the halves of a circle's side, #122)
            const f = e!.faceOf?.[t];
            if (f == null || r.result.faces[f] == null) return null;
            const v = m.triangles[t][k], key = f + "/" + v;
            const known = done.get( key );
            if (known != null) return known;
            const s = r.result.faces[f].surface;
            let P = proj.get( f );
            if (P == null) { P = ShellBuilder.projector( s ); proj.set( f, P ); }
            // from the last vertex's parameters, which is fast; from the surface's own seeds when that lands elsewhere
            // (the vertex lies on the face, to the mesh's tolerance)
            const p = m.vertices[v];
            let hit = P( p, last.get( f ) );
            if (Fdlibm.hypot( hit.p[0] - p[0], hit.p[1] - p[1], hit.p[2] - p[2] ) > Meshes.ON_FACE) hit = P( p );
            last.set( f, hit.uv as [number, number] );
            const n = normalAt( s, hit.uv );
            if (n == null) {
                // a pole: the normal at the triangle's centroid, projected on the face (not kept for the vertex's other
                // triangles, which have centroids of their own)
                const q = m.triangles[t], c = [0, 1, 2].map( j => (m.vertices[q[0]][j] + m.vertices[q[1]][j] + m.vertices[q[2]][j]) / 3 );
                return normalAt( s, P( c ).uv );
            }
            done.set( key, n );
            return n;
        }, options ), deviation : e.deviation };
    }

    /**
     * A mesh as a binary STL file (little-endian: an 80-byte header, the triangle count, then per triangle its unit
     * normal from its corners, its three corners as 32-bit floats and a zero attribute word), in millimetres as
     * slicers assume.
     *
     * @param m the mesh
     * @param header the file's header text, cut to 80 bytes
     */
    public static stl( m : TriMesh, header = "nurbs-ts" ) : ArrayBuffer {
        const n = m.triangles.length, buf = new ArrayBuffer( 84 + 50 * n ), v = new DataView( buf );
        const h = new TextEncoder().encode( header.slice( 0, 80 ) );
        new Uint8Array( buf, 0, h.length ).set( h );
        v.setUint32( 80, n, true );
        m.triangles.forEach( ( q, i ) => {
            const a = m.vertices[q[0]], b = m.vertices[q[1]], c = m.vertices[q[2]];
            const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            const l = Fdlibm.hypot( nn[0], nn[1], nn[2] ) || 1;
            let o = 84 + 50 * i;
            for (const x of [nn[0] / l, nn[1] / l, nn[2] / l, ...a, ...b, ...c]) { v.setFloat32( o, x, true ); o += 4; }
            v.setUint16( o, 0, true );
        } );
        return buf;
    }

    /**
     * The print mesh of a result as STL: the export mesh within 0.02 mm of the exact faces, the analysis mesh failing
     * that. The file's header is `<name>, from nurbs-ts`.
     *
     * @param graph the graph that evaluated `r`
     * @param r the result
     * @param name the file's name, for its header
     */
    public static printStl( graph : Graph, r : GraphResult, name : string ) : { data : ArrayBuffer, triangles : number, deviation : number | null } {
        let m : TriMesh = r.result.mesh, deviation : number | null = null;
        try { const e = graph.exportMesh( r, "print" ); m = e.mesh; deviation = e.deviation; } catch { /* the analysis mesh, closed too */ }
        return { data : Meshes.stl( m, `${name}, from nurbs-ts` ), triangles : m.triangles.length, deviation };
    }
}
