import { NurbsCurveData } from "../core/Data.js";
import { TRIM_RANGE_PAD, TRIM_ROOT_RESOLUTION, TRIM_ZERO_DERIVATIVE } from "../core/Constants.js";
import { Modify } from "../eval/Modify.js";
import { BrepShell } from "./BrepShell.js";

// An exact point-in-face test on a face's trim loops (#253), in the face's (u, v) parameters, kept as flat typed arrays
// so that the same data can go to a GPU buffer.
//
// The method is that of Schollmeyer and Fröhlich, "Direct trimming of NURBS surfaces on the GPU", ACM Transactions on
// Graphics 28(3), article 47, 2009 (SIGGRAPH 2009), with a uniform grid in front of it after Zhu, Lu, Xiong, Chen and
// Liu, "Projection-driven grid-BSP tree for real-time trimming on GPU", Computer Aided Geometric Design 119 (2025)
// 102451.
//
// What was read, and what is reconstructed: of Schollmeyer and Fröhlich, a summary of the whole paper (sections 3.1,
// 3.2 and 4: the conversion to rational Bézier form, the splits at the extrema of u(t) and v(t), the +u ray and the
// even-odd rule, the bisection on v(t) - v with the early exit on the piece's u-range, the bound of fewer than 2
// evaluations per piece on average, sum i / 2^i < 2, and the two-level structure of v-intervals and disjoint u-intervals
// holding a count of definite crossings and the candidate pieces). The paper gives no buffer layout: the one below is
// ours. Of Zhu et al., only what docs/research/exact-view.md records (a 7 x 7 grid per domain, cells wholly inside or
// outside skip the test, BSP trees of depth 2): the paper itself could not be reached, so the grid below is
// reconstructed from that description, and its BSP part is left out (the issue makes it optional).
//
// The pieces. Each loop is taken edge by edge, each edge's p-curve in the loop's direction, cut into rational Bézier
// pieces at its knots, and each of those split where u(t) or v(t) has an extremum, so that every piece is monotone in
// both u and v. A piece then lies in the box of its two end points, and a sub-piece between two parameters in the box
// of the points there: the bisection below needs no derivative and no hull. The extrema are the roots in (0, 1) of the
// numerator of the derivative, X'(t) W(t) - X(t) W'(t) (X = w u or w v), written in Bernstein form and isolated by
// subdivision, where the number of sign changes of the coefficients bounds the number of roots (the variation
// diminishing property: Lane and Riesenfeld, "Bounds on a polynomial", BIT 21, 1981). Where a loop's p-curves do not
// meet end to end (a loop through a pole of a polar parameterisation, as a disc's centre, whose p-curves end at
// different u on the line v = v0 that the pole is in the parameters) the gap is closed by a straight piece: in the
// parameters the pole is that line, and the loop runs along it.
//
// The levels of a query:
//   1. the grid: a uniform grid over the face's box; a cell that no piece passes through (by a conservative test:
//      sub-pieces' boxes) is wholly inside or wholly outside, decided once at build time by the exact test at its
//      centre, and a query there evaluates no curve;
//   2. the v-intervals: the sorted distinct v of every piece's ends and of the grid's rows. Between two of them every
//      piece that is not horizontal spans the interval or misses it, and crosses a horizontal line in it at most once;
//   3. the u-intervals of each v-interval: the u-ranges of the pieces that span it (each piece cut to the v-interval,
//      exactly, by bisection at build time), merged into disjoint sorted intervals. Each interval holds its candidates
//      (the pieces in it) and the number of pieces wholly to its right, the definite crossings of a +u ray;
//   4. the candidates: a +u ray from a point inside an interval is classified on each candidate by bisection on its
//      parameter, keeping the half whose v-range holds the point's v, until the point's u is outside the half's u-range
//      (a crossing when it is to the left) or the u-range is narrower than the query's tolerance (then a crossing when
//      the point is left of its middle). One curve evaluation per step, in Bernstein form by Horner's scheme.
//   The answer is the parity of the crossings (the even-odd rule): it needs no orientation of the loops, so outer
//   loops and holes are alike, and a seam's two sides, a loop through a corner of the domain and a loop along a side
//   of it are pieces like any other.
//
// The v-intervals are half open, [v_k, v_k+1): a ray at the height of a loop's vertex counts each piece that leaves it
// upwards, so a vertex the loop passes through is counted once and one where it turns back (an extremum, a piece
// end) twice or not at all, as the even-odd rule wants. Horizontal pieces span no interval: a +u ray never crosses one.
//
// Accuracy. An answer differs from the exact one only for a point whose horizontal distance to a loop is at most the
// query's `tol` (the u-range left when bisection stops), plus the rounding of the evaluations (about 1e-16 of the
// box). Grid cells are decided at their centres, at least half a cell from any piece.
//
// Periodic faces. A face of a closed surface is given cut along its seam (`Seams`, through `ShellBuilder`), so its
// loops bound its region in one sheet of the parameter plane, the seam's two sides among its edges. The test answers
// in that sheet as the loops lie: a point is not wrapped by the period, and where a p-curve strays past a side of the
// domain (fitted near a pole, as on 507's discs) the region it bounds there lies past the side too. A face with no
// loops (a whole sphere) is its domain rectangle.
//
// Limits. Loops are taken as they are: they must not cross each other or themselves (the even-odd rule then gives the
// parity, not the face). A face whose p-curves are not finite is refused (`build` returns null). A face of a surface
// closed in both directions whose loops wrap round a period (not closed in the parameter plane) is not handled: none
// is made today (`Seams.outer`), and such loops would need closing along the domain's sides.
//
// The stored form (`FaceTrimIndex`): flat typed arrays, indices instead of references, so the arrays can be copied
// into GPU buffers as they are. The floats are float64 here; a GPU buffer (WGSL has no f64) takes them element by
// element as float32, with the accuracy of float32 (about 1e-7 of the box, as in the paper).

