import { Constants, FACE_EDGE_JOIN_TOLERANCE, FACE_EDGE_ZERO_LENGTH, FACE_POLE_TOLERANCE, FACE_SIDE_TOLERANCE } from "../core/Constants.js";
import type { NurbsSurfaceData, Point } from "../core/Data.js";
import { Eval } from "../eval/Eval.js";
import type { BooleanResult } from "./BrepBoolean.js";
import { ShellMesher } from "./ShellMesher.js";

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
// A piece of a boundary segment is halved at most this many times below the knot span it starts from (a piece of 2^-30
// of a span): the refinement then ends on a boundary that no chord can follow (a corner, a NaN), and on any other it
// meets the tolerance long before (#303).
const REFINE_DEPTH = 30;
// The share of the tolerance asked that the samples take when the lines are thinned: a thinned chord lies within the
// rest of the tolerance of the samples it skips, and each piece between those within this share of the boundary, so that
// the thinned lines stay within the whole tolerance of the boundary (#303; ShellMesher's EDGE_SHARE splits its tolerance
// the same way). The thinning's share sets how many segments are left, so it takes the larger part: with a half each, the
// vase's view lines had 966 segments, with a quarter for the samples 775 (626 on the old fixed grid, beyond tolerance in
// places), for a few more evaluations of the surface.
const SAMPLE_SHARE = 0.25;
// The working arrays of the refinement (FaceEdges.refine): the knots a segment crosses, and the stack of pieces still to
// sample (at most REFINE_DEPTH + 1 deep), kept from one segment to the next.
const BREAKS : Array<number> = [];
const STACK_T = new Float64Array( REFINE_DEPTH + 2 ), STACK_DEPTH = new Int32Array( REFINE_DEPTH + 2 );
const STACK_P : Array<Point> = [];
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

// Reads by index as the strict compiler flag noUncheckedIndexedAccess (npm run audit:tools) sees them: `maybe` gives the
// entry or undefined, for a guard; the others give an entry the walk knows is there (an index in range by construction),
// and say so when it is not. Typed through `ArrayLike<T | undefined>`, so that the guard counts with the flag and without
// it. Neither changes a value: the arithmetic and its order stay the walk's. There is one reader per kind of array (the
// working Float64Arrays, the arrays of numbers, the arrays of arrays), so that each reads one kind only: one generic
// reader for all three made the box sample's edges cost 4.4 ms a request against 2.9 ms (2.85 ms with plain reads), as
// its reads met all three kinds (#194, 02-08).
const maybe = <T>( a : ArrayLike<T | undefined>, i : number ) : T | undefined => a[i];
const missing = ( i : number, n : number ) : Error => new Error( "FaceEdges: no entry at " + String( i ) + " of " + String( n ) );
const f64 = ( a : ArrayLike<number | undefined>, i : number ) : number => { const x = a[i]; if (x === undefined) throw missing( i, a.length ); return x; };
const num = ( a : ArrayLike<number | undefined>, i : number ) : number => { const x = a[i]; if (x === undefined) throw missing( i, a.length ); return x; };
const item = <T>( a : ArrayLike<T | undefined>, i : number ) : T => { const x = a[i]; if (x === undefined) throw missing( i, a.length ); return x; };

