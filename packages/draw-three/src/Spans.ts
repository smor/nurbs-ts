// Exact curves on the screen (#255): a NURBS curve cut into its rational Bézier spans, and, for one view, the pieces of
// those spans and the number of straight segments each needs so that no chord sags more than a quarter of a pixel from
// the curve. The GPU evaluates every segment's two ends on the exact span (Curves.ts); this file only plans, with no
// three.js, so a Node test can check the plan against the curve.
//
// References: L. Piegl and W. Tiller, "The NURBS Book", Springer, 1997, algorithm A5.1 (knot insertion, applied once
// per knot until every inner knot has multiplicity p, which is A5.6's decomposition into Bézier segments) and
// section 1.4 (de Casteljau); J. Zheng and T. W. Sederberg, "Estimating tessellation parameter intervals for rational
// curves and surfaces", ACM Transactions on Graphics 19(1), 2000, the bound on a rational curve's chord (as
// src/eval/GridDensity.ts uses it for patches, #251).
import { SPAN_HARD_CAP, SPAN_MAX_DEGREE, SPAN_MAX_DEPTH, SPAN_PIECE_CAP } from "./Tolerances.js";

/** A curve as the editor's values give it (`WireNurbs`): degree, every knot, control points x, y, z, and a weight each. */
export interface SpanCurve { degree : number; knots : ArrayLike<number>; points : ArrayLike<ArrayLike<number>>; weights : ArrayLike<number> }

/**
 * A curve's rational Bézier spans: `count` spans of one `degree`, each `degree + 1` homogeneous control points
 * (x w, y w, z w, w) taken about `origin` (`h`, in double precision, for the plan; `texels`, the same in single
 * precision, for the GPU), and the curve's two ends and end tangents in the model's frame.
 */
export interface SpanSet {
    degree : number;
    count : number;
    origin : [number, number, number];
    h : Float64Array;
    texels : Float32Array;
    /** The box of the control points about `origin`: the curve lies inside it (positive weights, convex hull). */
    min : [number, number, number];
    max : [number, number, number];
    /** The curve's first and last points (model frame), and the direction it leaves its last point along. */
    first : [number, number, number];
    last : [number, number, number];
    endTangent : [number, number, number];
}

// (square roots only: they are correctly rounded everywhere, where Math.hypot is not the same bits on every engine, #270)
const num = ( a : ArrayLike<number>, i : number ) : number => a[i] ?? NaN;

/**
 * The spans of a NURBS curve, or null when the curve cannot be drawn exactly: a degree outside 1 to `SPAN_MAX_DEGREE`,
 * counts that do not agree, a weight that is not positive, a number that is not finite, knots that decrease or ends that
 * are not clamped (an end knot repeated degree + 1 times, as the kernel's curves are). The caller then draws the
 * curve's polyline, as before.
 *
 * Each inner knot is inserted until its multiplicity is the degree (Piegl and Tiller A5.1, one insertion at a time, in
 * homogeneous coordinates, which keeps the curve exactly); the spans are then the runs of degree + 1 control points
 * between the distinct knots.
 *
 * @param c the curve
 */
