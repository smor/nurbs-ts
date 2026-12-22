import { CROSSING_FLATNESS } from "../core/Constants.js";
import { NurbsCurveData, Point } from "../core/Data.js";
import { Degrees } from "../core/Degrees.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Eval } from "./Eval.js";
import { Modify } from "./Modify.js";

// Crossings of plane curves (#327, from #186): where two curves of a sketch meet, with each degenerate case named.
//
// One rule decides everything: two curves are **in contact** wherever they are within `tol` of each other (a length,
// in the curves' units). A connected stretch of contact is a **zone**, and each zone gives one result (two when it holds
// an end of each curve more than tol apart, each on the other curve: one `end` point per end, each pair within tol):
//
// * an **overlap**, when the zone holds ends or corners of the curves more than `tol` apart along both curves (two
//   collinear segments, two arcs of one circle, a curve lying on another, a polyline's leg up to its corner; a corner
//   is a knot where a NURBS curve turns, `cornersOf`, #344);
// * otherwise a **point**, whose `contact` says what happens there:
//   - `end`: an end of either curve is in the zone (a T-junction, an end lying on a curve, a shared corner);
//   - `cross`: both curves go on, and the second passes from one side of the first to the other;
//   - `touch`: both curves go on, and the second leaves on the side it came from (a tangent contact).
//
// So a line meets a circle of radius r at distance d from its centre in two `cross` points when d < r − tol, in one
// `touch` point when r − tol ≤ d ≤ r + tol, and nowhere beyond; two circles likewise with |r0 − r1| and r0 + r1. The
// tolerance never merges results after the fact (no deduplication at a multiple of tol): it only defines the zones.
//
// Segments, circles and circular arcs are solved in closed form (line ∩ line, line ∩ circle, circle ∩ circle, on the
// curves offset by tol), so their counts are exact consequences of the rule. NURBS curves (and a primitive paired with
// one, through its exact NURBS form) are subdivided as Bézier pieces until both are straight to `tol·CROSSING_FLATNESS`,
// then the zones of the chords are joined: a zone's edges are then known to that fraction of tol, and a decision whose
// margin is smaller can go either way (docs/crossings.md). Crossing points are refined by Newton's method on
// the curves themselves. Methods: Bézier subdivision pruned by the boxes of the control points, which hold
// the curve (Lane and Riesenfeld, IEEE PAMI 1980; Bézier clipping, Sederberg and Nishita, CAD 1990, would converge
// faster and is left for later), and the classification of contacts
// after Patrikalakis and Maekawa, "Shape Interrogation for Computer Aided Design and Manufacturing", Springer 2002,
// ch. 5.

/** A straight segment from `from` to `to`. Its parameter runs from 0 at `from` to 1 at `to`. */
export interface CrossingSegment { kind : "segment"; from : Point; to : Point }

/**
 * A whole circle, which has no ends. Its parameter is the angle in degrees, counter-clockwise from the +x direction,
 * in [0, 360).
 */
export interface CrossingCircle { kind : "circle"; centre : Point; radius : number }

/**
 * A circular arc from the angle `start` (degrees, counter-clockwise from +x) turning by `sweep` degrees: counter-
 * clockwise when positive, clockwise when negative, 0 < |sweep| < 360 (a whole turn is a `circle`, which has no ends). Its parameter is the angle turned from its start,
 * in degrees, from 0 to |sweep|. Its end points come from `Degrees.sinCos`, exact at quarter turns.
 */
export interface CrossingArc { kind : "arc"; centre : Point; radius : number; start : number; sweep : number }

/**
 * A NURBS curve in the plane: control points of 2 coordinates (3 homogeneous), or of 3 whose z is exactly 0. Weights
 * must be positive. Its parameter is its own. It is closed (it has no ends) when its two ends are within `tol` of each
 * other.
 */
export interface CrossingNurbs { kind : "nurbs"; curve : NurbsCurveData }

/** A plane curve whose crossings `Crossings.of` finds. */
export type CrossingCurve = CrossingSegment | CrossingCircle | CrossingArc | CrossingNurbs;

/** Which end of a curve. */
export type CurveEnd = "start" | "end";

/**
 * A zone that reduces to one point. `point0` lies on the first curve at `u0`, `point1` on the second at `u1`; they are
 * within `tol` of each other. For `cross`, both are the crossing itself as closely as Newton's method or the closed form
 * gives it. For `touch`, `u0` is where the curves come closest. For `end`, the end (or ends) in the zone: when an end of
 * a curve is there, its point is exactly that end and `end0` or `end1` names it.
 */
export interface CrossingPoint {
    kind : "point";
    contact : "cross" | "touch" | "end";
    u0 : number;
    u1 : number;
    point0 : Point;
    point1 : Point;
    end0 : CurveEnd | null;
    end1 : CurveEnd | null;
}

/**
 * A stretch where the curves lie within `tol` of each other, from `u0[0]` to `u0[1]` on the first curve (increasing),
 * matched with `u1[0]` and `u1[1]` on the second (increasing when `sameDirection`). On a closed curve an interval may run
 * across the seam: its second value is then the first plus the stretch, beyond the end of the domain.
 */
export interface CrossingOverlap {
    kind : "overlap";
    u0 : [number, number];
    u1 : [number, number];
    sameDirection : boolean;
}

/** One result of `Crossings.of`: one per zone of contact (two for two ends more than `tol` apart, see the head). */
export type Crossing = CrossingPoint | CrossingOverlap;

/** Why `Crossings.of` refused its input. */
export type CrossingErrorReason = "bad-tolerance" | "not-finite" | "too-short" | "not-planar" | "bad-weight" | "too-deep";

/** The named failure of `Crossings.of`. */
export class CrossingError extends Error {
    public readonly reason : CrossingErrorReason;
    constructor( reason : CrossingErrorReason, message : string ) {
        super( message );
        this.name = "CrossingError";
        this.reason = reason;
    }
}

/** Halvings of a pair of Bézier pieces before `too-deep`: 2^-60 of a parameter span is below double precision. */
const MAX_DEPTH = 60;
/** Newton steps for a crossing point or a closest point; each stops early once its residual stops falling. */
const NEWTON_STEPS = 40;
/** Golden-section steps for the closest approach in a NURBS `touch` zone: the interval shrinks by 0.618^80 ≈ 2e-17. */
const GOLDEN_STEPS = 80;
/** Bisection steps for a NURBS `touch` point: a double's 53 bits and some to spare (it stops when the interval cannot
 * shrink). */
const BISECTION_STEPS = 80;
/** Samples per Bézier piece and degree that seed a closest-point search. */
const CLOSEST_SAMPLES_PER_DEGREE = 4;
/** Chords per Bézier piece that measure a NURBS stretch's length (a lower bound of the arc length, exact on a polyline),
 * used to tell an overlap from a point and to pick an open curve's loop. */
const LENGTH_CHORDS = 32;
/** Samples inside a stretch at which the two curves' unit tangents are compared to tell their directions apart. */
const DIRECTION_SAMPLES = 8;
/** Degrees in a radian. */
const DEGREES_PER_RADIAN = 180 / Math.PI;

