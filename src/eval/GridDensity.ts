import { NurbsSurfaceData } from "../core/Data.js";
import type { Point } from "../core/Data.js";
import { Analyze } from "./Analyze.js";
import { Modify } from "./Modify.js";
import type { KnotArray } from "../core/Data.js";

// The pieces per direction a patch is cut into before its bounds are taken: 4 roughly halves the cells of a sphere's
// or a torus's patch against 1 (measured on the primitives, #251), for 16 small bounds per patch.
const SUBDIVISIONS = 4;

/** One rational Bézier patch of a NURBS surface: its control net (homogeneous, as in `NurbsSurfaceData`) and the
 * rectangle of the surface's parameters it covers. */
export interface BezierPatch {
    /** The patch as a one-span NURBS surface, its knots clamped to `[u0, u1] x [v0, v1]`. */
    surface : NurbsSurfaceData;
    u0 : number; u1 : number; v0 : number; v1 : number;
}

/** The bounds on a rational Bézier patch's second derivatives, in its own parameters `[0, 1]^2`, after Zheng and
 * Sederberg (2000), with the inputs they rest on. */
export interface PatchBounds {
    /** The bounds on the homogeneous second derivatives in u, in u and v, and in v (Theorem 4's `Duu`, `Duv`, `Dvv`). */
    duu : number; duv : number; dvv : number;
    /** The smallest weight: a lower bound of the patch's denominator, which is a convex combination of the weights. */
    minWeight : number;
    /** The radius of the control points about `centre` (the paper's `r`). */
    radius : number;
    /** The origin the homogeneous points were taken about: the centre of the control points' box. Empty for the
     * affine bounds, which need none. */
    centre : Array<number>;
}

/** The spacing of a uniform grid over a patch, in the patch's own parameters `[0, 1]^2` and as a count of cells. */
export interface GridSpacing {
    /** The largest steps the bound allows, at most 1. */
    du : number; dv : number;
    /** The cells of the grid: `ceil(1 / du)` by `ceil(1 / dv)`. Their steps are at most `du`, `dv`. */
    nu : number; nv : number;
    /** The proven bound on the distance between the grid's triangles and the patch, at the grid's own steps
     * `1 / nu`, `1 / nv`: at most the `eps` asked for, and smaller where rounding up the cells left room. */
    error : number;
}

/** A box in camera space (a right-handed camera looking down -z, as in OpenGL and three.js). */
export interface CameraBox { min : Point; max : Point; }

/** A perspective projection's scale terms and the viewport in pixels. `a` and `b` are the projection matrix's
 * `P[0][0]` and `P[1][1]` (for three.js, `projectionMatrix.elements[0]` and `[5]`). */
export interface PixelView { a : number; b : number; width : number; height : number; }

// A number of a list, NaN past its ends (typed so with or without noUncheckedIndexedAccess).
function num( a : ArrayLike<number>, i : number ) : number {
    return a[i] ?? NaN;
}

// An element of a list; past its ends is a bug of this file, so it throws.
function el<T>( a : ReadonlyArray<T>, i : number ) : T {
    const x : T | undefined = a[i];
    if (x === undefined) throw new Error( "GridDensity: index " + String( i ) + " outside a list of " + String( a.length ) );
    return x;
}

// A control net as flat numbers: (p + 1) x (q + 1) homogeneous points of dim + 1 numbers, u first.
interface Net { p : number; q : number; dim : number; h : Float64Array; }

function netOf( s : NurbsSurfaceData ) : Net {
    const p = s.degreeU, q = s.degreeV, dim = el( el( s.controlPoints, 0 ), 0 ).length - 1;
    const h = new Float64Array( (p + 1) * (q + 1) * (dim + 1) );
    let k = 0;
    for (const row of s.controlPoints) for (const x of row) for (const y of x) h[k++] = y;
    if (k != h.length) throw new Error( "GridDensity: the control net is not (p + 1) x (q + 1)" );
    return { p : p, q : q, dim : dim, h : h };
}

// component k (dim for the weight) of the net's point (i, j)
function at( N : Net, i : number, j : number, k : number ) : number {
    return num( N.h, (i * (N.q + 1) + j) * (N.dim + 1) + k );
}

