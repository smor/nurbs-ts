import { Analyze } from "../eval/Analyze.js";
import { Eval } from "../eval/Eval.js";
import { ShellBuilder } from "../solid/BrepShell.js";
import type { TriMesh } from "../solid/TriMesh.js";
import type { NurbsSurfaceData } from "../core/Data.js";
import type { Graph, GraphResult } from "../model/Graph.js";
import type { MeshTolerance } from "../solid/ShellMesher.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { FACE_POLE_TOLERANCE } from "../core/Constants.js";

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
    /** Each triangle corner's parameters (u, v) on its face's surface, 6 floats per triangle (NaN where none), when the packing was asked for them (#254). */
    uv? : Float32Array;
    /** Each triangle's face of the result (`GraphResult.faces`, the source of the exact shell's faces), with `uv`: the face whose surface the (u, v) are on, which a face name alone does not tell (two faces can share one, #122). */
    source? : Uint32Array;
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
     * Also give each corner's (u, v) on its face's surface (`PackedMesh.uv`, #254), always in a new array. `Meshes.pack`
     * takes them from `uvAt`; `analysis` and `view` from the parameters they already find for the normals.
     */
    uv? : boolean;
}

/** The parameters (u, v) of a triangle corner on its face's surface, or null where none could be had. */
export type CornerUV = ( t : number, k : number ) => ArrayLike<number> | null;

// A pole, for a view mesh corner's (u, v) (#254): where one first derivative of the surface is below this share of the
// other's, so moving that parameter does not move the point (the centre of a turned cap: 1e-15 against 56 on a vase).
// The same share FaceEdges takes to call a domain side a pole.
const POLE = FACE_POLE_TOLERANCE;

