import { RAY_PARALLEL, RAY_RIM } from "../core/Constants.js";
import type { NurbsCurveData } from "../core/Data.js";
import { Modify } from "../eval/Modify.js";
import { RayRoots } from "./RayRoots.js";

/** A curve that bounds a region, with the index of the face it becomes (`CanonicalRegion.pack`). */
export interface RegionPiece { curve : NurbsCurveData, name : string }

/** A crossing of a ray with an extrusion: its t, its face, its normal (formula frame, of either side). */
export interface RegionHit { t : number, face : number, normal : [number, number, number] }

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "CanonicalRegion: an index past the end of a list" );
    return x;
}
function at<T>( a : ArrayLike<T>, i : number ) : T { return need( a[i] ); }

/** How many numbers a region's segment takes: its box, then its four control points' X Y by twos, then their W. */
const SEGMENT = 16;

/**
 * A planar region's numbers, read by `inside` and by the extrusion's and the revolution's crossings, and by the shader's
 * `rayRegion` (the region is bounded by `pieces` in the plane: x and y, or the radius and the height of a meridian):
 *
 * * `[n, head0, head1, 0]`: its n segments, and two numbers of the shape (an extrusion's heights);
 * * the face of each segment (its piece's index), four to a vec4, `ceil(n / 4)` of them;
 * * for each segment, 16 numbers: the box of its control points `[xmin, xmax, ymin, ymax]` (which holds it: its weights
 *   are positive), then its control points as a rational cubic Bézier curve, `[X0, Y0, X1, Y1]`, `[X2, Y2, X3, Y3]` and
 *   `[W0, W1, W2, W3]` (homogeneous: the point is (X / W, Y / W)).
 *
 * Each piece is cut at its knots into Bézier segments, and a line or an arc (degree 1 or 2) raised to degree 3, exactly
 * (L. Piegl, W. Tiller, "The NURBS Book", 2nd ed., 1997, sections 5.4 and 5.5). Refuses a piece of degree above 3 or a
 * weight that is not positive (`Model.previewTree` gives no such piece).
 */
function pack( pieces : ReadonlyArray<RegionPiece>, head0 : number, head1 : number ) : Array<number> {
    const faces : Array<number> = [], segments : Array<number> = [];
    pieces.forEach( (p, face) => {
        if (p.curve.degree > 3) throw new Error( `Canonical: a curve of degree ${String( p.curve.degree )} has no formula yet (3 at most)` );
        for (const b of Modify.decomposeCurveIntoBeziers( p.curve )) {
            const c = b.degree < 3 ? Modify.curveElevateDegree( b, 3 ) : b;
            const X = c.controlPoints.map( hp => at( hp, 0 ) ), Y = c.controlPoints.map( hp => at( hp, 1 ) ), W = c.controlPoints.map( hp => at( hp, 3 ) );
            if (W.some( w => !(w > 0) )) throw new Error( "Canonical: a curve with a weight that is not positive has no formula" );
            const xs = X.map( (x, i) => x / at( W, i ) ), ys = Y.map( (y, i) => y / at( W, i ) );
            segments.push( Math.min( ...xs ), Math.max( ...xs ), Math.min( ...ys ), Math.max( ...ys ) );
            segments.push( at( X, 0 ), at( Y, 0 ), at( X, 1 ), at( Y, 1 ), at( X, 2 ), at( Y, 2 ), at( X, 3 ), at( Y, 3 ), at( W, 0 ), at( W, 1 ), at( W, 2 ), at( W, 3 ) );
            faces.push( face );
        }
    } );
    const n = faces.length;
    while (faces.length % 4 != 0) faces.push( 0 );
    return [n, head0, head1, 0, ...faces, ...segments];
}

/** Where a region's segment i starts in `v` (its numbers from `start`). */
function segmentAt( v : ArrayLike<number>, start : number, i : number ) : number {
    return start + 4 + 4 * Math.ceil( at( v, start ) / 4 ) + SEGMENT * i;
}

/** The face of a region's segment i (its piece's index). */
function faceOf( v : ArrayLike<number>, start : number, i : number ) : number {
    return at( v, start + 4 + i );
}

// the power form c0 + c1 s + c2 s^2 + c3 s^3 of the cubic with Bernstein coefficients b0 .. b3, written to c
function power( b0 : number, b1 : number, b2 : number, b3 : number, c : Array<number> ) : void {
    c[0] = b0;
    c[1] = 3 * (b1 - b0);
    c[2] = 3 * (b0 - 2 * b1 + b2);
    c[3] = b3 - b0 + 3 * (b1 - b2);
}