/**
 * A NURBS surface split into rational Bézier patches by inserting every inner knot until its multiplicity is the
 * degree. The surface's knot vectors must be clamped (an end knot repeated degree + 1 times), as every surface the
 * kernel makes is; the patches come row by row, u first.
 */
function bezierPatches( surface : NurbsSurfaceData ) : Array<BezierPatch> {
    let s = surface;
    for (const useV of [false, true]) {
        const p = useV ? s.degreeV : s.degreeU, knots = useV ? s.knotsV : s.knotsU;
        const mults = Analyze.knotMultiplicities( knots );
        // the slicing below needs p * spans + 1 control points: ends of multiplicity p + 1 exactly, inner knots at most p
        if (el( mults, 0 ).mult != p + 1 || el( mults, mults.length - 1 ).mult != p + 1)
            throw new Error( "GridDensity.bezierPatches: the surface's knots are not clamped (an end knot repeated exactly degree + 1 times)" );
        if (mults.slice( 1, -1 ).some( (m) => m.mult > p ))
            throw new Error( "GridDensity.bezierPatches: an inner knot is repeated more than the degree" );
        const insert : Array<number> = [];
        for (const m of mults.slice( 1, -1 )) for (let k = m.mult; k < p; k++) insert.push( m.knot );
        if (insert.length > 0) s = Modify.surfaceKnotRefine( s, insert, useV );
    }
    const p = s.degreeU, q = s.degreeV;
    const us = Analyze.knotMultiplicities( s.knotsU ).map( (m) => m.knot );
    const vs = Analyze.knotMultiplicities( s.knotsV ).map( (m) => m.knot );
    const clamped = (d : number, a : number, b : number) : KnotArray => [ ...new Array<number>( d + 1 ).fill( a ), ...new Array<number>( d + 1 ).fill( b ) ];
    const out : Array<BezierPatch> = [];
    for (let i = 0; i + 1 < us.length; i++) for (let j = 0; j + 1 < vs.length; j++) {
        const net = s.controlPoints.slice( i * p, i * p + p + 1 ).map( (row) => row.slice( j * q, j * q + q + 1 ).map( (x) => x.slice() ) );
        const u0 = el( us, i ), u1 = el( us, i + 1 ), v0 = el( vs, j ), v1 = el( vs, j + 1 );
        out.push( { surface : new NurbsSurfaceData( p, q, clamped( p, u0, u1 ), clamped( q, v0, v1 ), net ), u0 : u0, u1 : u1, v0 : v0, v1 : v1 } );
    }
    return out;
}

/**
 * The bounds on a rational Bézier patch's homogeneous second derivatives for a tolerance `eps` (Zheng and
 * Sederberg 2000, the tensor-product Bézier bounds after Theorem 4). With `w` the weights and `P` the control
 * points taken about the centre `c` of their box, and `r = max |P - c|`:
 * `Duu = p(p-1) max( |D2u(w (P - c))| + max(r - eps, 0) |D2u w| )`, `Dvv` likewise in v, and `Duv = p q max` of the
 * same sum over the mixed difference, each maximum taken over the net.
 *
 * Why the centre: the bound holds about any origin and its `r` term grows with the distance from it, so the
 * centre of the net keeps it small and makes the result independent of where the patch lies. When
 * `r <= eps < 2r` the paper drops the weight term, which `max(r - eps, 0)` does; `eps >= 2r` is `spacing`'s
 * business (one cell).
 *
 * @param patch a one-span surface (from `bezierPatches`)
 * @param eps the distance the grid must keep, in the surface's units
 */
function bounds( patch : NurbsSurfaceData, eps : number ) : PatchBounds {
    return boundsAbout( patch, eps, null );
}

