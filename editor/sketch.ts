// The sketch node in the editor (#323): the document a new sketch node starts from, and the edits its card makes. The
// sketch itself is written in code or by an agent for now (sketch v0, #322); drawing it by hand is #332, and the node
// editor's ways to build one are #334. What the card edits, it edits in the sketch's own document (`node.sketch`), so the
// node's inputs keep meaning "wired, or written on the node" and an input left alone reads the document's value
// (#323, the owner's decision of 2026-12-13).
import { Eval, Expr, type GraphNode, type ModelValue } from "../src/index.js";
import { splineCurve, type SketchDocument, type SplineShape } from "nurbs-ts/sketch";

// a parameter's name: as in expressions (letters, digits and _, not starting with a digit)
const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
type Mutable<T> = { -readonly [K in keyof T] : T[K] };

/**
 * The document a new sketch node starts from: a rectangle `w` by `h` with its corner `A` fixed at the origin, fully
 * constrained, its sides named `bottom`, `right`, `top` and `left` (the extrusion's side faces take these names).
 */
export function starterSketch() : SketchDocument {
    return {
        sketch : 1, params : { w : 40, h : 20 },
        entities : [
            { id : "A", kind : "point", at : [0, 0] }, { id : "B", kind : "point", at : [40, 0] },
            { id : "C", kind : "point", at : [40, 20] }, { id : "D", kind : "point", at : [0, 20] },
            { id : "bottom", kind : "segment", from : "A", to : "B" }, { id : "right", kind : "segment", from : "B", to : "C" },
            { id : "top", kind : "segment", from : "C", to : "D" }, { id : "left", kind : "segment", from : "D", to : "A" },
        ],
        constraints : [
            { kind : "fixed", of : ["A"] }, { kind : "horizontal", of : ["bottom"] }, { kind : "horizontal", of : ["top"] },
            { kind : "vertical", of : ["right"] }, { kind : "vertical", of : ["left"] },
            { id : "width", kind : "length", of : ["bottom"], value : "w" }, { id : "height", kind : "length", of : ["right"], value : "h" },
        ],
    };
}

/** One dimension as the card lists it: its index among the constraints, the name it shows, and its value as written. */
/** A dimension of a sketch; a measured one (`drives: false`) drives nothing, its value is read on the solved sketch. */
export interface SketchDimension { index : number, name : string, value : string, measured : boolean }

const docOf = ( n : GraphNode ) : SketchDocument | null => {
    const d = n.sketch;
    return d != null && typeof d == "object" && !Array.isArray( d ) ? d as SketchDocument : null;
};

/** The dimensions of a sketch node's document, in document order: its id, or its words (`length(a)`), and its value. */
export function dimensionsOf( n : GraphNode ) : Array<SketchDimension> {
    const d = docOf( n );
    if (d == null || !Array.isArray( d.constraints )) return [];
    const out : Array<SketchDimension> = [];
    d.constraints.forEach( ( c, i ) => {
        if (c == null || typeof c != "object" || !("value" in c)) return;
        // a malformed constraint (a value neither a number nor an expression, a kind or references not words) is not
        // listed: the solve reports it, and the card does not show it as something to edit
        if (!(typeof c.value == "number" || typeof c.value == "string") || typeof c.kind != "string") return;
        if (!(Array.isArray( c.of ) && (c.of as Array<unknown>).every( r => typeof r == "string" ))) return;
        const of = c.of.join( "," );
        out.push( { index : i, name : typeof c.id == "string" ? c.id : `${String( c.kind )}(${of})`, value : String( c.value ), measured : c.drives === false } );
    } );
    return out;
}

/**
 * The value of a measured dimension as the evaluation gives it, or null when the sketch does not publish it: only a
 * published dimension is a parameter (`<node>_<name>`), and another number node of that name is not this dimension's.
 */
export function measuredValue( n : GraphNode, id : string, name : string, params : { readonly [name : string] : number } | undefined ) : number | null {
    const d = docOf( n );
    if (d == null || !Array.isArray( d.publish ) || !d.publish.includes( name ) || params == null) return null;
    const key = `${id}_${name}`;
    return Object.prototype.hasOwnProperty.call( params, key ) ? params[key] : null;
}

/**
 * Writes a dimension's value: a number when the text is one, else the expression as typed (the solve reports one that does
 * not read). The document is replaced, not changed in place, so the editor's history keeps the old one.
 */
