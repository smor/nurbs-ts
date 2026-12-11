import { FACE_EDGE_JOIN_TOLERANCE, FACE_EDGE_ZERO_LENGTH, FACE_POLE_TOLERANCE, FACE_SIDE_TOLERANCE } from "../core/Constants.js";
import type { Point } from "../core/Data.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Analyze } from "../eval/Analyze.js";
import { Eval } from "../eval/Eval.js";
import type { BooleanResult } from "./BrepBoolean.js";

// The walk `Inspect.brep` does over each exact face's boundary loops in (u, v) to draw the edges, seams and trims of a
// Boolean result (src/view/Inspect.ts, the viewer's edge layers), moved where the engine can use it (#194): the engine
// emits scenes, and a scene's edges and seams are these lines. The arithmetic and its order are the walk's, so the points
// come out the same; `Inspect` adopts this class in Plan 07 of #194, where the viewer's pictures check that nothing changed.

/** A set of line segments as flat arrays: x, y, z of each vertex, and pairs of vertex indices (the shape of an Inspect lines layer). */
export interface EdgeLines {
    positions : Array<number>;
    indices : Array<number>;
}

/** The lines of a result: its trims, its natural edges and its seams, and per face the length of each. */
export interface FaceEdgeLines {
    trim : EdgeLines;
    natural : EdgeLines;
    seam : EdgeLines;
    /** For each face of the result, the length in mm of its trims, natural edges and seams. */
    lengths : Array<{ trim : number, natural : number, seam : number }>;
}

// The tolerances (named in core/Constants): a side on the domain's edge, a side collapsed to a pole (POLE_STEPS + 1
// samples), a piece too short to be an edge, and two pieces that join.
const SIDE_TOLERANCE = FACE_SIDE_TOLERANCE;
const POLE_TOLERANCE = FACE_POLE_TOLERANCE;
const POLE_STEPS = 6;
// A domain side is sampled at most this many times along its longest parameter span, as a curve in space.
const SIDE_SAMPLES = 96;
const ZERO_LENGTH = FACE_EDGE_ZERO_LENGTH;
const JOIN_TOLERANCE = FACE_EDGE_JOIN_TOLERANCE;

// A point in space and a point of a face's domain, as their fixed lengths: Eval.rationalSurfacePoint gives three numbers
// and a loop's vertex is (u, v). Reading them through these types costs nothing at run time (the walk is hot).
type Xyz = [number, number, number];
type Uv = [number, number];

// Vec.dist and Vec.norm of points of three numbers, with Vec's arithmetic in Vec's order (the sum of squares from 0, as
// its reduce adds them), so they give the same bits, but without the arrays and the closure Vec allocates: the walk
// calls them for every sample, and on the editor's box sample they were half the time of the edges (#194, 02-07).
const dist3 = ( p : Point, q : Point ) : number => {
    const a = p as Xyz, b = q as Xyz;
    const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2], n2 = 0 + x * x + y * y + z * z;
    return n2 != 0 ? Math.sqrt( n2 ) : n2;
};
const norm3 = ( p : Point ) : number => {
    const a = p as Xyz;
    const n2 = 0 + a[0] * a[0] + a[1] * a[1] + a[2] * a[2];
    return n2 != 0 ? Math.sqrt( n2 ) : n2;
};

/**
 * The edges and seams of a Boolean result's exact faces as lines. Pure and static, naming the class, never `this`.
 */
export class FaceEdges {