export function spansOf( c : SpanCurve ) : SpanSet | null {
    const p = c.degree, n = c.points.length;
    if (!Number.isInteger( p ) || p < 1 || p > SPAN_MAX_DEGREE || n < p + 1 || c.weights.length != n || c.knots.length != n + p + 1) return null;
    const knots : Array<number> = Array.from( c.knots );
    for (let i = 0; i < knots.length; i++) if (!Number.isFinite( num( knots, i ) ) || (i > 0 && num( knots, i ) < num( knots, i - 1 ))) return null;
    const lo = num( knots, 0 ), hi = num( knots, knots.length - 1 );
    if (!(hi > lo)) return null;
    for (let i = 0; i <= p; i++) if (num( knots, i ) != lo || num( knots, knots.length - 1 - i ) != hi) return null;
    // the homogeneous control points, 4 numbers each
    let h : Array<number> = [];
    for (let i = 0; i < n; i++) {
        const q = c.points[i], w = num( c.weights, i );
        if (q == null || q.length != 3 || !(w > 0) || !Number.isFinite( w )) return null;
        const x = num( q, 0 ), y = num( q, 1 ), z = num( q, 2 );
        if (!Number.isFinite( x ) || !Number.isFinite( y ) || !Number.isFinite( z )) return null;
        h.push( x * w, y * w, z * w, w );
    }
    // insert each inner knot until its multiplicity is p
    const distinct = knots.filter( ( u, i ) => i == 0 || u != num( knots, i - 1 ) );
    for (const u of distinct.slice( 1, -1 )) {
        let s = knots.filter( v => v == u ).length;
        while (s < p) {
            // the span k: knots[k] <= u < knots[k + 1]
            let k = p;
            while (num( knots, k + 1 ) <= u) k++;
            const next : Array<number> = h.slice( 0, 4 * (k - p + 1) );
            for (let i = k - p + 1; i <= k - s; i++) {
                const a = (u - num( knots, i )) / (num( knots, i + p ) - num( knots, i ));
                for (let j = 0; j < 4; j++) next.push( a * num( h, 4 * i + j ) + (1 - a) * num( h, 4 * (i - 1) + j ) );
            }
            for (let i = k - s; i < h.length / 4; i++) for (let j = 0; j < 4; j++) next.push( num( h, 4 * i + j ) );
            h = next;
            knots.splice( k + 1, 0, u );
            s++;
        }
    }
    const count = distinct.length - 1;
    if (h.length != 4 * (count * p + 1)) return null;
    // the origin: the centre of the control points' box, so the GPU's single precision works on small numbers
    const bmin = [Infinity, Infinity, Infinity], bmax = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < h.length; i += 4) for (let j = 0; j < 3; j++) {
        const x = num( h, i + j ) / num( h, i + 3 );
        bmin[j] = Math.min( num( bmin, j ), x ); bmax[j] = Math.max( num( bmax, j ), x );
    }
    const origin : [number, number, number] = [0, 1, 2].map( j => (num( bmin, j ) + num( bmax, j )) / 2 ) as [number, number, number];
    const out = new Float64Array( count * (p + 1) * 4 );
    for (let s = 0; s < count; s++) for (let i = 0; i <= p; i++) {
        const from = 4 * (s * p + i), to = 4 * (s * (p + 1) + i), w = num( h, from + 3 );
        for (let j = 0; j < 3; j++) out[to + j] = num( h, from + j ) - w * num( origin, j );
        out[to + 3] = w;
    }
    const point = ( i : number ) : [number, number, number] => [0, 1, 2].map( j => num( h, 4 * i + j ) / num( h, 4 * i + 3 ) ) as [number, number, number];
    const last = point( count * p ), before = point( count * p - 1 );
    return {
        degree : p, count, origin, h : out, texels : Float32Array.from( out ),
        min : [0, 1, 2].map( j => num( bmin, j ) - num( origin, j ) ) as [number, number, number],
        max : [0, 1, 2].map( j => num( bmax, j ) - num( origin, j ) ) as [number, number, number],
        first : point( 0 ), last, endTangent : [0, 1, 2].map( j => num( last, j ) - num( before, j ) ) as [number, number, number],
    };
}

/** What a plan fills: per segment, 4 numbers (the span's first texel, its degree, t at the segment's start and at its end). */
export interface SpanPlan { segments : Float32Array; count : number }

/**
 * The view a plan is made for: the matrix from the spans' frame (about `origin`) to clip space (column-major, as
 * three.js's `Matrix4.elements`), the viewport in device pixels, the largest sag allowed in pixels, and the margin, in
 * pixels, round the viewport inside which a piece still counts as seen (the line's half width and more).
 */
export interface SpanView { clip : ArrayLike<number>; width : number; height : number; sag : number; margin : number }

