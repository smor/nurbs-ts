import { RAY_PARALLEL, RAY_RIM, RAY_UNBOUNDED, TUBE_FLOOR, TUBE_ILLINOIS, TUBE_LIST, TUBE_NEWTON, TUBE_WARM, TUBE_SEEDS, TUBE_STEPS, TUBE_TURN } from "../core/Constants.js";
import type { NurbsCurveData } from "../core/Data.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Modify } from "../eval/Modify.js";

/** A crossing of a ray with a tube: its t, its face (0 the wall, 1 the start cap, 2 the end cap), its normal (formula frame, of either side). */
export interface TubeHit { t : number, face : number, normal : [number, number, number] }

type Triple = [number, number, number];

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "CanonicalTube: an index past the end of a list" );
    return x;
}
function at<T>( a : ArrayLike<T>, i : number ) : T { return need( a[i] ); }

/** How many numbers a segment takes: its sphere (centre, radius), then its four homogeneous control points. */
const SEGMENT = 20;

/**
 * A tube's numbers: [n, radius, rational, 0] (rational 1 when a weight of the rail is not 1, else 0), then for each of the rail's n cubic Bezier segments 20 numbers: a sphere that
 * holds the segment (the centre of its control points and the farthest of them: positive weights keep the segment in
 * their hull), then its four control points, homogeneous [w x, w y, w z, w] (w = 1 for a polynomial rail).
 */
function pack( rail : NurbsCurveData, radius : number ) : Array<number> {
    if (rail.degree > 3) throw new Error( `CanonicalTube: a rail of degree ${String( rail.degree )} has no formula (3 at most)` );
    if (rail.controlPoints.some( hp => !(at( hp, 3 ) > 0) )) throw new Error( "CanonicalTube: a rail's weights must be positive" );
    if (!(radius > 0)) throw new Error( "CanonicalTube: a tube's radius must be positive" );
    const out : Array<number> = [];
    let n = 0;
    const put = ( cps : Array<Array<number>>, depth : number ) : void => {
        const pts = cps.map( hp => [at( hp, 0 ) / at( hp, 3 ), at( hp, 1 ) / at( hp, 3 ), at( hp, 2 ) / at( hp, 3 )] as Triple );
        if (depth < TUBE_SPLITS && turn( pts ) > TUBE_TURN) {
            const [a, b] = halves( cps );
            put( a, depth + 1 ); put( b, depth + 1 );
            return;
        }
        const m = [0, 1, 2].map( k => pts.reduce( (s, q) => s + at( q, k ), 0 ) / pts.length ) as Triple;
        const R = Math.max( ...pts.map( q => Fdlibm.hypot( q[0] - m[0], q[1] - m[1], q[2] - m[2] ) ) );
        out.push( m[0], m[1], m[2], R );
        for (const hp of cps) out.push( at( hp, 0 ), at( hp, 1 ), at( hp, 2 ), at( hp, 3 ) );
        n++;
    };
    for (const b of Modify.decomposeCurveIntoBeziers( rail )) put( (b.degree < 3 ? Modify.curveElevateDegree( b, 3 ) : b).controlPoints, 0 );
    return [n, radius, rail.controlPoints.some( hp => at( hp, 3 ) != 1 ) ? 1 : 0, 0, ...out];
}

// The most halvings of one of the rail's segments (TUBE_TURN): 2^6 pieces, an eighth of a turn each, hold 8 full turns.
const TUBE_SPLITS = 6;

// the turn of a control polygon: the sum of the angles between its legs (legs of no length are skipped)
function turn( pts : Array<Triple> ) : number {
    const legs : Array<Triple> = [];
    for (let i = 1; i < pts.length; i++) {
        const a = at( pts, i - 1 ), b = at( pts, i ), l : Triple = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        if (Fdlibm.hypot( l[0], l[1], l[2] ) > 0) legs.push( l );
    }
    let sum = 0;
    for (let i = 1; i < legs.length; i++) {
        const a = at( legs, i - 1 ), b = at( legs, i ), c : Triple = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        sum += Fdlibm.atan2( Fdlibm.hypot( c[0], c[1], c[2] ), a[0] * b[0] + a[1] * b[1] + a[2] * b[2] );
    }
    return sum;
}