    /**
     * The trim, natural and seam lines of a result, from each face's boundary loops in (u, v): a segment along a
     * periodic side of the domain is a seam (drawn once, from the lower side), along another side of the domain a
     * natural edge, anywhere else a trim; sides that collapse to a point (poles) are skipped.
     *
     * @param r the result
     * @param tol null: every sample is one segment (the lines `Inspect.brep` draws on the result's own mesh). A length
     *     in mm: each run of one kind is one polyline thinned to that tolerance by Douglas and Peucker (the lines it draws
     *     on a lean export mesh, without the micrometre rounding that is the view's)
     */
    public static lines( r : BooleanResult, tol : number | null ) : FaceEdgeLines {
        const layers : { trim : EdgeLines, natural : EdgeLines, seam : EdgeLines } = { trim : { positions : [], indices : [] }, natural : { positions : [], indices : [] }, seam : { positions : [], indices : [] } };
        const lengths = r.faces.map( f => {
            const s = f.surface;
            // (a surface's knot vectors are never empty)
            const d = [s.knotsU[0], s.knotsU[s.knotsU.length - 1], s.knotsV[0], s.knotsV[s.knotsV.length - 1]] as [number, number, number, number];
            const per : [boolean, boolean] = [Analyze.isRationalSurfaceClosed( s, true ), Analyze.isRationalSurfaceClosed( s, false )];
            const eps = SIDE_TOLERANCE * (1 + Math.abs( d[1] - d[0] ) + Math.abs( d[3] - d[2] ));
            const on = ( uv : Uv ) : [boolean, boolean] => [Math.abs( uv[0] - d[0] ) < eps || Math.abs( uv[0] - d[1] ) < eps,
                                                          Math.abs( uv[1] - d[2] ) < eps || Math.abs( uv[1] - d[3] ) < eps];
            // sides of the domain that collapse to a point: the mesh fans out from there, and those fan edges are no edges
            const pole = ( g : ( t : number ) => Point ) => { const a = g( 0 ); for (let k = 1; k <= POLE_STEPS; k++) if (dist3( a, g( k / POLE_STEPS ) ) > POLE_TOLERANCE * (1 + norm3( a ))) return false; return true; };
            const poleSide : [boolean, boolean, boolean, boolean] = [pole( t => Eval.rationalSurfacePoint( s, d[0], d[2] + (d[3] - d[2]) * t ) ), pole( t => Eval.rationalSurfacePoint( s, d[1], d[2] + (d[3] - d[2]) * t ) ),
                              pole( t => Eval.rationalSurfacePoint( s, d[0] + (d[1] - d[0]) * t, d[2] ) ), pole( t => Eval.rationalSurfacePoint( s, d[0] + (d[1] - d[0]) * t, d[3] ) )];
            const atPole = ( uv : Uv ) => (poleSide[0] && Math.abs( uv[0] - d[0] ) < eps) || (poleSide[1] && Math.abs( uv[0] - d[1] ) < eps)
                || (poleSide[2] && Math.abs( uv[1] - d[2] ) < eps) || (poleSide[3] && Math.abs( uv[1] - d[3] ) < eps);
            const edges = { trim : 0, natural : 0, seam : 0 };
            // (with a tolerance: each run of one kind as a polyline, thinned to it)
            let run : { layer : EdgeLines, pts : Array<Point>, last : Point } | null = null;
            const flush = () => { if (run != null && tol != null) FaceEdges.polyline( run.layer, FaceEdges.thin( run.pts, tol ) ); run = null; };
            const step = Math.max( Math.abs( d[1] - d[0] ), Math.abs( d[3] - d[2] ) ) / SIDE_SAMPLES;
            for (const loop of f.loops) for (let k = 0; k < loop.length; k++) {
                // (k and k + 1 modulo the length are in the loop)
                const a = loop[k] as Uv, c = loop[(k + 1) % loop.length] as Uv;
                if (atPole( a ) || atPole( c )) continue;
                const oa = on( a ), oc = on( c );
                const alongU = oa[0] && oc[0] && Math.abs( a[0] - c[0] ) < eps, alongV = oa[1] && oc[1] && Math.abs( a[1] - c[1] ) < eps;
                const kind : "trim" | "natural" | "seam" = alongU || alongV ? ((alongU && per[0]) || (alongV && per[1]) ? "seam" : "natural") : "trim";
                // a seam is the same curve on both of its sides of the domain: draw it from the lower side only
                if (kind == "seam" && (alongU ? Math.abs( a[0] - d[1] ) < eps : Math.abs( a[1] - d[3] ) < eps)) continue;
                const layer = layers[kind];
                // a side of the domain can be long in (u, v) and still a curve in space: sample it
                const n = Math.max( 1, Math.ceil( Fdlibm.hypot( c[0] - a[0], c[1] - a[1] ) / step ) );
                let prev = Eval.rationalSurfacePoint( s, a[0], a[1] );
                for (let j = 1; j <= n; j++) {
                    const t = j / n;
                    const p = Eval.rationalSurfacePoint( s, a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t );
                    const len = dist3( prev, p );
                    if (len > ZERO_LENGTH) { // nothing at a pole
                        edges[kind] += len;
                        if (tol == null) FaceEdges.segment( layer, prev, p );
                        else {
                            if (run == null || run.layer != layer || dist3( run.last, prev ) > JOIN_TOLERANCE * (1 + norm3( prev ))) { flush(); run = { layer, pts : [prev], last : prev }; }
                            run.pts.push( p ); run.last = p;
                        }
                    }
                    prev = p;
                }
            }
            flush();
            return edges;
        } );
        return { trim : layers.trim, natural : layers.natural, seam : layers.seam, lengths };
    }

