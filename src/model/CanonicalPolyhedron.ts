import { RAY_PARALLEL, RAY_POLY_CONVEX } from "../core/Constants.js";
import { Fdlibm } from "../core/Fdlibm.js";

/** A point or a direction: x, y, z. */
type Triple = [number, number, number];

/** A flat face of a polyhedron: its corners (counter-clockwise seen from outside) and its name. */
export interface PolyhedronFace { points : Array<Triple>, name : string }

/** A crossing of a ray with a polyhedron: its t, its face, its normal (formula frame). */
export interface PolyhedronHit { t : number, face : number, normal : Triple }

// a value that must be there: a missing one is a fault of the caller's data, and is said
function need<T>( x : T | undefined ) : T {
    if (x === undefined) throw new Error( "CanonicalPolyhedron: an index past the end of a list" );
    return x;
}
function at<T>( a : ArrayLike<T>, i : number ) : T { return need( a[i] ); }

/**
 * A polyhedron's numbers: `[n, convex, 0, 0]`, then for each of its n faces its plane `[nx, ny, nz, d]` (the unit
 * outward normal: inside where n · p <= d), `[m, axis, 0, 0]` (its m corners, the axis its corners are seen along) and
 * its corners seen along that axis (the normal's largest coordinate, so the polygon keeps its shape), two to a vec4.
 * Convex (1) when every corner lies on or inside every face's plane, to `RAY_POLY_CONVEX` of the size: its membership is
 * then its planes alone, and a ray's crossings the two ends of its span between them (no polygon test, so no ray slips
 * between two faces). The normal is Newell's (M. E. Newell, as given by F. Tampieri, "Newell's method for computing the
 * plane equation of a polygon", Graphics Gems III, 1992), well defined for any planar polygon, convex or not.
 */
function pack( faces : ReadonlyArray<PolyhedronFace> ) : Array<number> {
    const planes = faces.map( f => {
        const n : Triple = [0, 0, 0], c : Triple = [0, 0, 0], m = f.points.length;
        f.points.forEach( (p, i) => {
            const q = f.points[(i + 1) % m] ?? p;
            n[0] += (p[1] - q[1]) * (p[2] + q[2]); n[1] += (p[2] - q[2]) * (p[0] + q[0]); n[2] += (p[0] - q[0]) * (p[1] + q[1]);
            c[0] += p[0] / m; c[1] += p[1] / m; c[2] += p[2] / m;
        } );
        const l = Fdlibm.hypot( n[0], n[1], n[2] );
        if (!(l > 0)) throw new Error( "Canonical: a polyhedron's face has no area" );
        const u : Triple = [n[0] / l, n[1] / l, n[2] / l];
        return { n : u, d : u[0] * c[0] + u[1] * c[1] + u[2] * c[2] };
    } );
    const all = faces.flatMap( f => f.points );
    const size = Math.max( ...[0, 1, 2].map( k => Math.max( ...all.map( p => at( p, k ) ) ) - Math.min( ...all.map( p => at( p, k ) ) ) ) );
    const convex = planes.every( pl => all.every( p => pl.n[0] * p[0] + pl.n[1] * p[1] + pl.n[2] * p[2] - pl.d <= RAY_POLY_CONVEX * size ) );
    const out = [faces.length, convex ? 1 : 0, 0, 0];
    faces.forEach( (f, i) => {
        const pl = planes[i] ?? { n : [0, 0, 1], d : 0 }, a = pl.n.map( Math.abs ), axis = at( a, 0 ) >= at( a, 1 ) && at( a, 0 ) >= at( a, 2 ) ? 0 : at( a, 1 ) >= at( a, 2 ) ? 1 : 2;
        out.push( pl.n[0], pl.n[1], pl.n[2], pl.d, f.points.length, axis, 0, 0 );
        const flat = f.points.flatMap( p => seen( p, axis ) );
        if (flat.length % 4 != 0) flat.push( 0, 0 );
        out.push( ...flat );
    } );
    return out;
}

// a point seen along an axis: the two other coordinates, in the order that keeps the polygon's turn (y z, z x, x y)
function seen( p : ArrayLike<number>, axis : number ) : [number, number] {
    return axis == 0 ? [at( p, 1 ), at( p, 2 )] : axis == 1 ? [at( p, 2 ), at( p, 0 )] : [at( p, 0 ), at( p, 1 )];
}

// where the face after the face at o starts
function next( v : ArrayLike<number>, o : number ) : number {
    return o + 8 + 4 * Math.floor( (at( v, o + 4 ) + 1) / 2 );
}