// The same about a given origin and radius (a whole patch's, for its pieces: Theorem 4 needs one origin for a whole
// triangle, and a triangle of the grid may cross pieces), or about the net's own box centre when `about` is null.
function boundsAbout( patch : NurbsSurfaceData, eps : number, about : { c : Float64Array, r : number } | null ) : PatchBounds {
    const p = patch.degreeU, q = patch.degreeV;
    if (patch.knotsU.length != 2 * (p + 1) || patch.knotsV.length != 2 * (q + 1))
        throw new Error( "GridDensity.bounds: the surface is not a single Bézier patch" );
    const N = netOf( patch ), dim = N.dim;
    // the points and their box's centre
    const lo = new Float64Array( dim ).fill( Infinity ), hi = new Float64Array( dim ).fill( -Infinity );
    let minW = Infinity;
    for (let i = 0; i <= p; i++) for (let j = 0; j <= q; j++) {
        const w = at( N, i, j, dim );
        minW = Math.min( minW, w );
        for (let k = 0; k < dim; k++) { lo[k] = Math.min( num( lo, k ), at( N, i, j, k ) / w ); hi[k] = Math.max( num( hi, k ), at( N, i, j, k ) / w ); }
    }
    if (!(minW > 0)) throw new Error( "GridDensity.bounds: a weight is not positive" );
    const c = about != null ? about.c : lo.map( (x, k) => (x + num( hi, k )) / 2 );
    let r = 0;
    for (let i = 0; i <= p; i++) for (let j = 0; j <= q; j++) {
        let d2 = 0;
        for (let k = 0; k < dim; k++) { const d = at( N, i, j, k ) / at( N, i, j, dim ) - num( c, k ); d2 += d * d; }
        r = Math.max( r, Math.sqrt( d2 ) );
    }
    if (about != null) r = Math.max( r, about.r );
    const k0 = Math.max( r - eps, 0 );
    // |the point part| + k0 |the weight part| of a combination of homogeneous points about c, w (P - c) and w
    const size = (terms : Array<[number, number, number]>) : number => {
        let n2 = 0, sw = 0;
        for (const [i, j, f] of terms) sw += f * at( N, i, j, dim );
        for (let k = 0; k < dim; k++) {
            let sk = 0;
            for (const [i, j, f] of terms) sk += f * (at( N, i, j, k ) - at( N, i, j, dim ) * num( c, k ));
            n2 += sk * sk;
        }
        return Math.sqrt( n2 ) + k0 * Math.abs( sw );
    };
    let duu = 0, duv = 0, dvv = 0;
    for (let i = 0; i + 2 <= p; i++) for (let j = 0; j <= q; j++) duu = Math.max( duu, size( [[i, j, 1], [i + 1, j, -2], [i + 2, j, 1]] ) );
    for (let i = 0; i <= p; i++) for (let j = 0; j + 2 <= q; j++) dvv = Math.max( dvv, size( [[i, j, 1], [i, j + 1, -2], [i, j + 2, 1]] ) );
    for (let i = 0; i + 1 <= p; i++) for (let j = 0; j + 1 <= q; j++) duv = Math.max( duv, size( [[i, j, 1], [i + 1, j, -1], [i, j + 1, -1], [i + 1, j + 1, 1]] ) );
    return { duu : p * (p - 1) * duu, duv : p * q * duv, dvv : q * (q - 1) * dvv, minWeight : minW, radius : r, centre : Array.from( c ) };
}

/**
 * The spacing of a uniform grid, each cell cut into two right triangles, whose triangles stay within `eps` of a
 * rational Bézier patch (Zheng and Sederberg 2000, Theorem 4 and the step choice after it): the steps meet
 * `Duu du^2 + 2 Duv du dv + Dvv dv^2 <= 8 eps min w` with `du / dv = sqrt(Dvv / Duu)`, each at most 1; a step
 * held at 1 lets the other grow to the root of the same quadratic.
 *
 * @param patch a one-span surface (from `bezierPatches`)
 * @param eps the distance the grid must keep, in the surface's units (from `screenTolerance` for half a pixel)
 */