// Eval.rationalSurfacePoint on one surface, as a function of (u, v), giving the same bits: for control points of four
// numbers (homogeneous 3D, every exact face's), Eval.surfacePointGivenNM's arithmetic in its order (Piegl and Tiller,
// "The NURBS Book", 2nd ed., Springer 1997, algorithm A3.5: each u isoline summed from 0.0, then the isolines summed from
// 0.0, a coordinate at a time) and Eval.dehomogenize's division, with the sums kept in locals instead of the two working
// arrays and the homogeneous point it allocates for every point, and Eval.basisFunctionsGivenKnotSpanIndex (algorithm
// A2.2) written into working arrays of this function's own instead of three new ones per call: the walk evaluates a
// point for every sample, and that was half the time of the edges of the editor's "Box less a cone" (#194, 02-08). Any
// other surface, and one whose knots do not match its control points (which Eval refuses at every point, with its own
// error), goes through Eval.
const pointsOf = ( s : NurbsSurfaceData ) : ( u : number, v : number ) => Point => {
    const degreeU = s.degreeU, degreeV = s.degreeV, controlPoints = s.controlPoints, knotsU = s.knotsU, knotsV = s.knotsV;
    const row0 = maybe( controlPoints, 0 ), p00 = row0 === undefined ? undefined : maybe( row0, 0 );
    if (row0 === undefined || p00 === undefined || p00.length != 4 || !Eval.areValidRelations( degreeU, controlPoints.length, knotsU.length )
        || !Eval.areValidRelations( degreeV, row0.length, knotsV.length )) return ( u, v ) => Eval.rationalSurfacePoint( s, u, v );
    const n = knotsU.length - degreeU - 2, m = knotsV.length - degreeV - 2;
    const bu = new Float64Array( degreeU + 1 ), lu = new Float64Array( degreeU + 1 ), ru = new Float64Array( degreeU + 1 );
    const bv = new Float64Array( degreeV + 1 ), lv = new Float64Array( degreeV + 1 ), rv = new Float64Array( degreeV + 1 );
    return ( u, v ) => {
        const spanU = Eval.knotSpanGivenN( n, degreeU, u, knotsU ), spanV = Eval.knotSpanGivenN( m, degreeV, v, knotsV );
        basis( spanU, u, degreeU, knotsU, bu, lu, ru ); basis( spanV, v, degreeV, knotsV, bv, lv, rv );
        const uind = spanU - degreeU;
        let x = 0.0, y = 0.0, z = 0.0, w = 0.0;
        for (let l = 0; l < degreeV + 1; l++) {
            let tx = 0.0, ty = 0.0, tz = 0.0, tw = 0.0;
            const vind = spanV - degreeV + l;
            for (let k = 0; k < degreeU + 1; k++) {
                const c = f64( bu, k ), P = item( item( controlPoints, uind + k ), vind ) as [number, number, number, number];
                tx = tx + c * P[0]; ty = ty + c * P[1]; tz = tz + c * P[2]; tw = tw + c * P[3];
            }
            const c = f64( bv, l );
            x = x + c * tx; y = y + c * ty; z = z + c * tz; w = w + c * tw;
        }
        return [x / w, y / w, z / w];
    };
};

// Eval.basisFunctionsGivenKnotSpanIndex into `out` (Piegl and Tiller, "The NURBS Book", algorithm A2.2), its arithmetic in
// its order, so the same bits, with `left` and `right` as its working arrays: every entry read is written first in the
// same call, so they need no clearing.
const basis = ( span : number, u : number, degree : number, knots : Array<number>, out : Float64Array, left : Float64Array, right : Float64Array ) : void => {
    out[0] = 1.0;
    for (let j = 1; j < degree + 1; j++) {
        left[j] = u - num( knots, span + 1 - j );
        right[j] = num( knots, span + j ) - u;
        let saved = 0.0;
        for (let r = 0; r < j; r++) {
            const temp = f64( out, r ) / (f64( right, r + 1 ) + f64( left, j - r ));
            out[r] = saved + f64( right, r + 1 ) * temp;
            saved = f64( left, j - r ) * temp;
        }
        out[j] = saved;
    }
};

// Analyze.isRationalSurfaceClosed, giving the same answer: in u, whether each control point of the first row is within
// Constants.EPSILON of the last row's; in v, of the first column and the last. Vec.dist's arithmetic in its order (the
// differences, their squares summed from 0 in order, the root unless the sum is 0), without the transposed copy of the
// control points and the difference array Analyze allocates.
const closedIn = ( s : NurbsSurfaceData, uDir : boolean ) : boolean => {
    const P = s.controlPoints, rows = P.length, cols = item( P, 0 ).length;
    const count = uDir ? cols : rows;
    for (let i = 0; i < count; i++) {
        const a = uDir ? item( item( P, 0 ), i ) : item( item( P, i ), 0 );
        const b = uDir ? item( item( P, rows - 1 ), i ) : item( item( P, i ), cols - 1 );
        let n2 = 0;
        for (let j = 0; j < a.length; j++) { const d = num( a, j ) - num( b, j ); n2 = n2 + d * d; }
        if (!((n2 != 0 ? Math.sqrt( n2 ) : n2) < Constants.EPSILON)) return false;
    }
    return true;
};

/**
 * The edges and seams of a Boolean result's exact faces as lines. Pure and static, naming the class, never `this`.
 */
export class FaceEdges {