// a segment's homogeneous point (X, Y, W) at s and its derivative (X', Y', W'), its numbers at o (Bernstein form)
function point( v : ArrayLike<number>, o : number, s : number ) : [number, number, number, number, number, number] {
    const u = 1 - s, B = [u * u * u, 3 * s * u * u, 3 * s * s * u, s * s * s], D = [-3 * u * u, 3 * u * (u - 2 * s), 3 * s * (2 * u - s), 3 * s * s];
    let X = 0, Y = 0, W = 0, dX = 0, dY = 0, dW = 0;
    for (let i = 0; i < 4; i++) {
        const x = at( v, o + 4 + 2 * i ), y = at( v, o + 5 + 2 * i ), w = at( v, o + 12 + i ), b = at( B, i ), d = at( D, i );
        X += b * x; Y += b * y; W += b * w;
        dX += d * x; dY += d * y; dW += d * w;
    }
    return [X, Y, W, dX, dY, dW];
}

/**
 * Whether the point (x, y) is in the region whose numbers start at `start` in `v` (`pack`): the parity of the crossings
 * of the half-line from it along +x with the boundary. A segment crosses the height y where Y(s) - y W(s), a cubic in s,
 * changes sign; the half-open rule (a point at the height y counts as below it) makes a crossing at the joint of two
 * segments count once, and a segment that only touches the height count none. A segment whose box is all on one side of
 * x needs no root: past x, its count of sign changes alone (the roots of its derivative, a quadratic, bound the
 * intervals where it is monotone); across x, each root is found (`RayRoots.solve`, to the float's precision: no
 * bisection count, so no band) and counted when its point is beyond x. The shader's `rayRegion` is this, line for line.
 */
function inside( v : ArrayLike<number>, start : number, x : number, y : number ) : boolean {
    const n = at( v, start ), c : Array<number> = [0, 0, 0, 0], roots : Array<number> = [], turns : Array<number> = [];
    let odd = false;
    for (let i = 0; i < n; i++) {
        const o = segmentAt( v, start, i );
        if (y < at( v, o + 2 ) || y >= at( v, o + 3 ) || at( v, o + 1 ) <= x) continue;
        const b0 = at( v, o + 5 ) - y * at( v, o + 12 ), b1 = at( v, o + 7 ) - y * at( v, o + 13 ), b2 = at( v, o + 9 ) - y * at( v, o + 14 ), b3 = at( v, o + 11 ) - y * at( v, o + 15 );
        power( b0, b1, b2, b3, c );
        const k = RayRoots.solve( c, 3, b0, b3, roots, turns );
        if (at( v, o ) > x) { if (k % 2 == 1) odd = !odd; continue; }
        for (let m = 0; m < k; m++) {
            const p = point( v, o, at( roots, m ) );
            if (p[0] / p[2] > x) odd = !odd;
        }
    }
    return odd;
}

/** The most crossings a ray may have with an extrusion: its two caps, and three with each segment's side (a cubic). */
function extrusionHits( v : ArrayLike<number>, start : number ) : number {
    return 2 + 3 * at( v, start );
}

/**
 * Every crossing of the ray o + t d (formula frame) with an extrusion: the region of `pack` in the plane z = 0, swept
 * straight from z = head0 to z = head1. Its caps where the ray meets their planes inside the region; its sides where
 * the ray's line in the plane crosses a segment: the cubic d.x (Y - o.y W) - d.y (X - o.x W) in s, by its roots
 * (`RayRoots.solve`), each kept where the point's height is within the sides (`RAY_RIM` of the height past them). A
 * segment whose box lies all on one side of the ray's line is skipped. The ray is taken from its point nearest the shape's
 * middle, as a round's is. Faces: 0 the bottom, 1 the top, 2 + k the side
 * of piece k. The shader's `rayHitExtrusion` is this, line for line.
 */