export function setDimension( n : GraphNode, index : number, text : string ) : void {
    const d = docOf( n );
    if (d == null || !Array.isArray( d.constraints ) || d.constraints[index] == null) return;
    const t = text.trim(), x = Number( t );
    const value : number | string = t != "" && Number.isFinite( x ) ? x : t;
    const constraints = d.constraints.map( ( c, i ) => i == index ? { ...c, value : value } : c );
    n.sketch = { ...d, constraints : constraints } as SketchDocument;
}

/**
 * Writes the value of a node's input as its card sets it. On a sketch, a number for a parameter that the node does not
 * override is the document's value (an input left alone reads it); an input the node already overrides, and an
 * expression, stay on the node, as any input's. Each value lives in one place only, so undoing a drag (writing the value
 * it started from) restores both the document and the node.
 */
export function setInput( n : GraphNode, k : string, v : ModelValue ) : void {
    const own = n.in != null && Object.prototype.hasOwnProperty.call( n.in, k ) && n.in[k] != null;
    if (n.type == "sketch" && typeof v == "number" && !own) {
        const d = docOf( n );
        if (d?.params != null && Object.prototype.hasOwnProperty.call( d.params, k )) { setParameter( n, k, v ); return; }
    }
    n.in = { ...n.in, [k] : v };
}

/** Writes a parameter's value in the document (the node's input left alone reads it). */
function setParameter( n : GraphNode, name : string, value : number ) : void {
    const d = docOf( n );
    if (d == null) return;
    n.sketch = { ...d, params : { ...(d.params ?? {}), [name] : value } } as SketchDocument;
}

/**
 * Adds a parameter to the document, from the node's "+": it becomes an input of the node by its name, and the name can
 * then be used in the dimensions. The reason it cannot, or null once added: a name as in expressions, not a function
 * or a constant, not `plane` (the node's plane input), and not one the sketch already has.
 */
export function addParameter( n : GraphNode, name : string, value : number ) : string | null {
    const d = docOf( n );
    if (d == null) return "this node has no sketch document";
    const k = name.trim();
    if (!NAME.test( k )) return "a name is letters, digits and _, not starting with a digit";
    if (Expr.reserved( k )) return `"${k}" is the name of a function or a constant`;
    if (k == "plane") return `"plane" is the node's plane input`;
    if (k == "__proto__") return `"__proto__" cannot be a parameter's name`;
    if (d.params != null && Object.prototype.hasOwnProperty.call( d.params, k )) return `the sketch already has "${k}"`;
    if (!Number.isFinite( value )) return "the value must be a number";
    const params : Mutable<NonNullable<SketchDocument["params"]>> = { ...(d.params ?? {}) };
    params[k] = value;
    n.sketch = { ...d, params : params } as SketchDocument;
    return null;
}

/** One curve of a sketch's picture: an SVG path in the picture's coordinates, and whether it is helper geometry. */
export interface SketchStroke { id : string, d : string, auxiliary : boolean }
/** A sketch drawn in 2D (#416): its curves and points, v up, fitted in a box `width` wide with a margin. */
export interface SketchPicture { width : number, height : number, strokes : Array<SketchStroke>, dots : Array<{ id : string, x : number, y : number }> }

// how many straight pieces a spline is drawn with, per Bézier piece of its curve (enough for a card a few hundred pixels wide)
const SPLINE_STEPS = 12;
// how far (in the sketch's units) a point may sit outside the box of the curves and still be drawn: rounding only
const BOX_SLACK = 1e-9;

/**
 * The picture of a solved sketch, from its document and the value of its `sketch` output (points, radii, splines in
 * (u, v)): each curve a path, splines through their exact curve (`splineCurve`, sampled), helper geometry marked; or null
 * when the value carries no points. The drawing is the sketch's plane seen from its front, v up, at the largest scale
 * that fits `width` by `maxHeight` pixels (a square by default); it shows the solved figure, not the recorded one.
 */
