// The closed regions of a solved sketch (#323): what an extrusion, a revolve or a sweep takes from it. A first form,
// enough for the sketch node, before the arrangement of #328 (crossings, named regions `region(a|b|c)`, the event log).
//
// The curves of the profile (every segment, arc and circle that is not auxiliary) are joined end to end where they
// share a place: the same point, or points made one by `coincident`. A place where exactly two curves end is a joint;
// the curves whose places are all joints make closed loops, and a circle is a loop of its own. A curve that ends at a
// place where one curve ends (an open chain) or where three or more do (a branch) is in no loop, and is named in the
// result, never dropped in silence. Loops are assumed not to cross: the solve's crossing check (#327) says when they do,
// and the caller refuses such a sketch.
//
// Nesting. A loop inside an even number of others is the outside of a region; one inside an odd number is a hole of
// the loop that directly contains it. "Inside" is the winding number of the other loop about a point of this one (the
// middle of its first piece), computed exactly from the pieces: the winding of the polygon through the pieces' ends
// (Sunday's crossing rule, D. Sunday, "Fast winding number inclusion of a point into a polygon", 2001), plus, for each
// arc, +1 or −1 when the point lies in the circular segment between the arc and its chord (the closed curve is the
// polygon plus one small loop per arc, arc then chord back, whose winding is +1 inside when the arc runs counter-
// clockwise about its centre and −1 when it runs clockwise). No sampling, and only signs of products of differences.
//
// Order. Loops, regions and holes are listed in the order of their first curve in the document, so the same document
// always gives the same list; regions are told apart by their pieces, never by their area (decision of #197).

import { constraintId, isDimension, SketchError, type SketchDocument, type Uv } from "./Document.js";
import type { SketchResult } from "./Sketch.js";
import type { NurbsCurveData } from "../../../dist/core/Data.js";
import { Divide } from "../../../dist/eval/Divide.js";
import { bezierPieces, controlBox, pointOn, regionCurve, reversed, type SplineShape } from "./Spline.js";

/** One piece of a loop, as it is run along the loop: a segment, an arc (counter-clockwise about its centre or not), or a whole circle. */
export type LoopPiece =
    | { readonly id : string; readonly kind : "segment"; readonly from : Uv; readonly to : Uv }
    | { readonly id : string; readonly kind : "arc"; readonly centre : Uv; readonly radius : number; readonly from : Uv; readonly to : Uv;
        /** True when the loop runs along the arc counter-clockwise about its centre (as the arc is drawn, `from` to `to`). */
        readonly ccw : boolean }
    | { readonly id : string; readonly kind : "circle"; readonly centre : Uv; readonly radius : number }
    | { readonly id : string; readonly kind : "spline"; readonly from : Uv; readonly to : Uv;
        /** The spline as it is run along the loop (its points reversed when it runs backward), with its end directions. */
        readonly shape : SplineShape };

/** A closed loop of curves, each piece starting where the one before it ends (a circle alone is a loop of one piece). */
export interface Loop {
    readonly pieces : readonly LoopPiece[];
}

/** A closed region: its outside loop and the loops of its holes. */
export interface Region {
    readonly outer : Loop;
    readonly holes : readonly Loop[];
}

/** The closed regions of a solved sketch, and the curves of the profile that are in no loop. */
export interface SketchRegions {
    readonly regions : readonly Region[];
    /** Curves of the profile in no closed loop, with why: an end where no other curve continues, or a branch (three or more curves at one place). */
    readonly loose : readonly { readonly curve : string; readonly why : "open" | "branch" }[];
}

/** What a sketch publishes as an output, by id (`publish` in the document): a dimension's measured value, or an entity. */
export interface Published {
    readonly id : string;
    readonly kind : "dimension" | "point" | "segment" | "circle" | "arc";
}

// a curve of the profile, by its places
interface Curve { readonly id : string; readonly kind : "segment" | "arc" | "spline"; readonly a : string; readonly b : string; readonly order : number }

/**
 * The closed regions of a solved sketch: its curves (not auxiliary) joined end to end into loops, the loops nested into
 * regions (outside and holes), in document order; and the curves in no loop, with why.
 *
 * @param doc the sketch document that was solved
 * @param result its solve, whose positions and radii are read
 */
