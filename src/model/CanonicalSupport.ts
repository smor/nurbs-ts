import { SUPPORT_SAMPLES, SUPPORT_T_TOL } from "../core/Constants.js";
import type { NurbsCurveData } from "../core/Data.js";
import { Eval } from "../eval/Eval.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Canonical, type Affine, type CanonicalShape, type Triple } from "./Canonical.js";

// The support function of each canonical shape (#650, slice 6): h( v ) = the largest v · p over the solid's points p, in
// the shape's own frame. A box's sides are its supports along the axes, so the exact box of a leaf placed by an affine
// map A + t is, on axis i, [ -h( -Aᵀ e_i ) + t_i, h( Aᵀ e_i ) + t_i ], never the box of its control points (the spike's,
// wider than the part where a curve's points stand off it). The support function: H. Minkowski, 1903; R. Schneider,
// "Convex Bodies: The Brunn-Minkowski Theory", Cambridge University Press, 1993, section 1.7. A solid's support is its
// convex hull's, so a non-convex solid's is read from the boundary curves that bound its hull. "Exact" here means a
// curve's maximum found to `SUPPORT_T_TOL` of its knot span's parameter (`curveMax`), not a box of control points.

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "CanonicalSupport: an index past the end of a list" );
    return x;
}
const at = <T,>( a : ArrayLike<T>, i : number ) : T => need( a[i] );
const dot = ( a : ArrayLike<number>, b : ArrayLike<number> ) : number => at( a, 0 ) * at( b, 0 ) + at( a, 1 ) * at( b, 1 ) + at( a, 2 ) * at( b, 2 );

// the golden ratio's conjugate, (sqrt 5 - 1) / 2: each step of the search keeps this share of the bracket
const GOLDEN = (Math.sqrt( 5 ) - 1) / 2;

/**
 * The largest value of f( u ) over a curve's parameter, f smooth on each knot span: each span read at `SUPPORT_SAMPLES`
 * points, then the bracket round each sample larger than its neighbours refined by golden-section search to
 * `SUPPORT_T_TOL` of the span (J. Kiefer, "Sequential minimax search for a maximum", Proceedings of the AMS 4(3), 1953).
 * A span's first or last sample larger than its one neighbour is refined in the bracket between them, so a maximum just
 * inside a span's end (between its last two samples) is found, and one at a joint or an end converges to it.
 *
 * With `hull`, a convex function that is at least f at every point of the curve (f itself when f is convex in the point),
 * a span is skipped when hull's largest value over its control points is no more than the best found so far: a span of
 * a NURBS curve with positive weights lies in the convex hull of its p + 1 control points (the strong convex hull
 * property: L. Piegl and W. Tiller, "The NURBS Book", 2nd ed., Springer, 1997, sections 2.2 and 4.2), where a convex
 * function is largest at a corner. The spans are taken in order of that bound, largest first, and the first that cannot
 * beat the best ends the search (branch and bound: A. H. Land and A. G. Doig, "An automatic method of solving discrete
 * programming problems", Econometrica 28(3), 1960). `floor` is a value already reached (another piece's).
 */