/** A grid cell wholly outside the face. */
export const CELL_OUTSIDE = 0;
/** A grid cell wholly inside the face. */
export const CELL_INSIDE = 1;
/** A grid cell that a trim loop may pass through: its points need the curve test. */
export const CELL_MIXED = 2;

// the grid's default size, cells along u and along v (Zhu et al. use 7 x 7 with a BSP tree of depth 2 under it; with no
// BSP a finer grid leaves fewer points to the curves)
const DEFAULT_GRID = 16;
// bisection steps on a candidate at most: 2^-64 of a piece's parameter range is below float64's resolution
const MAX_BISECTION = 64;
// subdivision depth when isolating the extrema of a piece: 2^-60 of a Bézier's parameter range
const MAX_ROOT_DEPTH = 60;
// the tolerances of the root isolation and of the u-ranges' padding: core/Constants (TRIM_*)

/**
 * The point-in-face structure of one face: its trim loops as monotone rational Bézier pieces, the v-intervals with
 * their u-intervals (Schollmeyer and Fröhlich 2009) and a uniform grid of cells (Zhu et al. 2025), all in flat typed
 * arrays.
 */
export interface FaceTrimIndex {
    /** The box the structure covers, [u0, u1, v0, v1]: the loops' box. A point outside it is outside the face. */
    box : Float64Array;
    /** Each piece's degree. */
    pieceDegree : Int32Array;
    /** Each piece's first control point in `points` (in points, not floats); one more entry at the end. */
    pieceStart : Int32Array;
    /** The pieces' homogeneous control points, three floats each: w u, w v, w. */
    points : Float64Array;
    /** The v-intervals' bounds, sorted: interval k is [slabV[k], slabV[k + 1]). */
    slabV : Float64Array;
    /** Each v-interval's first u-interval; one more entry at the end. */
    slabStart : Int32Array;
    /** Each u-interval's u-range, two floats each: its low and high end. */
    spanU : Float64Array;
    /** Each u-interval's definite crossings: the pieces wholly to its right. */
    spanCross : Int32Array;
    /** Each u-interval's first candidate; one more entry at the end. */
    spanStart : Int32Array;
    /** Each candidate's piece. */
    candPiece : Int32Array;
    /** Each candidate's piece parameters at its v-interval's low and high v, two floats each. */
    candT : Float64Array;
    /** Each candidate's u at its v-interval's low and high v, two floats each. */
    candU : Float64Array;
    /** The grid's size: cells along u, cells along v. */
    grid : Int32Array;
    /** Each cell's state, row by row (cell i, j at i + j * grid[0]): `CELL_OUTSIDE`, `CELL_INSIDE` or `CELL_MIXED`. */
    cells : Uint8Array;
}

/** Options of `PointInFace.build` and `PointInFace.fromLoops`. */
export interface PointInFaceOptions {
    /** The grid's cells along u and along v (default 16). */
    grid? : number;
}