export function sketchRegions( doc : SketchDocument, result : SketchResult ) : SketchRegions {
    // places: points made one by coincident constraints (the solve merges them exactly, so they share one position)
    const parent = new Map<string, string>();
    const find = ( id : string ) : string => {
        let r = id;
        for (let p = parent.get( r ); p !== undefined && p !== r; p = parent.get( r )) r = p;
        return r;
    };
    for (const e of doc.entities) if (e.kind === "point") parent.set( e.id, e.id );
    for (const c of doc.constraints) {
        if (c.kind !== "coincident" || c.of.length !== 2) continue;
        const a = find( c.of[0] ?? "" ), b = find( c.of[1] ?? "" );
        if (a !== b) parent.set( b, a );
    }
    const at = ( point : string ) : Uv => {
        const p = result.points[find( point )];
        if (p === undefined) throw new Error( `sketch: the point "${point}" has no solved position` );
        return p;
    };
    const radius = ( id : string ) : number => {
        const r = result.radii[id];
        if (r === undefined) throw new Error( `sketch: "${id}" has no solved radius` );
        return r;
    };

    const loops : { loop : Loop; order : number }[] = [];
    const curves : Curve[] = [];
    doc.entities.forEach( ( e, order ) => {
        if (e.auxiliary === true) return;
        if (e.kind === "circle") loops.push( { loop : { pieces : [{ id : e.id, kind : "circle", centre : at( e.centre ), radius : radius( e.id ) }] }, order } );
        else if (e.kind === "segment" || e.kind === "arc") curves.push( { id : e.id, kind : e.kind, a : find( e.from ), b : find( e.to ), order } );
        else if (e.kind === "spline") curves.push( { id : e.id, kind : e.kind, a : find( e.through[0] ?? "" ), b : find( e.through[e.through.length - 1] ?? "" ), order } );
    } );
    const byPlace = new Map<string, Curve[]>();
    for (const c of curves) for (const p of [c.a, c.b]) byPlace.set( p, [...(byPlace.get( p ) ?? []), c] );

    // connected groups of curves (by shared places); a group whose places are all joints is a loop
    const loose : { curve : string; why : "open" | "branch" }[] = [];
    const seen = new Set<string>();
    for (const start of curves) {
        if (seen.has( start.id )) continue;
        const group : Curve[] = [], stack = [start];
        seen.add( start.id );
        for (let c = stack.pop(); c !== undefined; c = stack.pop()) {
            group.push( c );
            for (const p of [c.a, c.b]) for (const d of byPlace.get( p ) ?? []) if (!seen.has( d.id )) { seen.add( d.id ); stack.push( d ); }
        }
        group.sort( ( x, y ) => x.order - y.order );
        const degree = ( p : string ) => (byPlace.get( p ) ?? []).reduce( ( n, c ) => n + (c.a === p ? 1 : 0) + (c.b === p ? 1 : 0), 0 );
        const bad = group.flatMap( c => [c.a, c.b] ).filter( p => degree( p ) !== 2 );
        if (bad.length > 0) {
            const why = bad.some( p => degree( p ) > 2 ) ? "branch" : "open";
            for (const c of group) loose.push( { curve : c.id, why } );
            continue;
        }
        // run along the loop from its first curve in document order, as it is drawn
        const pieces : LoopPiece[] = [];
        const head = start; // the group's first curve in document order: the loop's search began with the first unseen curve
        let c = head, from = c.a;
        const used = new Set<string>();
        for (;;) {
            used.add( c.id );
            const forward = c.a === from, to = forward ? c.b : c.a;
            pieces.push( piece( doc, result, c, forward, at, radius ) );
            if (to === head.a) break;
            const next = (byPlace.get( to ) ?? []).find( d => !used.has( d.id ) );
            if (next === undefined) break;
            c = next;
            from = to;
        }
        loops.push( { loop : { pieces }, order : head.order } );
    }
    loops.sort( ( x, y ) => x.order - y.order );

    // nesting: each loop's depth (how many loops contain it) and its direct parent (the containing loop of greatest depth)
    const inside = loops.map( ( l, i ) => loops.map( ( o, j ) => i !== j && winding( o.loop, testPoint( l.loop ) ) !== 0 ) );
    const depth = inside.map( row => row.filter( Boolean ).length );
    const regions : { outer : Loop; holes : Loop[] }[] = [];
    const regionOf = new Map<number, number>();
    const holes : { loop : Loop; parent : number }[] = [];
    loops.forEach( ( l, i ) => {
        const d = depth[i] ?? 0;
        if (d % 2 === 0) { regionOf.set( i, regions.length ); regions.push( { outer : l.loop, holes : [] } ); return; }
        let parentLoop = -1;
        (inside[i] ?? []).forEach( ( yes, j ) => { if (yes && depth[j] === d - 1) parentLoop = j; } );
        holes.push( { loop : l.loop, parent : parentLoop } );
    } );
    for (const h of holes) regions[regionOf.get( h.parent ) ?? -1]?.holes.push( h.loop );
    return { regions, loose };
}