// a cubic Bezier's two halves at s = 1/2 (de Casteljau, on the homogeneous points: exact for a rational segment)
function halves( cps : Array<Array<number>> ) : [Array<Array<number>>, Array<Array<number>>] {
    const mid = ( a : Array<number>, b : Array<number> ) : Array<number> => a.map( (x, k) => 0.5 * (x + at( b, k )) );
    const [p0, p1, p2, p3] = [at( cps, 0 ), at( cps, 1 ), at( cps, 2 ), at( cps, 3 )];
    const a = mid( p0, p1 ), b = mid( p1, p2 ), c = mid( p2, p3 ), d = mid( a, b ), e = mid( b, c ), f = mid( d, e );
    return [[p0, a, d, f], [f, e, c, p3]];
}

// a segment's point, first and second derivatives at s (its control points from index b of v, homogeneous): the
// numerator A and the weight w and their derivatives, then c = A / w, c' = (A' - c w') / w, c'' = (A'' - 2 c' w' - c w'') / w
function segment( v : ArrayLike<number>, b : number, s : number ) : [Triple, Triple, Triple] {
    const u = 1 - s, A = [0, 0, 0, 0], D = [0, 0, 0, 0], E = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
        const q0 = at( v, b + k ), q1 = at( v, b + 4 + k ), q2 = at( v, b + 8 + k ), q3 = at( v, b + 12 + k );
        A[k] = u * u * u * q0 + 3 * s * u * u * q1 + 3 * s * s * u * q2 + s * s * s * q3;
        D[k] = 3 * (u * u * (q1 - q0) + 2 * s * u * (q2 - q1) + s * s * (q3 - q2));
        E[k] = 6 * (u * (q2 - 2 * q1 + q0) + s * (q3 - 2 * q2 + q1));
    }
    const w = at( A, 3 ), w1 = at( D, 3 ), w2 = at( E, 3 ), c : Triple = [0, 0, 0], d : Triple = [0, 0, 0], e : Triple = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
        const ck = at( A, k ) / w, dk = (at( D, k ) - ck * w1) / w;
        c[k] = ck;
        d[k] = dk;
        e[k] = (at( E, k ) - 2 * dk * w1 - ck * w2) / w;
    }
    return [c, d, e];
}

/** The rail's point nearest q: its squared distance, the point, and whether it is the rail's start (0), end (1) or neither (-1). */
interface Foot { d2 : number, c : Triple, end : number }

/**
 * A segment a ray's march lists (`TUBE_LIST`): its index, the ray's range of t in its sphere grown by the radius, and the
 * segment's parameter at the foot last found on it along the ray (-1 before any).
 */
interface Listed { i : number, ta : number, tb : number, s : number }