type P2 = [number, number];

/** A curve as the zones and their classification read it. */
interface Track {
    readonly closed : boolean;
    readonly lo : number;
    readonly hi : number;
    at( u : number ) : P2;
    tangent( u : number ) : P2;
    /** The closest point of the curve to x: its parameter and its distance. */
    closest( x : P2 ) : { u : number; dist : number };
    /** A signed distance whose sign tells the two sides of the curve apart (left or right of a segment or NURBS curve,
     * outside or inside a circle); only its change of sign is read. */
    side( x : P2 ) : number;
    /** The length of the curve from ua to ub (ua ≤ ub; beyond `hi` on a closed curve). */
    length( ua : number, ub : number ) : number;
    /** The parameters of the curve's corners (`NurbsTrack.corners`): an overlap may end there, as at an end. */
    readonly corners : readonly number[];
}

/** A zone of contact, as an interval of the first curve's parameter (beyond `hi` when it crosses a closed curve's seam). */
interface Zone { ua : number; ub : number; full : boolean }

const sub = ( a : P2, b : P2 ) : P2 => [ a[0] - b[0], a[1] - b[1] ];
const add = ( a : P2, b : P2 ) : P2 => [ a[0] + b[0], a[1] + b[1] ];
const mul = ( s : number, a : P2 ) : P2 => [ s * a[0], s * a[1] ];
const dot = ( a : P2, b : P2 ) : number => a[0] * b[0] + a[1] * b[1];
const cross = ( a : P2, b : P2 ) : number => a[0] * b[1] - a[1] * b[0];
const norm = ( a : P2 ) : number => Math.sqrt( dot( a, a ) );
const dist = ( a : P2, b : P2 ) : number => norm( sub( a, b ) );
const unit = ( a : P2 ) : P2 => { const n = norm( a ); return n > 0 ? [ a[0] / n, a[1] / n ] : a; };
const clampTo = ( x : number, lo : number, hi : number ) : number => x < lo ? lo : x > hi ? hi : x;
/** a[i], which the caller knows is there: a named failure if it is not. */
function item<T>( a : readonly T[], i : number ) : T {
    const v = a[i];
    if (v === undefined) throw new RangeError( `Crossings: no element ${ String( i ) } in ${ String( a.length ) }` );
    return v;
}
const p2 = ( p : Point ) : P2 => [ item( p, 0 ), item( p, 1 ) ];
/** A homogeneous plane point [w·x, w·y, w]. */
type H3 = [number, number, number];
const h3 = ( p : Point ) : H3 => [ item( p, 0 ), item( p, 1 ), item( p, 2 ) ];
const flatten = ( p : H3 ) : P2 => [ p[0] / p[2], p[1] / p[2] ];

// ---- primitives ----

class SegmentTrack implements Track {
    public readonly closed = false;
    public readonly corners : readonly number[] = [];
    public readonly lo = 0;
    public readonly hi = 1;
    public readonly d : P2;
    public readonly len : number;
    constructor( public readonly p : P2, public readonly q : P2 ) {
        this.d = sub( q, p );
        this.len = norm( this.d );
    }
    public at( u : number ) : P2 { return u === 1 ? this.q : add( this.p, mul( u, this.d ) ); }
    public tangent() : P2 { return this.d; }
    public closest( x : P2 ) : { u : number; dist : number } {
        const u = this.len === 0 ? 0 : clampTo( dot( sub( x, this.p ), this.d ) / (this.len * this.len), 0, 1 );
        return { u, dist : dist( x, this.at( u ) ) };
    }
    public side( x : P2 ) : number { return cross( this.d, sub( x, this.p ) ) / this.len; }
    public length( ua : number, ub : number ) : number { return (ub - ua) * this.len; }
    /** Parameters where the carrier line meets the line through q along dir (none when parallel). */
    public lineHits( q : P2, dir : P2 ) : number[] {
        const den = cross( this.d, dir );
        return den === 0 ? [] : [ cross( sub( q, this.p ), dir ) / den ];
    }
    /** Parameters where the carrier line meets the circle (c, r): the foot of c, plus or minus the half chord. */
    public circleHits( c : P2, r : number ) : number[] {
        const l2 = this.len * this.len, tf = dot( sub( c, this.p ), this.d ) / l2;
        const h2 = r * r - dot( sub( this.at( tf ), c ), sub( this.at( tf ), c ) );
        if (h2 < 0) return [];
        const h = Math.sqrt( h2 ) / this.len;
        return h === 0 ? [ tf ] : [ tf - h, tf + h ];
    }
}

class CircleTrack implements Track {
    public readonly closed : boolean;
    public readonly corners : readonly number[] = [];
    public readonly lo = 0;
    public readonly hi : number;
    private readonly turn : number;
    constructor( public readonly c : P2, public readonly r : number, public readonly start : number, sweep : number,
                 closed : boolean ) {
        this.closed = closed;
        this.hi = Math.abs( sweep );
        this.turn = sweep < 0 ? -1 : 1;
    }
    public at( u : number ) : P2 {
        const { sin, cos } = Degrees.sinCos( this.start + this.turn * u );
        return [ this.c[0] + this.r * cos, this.c[1] + this.r * sin ];
    }
    public tangent( u : number ) : P2 {
        const { sin, cos } = Degrees.sinCos( this.start + this.turn * u ), k = this.turn * this.r / DEGREES_PER_RADIAN;
        return [ -k * sin, k * cos ];
    }
    /** The parameter of the direction from the centre to x, in [0, 360). */
    public paramOf( x : P2 ) : number {
        const a = Fdlibm.atan2( x[1] - this.c[1], x[0] - this.c[0] ) * DEGREES_PER_RADIAN;
        const u = ((this.turn * (a - this.start)) % 360 + 360) % 360;
        return u === 360 ? 0 : u;
    }
    public closest( x : P2 ) : { u : number; dist : number } {
        const u = this.paramOf( x ), radial = Math.abs( dist( x, this.c ) - this.r );
        if (this.closed || u <= this.hi) return { u, dist : radial };
        const d0 = dist( x, this.at( 0 ) ), d1 = dist( x, this.at( this.hi ) );
        return d0 <= d1 ? { u : 0, dist : d0 } : { u : this.hi, dist : d1 };
    }
    public side( x : P2 ) : number { return dist( x, this.c ) - this.r; }
    public length( ua : number, ub : number ) : number { return (ub - ua) * this.r / DEGREES_PER_RADIAN; }
    public lineHits( q : P2, dir : P2 ) : number[] {
        const l2 = dot( dir, dir ), f = add( q, mul( dot( sub( this.c, q ), dir ) / l2, dir ) );
        const h2 = this.r * this.r - dot( sub( f, this.c ), sub( f, this.c ) );
        if (h2 < 0) return [];
        const h = Math.sqrt( h2 / l2 );
        return [ this.paramOf( sub( f, mul( h, dir ) ) ), this.paramOf( add( f, mul( h, dir ) ) ) ];
    }
    public circleHits( c : P2, r : number ) : number[] {
        const v = sub( c, this.c ), D = norm( v );
        if (D === 0) return [];
        const a = (D * D + this.r * this.r - r * r) / (2 * D), h2 = this.r * this.r - a * a;
        if (h2 < 0) return [];
        const base = add( this.c, mul( a / D, v ) ), h = Math.sqrt( h2 ) / D, n : P2 = [ -v[1], v[0] ];
        return [ this.paramOf( sub( base, mul( h, n ) ) ), this.paramOf( add( base, mul( h, n ) ) ) ];
    }
}