/**
 * Plans the segments of a curve's spans for one view, into `plan` (grown when it is too small). A span is drawn as
 * pieces of its parameter range: a piece wholly off the screen, or wholly behind the eye, is left out; a piece that
 * needs more than `SPAN_PIECE_CAP` segments, or that crosses the eye's plane, is cut in two (de Casteljau at its
 * middle) until it fits or `SPAN_MAX_DEPTH` cuts were made. Each piece takes the number of equal parameter steps that
 * Zheng and Sederberg's bound proves within `view.sag` pixels of the projected curve; a piece still too big at the
 * deepest cut takes `SPAN_HARD_CAP` steps.
 *
 * The bound (Zheng and Sederberg 2000, for a rational curve of degree d with weights w_i and points P_i): with c any
 * point, r = max |P_i - c| and eps the sag, every chord over a parameter step h stays within eps of the curve when
 * h^2 d (d - 1) max_i ( |D2 (w_i (P_i - c))| + max(r - eps, 0) |D2 w_i| ) <= 8 eps min_i w_i, D2 the second
 * difference. It is applied to the piece projected to the screen: perspective keeps a rational Bézier rational, with
 * the clip space's w times the weights as its weights (all positive in front of the eye), so the bound is in pixels.
 *
 * @param set the spans
 * @param view the view
 * @param plan the plan to fill; its `count` is set
 */
export function planSpans( set : SpanSet, view : SpanView, plan : SpanPlan ) : void {
    const d = set.degree, n = d + 1, m = view.clip;
    plan.count = 0;
    const push = ( first : number, t0 : number, t1 : number, k : number ) => {
        if (4 * (plan.count + k) > plan.segments.length) {
            const grown = new Float32Array( Math.max( 4 * (plan.count + k), 2 * plan.segments.length ) );
            grown.set( plan.segments );
            plan.segments = grown;
        }
        for (let i = 0; i < k; i++) {
            const o = 4 * plan.count++;
            plan.segments[o] = first; plan.segments[o + 1] = d;
            plan.segments[o + 2] = t0 + (t1 - t0) * i / k; plan.segments[o + 3] = i + 1 == k ? t1 : t0 + (t1 - t0) * (i + 1) / k;
        }
    };
    // a piece in screen space: per control point (X, Y, W), the pixel times W and W
    const screen = new Float64Array( 3 * n );
    const stack : Array<{ q : Float64Array, t0 : number, t1 : number, depth : number }> = [];
    for (let s = 0; s < set.count; s++) {
        const q = new Float64Array( 3 * n );
        for (let i = 0; i < n; i++) {
            const o = 4 * (s * n + i), x = num( set.h, o ), y = num( set.h, o + 1 ), z = num( set.h, o + 2 ), w = num( set.h, o + 3 );
            const cx = num( m, 0 ) * x + num( m, 4 ) * y + num( m, 8 ) * z + num( m, 12 ) * w;
            const cy = num( m, 1 ) * x + num( m, 5 ) * y + num( m, 9 ) * z + num( m, 13 ) * w;
            const cw = num( m, 3 ) * x + num( m, 7 ) * y + num( m, 11 ) * z + num( m, 15 ) * w;
            q[3 * i] = (cx + cw) / 2 * view.width; q[3 * i + 1] = (cy + cw) / 2 * view.height; q[3 * i + 2] = cw;
        }
        stack.push( { q, t0 : 0, t1 : 1, depth : 0 } );
        while (stack.length > 0) {
            const piece = stack.pop();
            if (piece == null) break;
            const steps = stepsOf( piece.q, d, view, screen );
            if (steps == 0) continue;
            if ((steps < 0 || steps > SPAN_PIECE_CAP) && piece.depth < SPAN_MAX_DEPTH) {
                const [a, b] = halves( piece.q, d ), mid = (piece.t0 + piece.t1) / 2;
                stack.push( { q : b, t0 : mid, t1 : piece.t1, depth : piece.depth + 1 }, { q : a, t0 : piece.t0, t1 : mid, depth : piece.depth + 1 } );
                continue;
            }
            push( s * n, piece.t0, piece.t1, steps < 0 ? SPAN_HARD_CAP : Math.min( steps, SPAN_HARD_CAP ) );
        }
    }
}