// The rail's point nearest q: each segment whose sphere could hold a nearer point than the best so far, from the best of
// `TUBE_SEEDS` points along it, then `TUBE_NEWTON` Newton's steps on (C(s) - q) . C'(s) = 0 kept in [0, 1]. The nearest
// point of a segment is found from a seed within a fraction of it, which holds where the rail turns less than about a
// quarter turn a segment.
// Limit: this is a local search. Near a bend, (C(s) - q) . C'(s) = 0 can have two roots on one segment, and Newton's steps
// from the best of the five seeds can end on the farther one: the foot is then too far, g too large, and a march step can
// pass the wall. `pack` holds this off by halving each segment until its control polygon turns at most `TUBE_TURN` (an
// eighth of a turn), where the seeds are close enough to fall on the right root on every pipe the tests read (a cubic
// through four points that turned half a turn missed 0.65 % of the volume before the halving); it is not a proof for
// every rail. The exact way is the foot's polynomial solved with all its roots (degree 5 in s on a cubic).
// On a ray's march (`list`, at the ray's t), only the listed segments whose grown sphere holds the point are searched: a
// point outside a segment's sphere grown by the radius is farther than the radius from that segment, so the segment can
// neither hold the point nor be the foot of a point within the radius. On a polynomial rail the foot last found on a
// segment along the ray starts its Newton's steps (`TUBE_WARM` of them, no seeds): the ray moves little from one point
// to the next. Not on a rational rail, whose speed along s is uneven: from a foot far behind, the steps could settle on a
// point that is not the nearest, which reads too long a distance (the spike's bent pipe lost 15 % of its volume so).
function foot( v : ArrayLike<number>, start : number, q : Triple, list : ReadonlyArray<Listed> | null = null, t = 0 ) : Foot {
    const n = at( v, start ), count = list == null ? n : list.length;
    let best = Infinity, bc : Triple = [0, 0, 0], end = -1;
    for (let m = 0; m < count; m++) {
        const l = list == null ? null : at( list, m ), i = l == null ? m : l.i;
        if (l != null && (t < l.ta || t > l.tb)) continue;
        const o = start + 4 + SEGMENT * i;
        const lb = Fdlibm.hypot( q[0] - at( v, o ), q[1] - at( v, o + 1 ), q[2] - at( v, o + 2 ) ) - at( v, o + 3 );
        if (lb > 0 && lb * lb > best) continue;
        let s = 0, d2 = Infinity;
        const warm = l != null && l.s >= 0 && at( v, start + 2 ) == 0;
        if (warm) s = l.s;
        else for (let k = 0; k < TUBE_SEEDS; k++) {
            const sk = k / (TUBE_SEEDS - 1), c = segment( v, o + 4, sk )[0];
            const e = (c[0] - q[0]) * (c[0] - q[0]) + (c[1] - q[1]) * (c[1] - q[1]) + (c[2] - q[2]) * (c[2] - q[2]);
            if (e < d2) { d2 = e; s = sk; }
        }
        for (let k = 0; k < (warm ? TUBE_WARM : TUBE_NEWTON); k++) {
            const [c, d, e] = segment( v, o + 4, s ), w : Triple = [c[0] - q[0], c[1] - q[1], c[2] - q[2]];
            const g = w[0] * d[0] + w[1] * d[1] + w[2] * d[2], h = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] + w[0] * e[0] + w[1] * e[1] + w[2] * e[2];
            if (h > 0) s = Math.min( 1, Math.max( 0, s - g / h ) );
        }
        const c = segment( v, o + 4, s )[0];
        d2 = (c[0] - q[0]) * (c[0] - q[0]) + (c[1] - q[1]) * (c[1] - q[1]) + (c[2] - q[2]) * (c[2] - q[2]);
        if (l != null) l.s = s;
        if (d2 < best) { best = d2; bc = c; end = i == 0 && s == 0 ? 0 : i == n - 1 && s == 1 ? 1 : -1; }
    }
    return { d2 : best, c : bc, end };
}

// the rail's end k (0 its start, 1 its end): the point and the unit tangent pointing out of the tube
function cap( v : ArrayLike<number>, start : number, k : number ) : [Triple, Triple] {
    const n = at( v, start ), o = start + 4 + SEGMENT * (k == 0 ? 0 : n - 1) + 4;
    const [c, d] = segment( v, o, k ), l = Fdlibm.hypot( d[0], d[1], d[2] ), s = k == 0 ? -1 : 1;
    return [c, [s * d[0] / l, s * d[1] / l, s * d[2] / l]];
}

/**
 * Whether q is in the tube: within its radius of the rail, unless the rail's nearest point is an end and q is past that
 * end's plane (then it is beyond the flat cap). A rail that comes within its radius of itself is not handled (its tube
 * crosses itself, which the built pipe does not allow either).
 */
function inside( v : ArrayLike<number>, start : number, q : Triple ) : boolean {
    const r = at( v, start + 1 ), f = foot( v, start, q );
    if (!(f.d2 <= r * r)) return false;
    if (f.end < 0) return true;
    const [p, t] = cap( v, start, f.end );
    return (q[0] - p[0]) * t[0] + (q[1] - p[1]) * t[1] + (q[2] - p[2]) * t[2] <= 0;
}

/** The most crossings a ray may have with a tube: its two caps, and four with each segment's wall. */
function maxHits( v : ArrayLike<number>, start : number ) : number {
    return 2 + 4 * at( v, start );
}