type Primitive = SegmentTrack | CircleTrack;

/** Every parameter of A where dist(A(u), B) − tol can change sign: A against B's carrier offset by ±tol, and its caps. */
function candidates( A : Primitive, B : Primitive, tol : number ) : number[] {
    const out : number[] = [];
    if (B instanceof SegmentTrack) {
        const n : P2 = [ -B.d[1] / B.len, B.d[0] / B.len ];
        out.push( ...A.lineHits( add( B.p, mul( tol, n ) ), B.d ), ...A.lineHits( sub( B.p, mul( tol, n ) ), B.d ),
            ...A.circleHits( B.p, tol ), ...A.circleHits( B.q, tol ), ...A.lineHits( B.p, n ), ...A.lineHits( B.q, n ) );
    } else {
        out.push( ...A.circleHits( B.c, B.r + tol ) );
        if (B.r > tol) out.push( ...A.circleHits( B.c, B.r - tol ) );
        if (!B.closed) out.push( ...A.circleHits( B.at( 0 ), tol ), ...A.circleHits( B.at( B.hi ), tol ) );
    }
    return out;
}

/** The zones along A where dist(A(u), B) ≤ tol, from sorted breakpoints: each breakpoint and each gap is tested. */
function zonesFrom( A : Track, B : Track, tol : number, breaks : number[] ) : Zone[] {
    const pts = [ ...new Set( [ A.lo, A.hi, ...breaks.filter( u => u > A.lo && u < A.hi ) ] ) ].sort( ( a, b ) => a - b );
    const near = ( u : number ) : boolean => B.closest( A.at( u ) ).dist <= tol;
    // the elements in order: each breakpoint [u, u], then the gap after it [u, next]; a zone is a run of elements in
    // contact, from the left of its first to the right of its last (a gap is tested at its middle: no root lies inside)
    const elements : [number, number, boolean][] = [];
    pts.forEach( ( u, i ) => {
        elements.push( [ u, u, near( u ) ] );
        if (i + 1 < pts.length) {
            const next = item( pts, i + 1 );
            elements.push( [ u, next, near( (u + next) / 2 ) ] );
        }
    } );
    const zones : Zone[] = [];
    let open : Zone | null = null;
    for (const [ l, r, inside ] of elements) {
        if (inside) {
            if (open === null) open = { ua : l, ub : r, full : false };
            else open.ub = r;
        } else if (open !== null) { zones.push( open ); open = null; }
    }
    if (open !== null) zones.push( open );
    // a breakpoint judged apart by round-off between two gaps in contact does not split their zone
    const joined : Zone[] = [];
    for (const z of zones) {
        const last = joined[joined.length - 1] as Zone | undefined;
        if (last !== undefined && z.ua <= last.ub) last.ub = z.ub;
        else joined.push( z );
    }
    return wrapZones( A, joined );
}

/** On a closed curve, a zone through the seam is one zone; a zone over the whole curve is `full`. */
function wrapZones( A : Track, zones : Zone[] ) : Zone[] {
    if (!A.closed || zones.length === 0) return zones;
    const first = item( zones, 0 ), last = item( zones, zones.length - 1 );
    if (first.ua !== A.lo || last.ub !== A.hi) return zones;
    if (zones.length === 1) return [ { ua : A.lo, ub : A.hi, full : true } ];
    return [ { ua : last.ua, ub : first.ub + (A.hi - A.lo), full : false }, ...zones.slice( 1, -1 ) ];
}

// ---- NURBS ----

interface Piece { pts : H3[]; a : number; b : number; box : [number, number, number, number] }

function piece( pts : H3[], a : number, b : number ) : Piece {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
        const [ x, y ] = flatten( p );
        x0 = Math.min( x0, x ); y0 = Math.min( y0, y ); x1 = Math.max( x1, x ); y1 = Math.max( y1, y );
    }
    return { pts, a, b, box : [ x0, y0, x1, y1 ] };
}