function spacing( patch : NurbsSurfaceData, eps : number ) : GridSpacing {
    if (!(eps > 0)) throw new Error( "GridDensity.spacing: eps must be positive" );
    const B = bounds( patch, eps );
    if (eps >= 2 * B.radius) return { du : 1, dv : 1, nu : 1, nv : 1, error : eps };
    // both bounds are proven; the grid takes the one that needs fewer cells. Each is taken over the patch cut in
    // SUBDIVISIONS x SUBDIVISIONS pieces, where the control nets hug the surface closer (Bernstein bounds converge
    // under subdivision, Lane and Riesenfeld, IEEE PAMI 2(1), 1980): a piece's bounds, in its own parameters,
    // are times SUBDIVISIONS^2 in the patch's, and the patch's bound is the largest of its pieces' (a triangle of
    // the grid may cross pieces: the sup over it is at most the largest, its least weight at least the least).
    const parts = pieces( patch, SUBDIVISIONS ), k2 = SUBDIVISIONS * SUBDIVISIONS;
    const over = (f : (s : NurbsSurfaceData) => PatchBounds) : PatchBounds => {
        const out = { duu : 0, duv : 0, dvv : 0, minWeight : Infinity, radius : 0, centre : [] as Array<number> };
        for (const s of parts) {
            const b = f( s );
            out.duu = Math.max( out.duu, k2 * b.duu ); out.duv = Math.max( out.duv, k2 * b.duv ); out.dvv = Math.max( out.dvv, k2 * b.dvv );
            out.minWeight = Math.min( out.minWeight, b.minWeight ); out.radius = Math.max( out.radius, b.radius );
        }
        return out;
    };
    // Zheng and Sederberg's pieces all about the patch's own centre and radius (one origin for any triangle), at eps
    // for the steps; their `error` comes from the same bounds at tolerance 0 (D grows as the tolerance shrinks, so
    // D(0) holds for any distance the grid is claimed to keep), capped by eps, which the steps already prove
    const about = { c : Float64Array.from( B.centre ), r : B.radius };
    const a = solve( over( (s) => boundsAbout( s, eps, about ) ), eps, over( (s) => boundsAbout( s, 0, about ) ) );
    const affine = over( (s) => affineBounds( s ) );
    const b = solve( affine, eps, affine );
    return b.nu * b.nv < a.nu * a.nv ? b : a;
}

// A Bézier patch cut in k x k equal pieces by knot insertion.
function pieces( patch : NurbsSurfaceData, k : number ) : Array<NurbsSurfaceData> {
    if (k <= 1) return [patch];
    let s = patch;
    for (const useV of [false, true]) {
        const knots = useV ? s.knotsV : s.knotsU, d = useV ? s.degreeV : s.degreeU;
        const a = num( knots, 0 ), b = num( knots, knots.length - 1 ), insert : Array<number> = [];
        for (let i = 1; i < k; i++) for (let r = 0; r < d; r++) insert.push( a + (b - a) * i / k );
        if (d > 0) s = Modify.surfaceKnotRefine( s, insert, useV );
    }
    return bezierPatches( s ).map( (x) => x.surface );
}

/**
 * Bounds on a rational Bézier patch's own second derivatives (of the point, not of its homogeneous form), in its
 * parameters `[0, 1]^2`, with `minWeight` 1 and `radius` 0: Theorem 4 of Zheng and Sederberg (2000) with the
 * denominator 1 is the bound of Filip, Magedson and Markot (1986) on these. Each second derivative times `w^3` is a
 * polynomial, `w^3 S_uu = w^2 X_uu - 2 w w_u X_u - w w_uu X + 2 w_u^2 X` and
 * `w^3 S_uv = w^2 X_uv - w w_u X_v - w w_v X_u - w w_uv X + 2 w_u w_v X` (X the homogeneous point part), written in
 * the Bernstein basis; the largest norm of its coefficients bounds it (a convex combination), and the least weight
 * cubed bounds `w^3` below.
 *
 * Why a second bound: the homogeneous one is loose where the weights vary in one direction and the points in the
 * other, a cylinder's side for one, whose `X_uv = w_u h` is not zero although the side is straight along v. The
 * point's own `S_uv` is zero there.
 */
