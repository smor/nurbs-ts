import { RAY_RIM, RAY_SEGMENT_MARGIN, RAY_TOUCH } from "../core/Constants.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { CanonicalRegion, type RegionPiece } from "./CanonicalRegion.js";
import { RayRoots } from "./RayRoots.js";

/** A crossing of a ray with a revolution: its t, its face, its normal (formula frame, of either side). */
export interface RevolutionHit { t : number, face : number, normal : [number, number, number] }

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "CanonicalRevolution: an index past the end of a list" );
    return x;
}
function at<T>( a : ArrayLike<T>, i : number ) : T { return need( a[i] ); }

/**
 * A revolution's numbers: its meridian's region packed as `CanonicalRegion.pack` packs an extrusion's (x the radius, y
 * the height), its header [n, size, zc, 0] with `size` the largest radius or height of its control points (the scale of
 * the height a crossing is held to) and `zc` the middle of their heights (the shape's middle, where a ray is taken from).
 * The meridian bounds the region with the axis: pieces from the axis to the axis, or a closed loop off it; a piece along
 * the axis is left out by the caller (it turns into no face).
 */
function pack( pieces : Array<RegionPiece> ) : Array<number> {
    let size = 0, lo = Infinity, hi = -Infinity;
    for (const p of pieces) for (const hp of p.curve.controlPoints) {
        const r = at( hp, 0 ) / at( hp, 3 ), z = at( hp, 1 ) / at( hp, 3 );
        size = Math.max( size, Math.abs( r ), Math.abs( z ) );
        lo = Math.min( lo, z ); hi = Math.max( hi, z );
    }
    return CanonicalRegion.pack( pieces, size, pieces.length > 0 ? 0.5 * (lo + hi) : 0 );
}

/** Whether q (formula frame, z the axis) is in the revolution: its distance from the axis and its height in the meridian's region. */
function inside( v : ArrayLike<number>, start : number, q : ArrayLike<number> ) : boolean {
    return CanonicalRegion.inside( v, start, Fdlibm.hypot( at( q, 0 ), at( q, 1 ) ), at( q, 2 ) );
}

/** The most crossings a ray may have with a revolution: six with each segment (the degree of its polynomial). */
function maxHits( v : ArrayLike<number>, start : number ) : number {
    return 6 * at( v, start );
}

/**
 * Whether a ray (taken from p, `hits`: a, b2, m2 its terms, pz and dz its height and rise) may cross a meridian segment
 * whose points lie between the radii rmin and R and the heights zmin and zmax, its box (the hull of its control points):
 * whether, at some u where the ray's height is within the box's heights, its squared distance from the axis,
 * m2 + 2 b2 u + a u^2 (a parabola in u), is within the box's squared radii. Both are grown, the heights by
 * `RAY_SEGMENT_MARGIN` of the size and the squared radii by twice that of the size squared, a hundred times the most
 * a crossing may lie off its point (`RAY_RIM` of the size in height, twice it of the size squared in squared radius,
 * `rayRevolutionTake`) and far beyond float32's error on these terms (m2 and b2^2 / a are at most twice the size squared
 * for a ray that reaches the box: the ray's point nearest the shape's middle is no farther from it than any other). A
 * segment this refuses gives no crossing, so its roots need not be found (#650 slice 7f: of the twenty-nine segments the
 * shelf's pots' band let through on a ray that meets a pot, this lets four or five). A ray along the axis's direction
 * or level (a or dz zero) is left to the band: the parabola is then a constant or every height is the ray's.
 */
function within( rmin : number, R : number, zmin : number, zmax : number, size : number, pz : number, dz : number, a : number, b2 : number, m2 : number ) : boolean {
    if (a == 0 || dz == 0) return true;
    const margin = RAY_SEGMENT_MARGIN * size, ul = (zmin - margin - pz) / dz, uh = (zmax + margin - pz) / dz;
    const ua = Math.min( ul, uh ), ub = Math.max( ul, uh ), um = -b2 / a;
    const fa = m2 + ua * (2 * b2 + a * ua), fb = m2 + ub * (2 * b2 + a * ub), fm = m2 + um * (2 * b2 + a * um);
    const lo = um > ua && um < ub ? Math.min( fa, fb, fm ) : Math.min( fa, fb ), hi = Math.max( fa, fb );
    // (written so that a number that is not one, from a ray nearly level, refuses nothing)
    const r = Math.max( 0, rmin );
    return !(hi < r * r - 2 * margin * size || lo > R * R + 2 * margin * size);
}

