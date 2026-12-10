// The values that travel on wires, as numbers, and the data to draw them (#175). `Graph` compiles a document into
// definitions (a curve as its kind and expressions, a surface as its control points, a mesh as the solid it meshes and the
// maps applied to it); this class evaluates a definition once the parameters are known: a curve's point at t, its exact
// NURBS, a polyline within a tolerance for drawing, a surface's triangles within a tolerance, a plane's unit square axes.
//
// Everything here is display output or a readout. A polyline or a triangle is never read back by a node, a feature or the
// model: the exact definition stays the truth (AGENTS.md, "exact geometry first"), and `exact` gives it for whoever needs
// to follow a wired curve exactly (#217).
import { Expr } from "./Expr.js";
import type { ModelValue } from "./Model.js";
import { Eval } from "../eval/Eval.js";
import { Make } from "../eval/Make.js";
import { NurbsCurveData, NurbsSurfaceData } from "../core/Data.js";
import type { Point } from "../core/Data.js";
import { TriMesh } from "../solid/TriMesh.js";
import { Fdlibm } from "../core/Fdlibm.js";

/** A point whose coordinates are numbers or expressions over the model's parameters. */
export type WirePoint = [ModelValue, ModelValue, ModelValue];

/**
 * A curve as the compiler holds it: its kind and, for each kind, what it is made of. A function has an expression per
 * coordinate in its variable; a line its end points; an arc or a circle its plane (a point and two unit axes at right
 * angles), radius and the angles it runs between in degrees (a circle from 0 to 360); a NURBS curve its degree, knots and
 * control points (weights, when rational, are numbers).
 */
export type WireCurve =
    | { kind : "function", variable : string, x : ModelValue, y : ModelValue, z : ModelValue }
    | { kind : "line", from : WirePoint, to : WirePoint }
    | { kind : "arc" | "circle", plane : { origin : WirePoint, x : WirePoint, y : WirePoint }, radius : ModelValue, from : ModelValue, to : ModelValue }
    | { kind : "nurbs", degree : number, knots : Array<number>, points : Array<WirePoint>, weights : Array<number> | null };

/** A surface as the compiler holds it: degrees, numeric knots, control points (numbers or expressions) and, when rational, weights. */
export interface WireSurface {
    degreeU : number;
    degreeV : number;
    knotsU : Array<number>;
    knotsV : Array<number>;
    points : Array<Array<WirePoint>>;
    weights : Array<Array<number>> | null;
}

/** A plane as written: a point and two directions, which `plane` makes unit and square. */
export interface WirePlaneDefinition { origin : WirePoint, x : WirePoint, y : WirePoint }

/** The values of the model's parameters, by name. */
export type WireParams = { [name : string] : number };

/** A curve as an exact NURBS curve, in the form a document writes one: control points and a weight for each. */
export interface WireNurbs { degree : number, knots : Array<number>, points : Array<Array<number>>, weights : Array<number> }

/** A surface as an exact NURBS surface, in the form a document writes one. */
export interface WireNurbsSurface { degreeU : number, degreeV : number, knotsU : Array<number>, knotsV : Array<number>, points : Array<Array<Array<number>>>, weights : Array<Array<number>> }

/** A plane with its three unit axes at right angles to each other, z = x × y. */
export interface WireFrame { origin : Array<number>, x : Array<number>, y : Array<number>, z : Array<number> }

/** A polyline to draw: the vertices as x, y, z, and the largest distance measured between the curve and the polyline. */
export interface WirePolyline { points : Float32Array, deviation : number }

/** Triangles to draw for a surface, with its boundary as polylines and the largest distance measured from the surface. */
export interface WireTriangles { pos : Float32Array, idx : Uint32Array, loops : Array<Float32Array>, deviation : number }

/** The tolerance, in millimetres, below which a request is raised to this: a smaller one asks for more points than are worth drawing. */
const MIN_TOLERANCE = 0.001;
/** How many segments a curve other than a line starts from before they are split where the curve leaves its chord. */
const START_SEGMENTS = 8;
/** How many times a segment may be halved: no segment is shorter than 2^-20 of the parameter range. */
const MAX_LEVELS = 20;
/** The most vertices a polyline may have: a request for a tiny tolerance on a long curve stops here, and says how far it got. */
const MAX_VERTICES = 65536;
/** How many points inside a segment its distance from the curve is measured at (the segment's tenths). */
const INTERIOR = 9;
/** The most cells a surface's grid has in each direction. */
const MAX_CELLS = 256;
/** The sine below which a plane's two directions are taken to lie along each other. */
const PARALLEL = 1e-9;
/**
 * The relative change below which making a plane's axes unit and square is only floating point rounding, not a correction of
 * what was written: an axis whose length is within this of 1, and a y whose part along x is within this of its length, are taken
 * as written (`[0.6, 0.8, 0]` and `[Math.SQRT1_2, Math.SQRT1_2, 0]` are unit, to the last place or two of a double).
 */