function affineBounds( patch : NurbsSurfaceData ) : PatchBounds {
    const N = netOf( patch ), dim = N.dim;
    const X = Bern.of( N, 0, dim ), W = Bern.of( N, dim, 1 );
    let minW = Infinity;
    for (let i = 0; i <= N.p; i++) for (let j = 0; j <= N.q; j++) minW = Math.min( minW, at( N, i, j, dim ) );
    if (!(minW > 0)) throw new Error( "GridDensity.affineBounds: a weight is not positive" );
    const Xu = Bern.du( X ), Xv = Bern.dv( X ), Wu = Bern.du( W ), Wv = Bern.dv( W );
    const W2 = Bern.mul( W, W );
    const second = (Xab : Poly, Wab : Poly, Wa : Poly, Wb : Poly, Xa : Poly, Xb : Poly) : number => {
        // w^2 X_ab - w w_a X_b - w w_b X_a - w w_ab X + 2 w_a w_b X
        const terms = [
            Bern.mul( W2, Xab ),
            Bern.scale( Bern.mul( Bern.mul( W, Wa ), Xb ), -1 ),
            Bern.scale( Bern.mul( Bern.mul( W, Wb ), Xa ), -1 ),
            Bern.scale( Bern.mul( Bern.mul( W, Wab ), X ), -1 ),
            Bern.scale( Bern.mul( Bern.mul( Wa, Wb ), X ), 2 ) ];
        return Bern.maxNorm( Bern.sum( terms ) ) / (minW * minW * minW);
    };
    return { duu : second( Bern.du( Xu ), Bern.du( Wu ), Wu, Wu, Xu, Xu ),
        duv : second( Bern.dv( Xu ), Bern.dv( Wu ), Wu, Wv, Xu, Xv ),
        dvv : second( Bern.dv( Xv ), Bern.dv( Wv ), Wv, Wv, Xv, Xv ), minWeight : 1, radius : 0, centre : [] };
}

// The steps of Theorem 4 for a set of bounds, and the grid's error from the bounds `E` that hold for any distance.
function solve( B : PatchBounds, eps : number, E : PatchBounds ) : GridSpacing {
    const { duu, duv, dvv } = B, M = 8 * eps * B.minWeight;
    // the largest step t in one direction with the other step s fixed: a t^2 + 2 b s t + c s^2 <= M
    const other = (a : number, b : number, c : number, s : number) : number => {
        const rest = M - c * s * s;
        if (rest <= 0) return 0;
        if (a == 0) return b == 0 ? 1 : Math.min( 1, rest / (2 * b * s) );
        return Math.min( 1, (-b * s + Math.sqrt( b * b * s * s + a * rest )) / a );
    };
    let du : number, dv : number;
    if (duu > 0 && dvv > 0) {
        const s2 = 4 * eps * B.minWeight / (duu * dvv + duv * Math.sqrt( duu * dvv ));
        du = Math.sqrt( dvv * s2 ); dv = Math.sqrt( duu * s2 );
        if (du > 1) { du = 1; dv = other( dvv, duv, duu, 1 ); }
        else if (dv > 1) { dv = 1; du = other( duu, duv, dvv, 1 ); }
    } else if (duu == 0 && dvv == 0) {
        du = dv = duv == 0 ? 1 : Math.min( 1, Math.sqrt( 4 * eps * B.minWeight / duv ) );
    } else if (duu == 0) {
        // no bend along u: one cell across u, and v from the quadratic
        du = 1; dv = other( dvv, duv, 0, 1 );
    } else {
        dv = 1; du = other( duu, duv, 0, 1 );
    }
    if (!(du > 0 && dv > 0)) throw new Error( "GridDensity.spacing: no step meets the bound" );
    const nu = Math.ceil( 1 / du ), nv = Math.ceil( 1 / dv ), su = 1 / nu, sv = 1 / nv;
    const error = Math.min( eps, (E.duu * su * su + 2 * E.duv * su * sv + E.dvv * sv * sv) / (8 * E.minWeight) );
    return { du : du, dv : dv, nu : nu, nv : nv, error : error };
}

