// The editor's wire rules (#175). The editor holds no rule of its own about which wire fits which port: it asks the
// library's table (`Graph.accepts`, which is `Wires.accepts` of the port's type), so a drop the editor allows is a wire
// `Graph.compile` accepts. No React and no three here: the rules run in Node tests too.
import { Graph } from "../src/index.js";
import type { GraphDocument, GraphNodeType, GraphPort, ModelValue, WireAccept, WireType } from "../src/index.js";

/**
 * The type of wire a port takes (a number, a solid or a curve), or null when the port takes no wire (an inline text, a
 * choice, a function, a profile).
 */
export function portWire( p : GraphPort ) : WireType | null {
    // (a geometry port takes a list of types, not one: Plan 05 draws it)
    const t = Graph.portType( p );
    return typeof t == "string" ? t : null;
}

/**
 * The verdict on a wire of type `have` dropped on the port `p`: `exact`, `converted` (a lossless conversion applies) or
 * `refused`. It is the compiler's own verdict, `Graph.accepts( p, have )`.
 */
export function verdict( have : WireType, p : GraphPort ) : WireAccept {
    return Graph.accepts( p, have );
}

/** The class of the edge that carries a wire of this type: `e-number`, `e-solid`, `e-curve`, ... */
export function edgeClass( type : WireType | "geometry" ) : string {
    return "e-" + type;
}

const REF = /^@([A-Za-z_][A-Za-z0-9_]*)(?:\.([A-Za-z_][A-Za-z0-9_ ]*))?$/;

/**
 * The reference an input holds, as [node, output] (the output is "" for the node's first), or null when the input is not
 * a reference such as `"@rail"` or `"@rail.curve"`.
 */
export function ref( v : ModelValue | object | undefined ) : [string, string] | null {
    if (typeof v != "string") return null;
    const m = REF.exec( v.trim() );
    return m ? [m[1], m[2] ?? ""] : null;
}

/** One wire of the document as the canvas draws it: from an output handle of one node to an input handle of another. */
export interface WireEdge {
    id : string;
    source : string;
    sourceHandle : string;
    target : string;
    targetHandle : string;
    className : string;
}

/**
 * Every wire of the document: one edge for each input that refers to an output of a node of known type, with the class of
 * the type that output gives. One output wired into several inputs gives several edges from the same handle.
 */
export function edgesOf( doc : GraphDocument, typeOf : ( id : string ) => GraphNodeType | null ) : Array<WireEdge> {
    return Object.entries( doc.nodes ).flatMap( ([id, nd]) => Object.entries( nd.in ?? {} ).flatMap( ([k, v]) => {
        const r = ref( v );
        const t = r ? typeOf( r[0] ) : null;
        if (!r || t == null) return [];
        const port = r[1] || Object.keys( t.outputs )[0];
        if (t.outputs[port] == null) return [];
        return [{ id : `${id}.${k}`, source : r[0], sourceHandle : port, target : id, targetHandle : k, className : edgeClass( t.outputs[port] ) }];
    } ) );
}

/** The two ends of a wire, as React Flow's `Connection` gives them. */
export interface Link {
    source : string;
    target : string;
    sourceHandle? : string | null;
    targetHandle? : string | null;
}

/**
 * Writes a wire into the document: the target's input gets the reference `"@source"` (an output other than the node's
 * first is written `"@source.output"`), and every port the target's port `replaces` is deleted from the target's inputs,
 * so a curve wired into a pipe's `path` takes the place of the pipe's `x`, `y` and `z`. Nothing else changes. The deleted
 * ports take their defaults again when the wire is removed. `typeOf` gives a node's type (the registry's by default; the
 * editor passes its own, which also knows components).
 */
export function connect( doc : GraphDocument, c : Link, typeOf : ( id : string ) => GraphNodeType | null = id => Graph.REGISTRY[doc.nodes[id]?.type] ?? null ) : void {
    const n = doc.nodes[c.target];
    if (n == null || c.targetHandle == null) return;
    const src = typeOf( c.source ), first = src == null ? null : Object.keys( src.outputs )[0];
    const to = c.sourceHandle == null || c.sourceHandle == "" || c.sourceHandle == first ? "@" + c.source : "@" + c.source + "." + c.sourceHandle;
    const p = typeOf( c.target )?.inputs[c.targetHandle];
    const inputs = { ...n.in, [c.targetHandle] : to };
    if (p != null && p.kind == "curve") for (const r of p.replaces ?? []) delete inputs[r];
    n.in = inputs;
}