function extrusion( v : ArrayLike<number>, start : number, o : ArrayLike<number>, d : ArrayLike<number>, out : Array<RegionHit> ) : void {
    const n = at( v, start ), z0 = at( v, start + 1 ), z1 = at( v, start + 2 ), h = z1 - z0;
    const dx = at( d, 0 ), dy = at( d, 1 ), dz = at( d, 2 );
    // the ray from its point nearest the shape's middle (0, 0, (z0 + z1) / 2), sh along it: a camera far away keeps the
    // digits of the crossings (Canonical's rounds do the same)
    const sh = -(at( o, 0 ) * dx + at( o, 1 ) * dy + (at( o, 2 ) - 0.5 * (z0 + z1)) * dz) / (dx * dx + dy * dy + dz * dz);
    const ox = at( o, 0 ) + sh * dx, oy = at( o, 1 ) + sh * dy, oz = at( o, 2 ) + sh * dz;
    if (Math.abs( dz ) > RAY_PARALLEL) for (let s = 0; s < 2; s++) {
        const t = ((s == 0 ? z0 : z1) - oz) / dz;
        if (inside( v, start, ox + t * dx, oy + t * dy )) out.push( { t : t + sh, face : s, normal : [0, 0, 1] } );
    }
    const dd = dx * dx + dy * dy;
    if (!(dd > RAY_PARALLEL)) return;
    const c : Array<number> = [0, 0, 0, 0], roots : Array<number> = [], turns : Array<number> = [];
    for (let i = 0; i < n; i++) {
        const sg = segmentAt( v, start, i );
        // the box's corners on one side of the line: no crossing
        const side = ( x : number, y : number ) => dx * (y - oy) - dy * (x - ox);
        const s0 = side( at( v, sg ), at( v, sg + 2 ) ), s1 = side( at( v, sg + 1 ), at( v, sg + 2 ) ), s2 = side( at( v, sg ), at( v, sg + 3 ) ), s3 = side( at( v, sg + 1 ), at( v, sg + 3 ) );
        if ((s0 > 0 && s1 > 0 && s2 > 0 && s3 > 0) || (s0 < 0 && s1 < 0 && s2 < 0 && s3 < 0)) continue;
        const b = [0, 1, 2, 3].map( k => dx * (at( v, sg + 5 + 2 * k ) - oy * at( v, sg + 12 + k )) - dy * (at( v, sg + 4 + 2 * k ) - ox * at( v, sg + 12 + k )) );
        power( at( b, 0 ), at( b, 1 ), at( b, 2 ), at( b, 3 ), c );
        const k = RayRoots.solve( c, 3, at( b, 0 ), at( b, 3 ), roots, turns );
        for (let m = 0; m < k; m++) {
            const p = point( v, sg, at( roots, m ) ), px = p[0] / p[2], py = p[1] / p[2];
            const t = ((px - ox) * dx + (py - oy) * dy) / dd, z = oz + t * dz;
            if (z >= z0 - RAY_RIM * h && z <= z1 + RAY_RIM * h) {
                // the tangent of (X / W, Y / W), less its positive factor 1 / W^2: (X' W - X W', Y' W - Y W')
                const tx = p[3] * p[2] - p[0] * p[5], ty = p[4] * p[2] - p[1] * p[5];
                out.push( { t : t + sh, face : 2 + faceOf( v, start, i ), normal : [ty, -tx, 0] } );
            }
        }
    }
}

/**
 * The shader's region functions, `CanonicalRegion.inside` and `extrusion` line for line (they need `RayRoots.GLSL`, and
 * the ray caster's `rayConsider`): `rayRegion( at, q )`, whether q is in the region whose vec4 start at `at`;
 * `rayExtrusion( q, at )`, the extrusion's membership; `rayHitExtrusion( j, at, lo, ld )`, its crossings.
 */