const AS_WRITTEN = 1e-12;
/** The longest span of an arc given an exact NURBS form here, in degrees: a full turn. */
const FULL_TURN = 360;

// a number in words: at most 6 significant digits, without trailing zeros
const round = ( v : number ) : string => String( Number( v.toPrecision( 6 ) ) );

// a number as written, or an expression evaluated at the parameters
const num = ( v : ModelValue, params : WireParams ) : number => typeof v == "number" ? v : Expr.evaluate( v, params );
const point = ( p : WirePoint, params : WireParams ) : Array<number> => [num( p[0], params ), num( p[1], params ), num( p[2], params )];
const sub3 = ( a : ArrayLike<number>, b : ArrayLike<number> ) : Array<number> => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot3 = ( a : ArrayLike<number>, b : ArrayLike<number> ) : number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross3 = ( a : ArrayLike<number>, b : ArrayLike<number> ) : Array<number> => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// the distance from a point to the segment [a, b]
const toSegment = ( p : ArrayLike<number>, a : ArrayLike<number>, b : ArrayLike<number> ) : number => {
    const ab = sub3( b, a ), ap = sub3( p, a ), len2 = dot3( ab, ab );
    const s = len2 == 0 ? 0 : Math.max( 0, Math.min( 1, dot3( ap, ab ) / len2 ) );
    return Fdlibm.hypot( ap[0] - s * ab[0], ap[1] - s * ab[1], ap[2] - s * ab[2] );
};

// the distance from a point to the triangle abc: the closest point by the regions of the triangle (Ericson, "Real-Time
// Collision Detection", Morgan Kaufmann, 2005, section 5.1.5)
const toTriangle = ( p : ArrayLike<number>, a : ArrayLike<number>, b : ArrayLike<number>, c : ArrayLike<number> ) : number => {
    const ab = sub3( b, a ), ac = sub3( c, a ), ap = sub3( p, a );
    const d1 = dot3( ab, ap ), d2 = dot3( ac, ap );
    const at = ( q : ArrayLike<number> ) => Fdlibm.hypot( p[0] - q[0], p[1] - q[1], p[2] - q[2] );
    if (d1 <= 0 && d2 <= 0) return at( a );
    const bp = sub3( p, b ), d3 = dot3( ab, bp ), d4 = dot3( ac, bp );
    if (d3 >= 0 && d4 <= d3) return at( b );
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return at( [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]] ); }
    const cp = sub3( p, c ), d5 = dot3( ab, cp ), d6 = dot3( ac, cp );
    if (d6 >= 0 && d5 <= d6) return at( c );
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return at( [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]] ); }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
        const w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
        return at( [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])] );
    }
    const denom = 1 / (va + vb + vc), v = vb * denom, w = vc * denom;
    return at( [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w] );
};

const pack = ( pts : Array<Array<number>> ) : Float32Array => {
    const out = new Float32Array( pts.length * 3 );
    pts.forEach( ( q, i ) => { out[3 * i] = q[0]; out[3 * i + 1] = q[1]; out[3 * i + 2] = q[2]; } );
    return out;
};

/** Values of the wires' types as numbers, and the polylines and triangles to draw them. */
export class WireValues {

    /**
     * The point of a curve at t from 0 to 1, as a pipe or a sweep samples it (the numeric twin of the compiler's sampling): a
     * function by its three expressions with its variable bound to t; a line from + t (to - from); an arc or a circle at the
     * angle a0 + t (a1 - a0) degrees, origin + r cos(angle) x + r sin(angle) y; a NURBS curve over the knots from u = k[p] to
     * u = k[m - p] by its basis functions (Piegl and Tiller, "The NURBS Book", Springer, 1997, algorithms A2.1, A2.2 and
     * the rational form of section 4.2).
     */
    public static pointAt( curve : WireCurve, t : number, params : WireParams ) : Array<number> {
        return WireValues.sampler( curve, params )( t );
    }