// whether p, on the plane of the face at o, is inside its polygon: the crossings of the half-line along +u in the
// projection, the half-open rule (a corner on the half-line counts once)
function polygon( v : ArrayLike<number>, o : number, p : ArrayLike<number> ) : boolean {
    const n = at( v, o + 4 ), q = seen( p, at( v, o + 5 ) );
    let odd = false;
    for (let i = 0; i < n; i++) {
        const k = i + 1 == n ? 0 : i + 1;
        const ax = at( v, o + 8 + 2 * i ), ay = at( v, o + 9 + 2 * i ), bx = at( v, o + 8 + 2 * k ), by = at( v, o + 9 + 2 * k );
        if ((ay > q[1]) != (by > q[1]) && q[0] < ax + (bx - ax) * (q[1] - ay) / (by - ay)) odd = !odd;
    }
    return odd;
}

/**
 * The direction a polyhedron that is not convex casts its membership's half-line along: leaning on every axis by
 * unrelated amounts, so that it does not run along a face or an edge of the solids people make (on the axes, regular).
 */
const RAY_POLY_DIRECTION : Triple = [0.5773, 0.3141, 0.7541];

/**
 * Whether q is in the polyhedron whose numbers start at `start`: below every face's plane when it is convex; else the
 * parity of the faces the half-line from q along `RAY_POLY_DIRECTION` crosses (J. O'Rourke, "Computational Geometry in
 * C", 2nd ed., 1998, section 7.5). The shader's `rayPolyhedron` is this, line for line.
 */
function inside( v : ArrayLike<number>, start : number, q : ArrayLike<number> ) : boolean {
    const nf = at( v, start ), convex = at( v, start + 1 ) > 0.5, R = RAY_POLY_DIRECTION;
    let odd = false, o = start + 4;
    for (let f = 0; f < nf; f++) {
        const e = at( v, o ) * at( q, 0 ) + at( v, o + 1 ) * at( q, 1 ) + at( v, o + 2 ) * at( q, 2 ) - at( v, o + 3 );
        if (convex) { if (e > 0) return false; }
        else {
            const den = at( v, o ) * R[0] + at( v, o + 1 ) * R[1] + at( v, o + 2 ) * R[2];
            if (den != 0) {
                const t = -e / den;
                if (t > 0 && polygon( v, o, [at( q, 0 ) + t * R[0], at( q, 1 ) + t * R[1], at( q, 2 ) + t * R[2]] )) odd = !odd;
            }
        }
        o = next( v, o );
    }
    return convex || odd;
}

/** The most crossings a ray may have with a polyhedron: in and out when it is convex, else one a face. */
function maxHits( v : ArrayLike<number>, start : number ) : number {
    return at( v, start + 1 ) > 0.5 ? 2 : at( v, start );
}

/**
 * Every crossing of the ray o + t d with the polyhedron whose numbers start at `start` (formula frame). Convex: the span
 * of t below every plane (the largest t where the ray enters a plane's inside, the least where it leaves one: the slab
 * method of T. L. Kay, J. T. Kajiya, "Ray tracing complex scenes", SIGGRAPH 1986), its two ends, each on the face that
 * set it. Not convex: each face's plane where the ray meets it inside its polygon. The shader's `rayHitPolyhedron` is
 * this, line for line.
 */
function hits( v : ArrayLike<number>, start : number, o : ArrayLike<number>, d : ArrayLike<number>, out : Array<PolyhedronHit> ) : void {
    const nf = at( v, start ), convex = at( v, start + 1 ) > 0.5;
    let ta = -Infinity, tb = Infinity, fa = -1, fb = -1, k = start + 4;
    for (let f = 0; f < nf; f++) {
        const nx = at( v, k ), ny = at( v, k + 1 ), nz = at( v, k + 2 );
        const den = nx * at( d, 0 ) + ny * at( d, 1 ) + nz * at( d, 2 ), e = at( v, k + 3 ) - (nx * at( o, 0 ) + ny * at( o, 1 ) + nz * at( o, 2 ));
        if (convex) {
            if (Math.abs( den ) <= RAY_PARALLEL) { if (e < 0) return; }
            else {
                const t = e / den;
                if (den < 0) { if (t > ta) { ta = t; fa = f; } } else if (t < tb) { tb = t; fb = f; }
            }
        } else if (Math.abs( den ) > RAY_PARALLEL) {
            const t = e / den;
            if (polygon( v, k, [at( o, 0 ) + t * at( d, 0 ), at( o, 1 ) + t * at( d, 1 ), at( o, 2 ) + t * at( d, 2 )] )) out.push( { t, face : f, normal : [nx, ny, nz] } );
        }
        k = next( v, k );
    }
    if (!convex || fa < 0 || fb < 0 || ta > tb) return;
    const plane = ( f : number ) : Triple => { let m = start + 4; for (let i = 0; i < f; i++) m = next( v, m ); return [at( v, m ), at( v, m + 1 ), at( v, m + 2 )]; };
    out.push( { t : ta, face : fa, normal : plane( fa ) } );
    out.push( { t : tb, face : fb, normal : plane( fb ) } );
}