const GLSL = `
int rayRegionSegment( int at, int i ) { return at + 1 + (int( uPreviewValues[at].x ) + 3) / 4 + 4 * i; }
int rayRegionFace( int at, int i ) { return int( uPreviewValues[at + 1 + i / 4][i - 4 * (i / 4)] ); }
void rayRegionPower( float b0, float b1, float b2, float b3 ) {
rrD[0] = b0; rrD[1] = 3.0 * (b1 - b0); rrD[2] = 3.0 * (b0 - 2.0 * b1 + b2); rrD[3] = b3 - b0 + 3.0 * (b1 - b2);
}
// a segment's (X, Y, W) at s in p, its derivative in dp
void rayRegionPoint( int o, float s, out vec3 p, out vec3 dp ) {
float u = 1.0 - s;
vec4 B = vec4( u * u * u, 3.0 * s * u * u, 3.0 * s * s * u, s * s * s ), D = vec4( -3.0 * u * u, 3.0 * u * (u - 2.0 * s), 3.0 * s * (2.0 * u - s), 3.0 * s * s );
vec4 a = uPreviewValues[o + 1], b = uPreviewValues[o + 2], w = uPreviewValues[o + 3];
vec4 X = vec4( a.x, a.z, b.x, b.z ), Y = vec4( a.y, a.w, b.y, b.w );
p = vec3( dot( B, X ), dot( B, Y ), dot( B, w ) );
dp = vec3( dot( D, X ), dot( D, Y ), dot( D, w ) );
}
bool rayRegion( int at, vec2 q ) {
int n = int( uPreviewValues[at].x );
bool odd = false;
for (int i = 0; i < 4096; i++) {
    if (i >= n) break;
    int o = rayRegionSegment( at, i );
    vec4 box = uPreviewValues[o];
    if (q.y < box.z || q.y >= box.w || box.y <= q.x) continue;
    vec4 a = uPreviewValues[o + 1], b = uPreviewValues[o + 2], w = uPreviewValues[o + 3];
    float b0 = a.y - q.y * w.x, b1 = a.w - q.y * w.y, b2 = b.y - q.y * w.z, b3 = b.w - q.y * w.w;
    rayRegionPower( b0, b1, b2, b3 );
    int k = raySolve( 3, b0, b3 );
    if (box.x > q.x) { if (k - 2 * (k / 2) == 1) odd = !odd; continue; }
    for (int m = 0; m < 6; m++) {
        if (m >= k) break;
        vec3 p, dp;
        rayRegionPoint( o, rrRoots[m], p, dp );
        if (p.x / p.z > q.x) odd = !odd;
    }
}
return odd;
}
bool rayExtrusion( vec3 q, int at ) {
vec4 head = uPreviewValues[at];
return q.z >= head.y && q.z <= head.z && rayRegion( at, q.xy );
}
void rayHitExtrusion( int j, int at, vec3 lo0, vec3 ld ) {
vec4 head = uPreviewValues[at];
int n = int( head.x );
float z0 = head.y, z1 = head.z, h = z1 - z0;
float sh = -dot( lo0 - vec3( 0.0, 0.0, 0.5 * (z0 + z1) ), ld ) / dot( ld, ld );
vec3 lo = lo0 + sh * ld;
if (abs( ld.z ) > RAY_PARALLEL) for (int s = 0; s < 2; s++) {
    float t = ((s == 0 ? z0 : z1) - lo.z) / ld.z;
    if (rayRegion( at, lo.xy + t * ld.xy )) rayConsider( j, s, t + sh, vec3( 0, 0, 1 ) );
}
float dd = dot( ld.xy, ld.xy );
if (!(dd > RAY_PARALLEL)) return;
for (int i = 0; i < 4096; i++) {
    if (i >= n) break;
    int sg = rayRegionSegment( at, i );
    vec4 box = uPreviewValues[sg];
    float s0 = ld.x * (box.z - lo.y) - ld.y * (box.x - lo.x), s1 = ld.x * (box.z - lo.y) - ld.y * (box.y - lo.x);
    float s2 = ld.x * (box.w - lo.y) - ld.y * (box.x - lo.x), s3 = ld.x * (box.w - lo.y) - ld.y * (box.y - lo.x);
    if ((s0 > 0.0 && s1 > 0.0 && s2 > 0.0 && s3 > 0.0) || (s0 < 0.0 && s1 < 0.0 && s2 < 0.0 && s3 < 0.0)) continue;
    vec4 a = uPreviewValues[sg + 1], b = uPreviewValues[sg + 2], w = uPreviewValues[sg + 3];
    vec4 X = vec4( a.x, a.z, b.x, b.z ), Y = vec4( a.y, a.w, b.y, b.w );
    vec4 g = ld.x * (Y - lo.y * w) - ld.y * (X - lo.x * w);
    rayRegionPower( g.x, g.y, g.z, g.w );
    int k = raySolve( 3, g.x, g.w );
    for (int m = 0; m < 6; m++) {
        if (m >= k) break;
        vec3 p, dp;
        rayRegionPoint( sg, rrRoots[m], p, dp );
        vec2 q = p.xy / p.z;
        float t = dot( q - lo.xy, ld.xy ) / dd, z = lo.z + t * ld.z;
        if (z >= z0 - RAY_RIM * h && z <= z1 + RAY_RIM * h) {
            vec2 tg = dp.xy * p.z - p.xy * dp.z;
            rayConsider( j, 2 + rayRegionFace( at, i ), t + sh, vec3( tg.y, -tg.x, 0.0 ) );
        }
    }
}
}
`;

/**
 * Planar regions bounded by rational cubic Bézier curves (#650, slice 3), the closed forms of an extrusion of a profile
 * (lines, arcs, splines, with holes) and of a revolution's meridian (finding 5 of #614: a profile swept straight and a
 * meridian turned bound the same kind of region): their numbers, their membership and the extrusion's crossings, in
 * TypeScript and GLSL, the same steps.
 */
export const CanonicalRegion = Object.freeze( { SEGMENT, pack, segmentAt, faceOf, point, inside, extrusion, extrusionHits, power, GLSL } );