    /** A tolerance as it is used: at least 0.001 mm, so a request cannot ask for more points than are worth drawing. */
    public static tolerance( t : number ) : number {
        return Math.max( t, MIN_TOLERANCE );
    }

    // the curve's numbers resolved once, then its point at each t
    private static sampler( c : WireCurve, params : WireParams ) : ( t : number ) => Array<number> {
        switch (c.kind) {
            case "function": {
                // the variable stands for t inside the expressions, whatever a parameter of that name is
                const scope : WireParams = { ...params }, e = [c.x, c.y, c.z];
                return t => { scope[c.variable] = t; return e.map( x => num( x, scope ) ); };
            }
            case "line": {
                const a = point( c.from, params ), b = point( c.to, params );
                return t => [0, 1, 2].map( i => a[i] + t * (b[i] - a[i]) );
            }
            case "arc": case "circle": {
                const o = point( c.plane.origin, params ), x = point( c.plane.x, params ), y = point( c.plane.y, params );
                const r = num( c.radius, params ), a0 = num( c.from, params ), a1 = num( c.to, params );
                return t => {
                    const angle = (a0 + t * (a1 - a0)) * Math.PI / 180;
                    const A = r * Fdlibm.cos( angle ), B = r * Fdlibm.sin( angle );
                    return [0, 1, 2].map( i => o[i] + A * x[i] + B * y[i] );
                };
            }
            case "nurbs": {
                const p = c.degree, k = c.knots, m = k.length - 1, P = c.points.map( q => point( q, params ) );
                return t => {
                    const u = k[p] + t * (k[m - p] - k[p]);
                    const span = Eval.knotSpan( p, u, k );
                    const N = Eval.basisFunctionsGivenKnotSpanIndex( span, u, p, k );
                    const w = N.map( ( b, j ) => b * (c.weights?.[span - p + j] ?? 1) );
                    const S = w.reduce( ( a, b ) => a + b, 0 );
                    return [0, 1, 2].map( axis => w.reduce( ( acc, wj, j ) => wj == 0 ? acc : acc + wj / S * P[span - p + j][axis], 0 ) );
                };
            }
        }
    }

    /**
     * A curve as the exact NURBS curve it is, in the form a document writes one (control points and a weight each); `null` for
     * a function, which is not a NURBS curve. A line is of degree 1. An arc or a circle is the rational quadratic of
     * `Make.arc` (Piegl and Tiller, "The NURBS Book", Springer, 1997, algorithm A7.1) on its unit square axes, one piece per
     * quarter turn at most; an arc that runs the other way round has its second axis turned over, so the angles still
     * increase. A NURBS curve is given as written (control points not through homogeneous coordinates and back), with
     * weights of 1 where it has none. An arc that runs over more than a full turn has no such form here: it is refused.
     */
    public static exact( c : WireCurve, params : WireParams ) : WireNurbs | null {
        switch (c.kind) {
            case "function": return null;
            case "line": return { degree : 1, knots : [0, 0, 1, 1], points : [point( c.from, params ), point( c.to, params )], weights : [1, 1] };
            case "nurbs": return { degree : c.degree, knots : c.knots.slice(), points : c.points.map( q => point( q, params ) ), weights : c.weights != null ? c.weights.slice() : c.points.map( () => 1 ) };
            case "arc": case "circle": {
                const o = point( c.plane.origin, params ), x = point( c.plane.x, params ), y = point( c.plane.y, params );
                const r = num( c.radius, params ), a0 = num( c.from, params ), a1 = num( c.to, params );
                const span = a1 - a0;
                if (Math.abs( span ) > FULL_TURN) throw new Error( `an arc that runs over ${Math.abs( span )} degrees, more than a full turn, has no exact NURBS form; use a circle, or arcs of at most 360 degrees` );
                // no extent: the curve stays at one point
                if (span == 0) {
                    const q = [0, 1, 2].map( i => o[i] + r * Fdlibm.cos( a0 * Math.PI / 180 ) * x[i] + r * Fdlibm.sin( a0 * Math.PI / 180 ) * y[i] );
                    return { degree : 1, knots : [0, 0, 1, 1], points : [q, q.slice()], weights : [1, 1] };
                }
                // running the other way: the second axis turned over and the angles negated give the same points, increasing
                const back = span < 0, rad = ( d : number ) => d * Math.PI / 180;
                const yy = back ? y.map( v => -v ) : y;
                const d = Make.arc( o, x, yy, r, rad( back ? -a0 : a0 ), rad( back ? -a1 : a1 ) );
                return { degree : d.degree, knots : d.knots.slice(), points : Eval.dehomogenize1d( d.controlPoints ), weights : Eval.weight1d( d.controlPoints ) };
            }
        }
    }