/** Counters a query adds to, when given: how far the queries went and how many curve evaluations they took. */
export interface PointInFaceStats {
    /** Queries. */
    queries : number;
    /** Queries answered by the box or the grid alone, with no curve evaluated. */
    byGrid : number;
    /** Candidate pieces classified by bisection. */
    candidates : number;
    /** Curve evaluations in those bisections. */
    evaluations : number;
}

// a monotone piece while the structure is built: its degree and its homogeneous control points, three floats each
interface Piece { degree : number, cp : Array<number> }

/** Counters at zero, for `inside`'s `stats`. */
function stats() : PointInFaceStats {
    return { queries : 0, byGrid : 0, candidates : 0, evaluations : 0 };
}


// An entry of an array of numbers (a typed array of the structure, a coefficient list). An index past the end reads
// NaN, which every comparison below fails: the arrays are built here, with their indices, so none is read past its end.
function get( a : ArrayLike<number>, i : number ) : number {
    return a[i] ?? NaN;
}

// An element of a list, or undefined past its ends (typed so with or without noUncheckedIndexedAccess).
function item<T>( a : ReadonlyArray<T>, i : number ) : T | undefined {
    return a.find( (_, k) => k == i );
}

/**
 * The structure of face `face` of a shell, from its loops' exact p-curves (each edge's p-curve on this face: the
 * first of an edge used forwards, the second of one used backwards). A face with no loops is its whole domain.
 * `tol` is a distance in the face's parameters: the grid marks a cell mixed when a loop comes within `tol` of it.
 * Returns null when a p-curve is not finite (or the face is not in the shell).
 */
function build( shell : BrepShell, face : number, tol : number, options : PointInFaceOptions = {} ) : FaceTrimIndex | null {
    const F = item( shell.faces, face );
    if (F == null) return null;
    const loops : Array<Array<NurbsCurveData>> = [];
    for (const l of F.loops) {
        const loop : Array<NurbsCurveData> = [];
        for (const [e, fwd] of l.edges) {
            const E = item( shell.edges, e );
            if (E == null) return null;
            loop.push( fwd ? E.pcurves[0] : reversed( E.pcurves[1] ) );
        }
        loops.push( loop );
    }
    if (loops.length == 0) {
        const s = F.surface, u0 = get( s.knotsU, 0 ), u1 = get( s.knotsU, s.knotsU.length - 1 ), v0 = get( s.knotsV, 0 ), v1 = get( s.knotsV, s.knotsV.length - 1 );
        const line = (a : [number, number], b : [number, number]) => new NurbsCurveData( 1, [0, 0, 1, 1], [[a[0], a[1], 1], [b[0], b[1], 1]] );
        loops.push( [line( [u0, v0], [u1, v0] ), line( [u1, v0], [u1, v1] ), line( [u1, v1], [u0, v1] ), line( [u0, v1], [u0, v0] )] );
    }
    return fromLoops( loops, tol, options );
}

/**
 * The structure of a region of the (u, v) plane bounded by loops of rational curves (control points [w u, w v, w]),
 * each loop a list of curves in order round it. Consecutive curves that do not meet end to end are joined by a
 * straight piece, and so are a loop's last curve and its first. Returns null when a curve is not finite.
 */