/**
 * What the document publishes (`publish`, a list of ids), each an output of the sketch node (#323, the owner's decision
 * of 2026-12-13): a dimension, by an id written in the document (an id made from its words, `length(a)`, is no name for
 * an output), whose value measured on the solved sketch is given; or a point, segment, circle or arc. Throws a
 * {@link SketchError} for an id that names nothing, a constraint with no value, or an id given twice.
 *
 * @param doc the sketch document
 * @returns each published id with what it names, in the order given
 */
export function publishedOf( doc : SketchDocument ) : Published[] {
    const raw : unknown = doc.publish;
    if (raw === undefined) return [];
    if (!Array.isArray( raw ) || !raw.every( ( x : unknown ) => typeof x === "string" ))
        throw new SketchError( "format", null, "a sketch's \"publish\" is a list of ids of dimensions and entities" );
    const list = raw as readonly string[];
    const out : Published[] = [];
    for (const id of list) {
        if (out.some( p => p.id === id )) throw new SketchError( "duplicate-id", id, `the sketch publishes "${id}" twice` );
        const e = doc.entities.find( x => x.id === id );
        if (e !== undefined && e.kind === "spline")
            throw new SketchError( "wrong-kind", id, `the sketch publishes the spline "${id}"; a spline is published as a curve once the graph has curves through points (#181); publish its points for now` );
        if (e !== undefined) { out.push( { id, kind : e.kind } ); continue; }
        const d = doc.constraints.find( c => c.id === id );
        if (d === undefined) {
            const made = doc.constraints.some( c => constraintId( c ) === id );
            throw new SketchError( "unknown-entity", id, made ? `the sketch publishes "${id}", an id made from its words; give the dimension an id of its own ("id": "width") and publish that`
                : `the sketch publishes "${id}", which is neither an entity nor a dimension of it` );
        }
        if (!isDimension( d )) throw new SketchError( "wrong-kind", id, `the sketch publishes "${id}", a constraint with no value; publish a dimension or an entity` );
        out.push( { id, kind : "dimension" } );
    }
    return out;
}

// a curve as a piece of its loop, run forward (from its `from` to its `to`) or backward
function piece( doc : SketchDocument, result : SketchResult, c : Curve, forward : boolean, at : ( p : string ) => Uv, radius : ( id : string ) => number ) : LoopPiece {
    const e = doc.entities.find( x => x.id === c.id );
    if (e !== undefined && e.kind === "spline") {
        const s = Object.prototype.hasOwnProperty.call( result.splines, e.id ) ? result.splines[e.id] : undefined;
        if (s === undefined) throw new Error( `sketch: the spline "${e.id}" has no solved shape` );
        const run = forward ? s : reversed( s );
        return { id : e.id, kind : "spline", from : run.through[0] ?? [0, 0], to : run.through[run.through.length - 1] ?? [0, 0], shape : run };
    }
    if (e === undefined || (e.kind !== "segment" && e.kind !== "arc")) throw new Error( `sketch: "${c.id}" is not a segment, an arc or a spline` );
    const a = at( e.from ), b = at( e.to );
    if (e.kind === "segment") return { id : e.id, kind : "segment", from : forward ? a : b, to : forward ? b : a };
    return { id : e.id, kind : "arc", centre : at( e.centre ), radius : radius( e.id ), from : forward ? a : b, to : forward ? b : a, ccw : forward };
}

/**
 * The middle of an arc as it is run: from the centre, square to the chord, on the chord's right when the arc runs
 * counter-clockwise about its centre (its left when it runs clockwise), at the radius. The perpendicular bisector of the
 * chord goes through the centre, so this is exact up to rounding, and well conditioned for an arc of any opening: the
 * chord of two different points has a direction (unlike the bisector of the radii, which vanishes at a half turn).
 */
export function arcMiddle( p : Extract<LoopPiece, { kind : "arc" }> ) : Uv {
    const du = p.to[0] - p.from[0], dv = p.to[1] - p.from[1];
    const m : Uv = p.ccw ? [dv, -du] : [-dv, du];
    const k = p.radius / Math.sqrt( m[0] * m[0] + m[1] * m[1] );
    return [p.centre[0] + k * m[0], p.centre[1] + k * m[1]];
}

