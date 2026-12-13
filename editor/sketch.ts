// The sketch node in the editor (#323): the document a new sketch node starts from, and the edits its card makes. The
// sketch itself is written in code or by an agent for now (sketch v0, #322); drawing it by hand is #332, and the node
// editor's ways to build one are #334. What the card edits, it edits in the sketch's own document (`node.sketch`), so the
// node's inputs keep meaning "wired, or written on the node" and an input left alone reads the document's value
// (#323, the owner's decision of 2026-12-13).
import { Expr, type GraphNode, type ModelValue } from "../src/index.js";
import type { SketchDocument } from "nurbs-ts/sketch";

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
        if (c.of != null && !(Array.isArray( c.of ) && (c.of as Array<unknown>).every( r => typeof r == "string" ))) return;
        const of = Array.isArray( c.of ) ? c.of.join( "," ) : "";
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