function fromLoops( loops : Array<Array<NurbsCurveData>>, tol : number, options : PointInFaceOptions = {} ) : FaceTrimIndex | null {
    const pieces : Array<Piece> = [];
    for (const loop of loops) {
        // each curve's first and last point, in order round the loop
        const ends : Array<number> = [];
        for (const c of loop) {
            if (!c.controlPoints.every( p => p.length == 3 && p.every( x => isFinite( x ) ) && get( p, 2 ) > 0 )) return null;
            const cp = c.controlPoints.flat(), m = cp.length - 3;
            ends.push( get( cp, 0 ) / get( cp, 2 ), get( cp, 1 ) / get( cp, 2 ), get( cp, m ) / get( cp, m + 2 ), get( cp, m + 1 ) / get( cp, m + 2 ) );
            for (const b of Modify.decomposeCurveIntoBeziers( c )) for (const piece of monotone( { degree : b.degree, cp : b.controlPoints.flat() } )) pieces.push( piece );
        }
        // the gaps: straight pieces from each curve's end to the next one's start
        const n = ends.length / 4;
        for (let k = 0; k < n; k++) {
            const au = get( ends, 4 * k + 2 ), av = get( ends, 4 * k + 3 ), bu = get( ends, 4 * ((k + 1) % n) ), bv = get( ends, 4 * ((k + 1) % n) + 1 );
            if (au != bu || av != bv) pieces.push( { degree : 1, cp : [au, av, 1, bu, bv, 1] } );
        }
    }
    // the box
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const p of pieces) for (let i = 0; i < p.cp.length; i += 3) {
        const u = get( p.cp, i ) / get( p.cp, i + 2 ), v = get( p.cp, i + 1 ) / get( p.cp, i + 2 );
        u0 = Math.min( u0, u ); u1 = Math.max( u1, u ); v0 = Math.min( v0, v ); v1 = Math.max( v1, v );
    }
    if (!(u1 > u0) || !(v1 > v0)) return null;
    const size = Math.max( u1 - u0, v1 - v0 ), pad = TRIM_RANGE_PAD * size;

    // the pieces' flat arrays
    const pieceDegree = new Int32Array( pieces.length ), pieceStart = new Int32Array( pieces.length + 1 );
    let total = 0;
    pieces.forEach( (p, k) => { pieceDegree[k] = p.degree; pieceStart[k] = total; total += p.degree + 1; } );
    pieceStart[pieces.length] = total;
    const points = new Float64Array( 3 * total );
    pieces.forEach( (p, k) => { points.set( p.cp, 3 * get( pieceStart, k ) ); } );
    const at = (k : number, t : number) => evaluate( points, get( pieceStart, k ), get( pieceDegree, k ), t );
    // each piece's ends
    const ends = pieces.map( (_, k) => ({ k : k, a : at( k, 0 ), b : at( k, 1 ) }) );

    // the grid's size
    const g = Math.max( 1, Math.floor( options.grid ?? DEFAULT_GRID ) );
    const du = (u1 - u0) / g, dv = (v1 - v0) / g;

    // the v-intervals: the pieces' ends' v and the grid's rows
    const vs : Array<number> = [];
    for (const e of ends) vs.push( e.a[1], e.b[1] );
    for (let j = 0; j <= g; j++) vs.push( j == g ? v1 : v0 + j * dv );
    vs.sort( (a, b) => a - b );
    const slabV = vs.filter( (v, k) => k == 0 || v != vs[k - 1] );
    const S = slabV.length - 1;

    // each v-interval's pieces: their parameters and u at its low and high v
    type Entry = { piece : number, ta : number, tb : number, ua : number, ub : number, lo : number, hi : number };
    const perSlab : Array<Array<Entry>> = Array.from( { length : S }, () => [] );
    for (const { k, a, b } of ends) {
        if (a[1] == b[1]) continue; // horizontal: never crossed by a +u ray
        const up = b[1] > a[1], lo = up ? a[1] : b[1], hi = up ? b[1] : a[1];
        // the parameter where v(t) = v, by bisection on the monotone v(t), and u there
        const solve = (v : number) : [number, number] => {
            if (v == lo) return [up ? 0 : 1, up ? a[0] : b[0]];
            if (v == hi) return [up ? 1 : 0, up ? b[0] : a[0]];
            let t0 = 0, t1 = 1;
            for (let it = 0; it < MAX_BISECTION; it++) {
                const tm = 0.5 * (t0 + t1);
                if (tm <= t0 || tm >= t1) break;
                if ((at( k, tm )[1] < v) == up) t0 = tm; else t1 = tm;
            }
            return [0.5 * (t0 + t1), at( k, 0.5 * (t0 + t1) )[0]];
        };
        let s = lowerBound( slabV, lo );
        let prev = solve( get( slabV, s ) );
        for (; s < S && get( slabV, s ) < hi; s++) {
            const next = solve( get( slabV, s + 1 ) );
            perSlab[s]?.push( { piece : k, ta : prev[0], tb : next[0], ua : prev[1], ub : next[1],
                                lo : Math.min( prev[1], next[1] ) - pad, hi : Math.max( prev[1], next[1] ) + pad } );
            prev = next;
        }
    }

    // each v-interval's u-intervals: its pieces' u-ranges, merged
    const slabStart : Array<number> = [], spanU : Array<number> = [], spanCross : Array<number> = [], spanStart : Array<number> = [];
    const candPiece : Array<number> = [], candT : Array<number> = [], candU : Array<number> = [];
    for (const list of perSlab) {
        slabStart.push( spanCross.length );
        const es = list.sort( (x, y) => x.lo - y.lo || x.piece - y.piece );
        const groups : Array<{ lo : number, hi : number, entries : Array<Entry> }> = [];
        let last : { lo : number, hi : number, entries : Array<Entry> } | null = null;
        for (const e of es) {
            if (last != null && e.lo <= last.hi) { last.entries.push( e ); last.hi = Math.max( last.hi, e.hi ); }
            else { last = { lo : e.lo, hi : e.hi, entries : [e] }; groups.push( last ); }
        }
        let right = es.length;
        for (const grp of groups) {
            right -= grp.entries.length;
            spanU.push( grp.lo, grp.hi );
            spanCross.push( right );
            spanStart.push( candPiece.length );
            for (const e of grp.entries) { candPiece.push( e.piece ); candT.push( e.ta, e.tb ); candU.push( e.ua, e.ub ); }
        }
    }
    slabStart.push( spanCross.length );
    spanStart.push( candPiece.length );

    const index : FaceTrimIndex = {
        box : new Float64Array( [u0, u1, v0, v1] ), pieceDegree : pieceDegree, pieceStart : pieceStart, points : points,
        slabV : new Float64Array( slabV ), slabStart : new Int32Array( slabStart ),
        spanU : new Float64Array( spanU ), spanCross : new Int32Array( spanCross ), spanStart : new Int32Array( spanStart ),
        candPiece : new Int32Array( candPiece ), candT : new Float64Array( candT ), candU : new Float64Array( candU ),
        grid : new Int32Array( [g, g] ), cells : new Uint8Array( g * g ),
    };

    // the grid: cells a piece comes within tol of are mixed, the others take the answer at their centres
    const mixed = new Uint8Array( g * g ), grow = Math.max( tol, 0 ) + pad;
    // (the cell of a coordinate as `cellAt` finds it)
    const ci = (u : number) => Math.max( 0, Math.min( g - 1, Math.floor( (u - u0) / (u1 - u0) * g ) ) );
    const cj = (v : number) => Math.max( 0, Math.min( g - 1, Math.floor( (v - v0) / (v1 - v0) * g ) ) );
    const mark = (a : [number, number], b : [number, number]) => {
        const i0 = ci( Math.min( a[0], b[0] ) - grow ), i1 = ci( Math.max( a[0], b[0] ) + grow );
        const j0 = cj( Math.min( a[1], b[1] ) - grow ), j1 = cj( Math.max( a[1], b[1] ) + grow );
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) mixed[i + j * g] = 1;
    };
    // a monotone piece lies in the box of its ends: halve it until each part's box is no larger than a cell
    for (const { k, a, b } of ends) {
        const stack : Array<{ ta : number, tb : number, a : [number, number], b : [number, number] }> = [{ ta : 0, tb : 1, a : a, b : b }];
        for (let part = stack.pop(); part != null; part = stack.pop()) {
            const p = part.a, q = part.b;
            if ((Math.abs( q[0] - p[0] ) <= du && Math.abs( q[1] - p[1] ) <= dv) || part.tb - part.ta < TRIM_ROOT_RESOLUTION) { mark( p, q ); continue; }
            const tm = 0.5 * (part.ta + part.tb), m = at( k, tm );
            stack.push( { ta : part.ta, tb : tm, a : p, b : m }, { ta : tm, tb : part.tb, a : m, b : q } );
        }
    }
    // (a cell's state is set before the centre's query reads it: the query must take the curve test there)
    index.cells.fill( CELL_MIXED );
    for (let j = 0; j < g; j++) for (let i = 0; i < g; i++) {
        if (get( mixed, i + j * g ) == 1) continue;
        const yes = inside( index, u0 + (i + 0.5) * du, v0 + (j + 0.5) * dv, tol );
        index.cells[i + j * g] = yes ? CELL_INSIDE : CELL_OUTSIDE;
    }
    return index;
}