/**
 * The distance in object (camera) space that keeps every point of a box within half a pixel on screen under a
 * perspective projection (Xiong et al., ETER, 2023, section 4.1):
 * `eps = min( |z| tx / (A (1 + |x/z|) + tx), |z| ty / (B (1 + |y/z|) + ty) )`, with `tx = 1 / W`, `ty = 1 / H`
 * (half a pixel in clip space), the least `|z|` and the largest `|x/z|`, `|y/z|` over the box.
 *
 * Why it holds: a point at camera position `(x, y, z)` shows at `A x / -z` in clip space. Moved by a vector of
 * length at most `eps`, its `x / z` moves by at most `eps (1 + |x/z|) / (|z| - eps)`; asking `A` times that to be at
 * most `tx` gives the formula. Returns 0 when the box reaches the camera's plane (z >= 0): no distance is enough.
 *
 * Limits: a perspective projection centred on the view axis (no off-centre terms `P[0][2]`, `P[1][2]`, as a
 * jittered or asymmetric frustum has); an orthographic view needs its own formula.
 *
 * @param box the patch's box in camera space; the convex hull of its control points bounds it when the weights are positive
 * @param view the projection's scale terms and the viewport
 */
function screenTolerance( box : CameraBox, view : PixelView ) : number {
    const x0 = num( box.min, 0 ), y0 = num( box.min, 1 ), x1 = num( box.max, 0 ), y1 = num( box.max, 1 ), z1 = num( box.max, 2 );
    if (!(z1 < 0)) return 0;
    const zMin = -z1;
    // the largest |x / z| over the box: |x| largest and |z| smallest
    const xr = Math.max( Math.abs( x0 ), Math.abs( x1 ) ) / zMin, yr = Math.max( Math.abs( y0 ), Math.abs( y1 ) ) / zMin;
    const tx = 1 / view.width, ty = 1 / view.height;
    return Math.min( zMin * tx / (Math.abs( view.a ) * (1 + xr) + tx), zMin * ty / (Math.abs( view.b ) * (1 + yr) + ty) );
}

// A tensor-product polynomial in the Bernstein basis of degrees (m, n) over [0, 1]^2, with coefficients of d numbers,
// flat: coefficient (i, j) at ((i * (n + 1)) + j) * d.
interface Poly { m : number; n : number; d : number; c : Float64Array; }

const binom = (n : number, k : number) : number => {
    let r = 1;
    for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    return r;
};

const cf = (A : Poly, i : number, j : number, k : number) : number => num( A.c, (i * (A.n + 1) + j) * A.d + k );