/**
 * Every crossing of the ray o + t d (formula frame) with a tube.
 *
 * The caps: each end's plane, kept within the radius of the end (`RAY_RIM` of it more, so a ray through the rim between
 * the cap and the wall misses neither).
 *
 * The wall is a canal surface, the points at the radius from the rail, whose crossing with a ray has no polynomial of
 * a degree a shader solves (a cubic rail makes the foot's equation of degree 5 in s, inside a square root). Its
 * crossings are found by marching the signed distance g(t) = |q - foot(q)| - r instead: the distance from a point to
 * the union of the balls along the rail, which is 1-Lipschitz along the ray, so a step of |g| (the ray's own length, d
 * not of unit length) never passes the wall (J. C. Hart, "Sphere tracing: a geometric method for the antialiased ray
 * tracing of implicit surfaces", The Visual Computer 12(10), 1996). Each step is at least `TUBE_FLOOR` of the radius, so
 * two crossings closer than that (a ray grazing the wall) can be passed together, which changes nothing: the part's
 * membership is read between crossings. The floor grows to the range over `TUBE_STEPS` where that is longer, so the march
 * always reaches the range's end (a ray that runs along the wall, inside or out, steps by the floor all the way: the
 * fern's frond rises along its first 38 mm, and 2,048 steps of 0.018 mm stopped short of its far side). A change of
 * sign is closed in by `TUBE_ILLINOIS` steps of false position (Illinois). A change of sign whose foot is an end lies on
 * that end's ball, not on the wall, and is left out: the cap stands there. The march runs from where the ray enters the
 * spheres round the segments (grown by the radius) to where it leaves the last, at most `TUBE_STEPS` steps. The segments
 * whose grown sphere the ray meets are listed with their range of t (at most `TUBE_LIST`; a ray that meets more searches
 * every segment): at each point only those whose range holds it are searched, and a step outside the tube goes at most to
 * where the ray enters the next listed sphere (`ahead`), since no wall of a segment lies outside its grown sphere and a
 * ray that has left a sphere does not meet it again. Where no listed sphere holds the point, the step goes there at once.
 * The shader's `rayHitTube` is this, line for line.
 *
 * Limit: g is only as good as the foot, a local search from `TUBE_SEEDS` seeds a segment. Near a bend it can land on the
 * wrong local minimum of the distance to the rail, overestimating g, and a step of that length can pass a thin part of
 * the wall. Segments are halved until each turns at most `TUBE_TURN`, which holds this off on every pipe tested (the
 * Samples menu's five and a pipe bent through four points), not for every rail.
 */
