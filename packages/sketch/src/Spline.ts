// The spline of a sketch (#415): the smooth curve through its points, as a solved sketch gives it. Its curve is the
// kernel's `Fit.throughPoints`, the same function the curve node through points uses (#181), so the sketch, the region
// a profile node builds from and that node all see one curve for the same points.
//
// A spline drawn `through` points passes through each of them in order. At an end tied by `tangent` to a segment or an
// arc ending there, it leaves (or arrives) along that curve, with no corner: the direction is a condition of the
// interpolation, so the tangency holds by construction and adds no equation to the solve. An end with no tangent is free.

import { NurbsCurveData } from "../../../dist/core/Data.js";
import { Eval } from "../../../dist/eval/Eval.js";
import { Fit } from "../../../dist/eval/Fit.js";
import { Fdlibm } from "../../../dist/core/Fdlibm.js";
import { Divide } from "../../../dist/eval/Divide.js";
import { Modify } from "../../../dist/eval/Modify.js";
import type { Uv } from "./Document.js";

/**
 * A solved spline: its points in order, and the directions it leaves its first point along and arrives at its last
 * point along (unit vectors, in the order the spline is drawn), null at a free end.
 */
export interface SplineShape {
    readonly through : readonly Uv[];
    readonly start : Uv | null;
    readonly end : Uv | null;
}

/**
 * The exact curve of a solved spline, over [0, 1] from its first point to its last, in the sketch's plane (z = 0).
 * Throws when two consecutive points are at the same place (the solve's checks report it as `zero-length` first).
 *
 * @param s the solved spline
 * @returns a non-rational B-spline of degree 3 (lower with few points), with control points [u, v, 0, 1]
 */
export function splineCurve( s : SplineShape ) : NurbsCurveData {
    const three = ( p : Uv | null ) : number[] | null => p === null ? null : [p[0], p[1], 0];
    return Fit.throughPoints( s.through.map( p => [p[0], p[1], 0] ), three( s.start ), three( s.end ) );
}

/**
 * The curve of a spline as a region sees it: points repeated in a row (a spline the solve reports as `zero-length`,
 * its points held together by constraints) are taken once, so that building regions never fails on it; null when fewer
 * than two places remain (the spline is a point, which adds nothing to a winding).
 *
 * @param s the solved spline
 * @returns its curve through its distinct places, or null
 */
export function regionCurve( s : SplineShape ) : NurbsCurveData | null {
    const places : Uv[] = [];
    for (const p of s.through) {
        const q = places[places.length - 1];
        if (q === undefined || q[0] !== p[0] || q[1] !== p[1]) places.push( p );
    }
    return places.length < 2 ? null : splineCurve( { ...s, through : places } );
}

/** The same spline run the other way: its points reversed, its end directions swapped and turned round. */
export function reversed( s : SplineShape ) : SplineShape {
    const back = ( p : Uv | null ) : Uv | null => p === null ? null : [-p[0], -p[1]];
    return { through : s.through.slice().reverse(), start : back( s.end ), end : back( s.start ) };
}

/** The point of a curve at its parameter u, in the plane. */
export function pointOn( c : NurbsCurveData, u : number ) : Uv {
    const p = Eval.rationalCurvePoint( c, u );
    return [p[0] ?? 0, p[1] ?? 0];
}

/** The direction a curve leaves its start along (`end` false) or arrives at its end along (`end` true): its first derivative there. */
export function endDirection( c : NurbsCurveData, end : boolean ) : Uv {
    const a = c.knots[0] ?? 0, b = c.knots[c.knots.length - 1] ?? 1;
    const d = Eval.rationalCurveDerivatives( c, end ? b : a, 1 )[1] ?? [0, 0];
    return [d[0] ?? 0, d[1] ?? 0];
}

/** The curve cut at its knots into Bézier pieces, each its own curve. */
export function bezierPieces( c : NurbsCurveData ) : NurbsCurveData[] {
    return Modify.decomposeCurveIntoBeziers( c );
}

/** The box of a curve's control points, which holds the curve (convex hull property): [umin, vmin, umax, vmax]. */
export function controlBox( c : NurbsCurveData ) : [number, number, number, number] {
    let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
    for (const hp of c.controlPoints) {
        const w = hp[hp.length - 1] ?? 1, u = (hp[0] ?? 0) / w, v = (hp[1] ?? 0) / w;
        u0 = Math.min( u0, u ); u1 = Math.max( u1, u ); v0 = Math.min( v0, v ); v1 = Math.max( v1, v );
    }
    return [u0, v0, u1, v1];
}

/**
 * The curve cut into pieces none of which can cross itself: its Bézier pieces, each halved until its control polygon
 * turns by less than a half turn. A Bézier curve turns no more than its control polygon (it diminishes variation), and a
 * plane curve that turns by less than a half turn never meets itself, so the curve crosses itself only where two of
 * these pieces meet. Halving stops at MAX_HALVINGS, which a cubic span never reaches (its polygon's turn halves with each
 * cut once it is smooth).
 */
export function simplePieces( c : NurbsCurveData ) : NurbsCurveData[] {
    const out : NurbsCurveData[] = [];
    const visit = ( b : NurbsCurveData, depth : number ) : void => {
        if (depth >= MAX_HALVINGS || polygonTurn( b ) < Math.PI) { out.push( b ); return; }
        const lo = b.knots[0] ?? 0, hi = b.knots[b.knots.length - 1] ?? 1;
        for (const h of Divide.curveSplit( b, 0.5 * (lo + hi) )) visit( h, depth + 1 );
    };
    for (const b of bezierPieces( c )) visit( b, 0 );
    return out;
}

/** How many times a piece of a spline is halved at most when it is cut into pieces that cannot cross themselves. */
const MAX_HALVINGS = 20;

// the total turn of a curve's control polygon (radians): the sum of the angles between its consecutive legs
function polygonTurn( c : NurbsCurveData ) : number {
    const p = c.controlPoints.map( hp => { const w = hp[hp.length - 1] ?? 1; return [(hp[0] ?? 0) / w, (hp[1] ?? 0) / w] as const; } );
    let turn = 0;
    for (let k = 1; k + 1 < p.length; k++) {
        const a = p[k - 1], b = p[k], d = p[k + 1];
        if (a === undefined || b === undefined || d === undefined) continue;
        const u0 = b[0] - a[0], u1 = b[1] - a[1], v0 = d[0] - b[0], v1 = d[1] - b[1];
        turn += Math.abs( Fdlibm.atan2( u0 * v1 - u1 * v0, u0 * v0 + u1 * v1 ) );
    }
    return turn;
}