// a point of the loop away from its corners: the middle of its first piece
function testPoint( l : Loop ) : Uv {
    const p = l.pieces[0];
    if (p === undefined) throw new Error( "sketch: a loop with no piece" );
    switch (p.kind) {
        case "segment": return [0.5 * (p.from[0] + p.to[0]), 0.5 * (p.from[1] + p.to[1])];
        case "arc": return arcMiddle( p );
        case "circle": return [p.centre[0] + p.radius, p.centre[1]];
        case "spline": { const c = regionCurve( p.shape ); return c === null ? p.from : pointOn( c, 0.5 ); }
    }
}

/** The winding number of a loop about a point (not on the loop), exactly from its pieces (see the head of this file). */
export function winding( l : Loop, q : Uv ) : number {
    const first = l.pieces[0];
    if (first === undefined) return 0;
    if (first.kind === "circle") return dist2( q, first.centre ) < first.radius * first.radius ? 1 : 0;
    let w = 0;
    for (const p of l.pieces) {
        if (p.kind === "circle") continue;
        if (p.kind === "spline") { const c = regionCurve( p.shape ); if (c !== null) for (const b of bezierPieces( c )) w += curveWinding( b, q, 0 ); continue; }
        const a = p.from, b = p.to;
        // a point on the line of a piece is taken as moved up by an infinitesimal ε, then right by δ ≪ ε (simulation of
        // simplicity, Edelsbrunner and Mücke, "Simulation of simplicity", ACM Transactions on Graphics, 1990): the half-open
        // rule below already counts crossings that way, and the side of a chord follows the same move, so a point on an
        // arc's chord falls in its circular segment or out of it as the polygon's count assumes
        let side = (b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1]);
        if (side === 0) side = b[0] !== a[0] ? b[0] - a[0] : a[1] - b[1];
        if (a[1] <= q[1]) { if (b[1] > q[1] && side > 0) w++; }
        else if (b[1] <= q[1] && side < 0) w--;
        if (p.kind === "arc" && dist2( q, p.centre ) < p.radius * p.radius) {
            // in the circular segment: on the side of the chord the arc bulges to (its right when run counter-clockwise)
            if (p.ccw ? side < 0 : side > 0) w += p.ccw ? 1 : -1;
        }
    }
    return w;
}

/**
 * How much a piece of a non-rational curve adds to a winding number about q. Where q is outside the box of the piece's
 * control points, which holds the piece, the piece and its chord bound no region holding q, so it adds what its chord
 * adds; otherwise the piece is cut in two at its middle and each half is asked. A point of another loop (loops do not
 * cross, the solve's crossing check says when they do) is a finite distance from the curve, so the cutting ends; at
 * MAX_CUTS (a piece 2^-40 of the curve), q is on the curve to rounding, and the chord's count is taken.
 */
function curveWinding( c : NurbsCurveData, q : Uv, depth : number ) : number {
    const box = controlBox( c );
    const a = pointOn( c, c.knots[0] ?? 0 ), b = pointOn( c, c.knots[c.knots.length - 1] ?? 1 );
    if (depth >= MAX_CUTS || q[0] < box[0] || q[0] > box[2] || q[1] < box[1] || q[1] > box[3]) return chordWinding( a, b, q );
    const lo = c.knots[0] ?? 0, hi = c.knots[c.knots.length - 1] ?? 1;
    return Divide.curveSplit( c, 0.5 * (lo + hi) ).reduce( ( w, h ) => w + curveWinding( h, q, depth + 1 ), 0 );
}

/** The deepest a spline piece is cut when its winding about a point is counted: 40 halvings, a piece 2^-40 of its parameter. */
const MAX_CUTS = 40;

// the chord's crossing count by the half-open rule of `winding` (with its simulation of simplicity)
function chordWinding( a : Uv, b : Uv, q : Uv ) : number {
    let side = (b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1]);
    if (side === 0) side = b[0] !== a[0] ? b[0] - a[0] : a[1] - b[1];
    if (a[1] <= q[1]) return b[1] > q[1] && side > 0 ? 1 : 0;
    return b[1] <= q[1] && side < 0 ? -1 : 0;
}

function dist2( a : Uv, b : Uv ) : number { const du = a[0] - b[0], dv = a[1] - b[1]; return du * du + dv * dv; }