function hits( v : ArrayLike<number>, start : number, o : Triple, d : Triple, out : Array<TubeHit> ) : void {
    const n = at( v, start ), r = at( v, start + 1 ), L = Fdlibm.hypot( d[0], d[1], d[2] );
    for (let k = 0; k < 2; k++) {
        const [p, t] = cap( v, start, k ), den = d[0] * t[0] + d[1] * t[1] + d[2] * t[2];
        if (Math.abs( den ) < RAY_PARALLEL * L) continue;
        const tc = ((p[0] - o[0]) * t[0] + (p[1] - o[1]) * t[1] + (p[2] - o[2]) * t[2]) / den;
        const x = o[0] + tc * d[0] - p[0], y = o[1] + tc * d[1] - p[1], z = o[2] + tc * d[2] - p[2];
        if (x * x + y * y + z * z <= r * r * (1 + RAY_RIM) * (1 + RAY_RIM)) out.push( { t : tc, face : 1 + k, normal : t } );
    }
    // the range of t within the grown spheres, and the segments met, each with its own range
    let ta = Infinity, tb = -Infinity;
    const A = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], met : Array<Listed> = [];
    for (let i = 0; i < n; i++) {
        const s = start + 4 + SEGMENT * i, w : Triple = [o[0] - at( v, s ), o[1] - at( v, s + 1 ), o[2] - at( v, s + 2 )];
        const B = w[0] * d[0] + w[1] * d[1] + w[2] * d[2], R = at( v, s + 3 ) + r, disc = B * B - A * (w[0] * w[0] + w[1] * w[1] + w[2] * w[2] - R * R);
        if (disc < 0) continue;
        const sq = Math.sqrt( disc ), a = (-B - sq) / A, b = (-B + sq) / A;
        ta = Math.min( ta, a ); tb = Math.max( tb, b );
        met.push( { i, ta : a, tb : b, s : -1 } );
    }
    if (!(ta <= tb)) return;
    const list = met.length <= TUBE_LIST ? met : null;
    // the signed distance at t, or on a listed march a step that passes no wall: up to the next listed sphere where none
    // holds the point (outside), the distance capped there where it is outside
    const g = ( t : number ) : Foot & { g : number, q : Triple } => {
        const q : Triple = [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]];
        let ahead = RAY_UNBOUNDED, any = list == null;
        if (list != null) for (const l of list) { if (t < l.ta) ahead = Math.min( ahead, l.ta - t ); else if (t <= l.tb) any = true; }
        if (!any) return { d2 : Infinity, c : q, end : -1, g : ahead * L, q };
        const f = foot( v, start, q, list, t ), x = Math.sqrt( f.d2 ) - r;
        return { ...f, g : list != null && x > 0 ? Math.min( x, ahead * L ) : x, q };
    };
    const floor = Math.max( TUBE_FLOOR * r / L, (tb - ta) / TUBE_STEPS );
    let t = ta, f = g( t );
    for (let step = 0; step < TUBE_STEPS && t < tb; step++) {
        const tn = t + Math.max( Math.abs( f.g ) / L, floor ), fn = g( tn );
        if ((fn.g > 0) != (f.g > 0)) {
            // false position, the Illinois way: the end kept twice running has its value halved, so the bracket shrinks
            // from both sides (each step keeps a change of sign in [a, b]). The wall lies in the bracket, so neither end is
            // farther from it than the bracket is long: a value past that (a step's `ahead` bound, up to RAY_UNBOUNDED) is
            // clamped to it, or the first points would all hug the other end
            const span = (tn - t) * L, clamp = ( y : number ) => Math.max( -span, Math.min( span, y ) );
            let a = t, b = tn, ga = clamp( f.g ), gb = clamp( fn.g ), side = 0, x = (a * gb - b * ga) / (gb - ga);
            for (let k = 0; k < TUBE_ILLINOIS; k++) {
                // (each value clamped to the bracket's length now: a point past the last sphere reads `ahead`, unbounded)
                const gx = Math.max( -(b - a) * L, Math.min( (b - a) * L, g( x ).g ) );
                if ((gx > 0) == (ga > 0)) { a = x; ga = gx; if (side == -1) gb *= 0.5; side = -1; } else { b = x; gb = gx; if (side == 1) ga *= 0.5; side = 1; }
                x = (a * gb - b * ga) / (gb - ga);
            }
            const h = g( x );
            if (h.end < 0) out.push( { t : x, face : 0, normal : [h.q[0] - h.c[0], h.q[1] - h.c[1], h.q[2] - h.c[2]] } );
        }
        t = tn; f = fn;
    }
}

/**
 * The shader's tube, `CanonicalTube.inside` and `hits` line for line (it needs the ray caster's `rayConsider`):
 * `rayTube( q, at )`, the membership; `rayHitTube( j, at, lo, ld )`, the crossings.
 */