/**
 * Whether the point (u, v) of the face's parameters is inside the face. `tol` is a distance in the parameters: the
 * answer is exact for every point farther than `tol` (horizontally) from the loops, and either answer may come
 * within it. `stats`, when given, counts the work.
 */
function inside( F : FaceTrimIndex, u : number, v : number, tol : number, stats? : PointInFaceStats ) : boolean {
    if (stats != null) stats.queries++;
    const c = cellAt( F, u, v );
    if (c != CELL_MIXED) { if (stats != null) stats.byGrid++; return c == CELL_INSIDE; }
    const sv = F.slabV, S = sv.length - 1;
    // the v-interval: the last bound at or below v (v at the box's top is in no interval: outside)
    const s = upperBound( sv, v ) - 1;
    if (s < 0 || s >= S) return false;
    // the u-interval: the first whose high end is at or above u
    const a = get( F.slabStart, s ), b = get( F.slabStart, s + 1 );
    let lo = a, hi = b;
    while (lo < hi) { const m = (lo + hi) >> 1; if (get( F.spanU, 2 * m + 1 ) < u) lo = m + 1; else hi = m; }
    if (lo == b) return false;
    const c0 = get( F.spanStart, lo ), c1 = get( F.spanStart, lo + 1 );
    let cross = get( F.spanCross, lo );
    if (u < get( F.spanU, 2 * lo )) cross += c1 - c0; // in the gap left of the interval: all its pieces are to the right
    else for (let k = c0; k < c1; k++) cross += crosses( F, k, u, v, tol, stats );
    return (cross & 1) == 1;
}