/** de Casteljau at the middle, in homogeneous coordinates (exact for rational pieces). */
function halve( P : Piece ) : [Piece, Piece] {
    const left : H3[] = [], right : H3[] = [];
    let row = P.pts;
    while (row.length > 0) {
        left.push( item( row, 0 ) ); right.unshift( item( row, row.length - 1 ) );
        const next : H3[] = [];
        for (let i = 0; i + 1 < row.length; i++) {
            const a = item( row, i ), b = item( row, i + 1 );
            next.push( [ (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 ] );
        }
        row = next;
    }
    const m = (P.a + P.b) / 2;
    return [ piece( left, P.a, m ), piece( right, m, P.b ) ];
}

const ends = ( P : Piece ) : [P2, P2] => [ flatten( item( P.pts, 0 ) ), flatten( item( P.pts, P.pts.length - 1 ) ) ];

/**
 * The unit tangent of a Bézier piece at its start (`atEnd` false) or its end, pointing along the curve: a rational
 * Bézier curve leaves its end point along the first control point distinct from it (Farin, "Curves and Surfaces for CAGD",
 * 5th ed., Morgan Kaufmann 2002, §13.2), weights being positive. Null for a piece that is a single point.
 */
function endTangent( P : Piece, atEnd : boolean ) : P2 | null {
    const pts = P.pts.map( flatten ), n = pts.length - 1, e = item( pts, atEnd ? n : 0 );
    for (let k = 1; k <= n; k++) {
        const q = item( pts, atEnd ? n - k : k ), d = atEnd ? sub( e, q ) : sub( q, e );
        if (norm( d ) > 0) return unit( d );
    }
    return null;
}

/**
 * The corners of a NURBS curve: the knots where it turns by a visible amount, as parameters (the seam, `lo`, of a closed
 * curve included). Two pieces meeting at a knot with unit tangents t₋ and t₊ are, a length L along each from the knot
 * (L the shorter chord of the two pieces), about L·|t₊ − t₋| apart: the knot is a corner when that is more than `tol`, so a
 * turn too small to be told from straight at the contact distance is not one. A curve smooth at a knot (an arc's
 * quarter-turn knots, any G1 join) has t₋ = t₊ and no corner. Pieces whose control points all lie within `tol` (a
 * repeated vertex, a chamfer shorter than tol) are stepped over: the turn is read between the pieces on either side of
 * them, and the corner is put at the first knot of the run, so a 90° turn split over such pieces is still one corner.
 */
function cornersOf( pieces : Piece[], closed : boolean, tol : number ) : number[] {
    const out : number[] = [];
    const chord = ( P : Piece ) : number => { const [ s, e ] = ends( P ); return dist( s, e ); };
    const long = pieces.filter( P => Math.max( P.box[2] - P.box[0], P.box[3] - P.box[1] ) > tol );
    const turns = ( P : Piece, Q : Piece ) : boolean => {
        const a = endTangent( P, true ), b = endTangent( Q, false );
        return a !== null && b !== null && Math.min( chord( P ), chord( Q ) ) * dist( a, b ) > tol;
    };
    const lo = item( pieces, 0 ).a, hi = item( pieces, pieces.length - 1 ).b;
    if (closed && long.length > 1 && turns( item( long, long.length - 1 ), item( long, 0 ) )) {
        const k = item( long, long.length - 1 ).b;
        out.push( k === hi ? lo : k );
    }
    for (let i = 0; i + 1 < long.length; i++) if (turns( item( long, i ), item( long, i + 1 ) )) out.push( item( long, i ).b );
    return out.sort( ( x, y ) => x - y );
}

/**
 * A bound on |C(t) − L(t)| over the piece, where L is the chord run at constant speed: the leaf maps chord parameters to
 * curve parameters linearly, so the curve must follow its chord in parameter, not only in place. With Bernstein weights
 * B_i, weights w_i, points P_i and L(i/n) the chord's points at i/n:
 *   C(t) − L(t) = Σ B_i w_i (P_i − L(i/n)) / W + |chord| · Σ B_i (w_i − w_0)(i/n − t) / W,   W = Σ B_i w_i ≥ min w,
 * since Σ B_i (i/n) = t. So |C − L| ≤ max |P_i − L(i/n)| + |chord| · max |w_i − w_0| / min w. Both terms shrink as the
 * piece is halved (the first quadratically, the second linearly), and both vanish for a line at constant speed.
 */
function flatness( P : Piece ) : number {
    const [ s, e ] = ends( P ), n = P.pts.length - 1, w0 = item( P.pts, 0 )[2];
    let m = 0, dw = 0, wmin = Infinity;
    P.pts.forEach( ( p, i ) => {
        m = Math.max( m, dist( flatten( p ), add( s, mul( n === 0 ? 0 : i / n, sub( e, s ) ) ) ) );
        dw = Math.max( dw, Math.abs( p[2] - w0 ) );
        wmin = Math.min( wmin, p[2] );
    } );
    return m + dist( s, e ) * dw / wmin;
}

const boxGap = ( a : Piece["box"], b : Piece["box"] ) : number => {
    const dx = Math.max( 0, a[0] - b[2], b[0] - a[2] ), dy = Math.max( 0, a[1] - b[3], b[1] - a[3] );
    return Math.sqrt( dx * dx + dy * dy );
};

class NurbsTrack implements Track {
    public readonly closed : boolean;
    public readonly lo : number;
    public readonly hi : number;
    public readonly pieces : Piece[];
    public readonly corners : readonly number[];
    /** `closed`: given for a primitive's NURBS form (an arc stays open however near its ends); otherwise a NURBS curve is
     * closed when its two ends are in contact, as a curve that meets its own start has no ends. */
    constructor( public readonly curve : NurbsCurveData, tol : number, closed : boolean | null ) {
        this.lo = item( curve.knots, 0 );
        this.hi = item( curve.knots, curve.knots.length - 1 );
        this.closed = closed ?? dist( p2( Eval.rationalCurvePoint( curve, this.lo ) ), p2( Eval.rationalCurvePoint( curve, this.hi ) ) ) <= tol;
        this.pieces = Modify.decomposeCurveIntoBeziers( curve ).map( b => piece( b.controlPoints.map( h3 ), item( b.knots, 0 ), item( b.knots, b.knots.length - 1 ) ) );
        this.corners = cornersOf( this.pieces, this.closed, tol );
    }
    private wrap( u : number ) : number {
        if (!this.closed || (u >= this.lo && u <= this.hi)) return clampTo( u, this.lo, this.hi );
        const T = this.hi - this.lo;
        return this.lo + (((u - this.lo) % T) + T) % T;
    }
    public at( u : number ) : P2 { return p2( Eval.rationalCurvePoint( this.curve, this.wrap( u ) ) ); }
    public tangent( u : number ) : P2 { return p2( item( Eval.rationalCurveDerivatives( this.curve, this.wrap( u ), 1 ), 1 ) ); }
    public closest( x : P2 ) : { u : number; dist : number } {
        let best = { u : this.lo, dist : dist( x, this.at( this.lo ) ) };
        for (const P of this.pieces) {
            const n = CLOSEST_SAMPLES_PER_DEGREE * (P.pts.length) + 1;
            let u = P.a, d = Infinity;
            for (let i = 0; i <= n; i++) {
                const v = P.a + (P.b - P.a) * i / n, dv = dist( x, this.at( v ) );
                if (dv < d) { d = dv; u = v; }
            }
            // Newton on f(u) = C'(u)·(C(u) − x), the stationary condition of the distance (Piegl and Tiller, The NURBS
            // Book, 2nd ed., Springer 1997, §6.1); kept only while the distance falls
            for (let k = 0; k < NEWTON_STEPS; k++) {
                const D = Eval.rationalCurveDerivatives( this.curve, u, 2 ), r = sub( p2( item( D, 0 ) ), x );
                const d1 = p2( item( D, 1 ) ), d2 = p2( item( D, 2 ) ), f = dot( d1, r ), fp = dot( d2, r ) + dot( d1, d1 );
                if (fp === 0) break;
                const v = clampTo( u - f / fp, P.a, P.b ), dv = dist( x, this.at( v ) );
                if (!(dv < d)) break;
                d = dv; u = v;
            }
            if (d < best.dist) best = { u, dist : d };
        }
        // a closed curve's seam has one parameter, its start
        return this.closed && best.u === this.hi ? { u : this.lo, dist : best.dist } : best;
    }
    public side( x : P2 ) : number {
        const c = this.closest( x );
        return Math.sign( cross( this.tangent( c.u ), sub( x, this.at( c.u ) ) ) ) * c.dist;
    }
    public length( ua : number, ub : number ) : number {
        const T = this.hi - this.lo;
        if (this.closed) {
            // both bounds into the period that holds the first (clamped, so round-off at the domain's ends cannot bounce
            // between periods), then split where the stretch crosses the seam
            const k = Math.floor( (ua - this.lo) / T ), w = ub - ua;
            const a = k === 0 ? ua : Math.min( Math.max( ua - k * T, this.lo ), this.hi ), b = a + w;
            if (b > this.hi) return this.length( a, this.hi ) + this.length( this.lo, b - T );
            return this.span( a, b );
        }
        return this.span( ua, ub );
    }
    private span( ua : number, ub : number ) : number {
        // chords within each Bézier piece, so a polyline's length is exact and corners are never cut
        const cuts = [ ua, ...this.pieces.map( P => P.b ).filter( b => b > ua && b < ub ), ub ];
        let s = 0;
        for (let k = 0; k + 1 < cuts.length; k++) {
            const a = item( cuts, k ), b = item( cuts, k + 1 );
            let prev = this.at( a );
            for (let i = 1; i <= LENGTH_CHORDS; i++) {
                const p = this.at( a + (b - a) * i / LENGTH_CHORDS );
                s += dist( prev, p ); prev = p;
            }
        }
        return s;
    }
}

/** The zones of two NURBS curves: Bézier pairs whose hulls come within tol are halved until both are flat, then the
 * zones of their chords are joined. */
function nurbsZones( A : NurbsTrack, B : NurbsTrack, tol : number ) : Zone[] {
    const flat = tol * CROSSING_FLATNESS, spans : [number, number][] = [];
    const stack : { a : Piece; b : Piece; depth : number }[] = [];
    for (const a of A.pieces) for (const b of B.pieces) stack.push( { a, b, depth : 0 } );
    for (let job = stack.pop(); job !== undefined; job = stack.pop()) {
        const { a, b, depth } = job;
        if (boxGap( a.box, b.box ) > tol) continue;
        const fa = flatness( a ), fb = flatness( b );
        if (fa <= flat && fb <= flat) {
            const [ a0, a1 ] = ends( a ), [ b0, b1 ] = ends( b );
            const ca = new SegmentTrack( a0, a1 ), cb = new SegmentTrack( b0, b1 );
            if (ca.len === 0) {
                if (cb.closest( a0 ).dist <= tol) spans.push( [ a.a, a.b ] );
                continue;
            }
            const breaks = cb.len === 0 ? ca.circleHits( b0, tol ) : candidates( ca, cb, tol );
            for (const z of zonesFrom( ca, cb, tol, breaks ))
                spans.push( [ a.a + (a.b - a.a) * z.ua, z.ub === 1 ? a.b : a.a + (a.b - a.a) * z.ub ] );
            continue;
        }
        if (depth >= MAX_DEPTH) throw new CrossingError( "too-deep", `Crossings: no separation after ${ String( MAX_DEPTH ) } halvings` );
        const splitA = fa > flat && (fb <= flat || a.box[2] - a.box[0] + a.box[3] - a.box[1] >= b.box[2] - b.box[0] + b.box[3] - b.box[1]);
        if (splitA) for (const h of halve( a )) stack.push( { a : h, b, depth : depth + 1 } );
        else for (const h of halve( b )) stack.push( { a, b : h, depth : depth + 1 } );
    }
    spans.sort( ( x, y ) => x[0] - y[0] );
    const zones : Zone[] = [];
    for (const [ s, e ] of spans) {
        const last = zones[zones.length - 1] as Zone | undefined;
        if (last !== undefined && s <= last.ub) last.ub = Math.max( last.ub, e );
        else zones.push( { ua : s, ub : e, full : false } );
    }
    return wrapZones( A, zones );
}

/** Newton's method on A(u) − B(v) = 0 from the middle of the zone, kept only while the residual falls. */
function newtonCrossing( A : Track, B : Track, z : Zone ) : number {
    let u = (z.ua + z.ub) / 2, v = B.closest( A.at( u ) ).u, r = dist( A.at( u ), B.at( v ) );
    for (let k = 0; k < NEWTON_STEPS && r > 0; k++) {
        const F = sub( A.at( u ), B.at( v ) ), ta = A.tangent( u ), tb = B.tangent( v );
        // [ta, −tb] (du, dv) = −F, by Cramer's rule
        const det = -cross( ta, tb );
        if (det === 0) break;
        const du = cross( F, tb ) / det, dv = -cross( ta, F ) / det;
        const nu = clampTo( u + du, z.ua, z.ub ), nv = B.closed ? v + dv : clampTo( v + dv, B.lo, B.hi );
        const nr = dist( A.at( nu ), B.at( nv ) );
        if (!(nr < r)) break;
        u = nu; v = nv; r = nr;
    }
    return u;
}

/**
 * The point of a NURBS `touch` zone where the curves run parallel: the root of h(u) = A'(u) × B'(v(u)), v(u) the closest
 * point of B, found by bisection when h changes sign over the zone (the stationary point of the distance, as the closed
 * forms give it for circles and lines); otherwise the closest approach, by golden-section search.
 */
function touchPoint( A : Track, B : Track, z : Zone ) : number {
    const h = ( u : number ) : number => cross( A.tangent( u ), B.tangent( B.closest( A.at( u ) ).u ) );
    let a = z.ua, b = z.ub, ha = h( a );
    if (ha * h( b ) < 0) {
        for (let k = 0; k < BISECTION_STEPS; k++) {
            const m = (a + b) / 2;
            if (m <= a || m >= b) break;
            const hm = h( m );
            if (hm === 0) return m;
            if (hm * ha < 0) b = m; else { a = m; ha = hm; }
        }
        return (a + b) / 2;
    }
    const g = (Math.sqrt( 5 ) - 1) / 2, f = ( u : number ) : number => B.closest( A.at( u ) ).dist;
    for (let k = 0; k < GOLDEN_STEPS && b > a; k++) {
        const c = b - g * (b - a), d = a + g * (b - a);
        if (f( c ) <= f( d )) b = d; else a = c;
    }
    return (a + b) / 2;
}

// ---- classification ----

/** The point of a zone with both curves going on: a parameter of A, and of B when the hook knows it better than B's
 * closest point to A(u) (a closed form on both carriers). */
interface Hooks {
    cross( z : Zone ) : [number, number | null];
    touch( z : Zone ) : [number, number | null];
    /** The zones along B, for a closed A wholly in contact with B. */
    zonesOnB() : Zone[];
}

/** An end (`end` names it) or a corner (`end` null) of curve `who`, in a zone, at `uA` on A and `uB` on B. */
interface EndEvent { who : 0 | 1; end : CurveEnd | null; uA : number; uB : number }

function inZone( A : Track, z : Zone, u : number ) : number {
    if (!A.closed) return u;
    const T = A.hi - A.lo;
    return u < z.ua ? u + T : u;
}

/** On a closed curve, the second value of a stretch keeps going the stretch's way across the seam. */
function seam( B : Track, s : number, e : number, forward : boolean ) : [number, number] {
    if (!B.closed) return [ s, e ];
    const T = B.hi - B.lo;
    // equal ends are a stretch of no length, never a whole turn (a whole turn is the `full` zone's case)
    return forward && e < s ? [ s, e + T ] : !forward && e > s ? [ s, e - T ] : [ s, e ];
}

function classify( A : Track, B : Track, zones : Zone[], tol : number, hooks : Hooks ) : Crossing[] {
    const events : EndEvent[][] = zones.map( () => [] );
    if (!A.closed) zones.forEach( ( z, i ) => {
        if (z.ua === A.lo) item( events, i ).push( { who : 0, end : "start", uA : A.lo, uB : B.closest( A.at( A.lo ) ).u } );
        if (z.ub === A.hi) item( events, i ).push( { who : 0, end : "end", uA : A.hi, uB : B.closest( A.at( A.hi ) ).u } );
    } );
    // a point of B within tol of A: the zone that holds its closest point on A (one always does but for round-off at the
    // zone's edge), and that point's parameter in the zone
    const placeB = ( uB : number ) : [number, number] | null => {
        const c = A.closest( B.at( uB ) );
        if (c.dist > tol || zones.length === 0) return null;
        let best = 0, gap = Infinity;
        zones.forEach( ( z, i ) => {
            const u = inZone( A, z, c.u ), g = u < z.ua ? z.ua - u : u > z.ub ? u - z.ub : 0;
            if (g < gap) { gap = g; best = i; }
        } );
        const z = item( zones, best );
        return [ best, clampTo( inZone( A, z, c.u ), z.ua, z.ub ) ];
    };
    if (!B.closed) for (const [ end, uB ] of [ [ "start", B.lo ], [ "end", B.hi ] ] as const) {
        const at = placeB( uB );
        if (at !== null) item( events, at[0] ).push( { who : 1, end, uA : at[1], uB } );
    }
    // the corners of either curve in a zone (#344): an overlap may begin or end at one as at a curve end, but a corner
    // alone never makes a point (a polyline's vertex on a line still crosses or touches it)
    const corners : EndEvent[][] = zones.map( () => [] );
    for (const u of A.corners) {
        const c = B.closest( A.at( u ) );
        if (c.dist > tol) continue;
        const i = zones.findIndex( z => { const w = inZone( A, z, u ); return w >= z.ua && w <= z.ub; } );
        if (i >= 0) item( corners, i ).push( { who : 0, end : null, uA : inZone( A, item( zones, i ), u ), uB : c.u } );
    }
    for (const uB of B.corners) {
        const at = placeB( uB );
        if (at !== null) item( corners, at[0] ).push( { who : 1, end : null, uA : at[1], uB } );
    }
    const out : Crossing[] = [];
    const norm0 = ( u : number ) : number => A.closed && u >= A.hi ? u - (A.hi - A.lo) : u;
    // do the curves run the same way over a stretch? Unit tangents compared at samples inside it, so that one sample at
    // a corner (tangents at right angles) or across a gap of the other curve does not decide alone
    const agree = ( P : Track, Q : Track, a : number, b : number ) : boolean => {
        let sum = 0;
        for (let k = 0; k < DIRECTION_SAMPLES; k++) {
            const u = a + (b - a) * (k + 0.5) / DIRECTION_SAMPLES;
            sum += dot( unit( P.tangent( u ) ), unit( Q.tangent( Q.closest( P.at( u ) ).u ) ) );
        }
        return sum > 0;
    };
    let zonesB : Zone[] | null = null;
    // B's own stretches of contact with A inside [m, M] (unwrapped across a closed B's seam), joined over gaps shorter
    // than the zones' resolution; the first and last reach m and M, which come from A's side
    const piecesOfB = ( m : number, M : number ) : [number, number][] => {
        zonesB ??= hooks.zonesOnB();
        const T = B.hi - B.lo, found : [number, number][] = [];
        for (const w of zonesB) for (const k of B.closed ? [ -1, 0, 1, 2 ] : [ 0 ]) {
            const l = Math.max( m, w.ua + k * T ), h = Math.min( M, w.ub + k * T );
            if (h >= l) found.push( [ l, h ] );
        }
        found.sort( ( x, y ) => x[0] - y[0] );
        const joined : [number, number][] = [];
        for (const f of found) {
            const last = joined[joined.length - 1] as [number, number] | undefined;
            if (last !== undefined && B.length( last[1], Math.max( last[1], f[0] ) ) <= tol * CROSSING_FLATNESS) last[1] = Math.max( last[1], f[1] );
            else joined.push( [ f[0], f[1] ] );
        }
        if (joined.length === 0) return [ [ m, M ] ];
        item( joined, 0 )[0] = m;
        item( joined, joined.length - 1 )[1] = M;
        return joined;
    };
    // the point of a zone where both curves go on: a cross or a touch
    const pointOf = ( z : Zone ) : CrossingPoint => {
        const sa = B.side( A.at( z.ua ) ), sb = B.side( A.at( z.ub ) );
        const contact = sa * sb < 0 ? "cross" : "touch";
        const [ u, known ] = contact === "cross" ? hooks.cross( z ) : hooks.touch( z ), x = A.at( u );
        const v = known ?? B.closest( x ).u;
        return { kind : "point", contact, u0 : norm0( u ), u1 : v, point0 : x, point1 : B.at( v ), end0 : null, end1 : null };
    };
    // a touch at the middle of one of B's own stretches of contact inside a detour, which holds no end
    const midTouch = ( a0 : number, a1 : number ) : CrossingPoint => {
        const u = (a0 + a1) / 2, v = B.closest( A.at( u ) ).u;
        return { kind : "point", contact : "touch", u0 : norm0( u ), u1 : v, point0 : A.at( u ), point1 : B.at( v ), end0 : null, end1 : null };
    };
    const one = ( e : EndEvent ) : CrossingPoint => ({ kind : "point", contact : "end", u0 : norm0( e.uA ), u1 : e.uB,
        point0 : A.at( e.uA ), point1 : B.at( e.uB ), end0 : e.who === 0 ? e.end : null, end1 : e.who === 1 ? e.end : null });
    // the results of a zone's end events (sorted along A)
    const settle = ( ev : EndEvent[], z : Zone, whole : boolean ) : void => {
        const lo = item( ev, 0 ), hi = item( ev, ev.length - 1 );
        // an overlap is longer than tol along both curves, so the test reads the same in either order
        // (on B, the stretch from the first event to the last, unwrapped the way it runs across a closed curve's seam)
        const dir = agree( A, B, lo.uA, hi.uA ), u1 = seam( B, lo.uB, hi.uB, dir );
        if (A.length( lo.uA, hi.uA ) > tol && B.length( Math.min( ...u1 ), Math.max( ...u1 ) ) > tol) {
            const pieces = whole ? piecesOfB( Math.min( ...u1 ), Math.max( ...u1 ) ) : [];
            if (pieces.length > 1) {
                // B leaves A and comes back within 2·tol across the zone (a detour): the stretch between the events is
                // not all shared. Each of B's own stretches of contact is judged by the rule on the events it holds
                // (so the result is the same in either argument order); one that holds none is a touch
                const at = ( v : number ) : number => clampTo( inZone( A, z, A.closest( B.at( v ) ).u ), lo.uA, hi.uA );
                const ranges = pieces.map( ( [ l, h ] ) => { const pa = at( l ), pb = at( h ); return [ Math.min( pa, pb ), Math.max( pa, pb ) ] as const; } );
                const held : EndEvent[][] = ranges.map( () => [] );
                for (const e of ev) {
                    let best = 0, gap = Infinity;
                    ranges.forEach( ( [ a0, a1 ], k ) => {
                        const g = e.uA < a0 ? a0 - e.uA : e.uA > a1 ? e.uA - a1 : 0;
                        if (g < gap) { gap = g; best = k; }
                    } );
                    item( held, best ).push( e );
                }
                ranges.forEach( ( [ a0, a1 ], k ) => {
                    const h = item( held, k );
                    if (h.length > 0) { settle( h, { ua : a0, ub : a1, full : false }, false ); return; }
                    out.push( midTouch( a0, a1 ) );
                } );
                return;
            }
            const s = norm0( lo.uA );
            out.push( { kind : "overlap", u0 : [ s, s + hi.uA - lo.uA ], u1, sameDirection : dir } );
            return;
        }
        // corners alone make no point: the curves go on through them. On a whole zone, its cross or touch; on one of B's
        // own stretches inside a detour (`whole` false), a touch at its middle, as for a stretch that holds no event
        const real = ev.filter( e => e.end !== null );
        if (real.length === 0) {
            if (whole) { out.push( pointOf( z ) ); return; }
            out.push( midTouch( z.ua, z.ub ) );
            return;
        }
        // an end of each curve, within tol of each other, is one corner; ends farther apart (two ends each lying on
        // the other curve's inside, one zone) give one point each, so that point0 and point1 stay within tol
        const a = real.find( e => e.who === 0 ), b = real.find( e => e.who === 1 );
        if (a !== undefined && b !== undefined) {
            if (dist( A.at( a.uA ), B.at( b.uB ) ) <= tol) {
                out.push( { kind : "point", contact : "end", u0 : norm0( a.uA ), u1 : b.uB, point0 : A.at( a.uA ),
                    point1 : B.at( b.uB ), end0 : a.end, end1 : b.end } );
            } else out.push( one( a ), one( b ) );
        } else out.push( one( a ?? (b as EndEvent) ) );
    };
    zones.forEach( ( z, i ) => {
        // a zone over the whole of a closed A is read from the curves' ends alone (below), never from corners
        const ev = (z.full ? item( events, i ) : [ ...item( events, i ), ...item( corners, i ) ]).sort( ( a, b ) => a.uA - b.uA );
        if (ev.length > 0) { settle( ev, z, true ); return; }
        if (z.full) {
            // the first curve is closed and wholly in contact with the second. The overlap is the second curve's own
            // zone of contact with the first that is longest along it (by length, not parameter span): a whole period
            // when the second is closed and wholly in contact too; otherwise (an open curve running once around the
            // closed one, which only NURBS can; or a closed one that leaves the first in a detour) each end of that
            // zone is projected onto the first curve, and the turn between them is the whole one nearest a period
            // (just short of it when the second curve leaves before closing the loop, just past it when it runs over)
            zonesB ??= hooks.zonesOnB();
            const T = A.hi - A.lo;
            const zb = zonesB.reduce<Zone | null>( ( m, w ) => m === null || B.length( w.ua, w.ub ) > B.length( m.ua, m.ub ) ? w : m, null );
            // the direction is read inside the shared stretch, never at A's seam (which may face a detour of B)
            const dir = zb === null ? agree( A, B, A.lo, A.hi ) : agree( B, A, zb.ua, zb.ub );
            if (B.closed && (zb === null || zb.full)) {
                const v = B.closest( A.at( A.lo ) ).u;
                out.push( { kind : "overlap", u0 : [ A.lo, A.hi ], u1 : [ v, v + (dir ? 1 : -1) * (B.hi - B.lo) ], sameDirection : dir } );
                return;
            }
            if (zb !== null) {
                const [ first, last ] = dir ? [ zb.ua, zb.ub ] : [ zb.ub, zb.ua ];
                const s = A.closest( B.at( first ) ).u, p = A.closest( B.at( last ) ).u;
                out.push( { kind : "overlap", u0 : [ s, p + T * Math.round( (s + T - p) / T ) ], u1 : [ first, last ], sameDirection : dir } );
                return;
            }
        }
        out.push( pointOf( z ) );
    } );
    return out.sort( ( a, b ) => (a.kind === "point" ? a.u0 : a.u0[0]) - (b.kind === "point" ? b.u0 : b.u0[0]) );
}

/** The closed-form point of a primitive zone: the carrier crossing nearest the zone's middle, or the closest approach. */
function primitiveHooks( A : Primitive, B : Primitive, tol : number ) : Hooks {
    const pick = ( z : Zone, us : number[], score : ( u : number ) => number ) : number => {
        const T = A.hi - A.lo, inside = us.flatMap( u => A.closed ? [ u, u + T ] : [ u ] ).filter( u => u >= z.ua && u <= z.ub );
        if (inside.length === 0) return (z.ua + z.ub) / 2;
        return inside.reduce( ( m, u ) => score( u ) < score( m ) ? u : m );
    };
    const carrier = () : number[] => B instanceof SegmentTrack ? A.lineHits( B.p, B.d ) : A.circleHits( B.c, B.r );
    const stationary = () : number[] => {
        if (A instanceof SegmentTrack) {
            return B instanceof CircleTrack ? [ dot( sub( B.c, A.p ), A.d ) / (A.len * A.len) ] : [];
        }
        if (B instanceof SegmentTrack) {
            const n = mul( A.r / B.len, [ -B.d[1], B.d[0] ] );
            return [ A.paramOf( add( A.c, n ) ), A.paramOf( sub( A.c, n ) ) ];
        }
        const v = sub( B.c, A.c ), D = norm( v );
        return D === 0 ? [] : [ A.paramOf( add( A.c, mul( A.r / D, v ) ) ), A.paramOf( sub( A.c, mul( A.r / D, v ) ) ) ];
    };
    // the crossing's parameter on B from B's own closed form against A's carrier: the hit nearest the crossing
    const onB = ( u : number ) : number | null => {
        const x = A.at( u ), hits = A instanceof SegmentTrack ? B.lineHits( A.p, A.d ) : B.circleHits( A.c, A.r );
        if (hits.length === 0) return null;
        const best = hits.reduce( ( m, v ) => dist( B.at( v ), x ) < dist( B.at( m ), x ) ? v : m );
        return best >= B.lo && best <= B.hi ? best : null;
    };
    return {
        cross : z => { const u = pick( z, carrier(), u => Math.abs( u - (z.ua + z.ub) / 2 ) ); return [ u, onB( u ) ]; },
        touch : z => [ pick( z, stationary(), u => B.closest( A.at( u ) ).dist ), null ],
        zonesOnB : () => zonesFrom( B, A, tol, candidates( B, A, tol ) ),
    };
}

// ---- input ----

function finite( ...xs : number[] ) : boolean { return xs.every( x => Number.isFinite( x ) ); }

function primitive( c : CrossingSegment | CrossingCircle | CrossingArc, tol : number ) : Primitive {
    if (c.kind === "segment") {
        if (!finite( ...p2( c.from ), ...p2( c.to ) )) throw new CrossingError( "not-finite", "Crossings: a segment's ends must be finite" );
        const s = new SegmentTrack( p2( c.from ), p2( c.to ) );
        if (!(s.len > tol)) throw new CrossingError( "too-short", `Crossings: a segment of length ${ String( s.len ) } is not longer than tol ${ String( tol ) }` );
        return s;
    }
    if (!finite( ...p2( c.centre ), c.radius )) throw new CrossingError( "not-finite", `Crossings: a ${ c.kind }'s centre and radius must be finite` );
    if (!(c.radius > tol)) throw new CrossingError( "too-short", `Crossings: a radius of ${ String( c.radius ) } is not larger than tol ${ String( tol ) }` );
    if (c.kind === "circle") return new CircleTrack( p2( c.centre ), c.radius, 0, 360, true );
    if (!finite( c.start, c.sweep ) || c.sweep === 0 || Math.abs( c.sweep ) >= 360)
        throw new CrossingError( "not-finite", "Crossings: an arc's start must be finite and its sweep within 0 < |sweep| < 360 (a whole turn is a circle)" );
    const t = new CircleTrack( p2( c.centre ), c.radius, c.start, c.sweep, false );
    if (!(t.length( 0, t.hi ) > tol)) throw new CrossingError( "too-short", "Crossings: an arc is not longer than tol" );
    return t;
}

/** A plane NURBS curve as 2D homogeneous points, refused when not planar, not finite or with a weight ≤ 0. */
function planarNurbs( curve : NurbsCurveData ) : NurbsCurveData {
    const cps = curve.controlPoints.map( p => {
        if (!finite( ...p )) throw new CrossingError( "not-finite", "Crossings: a control point must be finite" );
        if (p.length === 4 && p[2] !== 0) throw new CrossingError( "not-planar", "Crossings: a NURBS control point has z ≠ 0" );
        if (p.length !== 3 && p.length !== 4) throw new CrossingError( "not-planar", "Crossings: a NURBS curve must have 2 or 3 coordinates" );
        const w = item( p, p.length - 1 );
        if (!(w > 0)) throw new CrossingError( "bad-weight", "Crossings: every NURBS weight must be positive" );
        return [ item( p, 0 ), item( p, 1 ), w ];
    } );
    return new NurbsCurveData( curve.degree, curve.knots.slice(), cps );
}

/** The exact NURBS form of a primitive: a line of degree 1, or rational quadratic spans of at most 90°. */
function asNurbs( P : Primitive ) : NurbsCurveData {
    if (P instanceof SegmentTrack) return new NurbsCurveData( 1, [ 0, 0, 1, 1 ], [ [ P.p[0], P.p[1], 1 ], [ P.q[0], P.q[1], 1 ] ] );
    const n = Math.max( 1, Math.ceil( P.hi / 90 ) ), step = P.hi / n, w = Degrees.sinCos( step / 2 ).cos;
    const cps : H3[] = [], knots = [ 0, 0, 0 ];
    for (let i = 0; i < n; i++) {
        const a = P.at( i * step ), m = add( P.c, mul( 1 / w, sub( P.at( (i + 0.5) * step ), P.c ) ) );
        if (i === 0) cps.push( [ a[0], a[1], 1 ] );
        cps.push( [ w * m[0], w * m[1], w ] );
        const first = item( cps, 0 ), e : P2 = i + 1 === n && P.closed ? [ first[0], first[1] ] : P.at( (i + 1) * step );
        cps.push( [ e[0], e[1], 1 ] );
        if (i + 1 < n) knots.push( (i + 1) / n, (i + 1) / n );
    }
    knots.push( 1, 1, 1 );
    return new NurbsCurveData( 2, knots, cps );
}

/**
 * Where two plane curves meet: every zone where they come within `tol` of each other, as one point or one overlap,
 * sorted along the first curve. See the head of this file for the rule and its cases (tangent contact, collinear or
 * concentric overlap, T-junction, an end on a curve, a shared corner), and docs/crossings.md.
 */
export const Crossings = {

    /**
     * The crossings of two plane curves.
     *
     * @param a the first curve: results are sorted along it, and `u0`, `point0`, `end0` refer to it
     * @param b the second curve
     * @param tol the contact distance, a length in the curves' units (for example 1e-6 mm): the curves are in contact
     *   wherever they are within it. Every segment must be longer, and every radius and arc larger.
     * @returns one result per zone of contact (two for two ends more than tol apart), sorted by `u0` (an overlap by its start)
     * @throws CrossingError naming the reason: `bad-tolerance`, `not-finite`, `too-short`, `not-planar`, `bad-weight`,
     *   or `too-deep` when NURBS subdivision does not separate the curves
     */
    of( a : CrossingCurve, b : CrossingCurve, tol : number ) : Crossing[] {
        if (!(tol > 0) || !Number.isFinite( tol )) throw new CrossingError( "bad-tolerance", "Crossings: tol must be a positive finite length" );
        if (a.kind !== "nurbs" && b.kind !== "nurbs") {
            const A = primitive( a, tol ), B = primitive( b, tol );
            return classify( A, B, zonesFrom( A, B, tol, candidates( A, B, tol ) ), tol, primitiveHooks( A, B, tol ) );
        }
        // NURBS: a primitive goes in by its exact NURBS form, and its results come back in its own parameter
        const PA = a.kind === "nurbs" ? null : primitive( a, tol ), PB = b.kind === "nurbs" ? null : primitive( b, tol );
        const A = new NurbsTrack( a.kind === "nurbs" ? planarNurbs( a.curve ) : asNurbs( PA as Primitive ), tol, PA === null ? null : PA.closed );
        const B = new NurbsTrack( b.kind === "nurbs" ? planarNurbs( b.curve ) : asNurbs( PB as Primitive ), tol, PB === null ? null : PB.closed );
        const found = classify( A, B, nurbsZones( A, B, tol ), tol, {
            cross : z => [ newtonCrossing( A, B, z ), null ], touch : z => [ touchPoint( A, B, z ), null ],
            zonesOnB : () => nurbsZones( B, A, tol ) } );
        return found.map( c => back( c, A, B, PA, PB ) );
    },
};

/** A result on NURBS forms, with each primitive's parameters put back in the primitive's own terms. */
function back( c : Crossing, A : NurbsTrack, B : NurbsTrack, PA : Primitive | null, PB : Primitive | null ) : Crossing {
    const conv = ( P : Primitive | null, N : NurbsTrack, u : number, end : CurveEnd | null ) : number => {
        if (P === null) return u;
        if (end !== null) return end === "start" ? P.lo : P.hi;
        return P.closest( N.at( u ) ).u;
    };
    if (c.kind === "point") {
        return { ...c, u0 : conv( PA, A, c.u0, c.end0 ), u1 : conv( PB, B, c.u1, c.end1 ),
            point0 : PA !== null && c.end0 !== null ? PA.at( conv( PA, A, c.u0, c.end0 ) ) : c.point0,
            point1 : PB !== null && c.end1 !== null ? PB.at( conv( PB, B, c.u1, c.end1 ) ) : c.point1 };
    }
    const span = ( P : Primitive | null, N : NurbsTrack, u : [number, number] ) : [number, number] => {
        if (P === null) return u;
        const s = conv( P, N, u[0], null ), e = conv( P, N, u[1], null );
        if (!P.closed) return [ s, e ];
        // on a circle, the end goes as many whole turns on as the stretch did on the NURBS form (a whole turn, a little
        // less or a little more): the turn count nearest the stretch's fraction of the NURBS period
        const turns = (u[1] - u[0]) / (N.hi - N.lo), k = Math.round( (s + turns * 360 - e) / 360 );
        return [ s, e + 360 * k ];
    };
    return { ...c, u0 : span( PA, A, c.u0 ), u1 : span( PB, B, c.u1 ) };
}