/** The shader's polyhedron functions: `rayPolyhedron( q, at )` (membership) and `rayHitPolyhedron( j, at, lo, ld )`. */
const GLSL = `
const vec3 RAY_POLY_DIRECTION = vec3( ${RAY_POLY_DIRECTION.map( x => String( x ) ).join( ", " )} );
int rayPolyNext( int o ) { return o + 2 + (int( uPreviewValues[o + 1].x ) + 1) / 2; }
bool rayPolygon( int o, vec3 p ) {
int n = int( uPreviewValues[o + 1].x ), axis = int( uPreviewValues[o + 1].y );
vec2 q = axis == 0 ? p.yz : axis == 1 ? p.zx : p.xy;
bool odd = false;
for (int i = 0; i < 4096; i++) {
    if (i >= n) break;
    int k = i + 1 == n ? 0 : i + 1;
    vec4 A = uPreviewValues[o + 2 + i / 2], B = uPreviewValues[o + 2 + k / 2];
    vec2 a = i - 2 * (i / 2) == 0 ? A.xy : A.zw, b = k - 2 * (k / 2) == 0 ? B.xy : B.zw;
    if ((a.y > q.y) != (b.y > q.y) && q.x < a.x + (b.x - a.x) * (q.y - a.y) / (b.y - a.y)) odd = !odd;
}
return odd;
}
bool rayPolyhedron( vec3 q, int at ) {
int nf = int( uPreviewValues[at].x );
bool convex = uPreviewValues[at].y > 0.5, odd = false;
int o = at + 1;
for (int f = 0; f < 4096; f++) {
    if (f >= nf) break;
    vec4 pl = uPreviewValues[o];
    float e = dot( pl.xyz, q ) - pl.w;
    if (convex) { if (e > 0.0) return false; }
    else {
        float den = dot( pl.xyz, RAY_POLY_DIRECTION );
        if (den != 0.0) { float t = -e / den; if (t > 0.0 && rayPolygon( o, q + t * RAY_POLY_DIRECTION )) odd = !odd; }
    }
    o = rayPolyNext( o );
}
return convex || odd;
}
void rayHitPolyhedron( int j, int at, vec3 lo, vec3 ld ) {
int nf = int( uPreviewValues[at].x );
bool convex = uPreviewValues[at].y > 0.5;
float ta = -RAY_UNBOUNDED, tb = RAY_UNBOUNDED;
int fa = -1, fb = -1, k = at + 1;
vec3 na = vec3( 0.0 ), nb = vec3( 0.0 );
for (int f = 0; f < 4096; f++) {
    if (f >= nf) break;
    vec4 pl = uPreviewValues[k];
    float den = dot( pl.xyz, ld ), e = pl.w - dot( pl.xyz, lo );
    if (convex) {
        if (abs( den ) <= RAY_PARALLEL) { if (e < 0.0) return; }
        else {
            float t = e / den;
            if (den < 0.0) { if (t > ta) { ta = t; fa = f; na = pl.xyz; } } else if (t < tb) { tb = t; fb = f; nb = pl.xyz; }
        }
    } else if (abs( den ) > RAY_PARALLEL) {
        float t = e / den;
        if (rayPolygon( k, lo + t * ld )) rayConsider( j, f, t, pl.xyz );
    }
    k = rayPolyNext( k );
}
if (!convex || fa < 0 || fb < 0 || ta > tb) return;
rayConsider( j, fa, ta, na );
rayConsider( j, fb, tb, nb );
}
`;

/**
 * Flat-faced solids, convex or not (#650, slice 3): the catalogue's polyhedra, pyramids and polygon prisms drawn by rays,
 * their numbers, membership and crossings, in TypeScript and GLSL, the same steps.
 */
export const CanonicalPolyhedron = Object.freeze( { RAY_POLY_DIRECTION, pack, inside, maxHits, hits, GLSL } );