/** The state of the grid cell (i, j): `CELL_OUTSIDE`, `CELL_INSIDE` or `CELL_MIXED`; outside past the grid. */
function cell( F : FaceTrimIndex, i : number, j : number ) : number {
    const nu = get( F.grid, 0 ), nv = get( F.grid, 1 );
    if (i < 0 || j < 0 || i >= nu || j >= nv) return CELL_OUTSIDE;
    return get( F.cells, i + j * nu );
}

/** The state of the grid cell that holds (u, v); outside past the box. */
function cellAt( F : FaceTrimIndex, u : number, v : number ) : number {
    const u0 = get( F.box, 0 ), u1 = get( F.box, 1 ), v0 = get( F.box, 2 ), v1 = get( F.box, 3 ), nu = get( F.grid, 0 ), nv = get( F.grid, 1 );
    if (!(u >= u0 && u <= u1 && v >= v0 && v <= v1)) return CELL_OUTSIDE;
    const i = Math.min( nu - 1, Math.floor( (u - u0) / (u1 - u0) * nu ) );
    const j = Math.min( nv - 1, Math.floor( (v - v0) / (v1 - v0) * nv ) );
    return get( F.cells, i + j * nu );
}

/**
 * The state of a rectangle [u0, u1] x [v0, v1] of the parameters, from the grid: inside or outside when every cell
 * it meets is, mixed otherwise. Conservative: mixed means a loop may pass through it.
 */
function region( F : FaceTrimIndex, u0 : number, u1 : number, v0 : number, v1 : number ) : number {
    const bu = get( F.box, 0 ), bv = get( F.box, 2 ), nu = get( F.grid, 0 ), nv = get( F.grid, 1 );
    const wu = (get( F.box, 1 ) - bu) / nu, wv = (get( F.box, 3 ) - bv) / nv;
    // (past the grid every cell is outside: the range is clamped to one cell beyond it on each side)
    const i0 = Math.max( -1, Math.floor( (u0 - bu) / wu ) ), i1 = Math.min( nu, Math.floor( (u1 - bu) / wu ) );
    const j0 = Math.max( -1, Math.floor( (v0 - bv) / wv ) ), j1 = Math.min( nv, Math.floor( (v1 - bv) / wv ) );
    let state = -1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const c = cell( F, i, j );
        if (c == CELL_MIXED) return CELL_MIXED;
        if (state < 0) state = c; else if (c != state) return CELL_MIXED;
    }
    return state < 0 ? CELL_OUTSIDE : state;
}

// Whether candidate k crosses the +u ray from (u, v), v in the candidate's v-interval: 1 or 0. Bisection on the piece's
// parameter (Schollmeyer and Fröhlich 2009, section 3.2): the part between ta (at the lower v) and tb lies in the
// box of its ends, monotone as it is, so the point is decided as soon as its u is outside the part's u-range.
function crosses( F : FaceTrimIndex, k : number, u : number, v : number, tol : number, stats? : PointInFaceStats ) : number {
    if (stats != null) stats.candidates++;
    const piece = get( F.candPiece, k ), start = get( F.pieceStart, piece ), degree = get( F.pieceDegree, piece );
    let ta = get( F.candT, 2 * k ), tb = get( F.candT, 2 * k + 1 ), ua = get( F.candU, 2 * k ), ub = get( F.candU, 2 * k + 1 );
    // (the part from ta to tb spans v's from at or below v to above it: the bisection keeps it so)
    for (let it = 0; ; it++) {
        const lo = ua < ub ? ua : ub, hi = ua < ub ? ub : ua;
        if (u < lo) return 1;
        if (u > hi) return 0;
        if (hi - lo <= tol || it >= MAX_BISECTION) return u < 0.5 * (lo + hi) ? 1 : 0;
        const tm = 0.5 * (ta + tb);
        if (tm == ta || tm == tb) return u < 0.5 * (lo + hi) ? 1 : 0;
        const m = evaluate( F.points, start, degree, tm );
        if (stats != null) stats.evaluations++;
        if (m[1] <= v) { ta = tm; ua = m[0]; } else { tb = tm; ub = m[0]; }
    }
}