    /**
     * `exact` as the kernel's curve data (homogeneous control points), or `null` for a function: what an operation that follows
     * a wired curve exactly takes (#217).
     */
    public static nurbs( c : WireCurve, params : WireParams ) : NurbsCurveData | null {
        const e = WireValues.exact( c, params );
        return e == null ? null : new NurbsCurveData( e.degree, e.knots, Eval.homogenize1d( e.points, e.weights ) );
    }

    /**
     * A function curve's expressions with the parameters' values written in, the variable kept: what the document's numbers
     * make of it. A name that is the variable stands for t, not for a parameter of that name.
     */
    public static functions( c : Extract<WireCurve, { kind : "function" }>, params : WireParams ) : { variable : string, x : ModelValue, y : ModelValue, z : ModelValue } {
        const written = ( v : ModelValue ) : ModelValue => typeof v == "number" ? v
            : v.replace( /(?<![A-Za-z0-9_.])[A-Za-z_][A-Za-z0-9_]*/g, w => w != c.variable && Object.prototype.hasOwnProperty.call( params, w ) ? (params[w] < 0 ? `(${params[w]})` : String( params[w] )) : w );
        return { variable : c.variable, x : written( c.x ), y : written( c.y ), z : written( c.z ) };
    }

    /**
     * A surface as the exact NURBS surface it is, in the form a document writes one: control points resolved, and a weight
     * each (1 where it has none).
     */
    public static surface( s : WireSurface, params : WireParams ) : WireNurbsSurface {
        return { degreeU : s.degreeU, degreeV : s.degreeV, knotsU : s.knotsU.slice(), knotsV : s.knotsV.slice(),
            points : s.points.map( row => row.map( q => point( q, params ) ) ),
            weights : s.weights != null ? s.weights.map( row => row.slice() ) : s.points.map( row => row.map( () => 1 ) ) };
    }

    /**
     * What making a plane unit and square (`plane`) changed in what was written, in words, or null when it changed nothing
     * beyond rounding (`AS_WRITTEN`): an x or a y that was not unit long, and a y that was not at right angles to x (the angle it
     * was at, in degrees). The owner's decision of 2026-12-01 on #175: a plane is still made square, and says so. A plane that has
     * no frame (x of no length, y along x) is refused by `plane`, not described here.
     */
    public static planeChanges( p : WirePlaneDefinition, params : WireParams ) : string | null {
        const x = point( p.x, params ), y = point( p.y, params );
        const lx = Fdlibm.hypot( x[0], x[1], x[2] ), ly = Fdlibm.hypot( y[0], y[1], y[2] );
        if (lx == 0 || ly == 0) return null;
        const said : Array<string> = [];
        const cos = dot3( x, y ) / (lx * ly);
        if (Math.abs( cos ) > AS_WRITTEN) {
            // an angle within 6 digits of 90° is still off it (|cos| > AS_WRITTEN): said with the digits that show it
            const deg = Fdlibm.acos( Math.max( -1, Math.min( 1, cos ) ) ) * 180 / Math.PI, shown = round( deg ) == "90" ? String( deg ) : round( deg );
            said.push( `its y axis was at ${shown}° to its x axis and was turned to 90°` );
        }
        if (Math.abs( lx - 1 ) > AS_WRITTEN) said.push( `its x axis was ${round( lx )} long and was made 1 long` );
        if (Math.abs( ly - 1 ) > AS_WRITTEN) said.push( `its y axis was ${round( ly )} long and was made 1 long` );
        return said.length == 0 ? null : `the plane was made square: ${said.join( "; " )}`;
    }