/**
 * Every crossing of the ray o + t d (formula frame) with a revolution. The ray is taken from its point p nearest the
 * shape's middle (0, 0, zc), t0 along it, which stays well defined whatever the ray's direction (a ray along the axis
 * included) and keeps a far camera's digits (Haines et al., "Precision improvements for ray/sphere intersection", Ray
 * Tracing Gems, ch. 7, 2019: the same shift for a round's side). With a = dx^2 + dy^2, b = px dx + py dy and m^2 =
 * px^2 + py^2, at t0 + u the ray's squared distance from the axis is m^2 + 2 b u + a u^2 and its height pz + dz u. A
 * segment's point (X / W, Z / W) is on the ray's path where both match, u eliminated:
 *     G(s) = a (Z - pz W)^2 + 2 b dz (Z - pz W) W + dz^2 (m^2 W^2 - X^2) = 0,
 * a polynomial of degree 6 in s from the segment's Bernstein coefficients, its roots by `RayRoots.solve`. No term is
 * divided by a small number: G is homogeneous of degree 2 in d, so no threshold on the direction's size is needed. At a
 * root, u comes from whichever of the point's height and its distance from the axis changes faster along the ray, the
 * better conditioned: from the height, uh = (Z / W - pz) / dz, when |dz| size >= |b + a uh| (the ray's rate of height
 * against its rate of squared distance from the axis over 2, at the scale of the shape); else from the circle, a u^2 +
 * 2 b u + m^2 - r^2 = 0, solved without cancellation (q = -(b + sign(b) sqrt(disc)), u = q / a and (m^2 - r^2) / q:
 * Press et al., "Numerical Recipes", 3rd ed., 2007, section 5.6), each half kept when its height is the point's within
 * `RAY_RIM` of the size (a ray near level crosses the circle twice at nearly one height, and the height alone divides by
 * a small dz); the nearer half is pushed first and the other only after the segment's roots, as it stands for the next root's
 * crossing (off it by the gap of their heights times the slope) and the first crossing pushed is the one kept; a touch
 * (below) takes the circle's two halves by the same rule, after both. Choosing by the ray's steepness alone failed where the ray runs along a parallel of the surface: the
 * circle's square root there loses half the float32's digits (seen as a row of pinholes near the torus's top, #650). A ray level to the float's precision makes G a square that touches zero
 * without changing sign: a turn of G (a root of G') where |G| is below `RAY_TOUCH` of the size of its terms is taken as
 * such a root. One crossing found twice (a near-level pair of roots, a touch found as a root and as a turn, the joint of
 * two segments) is pushed once: the ray caster's `rayConsider` keeps a leaf's crossing of a face only when no crossing of
 * that face of the leaf is within a hair. The shader's `rayHitRevolution` is this, line for line.
 */