function curveMax( curve : NurbsCurveData, f : ( u : number ) => number, hull? : ( p : Triple ) => number, floor = -Infinity ) : number {
    const k = curve.knots, p = curve.degree;
    const a = at( k, p ), b = at( k, k.length - 1 - p );
    let best = floor;
    const spans : Array<{ s : number, bound : number }> = [];
    for (let s = p; s < k.length - 1 - p; s++) {
        const u0 = at( k, s ), u1 = at( k, s + 1 );
        if (!(u1 > u0) || u1 <= a || u0 >= b) continue;
        let bound = Infinity;
        if (hull != null) {
            bound = -Infinity;
            for (let i = s - p; i <= s; i++) bound = Math.max( bound, hull( controlPoint( curve, i ) ) );
        }
        spans.push( { s, bound } );
    }
    spans.sort( ( x, y ) => y.bound - x.bound );
    for (const { s, bound } of spans) {
        if (bound <= best) break;
        const u0 = at( k, s ), u1 = at( k, s + 1 );
        const us : Array<number> = [], fs : Array<number> = [];
        for (let i = 0; i <= SUPPORT_SAMPLES; i++) { const u = u0 + (u1 - u0) * i / SUPPORT_SAMPLES; us.push( u ); fs.push( f( u ) ); }
        for (let i = 0; i <= SUPPORT_SAMPLES; i++) {
            const fi = at( fs, i );
            if (fi > best) best = fi;
            // (a sample at the span's end has one neighbour: its bracket is the one between them, as the next span's
            // samples cannot bracket a maximum just inside this span; the pottery's necked jar's widest point lies there)
            const left = i == 0 || fi >= at( fs, i - 1 ), right = i == SUPPORT_SAMPLES || fi >= at( fs, i + 1 );
            if (!left || !right) continue;
            // golden-section search in the bracket round the sample
            let lo = at( us, Math.max( 0, i - 1 ) ), hi = at( us, Math.min( SUPPORT_SAMPLES, i + 1 ) );
            let x1 = hi - GOLDEN * (hi - lo), x2 = lo + GOLDEN * (hi - lo), f1 = f( x1 ), f2 = f( x2 );
            const stop = SUPPORT_T_TOL * (u1 - u0);
            while (hi - lo > stop) {
                if (f1 < f2) { lo = x1; x1 = x2; f1 = f2; x2 = lo + GOLDEN * (hi - lo); f2 = f( x2 ); }
                else { hi = x2; x2 = x1; f2 = f1; x1 = hi - GOLDEN * (hi - lo); f1 = f( x1 ); }
            }
            best = Math.max( best, f1, f2 );
        }
    }
    return best;
}

// a curve's control point, divided by its weight (z 0 for a plane curve)
const controlPoint = ( c : NurbsCurveData, i : number ) : Triple => {
    const hp = at( c.controlPoints, i ), w = at( hp, hp.length - 1 );
    return hp.length == 4 ? [at( hp, 0 ) / w, at( hp, 1 ) / w, at( hp, 2 ) / w] : [at( hp, 0 ) / w, at( hp, 1 ) / w, 0];
};
// a curve's point, divided by its weight
const pointOf = ( c : NurbsCurveData, u : number ) : Triple => {
    const q = Eval.rationalCurvePoint( c, u );
    return [at( q, 0 ), at( q, 1 ), q.length > 2 ? at( q, 2 ) : 0];
};

/**
 * The support of a shape along v (its own frame): the largest v · p over its solid.
 *
 * * box: each axis's end that v points to;
 * * cylinder: the farther end's centre along v, plus the radius times v's part square to the axis;
 * * cone (about z): the larger of its bottom's and its top's rims;
 * * prism: its outline's corners and arcs (an arc's farthest point when v points within it), and its height's; a corner's
 *   arc is taken to turn less than 180 degrees (the rounded corners of a convex or concave outline: the far point is
 *   tested on the chord's far side only);
 * * extrusion: its pieces' largest v_xy · c( t ), and the farther of z0 and z1;
 * * revolution: the largest |x( t )| |v_xy| + v_z y( t ) over its meridian (each point turns into a circle of radius |x|);
 * * tube: the largest v · c( t ) + r sqrt( |v|² - (v · T( t ))² ) over its rail (each disc square to the rail at c( t ));
 * * polyhedron: its corners'.
 *
 * @param s the shape
 * @param v the direction (any length: the support scales with it)
 */