export function sketchPicture( doc : SketchDocument, value : unknown, width = 240, margin = 8, maxHeight = width ) : SketchPicture | null {
    const v = value as { points? : Record<string, [number, number]>, radii? : Record<string, number>, splines? : Record<string, SplineShape> } | null;
    // (a document being replaced may arrive with the solve of the one before it, or malformed: no picture, the evaluation says why)
    if (v == null || typeof v != "object" || v.points == null || !Array.isArray( doc.entities )) return null;
    const P = v.points, at = ( id : string ) : [number, number] | null => Object.prototype.hasOwnProperty.call( P, id ) ? P[id] : null;
    // each curve as polylines in (u, v)
    const lines : Array<{ id : string, pts : Array<[number, number]>, closed : boolean, auxiliary : boolean }> = [];
    for (const e of doc.entities as unknown[] as Array<SketchDocument["entities"][number] | null>) {
        if (e == null || typeof e != "object") continue;
        const aux = "auxiliary" in e && e.auxiliary === true;
        if (e.kind == "segment") { const a = at( e.from ), b = at( e.to ); if (a && b) lines.push( { id : e.id, pts : [a, b], closed : false, auxiliary : aux } ); }
        else if (e.kind == "circle") {
            const c = at( e.centre ), r = v.radii?.[e.id];
            if (c && r != null) lines.push( { id : e.id, pts : Array.from( { length : 48 }, ( _, k ) => [c[0] + r * Math.cos( 2 * Math.PI * k / 48 ), c[1] + r * Math.sin( 2 * Math.PI * k / 48 )] as [number, number] ), closed : true, auxiliary : aux } );
        } else if (e.kind == "arc") {
            const c = at( e.centre ), a = at( e.from ), b = at( e.to );
            if (c && a && b) {
                const r = Math.hypot( a[0] - c[0], a[1] - c[1] ), t0 = Math.atan2( a[1] - c[1], a[0] - c[0] );
                let t1 = Math.atan2( b[1] - c[1], b[0] - c[0] );
                while (t1 <= t0) t1 += 2 * Math.PI;
                const n = Math.max( 4, Math.ceil( (t1 - t0) / (Math.PI / 24) ) );
                lines.push( { id : e.id, pts : Array.from( { length : n + 1 }, ( _, k ) => { const t = t0 + (t1 - t0) * k / n; return [c[0] + r * Math.cos( t ), c[1] + r * Math.sin( t )] as [number, number]; } ), closed : false, auxiliary : aux } );
            }
        } else if (e.kind == "spline") {
            const s = v.splines?.[e.id];
            if (s == null) continue;
            try {
                const c = splineCurve( s ), n = SPLINE_STEPS * Math.max( 1, new Set( c.knots ).size - 1 );
                lines.push( { id : e.id, pts : Array.from( { length : n + 1 }, ( _, k ) => { const p = Eval.rationalCurvePoint( c, k / n ); return [p[0], p[1]] as [number, number]; } ), closed : false, auxiliary : aux } );
            } catch { lines.push( { id : e.id, pts : s.through.map( p => [p[0], p[1]] as [number, number] ), closed : false, auxiliary : aux } ); }
        }
    }
    // the box of what is drawn (helper geometry only when nothing else is)
    const shown = lines.some( l => !l.auxiliary ) ? lines.filter( l => !l.auxiliary ) : lines;
    const all = shown.flatMap( l => l.pts );
    if (all.length == 0) for (const p of Object.values( P )) all.push( p );
    if (all.length == 0) return null;
    const us = all.map( p => p[0] ), vs = all.map( p => p[1] );
    // (folded, not spread: a long list of points would pass the engine's limit on arguments)
    const low = ( xs : number[] ) : number => xs.reduce( ( a, b ) => Math.min( a, b ), Infinity ), high = ( xs : number[] ) : number => xs.reduce( ( a, b ) => Math.max( a, b ), -Infinity );
    const u0 = low( us ), u1 = high( us ), v0 = low( vs ), v1 = high( vs );
    // the largest scale at which the figure fits `width` and `maxHeight` (a tall section is drawn narrower, not taller)
    const k = Math.min( (width - 2 * margin) / Math.max( u1 - u0, BOX_SLACK ), (maxHeight - 2 * margin) / Math.max( v1 - v0, BOX_SLACK ) );
    const X = ( u : number ) : number => margin + (u - u0) * k, Y = ( w : number ) : number => margin + (v1 - w) * k;
    const f = ( x : number ) : string => x.toFixed( 1 );
    const strokes = lines.map( l => ({ id : l.id, auxiliary : l.auxiliary,
        d : l.pts.map( ( p, i ) => `${i == 0 ? "M" : "L"}${f( X( p[0] ) )} ${f( Y( p[1] ) )}` ).join( "" ) + (l.closed ? "Z" : "") }) );
    // the points that lie in the box drawn (helper points far outside it are left out)
    const dots = Object.entries( P ).filter( ( [, p] ) => p[0] >= u0 - BOX_SLACK && p[0] <= u1 + BOX_SLACK && p[1] >= v0 - BOX_SLACK && p[1] <= v1 + BOX_SLACK )
        .map( ( [id, p] ) => ({ id, x : X( p[0] ), y : Y( p[1] ) }) );
    return { width, height : Math.ceil( 2 * margin + (v1 - v0) * k ), strokes, dots };
}