const GLSL = `
const int TUBE_SEEDS = ${String( TUBE_SEEDS )};
const int TUBE_NEWTON = ${String( TUBE_NEWTON )};
const int TUBE_WARM = ${String( TUBE_WARM )};
const int TUBE_ILLINOIS = ${String( TUBE_ILLINOIS )};
const int TUBE_LIST = ${String( TUBE_LIST )};
const int TUBE_STEPS = ${String( TUBE_STEPS )};
const float TUBE_FLOOR = ${String( TUBE_FLOOR )};
// a ray's march (rayHitTube): the segments listed (gTubeK of them, -1 when not listed), their index and the ray's range of t
// in their grown spheres, and the ray's t at the point judged
int gTubeK = -1;
int gTubeI[TUBE_LIST];
float gTubeA[TUBE_LIST];
float gTubeB[TUBE_LIST];
float gTubeS[TUBE_LIST];
float gTubeT;
void rayTubeSegment( int b, float s, out vec3 c, out vec3 d, out vec3 e ) {
float u = 1.0 - s;
vec4 p0 = uPreviewValues[b], p1 = uPreviewValues[b + 1], p2 = uPreviewValues[b + 2], p3 = uPreviewValues[b + 3];
vec4 A = u * u * u * p0 + 3.0 * s * u * u * p1 + 3.0 * s * s * u * p2 + s * s * s * p3;
vec4 D = 3.0 * (u * u * (p1 - p0) + 2.0 * s * u * (p2 - p1) + s * s * (p3 - p2));
vec4 E = 6.0 * (u * (p2 - 2.0 * p1 + p0) + s * (p3 - 2.0 * p2 + p1));
c = A.xyz / A.w;
d = (D.xyz - c * D.w) / A.w;
e = (E.xyz - 2.0 * d * D.w - c * E.w) / A.w;
}
// the rail's nearest point to q: its squared distance (returned), the point, and which end it is (-1 neither)
float rayTubeFoot( vec3 q, int at, out vec3 bc, out int end ) {
int n = int( uPreviewValues[at].x );
float best = RAY_UNBOUNDED;
bc = vec3( 0.0 );
end = -1;
vec3 c, d, e;
bool listed = gTubeK >= 0;
for (int m = 0; m < 4096; m++) {
    if (m >= (listed ? gTubeK : n)) break;
    int i = listed ? gTubeI[m] : m;
    if (listed && (gTubeT < gTubeA[m] || gTubeT > gTubeB[m])) continue;
    int o = at + 1 + 5 * i;
    vec4 sph = uPreviewValues[o];
    float lb = length( q - sph.xyz ) - sph.w;
    if (lb > 0.0 && lb * lb > best) continue;
    float s = 0.0, d2 = RAY_UNBOUNDED;
    // warm on a listed march over a polynomial rail: the foot last found on the segment, then TUBE_WARM steps
    bool warm = listed && gTubeS[m] >= 0.0 && uPreviewValues[at].z == 0.0;
    if (warm) s = gTubeS[m];
    int seeds = warm ? 0 : TUBE_SEEDS, last = seeds + (warm ? TUBE_WARM : TUBE_NEWTON);
    // the seeds, Newton's steps and the foot, one evaluation each from one call: the segment's evaluation is written
    // once in the program (a shader inlines each call)
    for (int k = 0; k < TUBE_SEEDS + TUBE_NEWTON + 1; k++) {
        bool seed = k < seeds;
        float sk = seed ? float( k ) / float( TUBE_SEEDS - 1 ) : s;
        rayTubeSegment( o + 1, sk, c, d, e );
        vec3 w = c - q;
        if (seed) { float m2 = dot( w, w ); if (m2 < d2) { d2 = m2; s = sk; } continue; }
        if (k == last) { d2 = dot( w, w ); break; }
        float g = dot( w, d ), h = dot( d, d ) + dot( w, e );
        if (h > 0.0) s = min( 1.0, max( 0.0, s - g / h ) );
    }
    if (listed) gTubeS[m] = s;
    if (d2 < best) { best = d2; bc = c; end = i == 0 && s == 0.0 ? 0 : i == n - 1 && s == 1.0 ? 1 : -1; }
}
return best;
}
void rayTubeCap( int at, int k, out vec3 p, out vec3 t ) {
int n = int( uPreviewValues[at].x );
vec3 d, e;
rayTubeSegment( at + 1 + 5 * (k == 0 ? 0 : n - 1) + 1, float( k ), p, d, e );
t = (k == 0 ? -1.0 : 1.0) * d / length( d );
}
bool rayTube( vec3 q, int at ) {
float r = uPreviewValues[at].y;
vec3 c, p, t;
int end;
float d2 = rayTubeFoot( q, at, c, end );
if (!(d2 <= r * r)) return false;
if (end < 0) return true;
rayTubeCap( at, end, p, t );
return dot( q - p, t ) <= 0.0;
}
void rayHitTube( int j, int at, vec3 lo, vec3 ld ) {
int n = int( uPreviewValues[at].x );
float r = uPreviewValues[at].y, L = length( ld );
for (int k = 0; k < 2; k++) {
    vec3 p, t;
    rayTubeCap( at, k, p, t );
    float den = dot( ld, t );
    if (abs( den ) < RAY_PARALLEL * L) continue;
    float tc = dot( p - lo, t ) / den;
    vec3 w = lo + tc * ld - p;
    if (dot( w, w ) <= r * r * (1.0 + RAY_RIM) * (1.0 + RAY_RIM)) rayConsider( j, 1 + k, tc, t );
}
float ta = RAY_UNBOUNDED, tb = -RAY_UNBOUNDED, A = dot( ld, ld );
int met = 0;
for (int i = 0; i < 4096; i++) {
    if (i >= n) break;
    vec4 sph = uPreviewValues[at + 1 + 5 * i];
    vec3 w = lo - sph.xyz;
    float B = dot( w, ld ), R = sph.w + r, disc = B * B - A * (dot( w, w ) - R * R);
    if (disc < 0.0) continue;
    float sq = sqrt( disc ), sa = (-B - sq) / A, sb = (-B + sq) / A;
    ta = min( ta, sa ); tb = max( tb, sb );
    if (met < TUBE_LIST) { gTubeI[met] = i; gTubeA[met] = sa; gTubeB[met] = sb; gTubeS[met] = -1.0; }
    met++;
}
if (!(ta <= tb)) return;
int listedK = met <= TUBE_LIST ? met : -1;
// the march, its false position and the crossing, every distance from one call (the foot's code, the tube's largest, is
// then written once in the program): phase 0 the first point, 1 the march, 2 the false position, 3 the crossing
float floor_ = max( TUBE_FLOOR * r / L, (tb - ta) / float( TUBE_STEPS ) ), t = ta, f = 0.0, tn = ta, fn = 0.0, a = 0.0, b = 0.0, ga = 0.0, gb = 0.0, x = ta;
int phase = 0, side = 0, it = 0, steps = 0;
vec3 c;
int end;
for (int k = 0; k < TUBE_STEPS * (TUBE_ILLINOIS + 3); k++) {
    vec3 q = lo + x * ld;
    // the distance, or on a listed march a step that passes no wall (CanonicalTube.hits)
    float ahead = RAY_UNBOUNDED, gx;
    bool any = listedK < 0;
    for (int m = 0; m < TUBE_LIST; m++) {
        if (m >= listedK) break;
        if (x < gTubeA[m]) ahead = min( ahead, gTubeA[m] - x ); else if (x <= gTubeB[m]) any = true;
    }
    if (!any) { gx = ahead * L; end = -1; c = q; }
    else {
        gTubeK = listedK; gTubeT = x;
        gx = sqrt( rayTubeFoot( q, at, c, end ) ) - r;
        gTubeK = -1;
        if (listedK >= 0 && gx > 0.0) gx = min( gx, ahead * L );
    }
    if (phase == 0) { f = gx; phase = 1; }
    else if (phase == 1) {
        fn = gx;
        // (the ends' values clamped to the bracket's length, CanonicalTube.hits)
        if ((fn > 0.0) != (f > 0.0)) { float span = (tn - t) * L; a = t; b = tn; ga = clamp( f, -span, span ); gb = clamp( fn, -span, span ); side = 0; it = 0; phase = 2; x = (a * gb - b * ga) / (gb - ga); continue; }
        t = tn; f = fn;
    } else if (phase == 2) {
        gx = clamp( gx, -(b - a) * L, (b - a) * L );
        if ((gx > 0.0) == (ga > 0.0)) { a = x; ga = gx; if (side == -1) gb *= 0.5; side = -1; } else { b = x; gb = gx; if (side == 1) ga *= 0.5; side = 1; }
        x = (a * gb - b * ga) / (gb - ga);
        if (++it < TUBE_ILLINOIS) continue;
        phase = 3; continue;
    } else {
        if (end < 0) rayConsider( j, 0, x, q - c );
        t = tn; f = fn; phase = 1;
    }
    if (!(t < tb) || ++steps > TUBE_STEPS) break;
    tn = t + max( abs( f ) / L, floor_ );
    x = tn;
}
}
`;

export const CanonicalTube = Object.freeze( { pack, inside, maxHits, hits, GLSL } );