function support( s : CanonicalShape, v : Triple ) : number {
    switch (s.kind) {
        case "box": return [0, 1, 2].reduce( ( h, i ) => h + Math.max( at( v, i ) * at( s.min, i ), at( v, i ) * at( s.max, i ) ), 0 );
        case "cylinder": {
            const ax : Triple = [s.to[0] - s.from[0], s.to[1] - s.from[1], s.to[2] - s.from[2]], l = Fdlibm.hypot( ax[0], ax[1], ax[2] );
            const along = dot( v, ax ) / l, across = Math.sqrt( Math.max( 0, dot( v, v ) - along * along ) );
            return Math.max( dot( v, s.from ), dot( v, s.to ) ) + s.radius * across;
        }
        case "cone": {
            const rho = Fdlibm.hypot( v[0], v[1] );
            return Math.max( s.radius * rho, v[2] * s.height + s.top * rho );
        }
        case "prism": {
            const k = Canonical.pack( s ).values, n = at( k, 1 );
            let h = -Infinity;
            for (let i = 0; i < n; i++) {
                const o = 4 + 12 * i;
                // the side's two ends, the corner's chord's two ends
                for (const j of [o, o + 2, o + 4, o + 6]) h = Math.max( h, v[0] * at( k, j ) + v[1] * at( k, j + 1 ) );
                const cx = at( k, o + 8 ), cy = at( k, o + 9 ), r = at( k, o + 10 ), rho = Fdlibm.hypot( v[0], v[1] );
                if (!(r > 0) || !(rho > 0)) continue;
                // the arc's farthest point along v, when it lies on the arc: on the far side of the chord from the centre
                const px = cx + r * v[0] / rho, py = cy + r * v[1] / rho, ax = at( k, o + 4 ), ay = at( k, o + 5 ), bx = at( k, o + 6 ), by = at( k, o + 7 );
                const side = ( x : number, y : number ) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
                if (side( px, py ) * side( cx, cy ) < 0) h = Math.max( h, v[0] * px + v[1] * py );
            }
            return h + Math.max( 0, v[2] * s.height );
        }
        case "extrusion": {
            // (linear in the point: its own hull bound)
            let xy = -Infinity;
            for (const q of s.pieces) xy = curveMax( q.curve, u => { const p = pointOf( q.curve, u ); return v[0] * p[0] + v[1] * p[1]; }, p => v[0] * p[0] + v[1] * p[1], xy );
            return xy + Math.max( v[2] * s.z0, v[2] * s.z1 );
        }
        case "revolution": {
            const rho = Fdlibm.hypot( v[0], v[1] );
            // (|x| rho + v_z y is convex in the point: its own hull bound)
            const g = ( p : Triple ) : number => Math.abs( p[0] ) * rho + v[2] * p[1];
            let h = -Infinity;
            for (const q of s.pieces) h = curveMax( q.curve, u => g( pointOf( q.curve, u ) ), g, h );
            return h;
        }
        case "tube": {
            const vv = dot( v, v );
            return curveMax( s.rail, u => {
                const d = Eval.rationalCurveDerivatives( s.rail, u, 1 ), c = at( d, 0 ), t = at( d, 1 ), tl = Fdlibm.hypot( at( t, 0 ), at( t, 1 ), at( t, 2 ) );
                const along = tl > 0 ? dot( v, t ) / tl : 0;
                return dot( v, c ) + s.radius * Math.sqrt( Math.max( 0, vv - along * along ) );
            }, c => dot( v, c ) + s.radius * Math.sqrt( vv ) );
        }
        case "polyhedron": return Math.max( ...s.faces.flatMap( f => f.points.map( p => dot( v, p ) ) ) );
    }
}

/** An axis-aligned box of the model's frame. */
export interface SupportBox { min : Triple, max : Triple }

/**
 * A shape's exact box once placed by an affine map (rows [a b c t]): on each axis, the support along the map's row taken
 * back to the shape's frame (the transpose's column), plus the row's translation.
 *
 * @param s the shape, in its own frame
 * @param m the map from its frame to the model's
 */
function placedBox( s : CanonicalShape, m : Affine ) : SupportBox {
    const min : Triple = [0, 0, 0], max : Triple = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
        const row = at( m, i ), v : Triple = [row[0], row[1], row[2]];
        max[i] = support( s, v ) + row[3];
        min[i] = -support( s, [-v[0], -v[1], -v[2]] ) + row[3];
    }
    return { min, max };
}

/** The support functions of the canonical shapes, and the exact box of a placed shape (#650, slice 6). */
export const CanonicalSupport = Object.freeze( { support, placedBox, curveMax } );