    /**
     * A plane with unit axes at right angles and z = x × y: x made unit, y less its part along x made unit (Gram-Schmidt,
     * the form that stays well conditioned while the two directions are not nearly parallel). A plane whose x has no length, or
     * whose y lies along x, has no frame and is refused with the reason.
     */
    public static plane( p : WirePlaneDefinition, params : WireParams ) : WireFrame {
        const o = point( p.origin, params ), x = point( p.x, params ), y = point( p.y, params );
        const lx = Fdlibm.hypot( x[0], x[1], x[2] );
        if (lx == 0) throw new Error( "its x axis has no length" );
        const ex = x.map( v => v / lx ), d = dot3( y, ex );
        const yp = y.map( ( v, i ) => v - d * ex[i] ), ly = Fdlibm.hypot( yp[0], yp[1], yp[2] );
        if (ly <= PARALLEL * Fdlibm.hypot( y[0], y[1], y[2] )) throw new Error( "its y axis lies along its x axis" );
        const ey = yp.map( v => v / ly );
        return { origin : o, x : ex, y : ey, z : cross3( ex, ey ) };
    }

    /**
     * A polyline within `tolerance` (mm, at least 0.001) of a curve, for drawing. It samples the same parameter t that pipes and
     * sweeps sample, starting from 8 segments (1 for a line) and halving, level by level, every segment whose distance from the
     * curve, measured at the 9 points inside it at the tenths of its parameter range, is more than the tolerance; it stops at
     * 20 levels and at 65 536 vertices (when they run out, the farthest segments of the last level are halved first).
     * `deviation` is the largest such distance left, measured in 64-bit numbers before the vertices are packed as 32-bit floats
     * (which moves a vertex by at most half a float's last place).
     */
    public static polyline( curve : WireCurve, params : WireParams, tolerance : number ) : WirePolyline {
        const tol = WireValues.tolerance( tolerance ), at = WireValues.sampler( curve, params );
        const n = curve.kind == "line" ? 1 : START_SEGMENTS;
        // a segment: the parameters and points at its ends, and the largest distance of the curve from it at the tenths of its range
        interface Segment { t0 : number, p0 : Array<number>, t1 : number, p1 : Array<number>, dev : number }
        const segment = ( t0 : number, p0 : Array<number>, t1 : number, p1 : Array<number> ) : Segment => {
            let dev = 0;
            for (let k = 1; k <= INTERIOR; k++) dev = Math.max( dev, toSegment( at( t0 + (t1 - t0) * k / (INTERIOR + 1) ), p0, p1 ) );
            return { t0 : t0, p0 : p0, t1 : t1, p1 : p1, dev : dev };
        };
        const ends = Array.from( { length : n + 1 }, ( _, i ) => at( i / n ) );
        let segments = Array.from( { length : n }, ( _, i ) => segment( i / n, ends[i], (i + 1) / n, ends[i + 1] ) );
        // every segment too far from the curve is halved, level by level, so that when the vertices run out the whole curve has
        // been refined as evenly as it could be; within the last level the farthest segments go first
        for (let level = 0; level < MAX_LEVELS; level++) {
            const far = segments.map( ( s, i ) => i ).filter( i => segments[i].dev > tol );
            const room = MAX_VERTICES - (segments.length + 1);
            if (far.length == 0 || room <= 0) break;
            const split = new Set<number>( far.length <= room ? far : far.sort( ( a, b ) => segments[b].dev - segments[a].dev || a - b ).slice( 0, room ) );
            const next : Array<Segment> = [];
            segments.forEach( ( s, i ) => {
                if (!split.has( i )) { next.push( s ); return; }
                const tm = (s.t0 + s.t1) / 2, pm = at( tm );
                next.push( segment( s.t0, s.p0, tm, pm ), segment( tm, pm, s.t1, s.p1 ) );
            } );
            segments = next;
        }
        const out = [segments[0].p0, ...segments.map( s => s.p1 )];
        return { points : pack( out ), deviation : segments.reduce( ( m, s ) => Math.max( m, s.dev ), 0 ) };
    }