// Polynomials in the Bernstein basis (Farin, Curves and Surfaces for CAGD, 5th ed., 2002, chapters 5 and 16: the
// derivative, the product and degree elevation of Bernstein forms).
const Bern = {
    // components [k0, k0 + d) of a control net
    of( N : Net, k0 : number, d : number ) : Poly {
        const c = new Float64Array( (N.p + 1) * (N.q + 1) * d );
        for (let i = 0; i <= N.p; i++) for (let j = 0; j <= N.q; j++) for (let k = 0; k < d; k++) c[(i * (N.q + 1) + j) * d + k] = at( N, i, j, k0 + k );
        return { m : N.p, n : N.q, d : d, c : c };
    },
    make( m : number, n : number, d : number, f : (i : number, j : number, k : number) => number ) : Poly {
        const c = new Float64Array( (m + 1) * (n + 1) * d );
        for (let i = 0; i <= m; i++) for (let j = 0; j <= n; j++) for (let k = 0; k < d; k++) c[(i * (n + 1) + j) * d + k] = f( i, j, k );
        return { m : m, n : n, d : d, c : c };
    },
    du( A : Poly ) : Poly {
        if (A.m == 0) return Bern.make( 0, A.n, A.d, () => 0 );
        return Bern.make( A.m - 1, A.n, A.d, (i, j, k) => A.m * (cf( A, i + 1, j, k ) - cf( A, i, j, k )) );
    },
    dv( A : Poly ) : Poly {
        if (A.n == 0) return Bern.make( A.m, 0, A.d, () => 0 );
        return Bern.make( A.m, A.n - 1, A.d, (i, j, k) => A.n * (cf( A, i, j + 1, k ) - cf( A, i, j, k )) );
    },
    // the product; one of the two may be scalar (d = 1)
    mul( A : Poly, B : Poly ) : Poly {
        const m = A.m + B.m, n = A.n + B.n, d = Math.max( A.d, B.d );
        return Bern.make( m, n, d, (i, j, k) => {
            let s = 0;
            for (let a = Math.max( 0, i - B.m ); a <= Math.min( A.m, i ); a++) for (let b = Math.max( 0, j - B.n ); b <= Math.min( A.n, j ); b++) {
                const f = binom( A.m, a ) * binom( B.m, i - a ) / binom( m, i ) * binom( A.n, b ) * binom( B.n, j - b ) / binom( n, j );
                s += f * cf( A, a, b, A.d == 1 ? 0 : k ) * cf( B, i - a, j - b, B.d == 1 ? 0 : k );
            }
            return s;
        } );
    },
    scale( A : Poly, f : number ) : Poly { return { m : A.m, n : A.n, d : A.d, c : A.c.map( (y) => f * y ) }; },
    // raised to degrees (M, N) >= (m, n)
    elevate( A : Poly, M : number, N : number ) : Poly {
        return Bern.make( M, N, A.d, (i, j, k) => {
            let s = 0;
            for (let a = Math.max( 0, i - (M - A.m) ); a <= Math.min( A.m, i ); a++) for (let b = Math.max( 0, j - (N - A.n) ); b <= Math.min( A.n, j ); b++)
                s += binom( A.m, a ) * binom( M - A.m, i - a ) / binom( M, i ) * binom( A.n, b ) * binom( N - A.n, j - b ) / binom( N, j ) * cf( A, a, b, k );
            return s;
        } );
    },
    sum( terms : Array<Poly> ) : Poly {
        const M = Math.max( ...terms.map( (t) => t.m ) ), N = Math.max( ...terms.map( (t) => t.n ) );
        const up = terms.map( (t) => Bern.elevate( t, M, N ) ), d = el( up, 0 ).d;
        return Bern.make( M, N, d, (i, j, k) => up.reduce( (s, t) => s + cf( t, i, j, k ), 0 ) );
    },
    // the largest norm of the coefficients: a bound on the polynomial's norm over [0, 1]^2
    maxNorm( A : Poly ) : number {
        let best = 0;
        for (let i = 0; i <= A.m; i++) for (let j = 0; j <= A.n; j++) {
            let n2 = 0;
            for (let k = 0; k < A.d; k++) n2 += cf( A, i, j, k ) * cf( A, i, j, k );
            best = Math.max( best, Math.sqrt( n2 ) );
        }
        return best;
    },
};

/**
 * The proven grid density of a rational Bézier patch (#251): the spacing of a uniform grid whose triangles stay within
 * a given distance of the surface, and the distance in object space that keeps a patch within half a pixel on screen.
 * The kernel part of the exact view (milestone 5, `docs/research/exact-view.md`); it needs no GPU.
 *
 * The grid bound is Zheng and Sederberg's, "Estimating tessellation parameter intervals for rational curves and
 * surfaces", ACM Transactions on Graphics 19(1), 2000, Theorem 4 and its Bézier bounds: on a right triangle with legs
 * `du`, `dv`, the linear interpolant of the surface stays within `eps` of it when
 * `Duu du^2 + 2 Duv du dv + Dvv dv^2 <= 8 eps min w`. It extends to rational patches the bound of Filip, Magedson and
 * Markot, "Surface algorithms using bounds on derivatives", Computer Aided Geometric Design 3(4), 1986.
 *
 * What is bounded: the distance between each triangle and the piece of surface over it, both ways (every point of
 * either within `error` of the other). Zheng and Sederberg compare the surface with the triangle under a
 * fractional-linear parameterization (their equation 10), not with the triangle's point at the same (u, v), so for
 * a rational patch the distance at equal parameters can be larger; the affine bound (denominator 1) bounds that too.
 *
 * The screen bound is Xiong, Lu, Chen, Zhu, Zeng and Liu, "ETER: Elastic Tessellation for Real-Time Pixel-Accurate
 * Rendering of Large-Scale NURBS Models", ACM Transactions on Graphics 42(4), article 133, 2023, section 4.1.
 *
 * The split into Bézier patches is knot insertion (Piegl and Tiller, The NURBS Book, 2nd ed., 1997, section 5.3),
 * in double precision.
 */
export const GridDensity = { bezierPatches, bounds, affineBounds, spacing, screenTolerance };