// the source of a triangle that has none (a mesh with no face map)
const NO_SOURCE = 0xFFFFFFFF;
/** A point's (u, v) on its face's surface. */
type UV = [number, number];
/** `a[i]`, or NaN past its end (every index here is within its array). */
const num = ( a : ArrayLike<number>, i : number ) : number => a[i] ?? NaN;
/** `a[i]`, which may be past its end. */
const entry = <T>( a : ArrayLike<T>, i : number ) : T | undefined => a[i];
/** The length of a vector of three numbers, 0 when there is none. */
const length = ( v : ArrayLike<number> | undefined ) : number => v == null ? 0 : Fdlibm.hypot( num( v, 0 ), num( v, 1 ), num( v, 2 ) );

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
    public static pack( m : TriMesh, faceNames : Array<string>, at : CornerNormal, options : PackOptions = {}, uvAt : CornerUV | null = null, sourceOf : ( ( t : number ) => number ) | null = null ) : PackedMesh {
        const nv = m.vertices.length, nt = m.triangles.length, reuse = options.reuse === true;
        const pos = reuse ? new Float32Array( work( "pos", 12 * nv ), 0, 3 * nv ) : new Float32Array( 3 * nv );
        const idx = reuse ? new Uint32Array( work( "idx", 12 * nt ), 0, 3 * nt ) : new Uint32Array( 3 * nt );
        const face = reuse ? new Uint32Array( work( "face", 4 * nt ), 0, nt ) : new Uint32Array( nt );
        // (a corner with no normal stays 0, 0, 0: a working buffer is cleared first)
        const normal = reuse ? new Float32Array( work( "normal", 36 * nt ), 0, 9 * nt ).fill( 0 ) : new Float32Array( 9 * nt );
        const uv = options.uv === true ? new Float32Array( 6 * nt ).fill( NaN ) : null;
        const source = uv != null && sourceOf != null ? Uint32Array.from( { length : nt }, ( _, t ) => sourceOf( t ) ) : null;
        m.vertices.forEach( (v, i) => { pos[3 * i] = v[0]; pos[3 * i + 1] = v[1]; pos[3 * i + 2] = v[2]; } );
        m.triangles.forEach( (q, i) => {
            idx[3 * i] = q[0]; idx[3 * i + 1] = q[1]; idx[3 * i + 2] = q[2];
            // the triangle's own normal, to point each surface normal outward (a face may run against its surface)
            const a = m.vertices[q[0]], b = m.vertices[q[1]], c = m.vertices[q[2]];
            const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const tn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
            const ns = [at( i, 0 ), at( i, 1 ), at( i, 2 )];
            // (after the triangle's three normals: a corner's (u, v) can depend on its triangle's other corners)
            if (uv != null && uvAt != null) for (let k = 0; k < 3; k++) { const p = uvAt( i, k ); if (p != null) { uv[6 * i + 2 * k] = num( p, 0 ); uv[6 * i + 2 * k + 1] = num( p, 1 ); } }
            for (let k = 0; k < 3; k++) {
                const n = ns[k];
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
        const transfer = reuse ? [] : [pos.buffer, idx.buffer, face.buffer, normal.buffer] as Array<ArrayBuffer>;
        if (uv != null) transfer.push( uv.buffer );
        if (source != null) transfer.push( source.buffer );
        return { pos, idx, face, names, normal, ...(uv != null ? { uv } : {}), ...(source != null ? { source } : {}), transfer };
    }

    /**
     * The analysis mesh of a result: the Booleans' own mesh, packed with the exact normals of its faces' surfaces (the
     * Booleans keep each corner's parameters on its face's surface).
     *
     * @param r the result
     * @param options `reuse`: into working buffers (`PackOptions`)
     */
    public static analysis( r : GraphResult, options : PackOptions = {} ) : PackedMesh {
        const R = r.result;
        return Meshes.pack( R.mesh, R.faceOf.map( f => r.faceNames[f] ), ( t, k ) => {
            const uv = R.cornerUV[t], s = R.faces[R.faceOf[t]].surface;
            if (uv == null) return null;
            return normalAt( s, uv[k] ) ?? normalAt( s, [(uv[0][0] + uv[1][0] + uv[2][0]) / 3, (uv[0][1] + uv[1][1] + uv[2][1]) / 3] );
        }, options, ( t, k ) => R.cornerUV[t]?.[k] ?? null, t => R.faceOf[t] );
    }

    /**
     * The packed mesh without its corner parameters (`uv`) and their faces (`source`): what is sent when no exact part goes
     * with it (#256).
     *
     * @param m a packed mesh
     */
    public static withoutUV<M extends PackedMesh>( m : M ) : M {
        const { uv, source, ...rest } = m;
        const dropped = new Set<ArrayBuffer>( [uv?.buffer, source?.buffer].filter( ( b ) : b is ArrayBuffer => b instanceof ArrayBuffer ) );
        return { ...rest, transfer : m.transfer.filter( b => !dropped.has( b ) ) } as M;
    }

    /**
     * The view mesh of a result: its exact shell tessellated within the display tolerance (`Meshes.DISPLAY`), with far
     * fewer triangles than the analysis mesh, or null when the exact shell cannot be meshed (the analysis mesh then
     * stays). Its vertices lie on the exact faces: each is projected on its face's surface, from the last one's
     * parameters, for the normal there. `deviation` is the largest deviation from the exact faces measured, or null.
     *
     * @param graph the graph that evaluated `r`
     * @param r the result
     * @param options `reuse`: into working buffers (`PackOptions`)
     * @param tolerance the view mesh's tolerance (default: the display preset; a quality profile's `meshes.view`, #476)
     */
    public static view( graph : Graph, r : GraphResult, options : PackOptions = {}, tolerance : "view" | MeshTolerance = Meshes.DISPLAY ) : ( PackedMesh & { deviation : number | null } ) | null {
        let e;
        try { e = graph.exportMesh( r, tolerance ); } catch { return null; }
        const proj = new Map<number, ReturnType<typeof ShellBuilder.projector>>(), last = new Map<number, [number, number]>(), done = new Map<string, Array<number>>();
        // each (face, vertex)'s parameters, as the normal's projection found them (#254)
        const uvs = new Map<string, ArrayLike<number>>(), closedOf = new Map<number, [boolean, boolean]>(), poles = new Map<string, number>();
        // the corners of the triangle last asked (`cornersOf`)
        let corners : ReturnType<typeof cornersOf> = null;
        const m = e.mesh, faceOf = e.faceOf;
        // the surface of each face of the result as the mesh was made from it: the exact shell's (whose faces are on copies
        // of the result's surfaces, with the edges' ends written in, #220) for a mesh of the shell, the result's own for a
        // mesh that is the result's own (an open result)
        const surfaces = new Map<number, NurbsSurfaceData>();
        if (e.tolerance != null) for (const F of graph.shellOf( r ).faces) if (!surfaces.has( F.source )) surfaces.set( F.source, F.surface );
        return { ...Meshes.pack( m, e.faceNames, ( t, k ) => {
            // by the face itself, not its name: two faces can share one (the halves of a circle's side, #122)
            const f = e!.faceOf?.[t];
            if (f == null || r.result.faces[f] == null) return null;
            const v = m.triangles[t][k], key = f + "/" + v;
            const known = done.get( key );
            if (known != null) return known;
            const s = surfaces.get( f ) ?? r.result.faces[f].surface;
            let P = proj.get( f );
            if (P == null) { P = ShellBuilder.projector( s ); proj.set( f, P ); }
            // from the last vertex's parameters, which is fast; from the surface's own seeds when that lands elsewhere
            // (the vertex lies on the face, to the mesh's tolerance)
            const p = m.vertices[v];
            let hit = P( p, last.get( f ) );
            if (Fdlibm.hypot( hit.p[0] - p[0], hit.p[1] - p[1], hit.p[2] - p[2] ) > Meshes.ON_FACE) hit = P( p );
            last.set( f, hit.uv as [number, number] );
            if (options.uv === true) uvs.set( key, hit.uv );
            const n = normalAt( s, hit.uv );
            if (n == null) {
                // a pole: the normal at the triangle's centroid, projected on the face (not kept for the vertex's other
                // triangles, which have centroids of their own)
                const q = m.triangles[t], c = [0, 1, 2].map( j => (m.vertices[q[0]][j] + m.vertices[q[1]][j] + m.vertices[q[2]][j]) / 3 );
                return normalAt( s, P( c ).uv );
            }
            done.set( key, n );
            return n;
        }, options, ( t, k ) => {
            // (a triangle's three corners are asked in turn, and each needs all three: worked out once per triangle)
            if (corners == null || corners.t != t) corners = cornersOf( t );
            if (corners == null) return null;
            const { out, collapsed } = corners;
            const interior = ( j : number ) => (collapsed[j] ?? -1) < 0;
            const mine = out[k], d = collapsed[k] ?? -1;
            if (mine == null) return null;
            // At a pole (where the surface collapses to a point, as at the centre of a turned cap) every value of one
            // parameter gives the same point: the corner takes there the mean of its triangle's other corners, so the
            // triangle's parameters cover the piece of surface it stands for.
            if (d == 0 || d == 1) {
                const others = out.filter( ( o, j ) : o is UV => o != null && interior( j ) );
                if (others.length > 0) return d == 0 ? [others.reduce( ( a, o ) => a + o[0], 0 ) / others.length, mine[1]] : [mine[0], others.reduce( ( a, o ) => a + o[1], 0 ) / others.length];
            }
            return mine;
        }, t => faceOf?.[t] ?? NO_SOURCE ), deviation : e.deviation };
        // A triangle's corners' (u, v) on its face's surface, from the normals' projections, once the seams are settled; and
        // which corners are at a pole, with the parameter that does not move the point there (`collapsed`, -1: none).
        function cornersOf( t : number ) : { t : number, out : Array<UV | null>, collapsed : Array<number> } | null {
            const f = faceOf?.[t], q = entry( m.triangles, t );
            if (f == null || q == null) return null;
            const keys = [0, 1, 2].map( j => `${String( f )}/${String( num( q, j ) )}` );
            const raw = keys.map( ( key ) : UV | null => {
                const p = uvs.get( key );
                return p == null ? null : [num( p, 0 ), num( p, 1 )];
            } );
            const s = surfaces.get( f ) ?? entry( r.result.faces, f )?.surface;
            if (s == null) return null;
            let closed = closedOf.get( f );
            if (closed == null) { closed = [Analyze.isRationalSurfaceClosed( s, true ), Analyze.isRationalSurfaceClosed( s, false )]; closedOf.set( f, closed ); }
            const out = raw.map( p => p == null ? null : [p[0], p[1]] as UV );
            // (per face and vertex: a vertex's triangles on one face share its projection, and so its answer; at a pole the
            // projection can land anywhere along the collapsed parameter, every such landing being at the pole all the same)
            const collapsed = raw.map( ( p, j ) => {
                if (p == null) return -1;
                const key = keys[j] ?? "";
                const known = poles.get( key );
                if (known != null) return known;
                const dv = Eval.rationalSurfaceDerivatives( s, p[0], p[1], 1 );
                const su = length( dv[1]?.[0] ), sv = length( dv[0]?.[1] );
                const c = su <= POLE * sv ? 0 : sv <= POLE * su ? 1 : -1;
                poles.set( key, c );
                return c;
            } );
            const interior = ( j : number ) => (collapsed[j] ?? -1) < 0;
            // A vertex on a closed surface's seam is shared by the triangles on both sides, and its projection gives one
            // side's parameters: the corner takes the other side's when its triangle's most interior corner lies nearer
            // that side, in each closed direction (#254).
            for (const d of [0, 1] as const) {
                if (!closed[d]) continue;
                const kn = d == 0 ? s.knotsU : s.knotsV, lo = num( kn, 0 ), hi = num( kn, kn.length - 1 ), period = hi - lo;
                let ref = NaN, depth = -1;
                raw.forEach( ( p, j ) => { if (p != null && interior( j )) { const x = Math.min( p[d] - lo, hi - p[d] ); if (x > depth) { depth = x; ref = p[d]; } } } );
                if (Number.isNaN( ref )) continue;
                // (a corner is on the seam when the surface's point at the seam's other end, for its other parameter, is
                // within ON_FACE of its point: a seam vertex lies within ON_FACE of the seam, so its projection can land
                // a little inside the domain)
                out.forEach( ( o, j ) => {
                    if (o == null || !interior( j )) return;
                    const to = hi - o[d] < o[d] - lo ? (ref - lo < hi - ref ? lo : null) : (hi - ref < ref - lo ? hi : null);
                    if (to == null) return;
                    const moved : UV = d == 0 ? [to, o[1]] : [o[0], to], v = Eval.rationalSurfacePoint( s, o[0], o[1] ), at = Eval.rationalSurfacePoint( s, moved[0], moved[1] );
                    // (by a whole period, which is the same point: a corner a hair inside the domain lands a hair outside it,
                    // where the end span's polynomial still gives the surface)
                    if (Fdlibm.hypot( num( at, 0 ) - num( v, 0 ), num( at, 1 ) - num( v, 1 ), num( at, 2 ) - num( v, 2 ) ) <= Meshes.ON_FACE) o[d] += to == lo ? -period : period;
                } );
            }
            return { t, out, collapsed };
        }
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
     * @param tolerance the print mesh's tolerance (default: the print preset; a quality profile's `meshes.print`, #476)
     */
    public static printStl( graph : Graph, r : GraphResult, name : string, tolerance : "print" | MeshTolerance = "print" ) : { data : ArrayBuffer, triangles : number, deviation : number | null } {
        let m : TriMesh = r.result.mesh, deviation : number | null = null;
        try { const e = graph.exportMesh( r, tolerance ); m = e.mesh; deviation = e.deviation; } catch { /* the analysis mesh, closed too */ }
        return { data : Meshes.stl( m, `${name}, from nurbs-ts` ), triangles : m.triangles.length, deviation };
    }
}