    // A polyline thinned (Douglas and Peucker): the points it can do without, staying within tol of the rest. Douglas, D. H. and
    // Peucker, T. K., "Algorithms for the reduction of the number of points required to represent a digitized line or its
    // caricature", The Canadian Cartographer 10(2), 1973.
    private static thin( pts : Array<Point>, tol : number ) : Array<Point> {
        if (pts.length <= 2) return pts;
        const keep = pts.map( (_, k) => k == 0 || k == pts.length - 1 );
        const stack : Array<[number, number]> = [[0, pts.length - 1]];
        while (stack.length > 0) {
            const [a, b] = stack.pop() as [number, number];
            // Vec.sub, Vec.dot (a sum from 0, in order), Vec.mul and Vec.norm written out on three numbers: the same bits
            const A = pts[a] as Xyz, B = pts[b] as Xyz, abx = B[0] - A[0], aby = B[1] - A[1], abz = B[2] - A[2];
            let l2 = 0; l2 += abx * abx; l2 += aby * aby; l2 += abz * abz;
            let worst = -1, wd = tol;
            for (let k = a + 1; k < b; k++) {
                const P = pts[k] as Xyz, apx = P[0] - A[0], apy = P[1] - A[1], apz = P[2] - A[2];
                let d = 0; d += apx * abx; d += apy * aby; d += apz * abz;
                const t = l2 > 0 ? Math.max( 0, Math.min( 1, d / l2 ) ) : 0;
                const ex = apx - t * abx, ey = apy - t * aby, ez = apz - t * abz, e2 = 0 + ex * ex + ey * ey + ez * ez;
                const dd = e2 != 0 ? Math.sqrt( e2 ) : e2;
                if (dd > wd) { wd = dd; worst = k; }
            }
            if (worst >= 0) { keep[worst] = true; stack.push( [a, worst], [worst, b] ); }
        }
        return pts.filter( (_, k) => keep[k] );
    }

    // A polyline into a lines set, each point once.
    private static polyline( l : EdgeLines, pts : Array<Point> ) {
        const k0 = l.positions.length / 3;
        for (const q of pts) { const p = q as Xyz; l.positions.push( p[0], p[1], p[2] ); }
        for (let k = 1; k < pts.length; k++) l.indices.push( k0 + k - 1, k0 + k );
    }

    private static segment( l : EdgeLines, p : Point, q : Point ) {
        const a = p as Xyz, b = q as Xyz, k = l.positions.length / 3;
        l.positions.push( a[0], a[1], a[2], b[0], b[1], b[2] );
        l.indices.push( k, k + 1 );
    }
}