    /**
     * The trim, natural and seam lines of a result, from each face's boundary loops in (u, v): a segment along a
     * periodic side of the domain is a seam (drawn once, from the lower side), along another side of the domain a
     * natural edge, anywhere else a trim. A segment that runs along a side collapsed to a point (a pole) is skipped. A
     * natural edge or a seam that only ends at a pole (into a cone's apex or a sphere's pole) is drawn up to the pole; a
     * trim that ends at a pole is skipped, as the mesh's fan edges there cannot be told from it.
     *
     * Each segment of a loop is a straight line from a to c in (u, v), and in space the curve S(a + (c - a) t), t in
     * [0, 1]. It is sampled to the chordal tolerance (`FaceEdges.samples`): first at the surface's knots along it, so
     * that every knot span gets a sample at each end, then by halving each piece until the curve's point at the middle
     * of the piece lies within the tolerance of its chord (#303).
     *
     * @param r the result
     * @param tol null: the samples are within the view mesh's chordal tolerance (`ShellMesher.tolerance( "view" )`,
     *     0.1 mm), and every sample is one segment (the lines `Inspect.brep` draws on the result's own mesh). A length
     *     in mm: the samples are within a quarter of it, and each run of one kind is one polyline thinned by Douglas and
     *     Peucker to the other three quarters, so that the lines stay within it of the boundary (the lines `Inspect.brep` draws on a
     *     lean export mesh, without the micrometre rounding that is the view's)
     */
    public static lines( r : BooleanResult, tol : number | null ) : FaceEdgeLines {
        const layers : { trim : EdgeLines, natural : EdgeLines, seam : EdgeLines } = { trim : { positions : [], indices : [] }, natural : { positions : [], indices : [] }, seam : { positions : [], indices : [] } };
        // the chordal tolerance of the samples: the view mesh's (0.1 mm) for the unthinned lines; a share of the one asked
        // for thinned lines, the rest for the thinning (SAMPLE_SHARE)
        const chord = tol == null ? ShellMesher.tolerance( "view" ).chordal : SAMPLE_SHARE * tol;
        const thinTol = tol == null ? 0 : tol - chord;
        // (the samples of one segment, reused from one segment to the next)
        const ts : Array<number> = [], ps : Array<Point> = [];
        const lengths = r.faces.map( f => {
            const s = f.surface;
            // (a surface's knot vectors are never empty)
            const d = [s.knotsU[0], s.knotsU[s.knotsU.length - 1], s.knotsV[0], s.knotsV[s.knotsV.length - 1]] as [number, number, number, number];
            const per : [boolean, boolean] = [closedIn( s, true ), closedIn( s, false )];
            const eps = SIDE_TOLERANCE * (1 + Math.abs( d[1] - d[0] ) + Math.abs( d[3] - d[2] ));
            const on = ( uv : Uv ) : [boolean, boolean] => [Math.abs( uv[0] - d[0] ) < eps || Math.abs( uv[0] - d[1] ) < eps,
                                                          Math.abs( uv[1] - d[2] ) < eps || Math.abs( uv[1] - d[3] ) < eps];
            // sides of the domain that collapse to a point: the mesh fans out from there, and those fan edges are no edges
            const pole = ( g : ( t : number ) => Point ) => { const a = g( 0 ); for (let k = 1; k <= POLE_STEPS; k++) if (dist3( a, g( k / POLE_STEPS ) ) > POLE_TOLERANCE * (1 + norm3( a ))) return false; return true; };
            const at = pointsOf( s );
            const poleSide : [boolean, boolean, boolean, boolean] = [pole( t => at( d[0], d[2] + (d[3] - d[2]) * t ) ), pole( t => at( d[1], d[2] + (d[3] - d[2]) * t ) ),
                              pole( t => at( d[0] + (d[1] - d[0]) * t, d[2] ) ), pole( t => at( d[0] + (d[1] - d[0]) * t, d[3] ) )];
            // the pole sides a point of the domain lies on, one bit per side (u = u0, u = u1, v = v0, v = v1)
            const poleBits = ( uv : Uv ) : number => (poleSide[0] && Math.abs( uv[0] - d[0] ) < eps ? 1 : 0) | (poleSide[1] && Math.abs( uv[0] - d[1] ) < eps ? 2 : 0)
                | (poleSide[2] && Math.abs( uv[1] - d[2] ) < eps ? 4 : 0) | (poleSide[3] && Math.abs( uv[1] - d[3] ) < eps ? 8 : 0);
            const edges = { trim : 0, natural : 0, seam : 0 };
            // (with a tolerance: each run of one kind as a polyline, thinned to the rest of it)
            let run : { layer : EdgeLines, pts : Array<Point>, last : Point } | null = null;
            const flush = () => { if (run != null && tol != null) FaceEdges.polyline( run.layer, FaceEdges.thin( run.pts, thinTol ) ); run = null; };
            // the last sample of the previous segment, at its end c, reused as the first of the next when that starts at
            // the same (u, v) bit for bit, as a loop's next segment does: the point is the one the walk would evaluate
            let lastUv : Uv | null = null, lastP : Point | null = null;
            for (const loop of f.loops) for (let k = 0; k < loop.length; k++) {
                // (k and k + 1 modulo the length are in the loop)
                const a = loop[k] as Uv, c = loop[(k + 1) % loop.length] as Uv;
                // a segment that runs along a pole side (both ends on the same one) is the pole itself: no edge (#302)
                const pa = poleBits( a ), pc = poleBits( c );
                if ((pa & pc) != 0) continue;
                const oa = on( a ), oc = on( c );
                const alongU = oa[0] && oc[0] && Math.abs( a[0] - c[0] ) < eps, alongV = oa[1] && oc[1] && Math.abs( a[1] - c[1] ) < eps;
                const kind : "trim" | "natural" | "seam" = alongU || alongV ? ((alongU && per[0]) || (alongV && per[1]) ? "seam" : "natural") : "trim";
                // one that only ends at a pole is kept when it runs along another side of the domain: a natural edge or a
                // seam into a cone's apex or a sphere's pole (#302), whose samples at the pole are of zero length and are
                // dropped below. One across the domain is not: a face's loops are its mesh's boundary in (u, v), which
                // zigzags along a pole between the pole and the first row of the mesh, and those pieces are fan edges of
                // the mesh, no edges of the face. A trim that runs into a pole is dropped with them (docs/scene.md)
                if ((pa | pc) != 0 && kind == "trim") continue;
                // a seam is the same curve on both of its sides of the domain: draw it from the lower side only
                if (kind == "seam" && (alongU ? Math.abs( a[0] - d[1] ) < eps : Math.abs( a[1] - d[3] ) < eps)) continue;
                const layer = layers[kind];
                // the segment is a curve in space, S(a + (c - a) t): sample it to the chordal tolerance, from the knots (#303)
                let prev : Point = lastUv != null && lastP != null && lastUv[0] === a[0] && lastUv[1] === a[1] ? lastP : at( a[0], a[1] );
                ts.length = 0; ps.length = 0;
                FaceEdges.refine( at, s.knotsU, s.knotsV, a, c, prev, chord, ts, ps );
                for (let j = 1; j < ps.length; j++) {
                    const p = item( ps, j );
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
                lastUv = c; lastP = prev;
            }
            flush();
            return edges;
        } );
        return { trim : layers.trim, natural : layers.natural, seam : layers.seam, lengths };
    }

    /**
     * The parameters t in [0, 1] at which `FaceEdges.lines` samples the boundary segment from a to c of a face's domain,
     * the curve S(a + (c - a) t) in space, in order from 0 to 1 (#303). They start at 0, 1 and every knot of the surface
     * that the segment crosses strictly inside, in u or in v, so that every knot span along it is sampled at both of
     * its ends: within one span the curve is a single rational polynomial piece. Each piece [t0, t1] is then halved at
     * its middle while the point there lies farther than `tol` from the chord between the points at t0 and t1, and at
     * most `REFINE_DEPTH` times: adaptive subdivision until each piece is flat to the tolerance (Lane and Riesenfeld, "A
     * theoretical development for the computer generation and display of piecewise polynomial surfaces", IEEE Transactions
     * on Pattern Analysis and Machine Intelligence 2(1), 1980), with the boundary sampled to the tolerance as in Piegl and
     * Tiller, "Geometry-based triangulation of trimmed NURBS surfaces", Computer-Aided Design 30(1), 1998. The test reads the middle only:
     * the height of a short piece of a smooth curve over its chord is about h^2 |C''| / 8 there and nearly as large
     * across it, but a piece with an inflection at its very middle can stray farther elsewhere than at the middle.
     *
     * @param s the face's surface
     * @param a the segment's start in (u, v)
     * @param c the segment's end in (u, v)
     * @param tol the chordal tolerance, a length in mm
     */
    public static samples( s : NurbsSurfaceData, a : [number, number], c : [number, number], tol : number ) : Array<number> {
        const at = pointsOf( s ), ts : Array<number> = [], ps : Array<Point> = [];
        FaceEdges.refine( at, s.knotsU, s.knotsV, a, c, at( a[0], a[1] ), tol, ts, ps );
        return ts;
    }

    // The samples of a boundary segment (FaceEdges.samples): their parameters into `ts` and their points into `ps`, from
    // t = 0, whose point p0 the caller gives, to t = 1. A point at t is at( a + (c - a) t ), the walk's arithmetic, and the
    // one at t = 1 is at( c ), so that a loop's next segment starts on the very same point. The
    // pieces still to sample are kept on the working stack below, not in objects: the walk calls this for every segment.
    private static refine( at : ( u : number, v : number ) => Point, knotsU : Array<number>, knotsV : Array<number>, a : Uv, c : Uv,
                           p0 : Point, tol : number, ts : Array<number>, ps : Array<Point> ) : void {
        const a0 = a[0], a1 = a[1], du = c[0] - a0, dv = c[1] - a1;
        // the knots crossed strictly inside, as parameters of the segment, in order (most segments, a mesh's boundary
        // edges, cross none)
        const breaks = BREAKS; breaks.length = 0;
        FaceEdges.crossed( knotsU, a0, du, breaks ); FaceEdges.crossed( knotsV, a1, dv, breaks );
        if (breaks.length > 1) breaks.sort( (x, y) => x - y );
        breaks.push( 1 );
        ts.push( 0 ); ps.push( p0 );
        let t0 = 0, q0 = p0;
        // the right ends of the pieces still to sample, the nearest on top: the piece [t0, top] is halved or taken
        const sT = STACK_T, sP = STACK_P, sD = STACK_DEPTH;
        let top = -1;
        for (let b = 0; b < breaks.length; b++) {
            const tb = f64( breaks, b );
            if (!(tb > t0)) continue;
            const pb = tb == 1 ? at( c[0], c[1] ) : at( a0 + du * tb, a1 + dv * tb );
            const tm = 0.5 * (t0 + tb), pm = at( a0 + du * tm, a1 + dv * tm );
            // (most pieces are flat at once: taken without the stack)
            if (!(FaceEdges.height( pm, q0, pb ) > tol)) { ts.push( tb ); ps.push( pb ); t0 = tb; q0 = pb; continue; }
            top = 1; sT[0] = tb; sP[0] = pb; sD[0] = 1; sT[1] = tm; sP[1] = pm; sD[1] = 1;
            while (top >= 0) {
                const t1 = f64( sT, top ), p1 = item( sP, top ), depth = num( sD, top );
                const tm = 0.5 * (t0 + t1), pm = at( a0 + du * tm, a1 + dv * tm );
                if (depth < REFINE_DEPTH && FaceEdges.height( pm, q0, p1 ) > tol) {
                    sD[top] = depth + 1;
                    top++; sT[top] = tm; sP[top] = pm; sD[top] = depth + 1;
                } else {
                    top--;
                    ts.push( t1 ); ps.push( p1 );
                    t0 = t1; q0 = p1;
                }
            }
        }
    }

    // The distinct knots x strictly between x0 and x0 + dx, as (x - x0) / dx, pushed onto `out` (found by bisection: a
    // surface can have hundreds of knots, and a segment crosses few of them).
    private static crossed( knots : Array<number>, x0 : number, dx : number, out : Array<number> ) : void {
        if (dx == 0) return;
        const lo = dx > 0 ? x0 : x0 + dx, hi = dx > 0 ? x0 + dx : x0;
        // the first knot above lo
        let i = 0, j = knots.length;
        while (i < j) { const m = (i + j) >> 1; if (num( knots, m ) <= lo) i = m + 1; else j = m; }
        for (let k = i; k < knots.length; k++) {
            const x = num( knots, k );
            if (!(x < hi)) break;
            if (k == i || x != num( knots, k - 1 )) out.push( (x - x0) / dx );
        }
    }

    // The distance from p to the segment from a to b (to a, when b is a).
    private static height( p : Point, a : Point, b : Point ) : number {
        const P = p as Xyz, A = a as Xyz, B = b as Xyz;
        const abx = B[0] - A[0], aby = B[1] - A[1], abz = B[2] - A[2], apx = P[0] - A[0], apy = P[1] - A[1], apz = P[2] - A[2];
        const l2 = abx * abx + aby * aby + abz * abz, d = apx * abx + apy * aby + apz * abz;
        const t = l2 > 0 ? Math.max( 0, Math.min( 1, d / l2 ) ) : 0;
        // (a square root, never Math.hypot: the root is correctly rounded on every engine, so the decision to halve is too)
        const ex = apx - t * abx, ey = apy - t * aby, ez = apz - t * abz;
        return Math.sqrt( ex * ex + ey * ey + ez * ez );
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