// The point of a rational Bézier piece at t, by Horner's scheme in Bernstein form (as the paper evaluates).
function evaluate( points : Float64Array, start : number, degree : number, t : number ) : [number, number] {
    const s = 1 - t, o = 3 * start;
    if (degree == 0) return [get( points, o ) / get( points, o + 2 ), get( points, o + 1 ) / get( points, o + 2 )];
    let bc = 1, tn = 1, x = get( points, o ) * s, y = get( points, o + 1 ) * s, w = get( points, o + 2 ) * s;
    for (let i = 1; i < degree; i++) {
        tn *= t; bc = bc * (degree - i + 1) / i;
        const f = tn * bc, q = o + 3 * i;
        x = (x + f * get( points, q )) * s; y = (y + f * get( points, q + 1 )) * s; w = (w + f * get( points, q + 2 )) * s;
    }
    tn *= t;
    const q = o + 3 * degree;
    x += tn * get( points, q ); y += tn * get( points, q + 1 ); w += tn * get( points, q + 2 );
    return [x / w, y / w];
}

// A rational Bézier piece split where u(t) or v(t) has an extremum inside it, so that each part is monotone in both.
function monotone( p : Piece ) : Array<Piece> {
    const ts : Array<number> = [];
    for (let c = 0; c < 2; c++) for (const t of extrema( p, c )) ts.push( t );
    ts.sort( (a, b) => a - b );
    const out : Array<Piece> = [];
    let rest = p, from = 0;
    for (const t of ts) {
        if (!(t > from && t < 1)) continue;
        // the split parameter in the remaining part's own [0, 1]
        const local = (t - from) / (1 - from);
        if (!(local > 0 && local < 1)) continue;
        const [a, b] = split( rest, local );
        out.push( a );
        rest = b; from = t;
    }
    out.push( rest );
    // (a part that is a point, all its control points equal, bounds nothing)
    return out.filter( q => {
        const u = get( q.cp, 0 ) / get( q.cp, 2 ), v = get( q.cp, 1 ) / get( q.cp, 2 );
        for (let i = 3; i < q.cp.length; i += 3) if (get( q.cp, i ) / get( q.cp, i + 2 ) != u || get( q.cp, i + 1 ) / get( q.cp, i + 2 ) != v) return true;
        return false;
    } );
}

// The parameters in (0, 1) where coordinate c (0: u, 1: v) of a rational Bézier piece has an extremum: the roots
// where N(t) = X'(t) W(t) - X(t) W'(t) changes sign, N in Bernstein form of degree 2p - 1 (the product formula of
// Bernstein polynomials: Farouki and Rajan, "Algorithms for polynomials in Bernstein form", CAGD 5(1), 1988).
function extrema( p : Piece, c : number ) : Array<number> {
    const d = p.degree;
    if (d < 2) return [];
    const X : Array<number> = [], W : Array<number> = [];
    for (let i = 0; i <= d; i++) { X.push( get( p.cp, 3 * i + c ) ); W.push( get( p.cp, 3 * i + 2 ) ); }
    const dX : Array<number> = [], dW : Array<number> = [];
    for (let i = 0; i < d; i++) { dX.push( d * (get( X, i + 1 ) - get( X, i )) ); dW.push( d * (get( W, i + 1 ) - get( W, i )) ); }
    const n = 2 * d - 1, N = new Array<number>( n + 1 ).fill( 0 );
    const binom = (a : number, b : number) => { let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; };
    // the size of the products summed into the coefficients: the round-off of N is measured against it, not against
    // N itself (a piece constant in u or v has products that cancel to round-off, so N's own largest is only noise)
    let products = 0;
    for (let i = 0; i < d; i++) for (let j = 0; j <= d; j++) {
        const f = binom( d - 1, i ) * binom( d, j ) / binom( n, i + j );
        const a = get( dX, i ) * get( W, j ), b = get( X, j ) * get( dW, i );
        N[i + j] = get( N, i + j ) + f * (a - b);
        products = Math.max( products, f * (Math.abs( a ) + Math.abs( b )) );
    }
    if (!(products > 0)) return [];
    const zero = TRIM_ZERO_DERIVATIVE * products;
    if (N.every( x => Math.abs( x ) <= zero )) return [];
    const roots : Array<number> = [];
    isolate( N, 0, 1, 0, roots );
    return roots;
}