// The parameter steps a piece needs (screen-space homogeneous points q, 3 per control point): 0 when it is off the screen
// or behind the eye, -1 when it crosses the eye's plane (it must be cut), else the bound's count, at least 1.
function stepsOf( q : Float64Array, d : number, view : SpanView, p : Float64Array ) : number {
    const n = d + 1;
    let front = 0;
    for (let i = 0; i < n; i++) if (num( q, 3 * i + 2 ) > 0) front++;
    if (front == 0) return 0;
    if (front < n) return -1;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, minW = Infinity;
    for (let i = 0; i < n; i++) {
        const w = num( q, 3 * i + 2 ), x = num( q, 3 * i ) / w, y = num( q, 3 * i + 1 ) / w;
        p[3 * i] = x; p[3 * i + 1] = y; p[3 * i + 2] = w;
        x0 = Math.min( x0, x ); x1 = Math.max( x1, x ); y0 = Math.min( y0, y ); y1 = Math.max( y1, y );
        minW = Math.min( minW, w );
    }
    const g = view.margin;
    if (x1 < -g || y1 < -g || x0 > view.width + g || y0 > view.height + g) return 0;
    if (d == 1) return 1;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, eps = view.sag;
    let r = 0;
    for (let i = 0; i < n; i++) { const dx = num( p, 3 * i ) - cx, dy = num( p, 3 * i + 1 ) - cy; r = Math.max( r, Math.sqrt( dx * dx + dy * dy ) ); }
    if (eps >= 2 * r) return 1;
    const k0 = Math.max( r - eps, 0 );
    let D = 0;
    for (let i = 0; i + 2 < n; i++) {
        // the second difference of w (P - c) and of w, over control points i, i + 1, i + 2
        let ax = 0, ay = 0, aw = 0;
        for (const [j, f] of [[i, 1], [i + 1, -2], [i + 2, 1]] as const) {
            const w = num( p, 3 * j + 2 );
            ax += f * w * (num( p, 3 * j ) - cx); ay += f * w * (num( p, 3 * j + 1 ) - cy); aw += f * w;
        }
        D = Math.max( D, Math.sqrt( ax * ax + ay * ay ) + k0 * Math.abs( aw ) );
    }
    D *= d * (d - 1);
    if (!(D > 0)) return 1;
    const steps = Math.ceil( Math.sqrt( D / (8 * eps * minW) ) );
    return Number.isFinite( steps ) ? Math.max( 1, steps ) : -1;
}

// A piece cut at its middle (de Casteljau at t = 1/2, Piegl and Tiller section 1.4): the two halves' control points.
function halves( q : Float64Array, d : number ) : [Float64Array, Float64Array] {
    const n = d + 1, work = Float64Array.from( q ), a = new Float64Array( 3 * n ), b = new Float64Array( 3 * n );
    for (let r = 0; r <= d; r++) {
        for (let j = 0; j < 3; j++) { a[3 * r + j] = num( work, j ); b[3 * (d - r) + j] = num( work, 3 * (d - r) + j ); }
        for (let i = 0; i < d - r; i++) for (let j = 0; j < 3; j++) work[3 * i + j] = (num( work, 3 * i + j ) + num( work, 3 * (i + 1) + j )) / 2;
    }
    return [a, b];
}

/**
 * The point of span `s` at parameter t in [0, 1], in the spans' frame (about `origin`), by de Casteljau in double
 * precision: what the GPU computes in single precision. The pick and the tests read it.
 *
 * @param set the spans
 * @param s the span
 * @param t the parameter
 */
export function spanPoint( set : SpanSet, s : number, t : number ) : [number, number, number] {
    const n = set.degree + 1, q = set.h.slice( 4 * s * n, 4 * (s + 1) * n );
    for (let r = 1; r < n; r++) for (let i = 0; i < n - r; i++) for (let j = 0; j < 4; j++) q[4 * i + j] = (1 - t) * num( q, 4 * i + j ) + t * num( q, 4 * (i + 1) + j );
    return [num( q, 0 ) / num( q, 3 ), num( q, 1 ) / num( q, 3 ), num( q, 2 ) / num( q, 3 )];
}