function hits( v : ArrayLike<number>, start : number, o : ArrayLike<number>, d : ArrayLike<number>, out : Array<RevolutionHit> ) : void {
    const n = at( v, start ), size = at( v, start + 1 ), zc = at( v, start + 2 );
    const dx = at( d, 0 ), dy = at( d, 1 ), dz = at( d, 2 );
    const t0 = -(at( o, 0 ) * dx + at( o, 1 ) * dy + (at( o, 2 ) - zc) * dz) / (dx * dx + dy * dy + dz * dz);
    const px = at( o, 0 ) + t0 * dx, py = at( o, 1 ) + t0 * dy, pz = at( o, 2 ) + t0 * dz;
    const a = dx * dx + dy * dy, b2 = px * dx + py * dy, m2 = px * px + py * py, dz2 = dz * dz;
    const grow = 1 + RAY_SEGMENT_MARGIN, margin = RAY_SEGMENT_MARGIN * size;
    const P = [0, 0, 0, 0], X = [0, 0, 0, 0], W = [0, 0, 0, 0], G = [0, 0, 0, 0, 0, 0, 0], roots : Array<number> = [], turns : Array<number> = [];
    // the crossing at the segment's parameter s, of either half or of the height's. mode 0, a root: the half whose height
    // is the point's (true is returned when the other half's is too, within the float's reach); mode 1, that other half,
    // taken once the segment's roots are all in (before its touches), so that a crossing a nearer root found is kept, not this one
    // (one root's other half, at a near-level ray, stands for the crossing of the root next to it, and is off it by the
    // gap between their heights times the surface's slope); mode 2, a touch: a turn of G taken as a double root, where the
    // ray, level, meets the surface on both sides at one height (both halves, when both heights are the turn's within the
    // float's reach, as for a root: a turn next to one root, near a segment's end, would else add a half the ray only passes)
    const take = ( sg : number, face : number, s : number, mode : number ) : boolean => {
        const p = CanonicalRegion.point( v, sg, s ), r = p[0] / p[2], z = p[1] / p[2], touch = mode == 2;
        const us : Array<number> = [], uh = dz != 0 ? (z - pz) / dz : 0, rim = RAY_RIM * size * size;
        let other = false;
        if (!touch && dz != 0 && Math.abs( dz ) * size >= Math.abs( b2 + a * uh )) {
            // the height's u, kept when the ray is there at the point's distance from the axis (a ray near level makes G
            // nearly a(Z - pz W)^2, whose roots are every point at the ray's height, near the axis or not)
            if (mode == 0 && Math.abs( m2 + (2 * b2 + a * uh) * uh - r * r ) <= 2 * rim) us.push( uh );
        } else {
            // none when the ray never comes as near the axis as the point (r^2 below its least squared distance, disc / a)
            const raw = b2 * b2 - a * (m2 - r * r);
            if (raw >= -2 * a * rim) {
                const disc = Math.max( 0, raw ), q = -(b2 + (b2 < 0 ? -1 : 1) * Math.sqrt( disc ));
                const u1 = q / a, u2 = q != 0 ? (m2 - r * r) / q : u1;
                const e1 = Math.abs( pz + dz * u1 - z ), e2 = Math.abs( pz + dz * u2 - z );
                // the nearer half first; the other is the point's too when its height is within the float's reach of it
                // (a ray level to the float meets both sides at that point, and G's two roots there may come out as one)
                const near = Math.min( RAY_RIM * size, Math.min( e1, e2 ) + RAY_TOUCH * size );
                const ub = e2 < e1 ? u2 : u1, uo = e2 < e1 ? u1 : u2, eb = Math.min( e1, e2 ), eo = Math.max( e1, e2 );
                other = u2 != u1 && eo <= near;
                if (mode != 1 && eb <= near) us.push( ub );
                if (mode != 0 && other) us.push( uo );
            }
        }
        // the meridian's tangent less its positive factor 1 / W^2, turned round the axis to the point's angle
        const tr = p[3] * p[2] - p[0] * p[5], tz = p[4] * p[2] - p[1] * p[5];
        for (const u of us) {
            const x = px + u * dx, y = py + u * dy, l = Fdlibm.hypot( x, y );
            out.push( { t : t0 + u, face, normal : l > 0 ? [tz * x / l, tz * y / l, -tr] : [0, 0, -tr] } );
        }
        return other;
    };
    for (let i = 0; i < n; i++) {
        const sg = CanonicalRegion.segmentAt( v, start, i ), face = CanonicalRegion.faceOf( v, start, i );
        // the band of the ray within the segment's largest radius R of the axis (a u^2 + 2 b u + m^2 <= R^2): none, the
        // segment is out of reach; else the heights the ray takes in it, which must meet the segment's
        const R = grow * at( v, sg + 1 ), disc = b2 * b2 - a * (m2 - R * R);
        if (a > 0) {
            if (disc < 0) continue;
            const w = Math.sqrt( disc ), za = pz + dz * (-b2 - w) / a, zb = pz + dz * (-b2 + w) / a;
            if (Math.max( za, zb ) < at( v, sg + 2 ) - margin || Math.min( za, zb ) > at( v, sg + 3 ) + margin || !within( at( v, sg ), R, at( v, sg + 2 ), at( v, sg + 3 ), size, pz, dz, a, b2, m2 )) continue;
        } else if (m2 > R * R) continue;
        const bz = ( k : number, w : number ) => at( v, sg + 4 + 2 * k + w );
        CanonicalRegion.power( bz( 0, 1 ) - pz * at( v, sg + 12 ), bz( 1, 1 ) - pz * at( v, sg + 13 ), bz( 2, 1 ) - pz * at( v, sg + 14 ), bz( 3, 1 ) - pz * at( v, sg + 15 ), P );
        CanonicalRegion.power( bz( 0, 0 ), bz( 1, 0 ), bz( 2, 0 ), bz( 3, 0 ), X );
        CanonicalRegion.power( at( v, sg + 12 ), at( v, sg + 13 ), at( v, sg + 14 ), at( v, sg + 15 ), W );
        for (let k = 0; k <= 6; k++) {
            let pp = 0, pw = 0, xx = 0, ww = 0;
            for (let i2 = Math.max( 0, k - 3 ); i2 <= Math.min( 3, k ); i2++) {
                pp += at( P, i2 ) * at( P, k - i2 );
                pw += at( P, i2 ) * at( W, k - i2 );
                xx += at( X, i2 ) * at( X, k - i2 );
                ww += at( W, i2 ) * at( W, k - i2 );
            }
            G[k] = a * pp + 2 * b2 * dz * pw + dz2 * (m2 * ww - xx);
        }
        // G at the ends from the end coefficients (exact, as the sum of the power form is not)
        const end = ( k : number ) => {
            const q = bz( k, 1 ) - pz * at( v, sg + 12 + k ), x = bz( k, 0 ), w = at( v, sg + 12 + k );
            return a * q * q + 2 * b2 * dz * q * w + dz2 * (m2 * w * w - x * x);
        };
        const k = RayRoots.solve( G, 6, end( 0 ), end( 3 ), roots, turns );
        let others = false;
        for (let m = 0; m < k; m++) if (take( sg, face, at( roots, m ), 0 )) others = true;
        if (others) for (let m = 0; m < k; m++) take( sg, face, at( roots, m ), 1 );
        // (a steep ray's touch is a tangency, which changes nothing; only a level ray's square is a crossing missed)
        // (nor is a turn between two roots of G: the near-level pair is found, and both its crossings with it, while the
        // turn's touch lies at the height between theirs, off both by the ray's rise times the surface's slope)
        if (dz2 < a) for (let m = 0; m < turns.length; m++) {
            const s = at( turns, m ), lo = m > 0 ? at( turns, m - 1 ) : 0, hi = m + 1 < turns.length ? at( turns, m + 1 ) : 1;
            let before = false, after = false;
            for (let q = 0; q < k; q++) { const x = at( roots, q ); if (x >= lo && x < s) before = true; if (x > s && x <= hi) after = true; }
            if (before && after) continue;
            let g = 0, scale = 0;
            for (let q = 6; q >= 0; q--) { g = g * s + at( G, q ); scale = scale * s + Math.abs( at( G, q ) ); }
            if (Math.abs( g ) <= RAY_TOUCH * scale) take( sg, face, s, 2 );
        }
    }
}