// Roots of a polynomial in Bernstein form on [a, b] (coefficients B) where it changes sign: none when the
// coefficients do not change sign, bisection when they change once and the ends differ in sign, halves otherwise.
function isolate( B : Array<number>, a : number, b : number, depth : number, roots : Array<number> ) : void {
    let changes = 0, last = 0;
    for (const x of B) if (x != 0) { if (last != 0 && (x > 0) != (last > 0)) changes++; last = x; }
    if (changes == 0) return;
    const n = B.length - 1, first = get( B, 0 ), end = get( B, n );
    if (changes == 1 && first != 0 && end != 0 && (first > 0) != (end > 0)) {
        // one root: bisection on the polynomial's value, in the local parameter
        let lo = 0, hi = 1;
        const neg = first < 0;
        while ((hi - lo) * (b - a) > TRIM_ROOT_RESOLUTION) {
            const m = 0.5 * (lo + hi);
            if ((casteljau( B, m ) < 0) == neg) lo = m; else hi = m;
        }
        roots.push( a + 0.5 * (lo + hi) * (b - a) );
        return;
    }
    const m = 0.5 * (a + b);
    if (depth >= MAX_ROOT_DEPTH || b - a < TRIM_ROOT_RESOLUTION) { roots.push( m ); return; }
    const [L, R] = halves( B );
    isolate( L, a, m, depth + 1, roots );
    if (get( L, n ) == 0) roots.push( m );
    isolate( R, m, b, depth + 1, roots );
}

// The value of a polynomial in Bernstein form at t (de Casteljau).
function casteljau( B : Array<number>, t : number ) : number {
    const q = B.slice();
    for (let r = 1; r < q.length; r++) for (let i = 0; i < q.length - r; i++) q[i] = (1 - t) * get( q, i ) + t * get( q, i + 1 );
    return get( q, 0 );
}

// A polynomial in Bernstein form on [0, 1] as its two halves', each on its own [0, 1].
function halves( B : Array<number> ) : [Array<number>, Array<number>] {
    const q = B.slice(), n = q.length - 1, L = [get( q, 0 )], R = [get( q, n )];
    for (let r = 1; r <= n; r++) {
        for (let i = 0; i <= n - r; i++) q[i] = 0.5 * (get( q, i ) + get( q, i + 1 ));
        L.push( get( q, 0 ) ); R.push( get( q, n - r ) );
    }
    return [L, R.reverse()];
}

// A rational Bézier piece split at t (de Casteljau on the homogeneous control points).
function split( p : Piece, t : number ) : [Piece, Piece] {
    const d = p.degree, q = p.cp.slice(), L = q.slice( 0, 3 ), R = q.slice( 3 * d, 3 * d + 3 );
    for (let r = 1; r <= d; r++) {
        for (let i = 0; i <= d - r; i++) for (let k = 0; k < 3; k++) q[3 * i + k] = (1 - t) * get( q, 3 * i + k ) + t * get( q, 3 * (i + 1) + k );
        L.push( get( q, 0 ), get( q, 1 ), get( q, 2 ) );
        R.unshift( get( q, 3 * (d - r) ), get( q, 3 * (d - r) + 1 ), get( q, 3 * (d - r) + 2 ) );
    }
    return [{ degree : d, cp : L }, { degree : d, cp : R }];
}

// A curve walked the other way: the same points, the parameter reversed.
function reversed( c : NurbsCurveData ) : NurbsCurveData {
    const a = get( c.knots, 0 ), b = get( c.knots, c.knots.length - 1 );
    return new NurbsCurveData( c.degree, c.knots.map( k => a + b - k ).reverse(), c.controlPoints.slice().reverse() );
}

// the first index whose value is at or above x
function lowerBound( xs : ArrayLike<number>, x : number ) : number {
    let lo = 0, hi = xs.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (get( xs, m ) < x) lo = m + 1; else hi = m; }
    return lo;
}

// the first index whose value is above x
function upperBound( xs : ArrayLike<number>, x : number ) : number {
    let lo = 0, hi = xs.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (get( xs, m ) <= x) lo = m + 1; else hi = m; }
    return lo;
}

/** Builds and queries the point-in-face structure of a face (#253): `build`, `fromLoops`, `inside`, `cell`, `cellAt`, `region`, `stats`. */
export const PointInFace = { build, fromLoops, inside, cell, cellAt, region, stats };