    /**
     * Triangles within `tolerance` (mm, at least 0.001) of a surface, for drawing: a uniform grid over its knot range, from one
     * cell, doubled in both directions (up to 256 cells each) until the surface at every cell's centre is within the tolerance of
     * the cell's two triangles (the diagonal that is shorter). Its boundary is the grid's border, four polylines (an untrimmed
     * surface's only loop). `deviation` is the largest centre distance left, measured in 64-bit numbers.
     */
    public static tessellate( s : WireSurface, params : WireParams, tolerance : number ) : WireTriangles {
        const tol = WireValues.tolerance( tolerance );
        const data = new NurbsSurfaceData( s.degreeU, s.degreeV, s.knotsU, s.knotsV, Eval.homogenize2d( s.points.map( row => row.map( q => point( q, params ) ) ), s.weights ) );
        const u0 = s.knotsU[s.degreeU], u1 = s.knotsU[s.knotsU.length - 1 - s.degreeU], v0 = s.knotsV[s.degreeV], v1 = s.knotsV[s.knotsV.length - 1 - s.degreeV];
        const at = ( u : number, v : number ) : Array<number> => Eval.rationalSurfacePoint( data, u, v );
        for (let n = 1; ; n *= 2) {
            const grid : Array<Array<Array<number>>> = [];
            for (let i = 0; i <= n; i++) { const row : Array<Array<number>> = []; for (let j = 0; j <= n; j++) row.push( at( u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * j / n ) ); grid.push( row ); }
            // the two triangles of a cell, split along its shorter diagonal
            const cell = ( i : number, j : number ) : Array<Array<number>> => {
                const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
                const ac = sub3( c, a ), bd = sub3( d, b );
                return dot3( ac, ac ) <= dot3( bd, bd ) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
            };
            let deviation = 0;
            for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
                const t = cell( i, j ), m = at( u0 + (u1 - u0) * (i + 0.5) / n, v0 + (v1 - v0) * (j + 0.5) / n );
                deviation = Math.max( deviation, Math.min( toTriangle( m, t[0], t[1], t[2] ), toTriangle( m, t[3], t[4], t[5] ) ) );
            }
            if (deviation > tol && n < MAX_CELLS) continue;
            // the vertices of the grid, the triangles of each cell, the border
            const pos = pack( grid.flat() ), idx = new Uint32Array( 6 * n * n ), at2 = ( i : number, j : number ) => i * (n + 1) + j;
            let q = 0;
            for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
                const a = at2( i, j ), b = at2( i + 1, j ), c = at2( i + 1, j + 1 ), d = at2( i, j + 1 );
                const ac = sub3( grid[i + 1][j + 1], grid[i][j] ), bd = sub3( grid[i][j + 1], grid[i + 1][j] );
                const tri = dot3( ac, ac ) <= dot3( bd, bd ) ? [a, b, c, a, c, d] : [a, b, d, b, c, d];
                for (const k of tri) idx[q++] = k;
            }
            const along = ( f : ( k : number ) => Array<number> ) : Float32Array => pack( Array.from( { length : n + 1 }, ( _, k ) => f( k ) ) );
            const loops = [along( k => grid[k][0] ), along( k => grid[n][k] ), along( k => grid[n - k][n] ), along( k => grid[0][n - k] )];
            return { pos : pos, idx : idx, loops : loops, deviation : deviation };
        }
    }

    /**
     * A mesh with the affine maps of the transforms it went through applied, in order (each map's rows `[a b c t]`, entries
     * numbers or expressions over the parameters): the image of every vertex, exactly as the arithmetic gives it. A map that
     * mirrors turns the triangles over, so they still face outward.
     */
    public static mapped( mesh : TriMesh, maps : Array<Array<Array<ModelValue>>>, params : WireParams ) : TriMesh {
        let vertices = mesh.vertices;
        let mirrored = false;
        for (const m of maps) {
            const R = m.map( row => row.map( v => num( v, params ) ) );
            vertices = vertices.map( v => [0, 1, 2].map( i => R[i][0] * v[0] + R[i][1] * v[1] + R[i][2] * v[2] + R[i][3] ) );
            const det = R[0][0] * (R[1][1] * R[2][2] - R[1][2] * R[2][1]) - R[0][1] * (R[1][0] * R[2][2] - R[1][2] * R[2][0]) + R[0][2] * (R[1][0] * R[2][1] - R[1][1] * R[2][0]);
            if (det < 0) mirrored = !mirrored;
        }
        const out = new TriMesh();
        out.vertices = vertices.map( v => v.slice() as Point );
        out.triangles = mesh.triangles.map( t => mirrored ? [t[0], t[2], t[1]] : t.slice() );
        return out;
    }

    /** A mesh as the arrays a viewer takes: positions and triangle corners. */
    public static triangles( mesh : TriMesh ) : { pos : Float32Array, idx : Uint32Array } {
        const idx = new Uint32Array( mesh.triangles.length * 3 );
        mesh.triangles.forEach( ( t, i ) => { idx[3 * i] = t[0]; idx[3 * i + 1] = t[1]; idx[3 * i + 2] = t[2]; } );
        return { pos : pack( mesh.vertices ), idx : idx };
    }
}