/**
 * The shader's revolution, `CanonicalRevolution.inside` and `hits` line for line (it needs `RayRoots.GLSL`,
 * `CanonicalRegion.GLSL` and the ray caster's `rayConsider`): `rayRevolution( q, at )`, the membership;
 * `rayHitRevolution( j, at, lo, ld )`, the crossings.
 */
const GLSL = `
const float RAY_TOUCH = ${String( RAY_TOUCH )};
const float RAY_SEGMENT_MARGIN = ${String( RAY_SEGMENT_MARGIN )};
bool rayRevolution( vec3 q, int at ) {
return rayRegion( at, vec2( length( q.xy ), q.z ) );
}
bool rayRevolutionTake( int j, int sg, int face, float s, float size, float t0, vec3 p0, vec3 ld, float a, float b2, float m2, int mode ) {
vec3 p, dp;
rayRegionPoint( sg, s, p, dp );
float r = p.x / p.z, z = p.y / p.z;
float tr = dp.x * p.z - p.x * dp.z, tz = dp.y * p.z - p.y * dp.z;
float rim = RAY_RIM * size * size, raw = b2 * b2 - a * (m2 - r * r);
float disc = max( 0.0, raw ), q = -(b2 + (b2 < 0.0 ? -1.0 : 1.0) * sqrt( disc ));
float u1 = q / a, u2 = q != 0.0 ? (m2 - r * r) / q : u1;
float uh = ld.z != 0.0 ? (z - p0.z) / ld.z : 0.0;
bool touch = mode == 2;
bool high = !touch && ld.z != 0.0 && abs( ld.z ) * size >= abs( b2 + a * uh );
float e1 = abs( p0.z + ld.z * u1 - z ), e2 = abs( p0.z + ld.z * u2 - z );
float near = min( RAY_RIM * size, min( e1, e2 ) + RAY_TOUCH * size );
float ub = e2 < e1 ? u2 : u1, uo = e2 < e1 ? u1 : u2, eb = min( e1, e2 ), eo = max( e1, e2 );
bool other = !high && raw >= -2.0 * a * rim && u2 != u1 && eo <= near;
for (int h = 0; h < 2; h++) {
    float u;
    if (high) {
        if (h == 1 || mode != 0) break;
        u = uh;
        if (!(abs( m2 + (2.0 * b2 + a * uh) * uh - r * r ) <= 2.0 * rim)) continue;
    } else {
        if (!(raw >= -2.0 * a * rim)) break;
        u = h == 0 ? ub : uo;
        if (h == 0 && (mode == 1 || !(eb <= near))) continue;
        if (h == 1 && (mode == 0 || !other)) break;
    }
    vec2 xy = p0.xy + u * ld.xy;
    float l = length( xy );
    rayConsider( j, face, t0 + u, l > 0.0 ? vec3( tz * xy / l, -tr ) : vec3( 0.0, 0.0, -tr ) );
}
return other;
}
bool rayRevolutionWithin( float rmin, float R, float zmin, float zmax, float size, float pz, float dz, float a, float b2, float m2 ) {
if (a == 0.0 || dz == 0.0) return true;
float margin = RAY_SEGMENT_MARGIN * size, ul = (zmin - margin - pz) / dz, uh = (zmax + margin - pz) / dz;
float ua = min( ul, uh ), ub = max( ul, uh ), um = -b2 / a;
float fa = m2 + ua * (2.0 * b2 + a * ua), fb = m2 + ub * (2.0 * b2 + a * ub), fm = m2 + um * (2.0 * b2 + a * um);
float lo = um > ua && um < ub ? min( min( fa, fb ), fm ) : min( fa, fb ), hi = max( fa, fb );
float r = max( rmin, 0.0 );
return !(hi < r * r - 2.0 * margin * size || lo > R * R + 2.0 * margin * size);
}
void rayHitRevolution( int j, int at, vec3 lo, vec3 ld ) {
vec4 head = uPreviewValues[at];
int n = int( head.x );
float size = head.y;
float t0 = -dot( lo - vec3( 0.0, 0.0, head.z ), ld ) / dot( ld, ld );
vec3 p0 = lo + t0 * ld;
float a = dot( ld.xy, ld.xy ), b2 = dot( p0.xy, ld.xy ), m2 = dot( p0.xy, p0.xy ), dz2 = ld.z * ld.z;
float grow = 1.0 + RAY_SEGMENT_MARGIN, margin = RAY_SEGMENT_MARGIN * size;
for (int i = 0; i < 4096; i++) {
    if (i >= n) break;
    int sg = rayRegionSegment( at, i ), face = rayRegionFace( at, i );
    vec4 box = uPreviewValues[sg];
    float R = grow * box.y, disc = b2 * b2 - a * (m2 - R * R);
    if (a > 0.0) {
        if (disc < 0.0) continue;
        float w = sqrt( disc ), za = p0.z + ld.z * (-b2 - w) / a, zb = p0.z + ld.z * (-b2 + w) / a;
        // (the box's test in the band's condition: as a test of its own after it, the shader took a third longer to
        // compile, measured on the vine column's program, 7.3 s against 10.5)
        if (max( za, zb ) < box.z - margin || min( za, zb ) > box.w + margin || !rayRevolutionWithin( box.x, R, box.z, box.w, size, p0.z, ld.z, a, b2, m2 )) continue;
    } else if (m2 > R * R) continue;
    vec4 A = uPreviewValues[sg + 1], B = uPreviewValues[sg + 2], w = uPreviewValues[sg + 3];
    vec4 X = vec4( A.x, A.z, B.x, B.z ), Z = vec4( A.y, A.w, B.y, B.w ) - p0.z * w;
    rayRegionPower( Z.x, Z.y, Z.z, Z.w );
    vec4 P = vec4( rrD[0], rrD[1], rrD[2], rrD[3] );
    rayRegionPower( X.x, X.y, X.z, X.w );
    vec4 Xp = vec4( rrD[0], rrD[1], rrD[2], rrD[3] );
    rayRegionPower( w.x, w.y, w.z, w.w );
    vec4 Wp = vec4( rrD[0], rrD[1], rrD[2], rrD[3] );
    for (int k = 0; k <= 6; k++) {
        float pp = 0.0, pw = 0.0, xx = 0.0, ww = 0.0;
        for (int i2 = 0; i2 <= 3; i2++) {
            int k2 = k - i2;
            if (k2 < 0 || k2 > 3) continue;
            pp += P[i2] * P[k2];
            pw += P[i2] * Wp[k2];
            xx += Xp[i2] * Xp[k2];
            ww += Wp[i2] * Wp[k2];
        }
        rrD[k] = a * pp + 2.0 * b2 * ld.z * pw + dz2 * (m2 * ww - xx);
    }
    float e0 = a * Z.x * Z.x + 2.0 * b2 * ld.z * Z.x * w.x + dz2 * (m2 * w.x * w.x - X.x * X.x);
    float e3 = a * Z.w * Z.w + 2.0 * b2 * ld.z * Z.w * w.w + dz2 * (m2 * w.w * w.w - X.w * X.w);
    float G[7];
    for (int k = 0; k <= 6; k++) G[k] = rrD[k];
    int kk = raySolve( 6, e0, e3 );
    float roots[6];
    for (int m = 0; m < 6; m++) roots[m] = rrRoots[m];
    int nt = rrTurnCount;
    float turns[6];
    for (int m = 0; m < 6; m++) turns[m] = rrTurns[m];
    bool others = false;
    for (int m = 0; m < 6; m++) { if (m >= kk) break; if (rayRevolutionTake( j, sg, face, roots[m], size, t0, p0, ld, a, b2, m2, 0 )) others = true; }
    if (others) for (int m = 0; m < 6; m++) { if (m >= kk) break; rayRevolutionTake( j, sg, face, roots[m], size, t0, p0, ld, a, b2, m2, 1 ); }
    if (dz2 < a) for (int m = 0; m < 6; m++) {
        if (m >= nt) break;
        float s = turns[m], lo = m > 0 ? turns[max( m - 1, 0 )] : 0.0, hi = m + 1 < nt ? turns[min( m + 1, 5 )] : 1.0;
        bool before = false, after = false;
        for (int q = 0; q < 6; q++) { if (q >= kk) break; float x = roots[q]; if (x >= lo && x < s) before = true; if (x > s && x <= hi) after = true; }
        if (before && after) continue;
        float g = 0.0, scale = 0.0;
        for (int q = 6; q >= 0; q--) { g = g * s + G[q]; scale = scale * s + abs( G[q] ); }
        if (abs( g ) <= RAY_TOUCH * scale) rayRevolutionTake( j, sg, face, s, size, t0, p0, ld, a, b2, m2, 2 );
    }
}
}
`;

export const CanonicalRevolution = Object.freeze( { pack, inside, maxHits, hits, within, GLSL } );
