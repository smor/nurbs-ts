// The editor's wire rules (#175). The editor holds no rule of its own about which wire fits which port: it asks the
// library's table (`Graph.accepts`, which is `Wires.accepts` of the port's type), so a drop the editor allows is a wire
// `Graph.compile` accepts. Every sentence it shows comes from here and from the library's table (`Wires.CONVERSIONS`,
// the registry), never written twice. No React and no three here: the rules run in Node tests too.
import { Graph, Wires } from "../src/index.js";
import type { CurveKind, GraphDocument, GraphNode, GraphNodeType, GraphPort, GraphWire, ModelValue, WireAccept, WireKinds, WireType } from "../src/index.js";

/** What a port or a wire shows as its type: one of the 15 wire types, or `geometry` (the generic port, or an output whose input is not wired). */
export type Shown = WireType | "geometry";

/** The components of a document: the library an instance's output type is read from. */
type Library = NonNullable<GraphDocument["components"]>;

/**
 * The type of wire a port takes (a number, a solid or a curve), or null when the port takes no wire (an inline text, a
 * choice, a function, a profile) or takes a list of types (a geometry port: see `wantOf`).
 */
export function portWire( p : GraphPort ) : WireType | null {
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

/** The class of the edge that carries a wire of this type: `e-number`, `e-solid`, `e-curve`, ...; `e-failed` for a wire drawn failed. */
export function edgeClass( type : Shown | "failed" ) : string {
    return "e-" + type;
}

// ---------------------------------------------------------------- colour and words
/** One colour family (UI spec, "Wire and port colours"): its name, its colour token in editor/index.html, and the width of its wires in px. */
export interface Family {
    family : string;
    token : string;
    width : 2 | 3;
}

/**
 * The family of each type: colour says what kind of value (number and solid keep today's colours, D-06), the width is 3px for
 * surfaces and solids and 2px for the rest. The generic `geometry` port is no family: its dot is the ink colour, "any of
 * several families". `editor/index.html` holds one handle rule and one edge rule per type with exactly these tokens and widths.
 */
export const FAMILIES : Readonly<Record<Shown, Family>> = Object.freeze( {
    number : { family : "numbers", token : "--num", width : 2 },
    integer : { family : "numbers", token : "--num", width : 2 },
    domain : { family : "numbers", token : "--num", width : 2 },
    boolean : { family : "numbers", token : "--num", width : 2 },
    point : { family : "placement", token : "--w-placement", width : 2 },
    vector : { family : "placement", token : "--w-placement", width : 2 },
    plane : { family : "placement", token : "--w-placement", width : 2 },
    curve : { family : "curves", token : "--w-curve", width : 2 },
    sketch : { family : "curves", token : "--w-curve", width : 2 },
    region : { family : "curves", token : "--w-curve", width : 2 },
    surface : { family : "surfaces and solids", token : "--solid", width : 3 },
    solid : { family : "surfaces and solids", token : "--solid", width : 3 },
    mesh : { family : "surfaces and solids", token : "--solid", width : 3 },
    text : { family : "text and colour", token : "--w-text", width : 2 },
    colour : { family : "text and colour", token : "--w-text", width : 2 },
    geometry : { family : "geometry", token : "--ink", width : 2 },
} as const );

/**
 * The type tag shown after a port's label, which names its type (the dot is the same for every type): the type's name, or null
 * for `number` and `solid`, whose ports look as they always did.
 */
export function tag( type : Shown ) : string | null {
    return type == "number" || type == "solid" ? null : type;
}

// a type in a sentence: "a curve", "an integer", "some text", "any geometry"
const a = ( type : Shown ) : string => type == "geometry" ? "any geometry" : type == "text" ? "some text" : `${Wires.article( type )} ${type}`;
const capital = ( s : string ) : string => s.charAt( 0 ).toUpperCase() + s.slice( 1 );

/**
 * The `title` and `aria-label` of a port's handle: `path: curve`. A port that takes a list of types adds it: `geometry: any
 * geometry. Takes a curve, a surface, a solid or a mesh.` (the generic port, shown with its type `geometry`), or `solid: solid.
 * Takes a curve, ...` (the same port with a solid wired). Number and solid ports have one too.
 */
export function handleTitle( label : string, type : Shown, kinds? : ReadonlyArray<WireType> ) : string {
    const head = `${label}: ${type == "geometry" ? "any geometry" : type}`;
    return kinds == null ? head : `${head}. Takes ${Wires.kinds( kinds )}.`;
}

/** What an unwired required port reads: `connect a curve`, `connect an integer`, `connect any geometry`. */
export function connectText( type : Shown ) : string {
    return `connect ${a( type )}`;
}

/** What a wired port reads: `← Rail`, and through a conversion `← Rail (as vector)`. */
export function wiredText( nodeLabel : string, asType? : WireType ) : string {
    return asType == null ? `← ${nodeLabel}` : `← ${nodeLabel} (as ${asType})`;
}

/** A node as a sentence names it: its label as shown (else its type's title) and its id, `Pipe (pipe1)`. */
export function nodeName( label : string | undefined, title : string, id : string ) : string {
    return `${label ?? title} (${id})`;
}

// ---------------------------------------------------------------- references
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

/** A node's type: the registry's, or the editor's (which also knows an instance's, from its component). */
export type TypeOf = ( id : string ) => GraphNodeType | null;

const registryTypes = ( doc : GraphDocument ) : TypeOf => id => {
    const n = doc.nodes[id];
    if (n?.type != "sketch") return Graph.REGISTRY[n?.type ?? ""] ?? null;
    // a sketch node's type is made from its document: its parameters and its published outputs (#323)
    const t = Graph.sketchTypeOrReason( n, id );
    return typeof t == "string" ? Graph.REGISTRY["sketch"] ?? null : t;
};

// what a node's output gives, from the document alone: its type and, for a curve, its kind; null when it cannot be told
function givenBy( doc : GraphDocument, typeOf : TypeOf, library : Library, node : string, out : string ) : { type : WireType, kind? : CurveKind } | null {
    const t = typeOf( node );
    if (t == null) return null;
    const port = out || Object.keys( t.outputs )[0];
    const declared = t.outputs[port];
    if (declared == null) return null;
    if (declared != "geometry" && declared != "curve") return { type : declared };
    const g = Graph.resolvedType( doc, node, port, library );
    return g == null ? null : { type : g.type, ...(g.kind != null ? { kind : g.kind } : {}) };
}

// ---------------------------------------------------------------- rows
/** One input row of a node: the port, under the handle id `key`. `merged` is the port that shares the row (a transform's "geometry" under "of"). */
export interface InputRow {
    key : string;
    port : GraphPort;
    merged? : string;
}

/** One output row of a node, under the handle id `key`; `merged` is the output that shares the row. */
export interface OutputRow {
    key : string;
    type : GraphWire;
    merged? : string;
}

/**
 * The rows a node type draws, in registry order. A transform has a released input `of` (a solid) and an added input `geometry`
 * that stands in for it, and a released output `solid` and an added output `geometry`; the editor draws each pair as one port
 * (D-12): one input row under the released port's handle id `of`, which takes a curve, a surface, a solid or a mesh, and one
 * output row under `solid`. The document still holds the wire in `of` or in `geometry` (see `route` and `edgesOf`).
 */
export function rowsOf( t : GraphNodeType ) : { inputs : Array<InputRow>, outputs : Array<OutputRow> } {
    // the solid input that each geometry port stands in for
    const folded = new Map<string, string>();
    for (const [k, p] of Object.entries( t.inputs )) if (p.kind == "geometry") for (const q of p.replaces ?? []) if (t.inputs[q]?.kind == "solid" && !folded.has( q )) folded.set( q, k );
    const hidden = new Set( folded.values() );
    const inputs = Object.entries( t.inputs ).filter( ([k]) => !hidden.has( k ) ).map( ([k, port]) : InputRow => folded.has( k ) ? { key : k, port : port, merged : folded.get( k )! } : { key : k, port : port } );
    const keys = Object.keys( t.outputs );
    const solid = keys.find( k => t.outputs[k] == "solid" ), geometry = keys.find( k => t.outputs[k] == "geometry" );
    const join = solid != null && geometry != null;
    const outputs = keys.filter( k => !(join && k == geometry) ).map( ( k ) : OutputRow => join && k == solid ? { key : k, type : t.outputs[k], merged : geometry } : { key : k, type : t.outputs[k] } );
    return { inputs : inputs, outputs : outputs };
}

/** What an input row takes: a type, the list of kinds of a merged row (curves, surfaces, solids and meshes), or null when the port takes no wire. */
export function wantOf( row : InputRow ) : WireType | WireKinds | null {
    return row.merged != null ? { geometry : Wires.GEOMETRY } : Graph.portType( row.port );
}

// the transform of a node and what is wired into its two inputs, or null when the node is not one
function joined( doc : GraphDocument, id : string ) : { t : GraphNodeType, input : InputRow, output : OutputRow, held : boolean, of : [string, string] | null, geometry : [string, string] | null } | null {
    const n = doc.nodes[id], t = n == null ? undefined : Graph.REGISTRY[n.type];
    if (n == null || t == null) return null;
    const rows = rowsOf( t );
    const input = rows.inputs.find( r => r.merged != null ), output = rows.outputs.find( r => r.merged != null );
    if (input == null || output == null) return null;
    // "of" holds something: the compiler's own test of a wired input (`Graph.compile`), which does not need the editor to read it as a reference
    const v = n.in?.[input.key];
    const held = v != null && !(typeof v == "string" && v.trim() == "");
    return { t : t, input : input, output : output, held : held, of : ref( v ), geometry : ref( n.in?.[input.merged!] ) };
}

/** How a merged port is drawn, from what is wired: the dot class, the label, the tag after it, the type it shows and its tooltip. */
export interface Look {
    class : string;
    label : string;
    tag : string | null;
    type : Shown;
    title : string;
}

/** The look of a port that shows `type` under `label`: its dot class, the tag after the label, and its tooltip (with the kinds a port that takes a list takes). */
export const lookFor = ( type : Shown, label : string, kinds? : ReadonlyArray<WireType> ) : Look => ({ class : "h-" + type, label : label, tag : tag( type ), type : type, title : handleTitle( label, type, kinds ) });

/** An input row's look and what it reads: `Look` with the text that follows the label. */
export interface InputLook extends Look {
    text : string;
}

/**
 * How a transform's one input row looks, from the document (D-12, D-18): with a solid wired into "of", the released row exactly
 * (the solid dot, the label "solid", no tag, `← {node}`); with a curve, a surface or a mesh wired into "geometry", the label
 * "geometry" with the dot and tag of that type; with nothing wired, the generic port (the ink dot, the tag `geometry`, `connect
 * any geometry`). null when the node is not a transform. `library` is the document's components.
 */
export function inputLook( doc : GraphDocument, id : string, library : Library = doc.components ?? {} ) : InputLook | null {
    const m = joined( doc, id );
    if (m == null) return null;
    const name = ( r : [string, string] ) => doc.nodes[r[0]]?.label ?? r[0];
    const kinds = Wires.GEOMETRY;
    // (a wire the editor cannot read as a reference, such as an output named with a hyphen, reads as it always did: "connect a solid")
    if (m.held) return { ...lookFor( "solid", m.input.port.label, kinds ), text : m.of == null ? connectText( "solid" ) : wiredText( name( m.of ) ) };
    const label = m.t.inputs[m.input.merged!].label;
    if (m.geometry == null) return { ...lookFor( "geometry", label, kinds ), text : connectText( "geometry" ) };
    const g = givenBy( doc, registryTypes( doc ), library, m.geometry[0], m.geometry[1] );
    return { ...lookFor( g?.type ?? "geometry", label, kinds ), text : wiredText( name( m.geometry ) ) };
}

/**
 * How a transform's one output row looks, following its input (D-12): the released solid output (the solid dot, no tag) when "of"
 * is wired, the dot and tag of the resolved type (`Graph.resolvedType`) when "geometry" is, the ink dot and the tag `geometry`
 * when neither is. null when the node is not a transform.
 */
export function outputLook( doc : GraphDocument, id : string, library : Library = doc.components ?? {} ) : Look | null {
    const m = joined( doc, id );
    if (m == null) return null;
    if (m.held) return lookFor( "solid", m.output.key );
    const label = m.output.merged!;
    const g = m.geometry == null ? null : Graph.resolvedType( doc, id, label, library );
    return lookFor( g?.type ?? "geometry", label );
}

// the type a transform's one output gives now, or null while its input is not wired (or what is wired cannot be typed)
function mergedGives( doc : GraphDocument, id : string, library : Library ) : WireType | null {
    const look = outputLook( doc, id, library );
    return look == null || look.type == "geometry" ? null : look.type;
}

// ---------------------------------------------------------------- edges
/** What an edge says about its wire, for its chip and its label: what it carries, what the port takes, whether it is converted, refused or failed. */
export type EdgeData = {
    // the type the source gives (null when it cannot be told), the type the port takes ("geometry" for a port that takes a list), the kind of a curve
    src : WireType | null;
    dst : Shown | null;
    kind? : CurveKind;
    // the table's verdict on this wire at the document's own port: `refused` also for a source that gives nothing
    verdict : WireAccept["verdict"];
    // the port of the document that holds the wire (a transform's "geometry" is drawn on the handle "of")
    port : string;
    // drawn failed: the table refuses the wire (a document written by hand or by an older editor can hold one), or the evaluation failed at it
    failed : boolean;
};

/**
 * Where an evaluation failed, as the worker's reply gives it (`failure`: the fields of a `GraphError`): the stage, and the node, its
 * type, the port and the output it names when it names them.
 */
export interface Failure {
    stage : string;
    node? : string;
    type? : string;
    port? : string;
    output? : string;
}

/** One wire of the document as the canvas draws it: from an output handle of one node to an input handle of another. */
export interface WireEdge {
    id : string;
    // the custom edge that draws the chip (`wire`)
    type : "wire";
    source : string;
    sourceHandle : string;
    target : string;
    targetHandle : string;
    className : string;
    // what a screen reader says of the wire (`edgeAria`)
    ariaLabel : string;
    data : EdgeData;
}

/**
 * Every wire of the document: one edge for each input that refers to an output of a node of known type, with the class of
 * the type that output gives (the resolved type of a transform's output, `e-geometry` when it is not known). One output
 * wired into several inputs gives several edges from the same handle. A wire held by a transform's "geometry", or leaving its
 * "geometry" output, is drawn on the merged handles `of` and `solid` (D-12).
 *
 * An edge is drawn failed (class `e-failed`, `data.failed`) when the table refuses its wire (`Wires.accepts`, from a source whose
 * type is known into a port that takes a wire), or when the evaluation's `failure` names the node and the port it goes into. A
 * failure that names a node or a port with no wire marks nothing. The edge is kept: nothing is dropped from the document.
 */
export function edgesOf( doc : GraphDocument, typeOf : TypeOf, library : Library = doc.components ?? {}, failure : Failure | null = null ) : Array<WireEdge> {
    return Object.entries( doc.nodes ).flatMap( ([id, nd]) => Object.entries( nd.in ?? {} ).flatMap( ([k, v]) => {
        const r = ref( v );
        const t = r ? typeOf( r[0] ) : null;
        if (!r || t == null) return [];
        const port = r[1] || Object.keys( t.outputs )[0];
        if (t.outputs[port] == null) return [];
        const s = givenBy( doc, typeOf, library, r[0], port );
        const own = typeOf( id )?.inputs[k];
        const want = own == null ? null : Graph.portType( own );
        const sourceHandle = rowsOf( t ).outputs.find( o => o.merged == port )?.key ?? port;
        const targetType = typeOf( id );
        const targetHandle = targetType == null ? k : rowsOf( targetType ).inputs.find( i => i.merged == k )?.key ?? k;
        const verdict = s == null || want == null ? "refused" as const : Wires.accepts( want, s.type ).verdict;
        // refused by the table: only where both ends are known (a source that gives nothing yet, or a port that takes a wire as an expression, is not a refusal)
        const failed = (s != null && want != null && verdict == "refused") || (failure != null && failure.node == id && failure.port == k);
        const data : EdgeData = { src : s?.type ?? null, dst : want == null ? null : typeof want == "string" ? want : "geometry", ...(s?.kind != null ? { kind : s.kind } : {}),
            verdict : verdict, port : k, failed : failed };
        const edge = { id : `${id}.${k}`, type : "wire" as const, source : r[0], sourceHandle : sourceHandle, target : id, targetHandle : targetHandle,
            className : failed ? edgeClass( "failed" ) : edgeClass( s?.type ?? "geometry" ), data : data };
        return [{ ...edge, ariaLabel : edgeLabel( doc, typeOf, library, edge ) }];
    } ) );
}

// ---------------------------------------------------------------- chips, labels and the legend
/** What a wire's chip shows: its text, the colour token of its dot and border (null for the failed chip, which is drawn in the bad colour), and whether it is the failed one. */
export interface Chip {
    text : string;
    token : string | null;
    failed : boolean;
}

/**
 * The chip on a wire (UI spec, "A converted wire", "Other wires: type chip", "A refused or failed wire"): a failed wire says `× point → solid`; a converted wire
 * `point → vector`, with the colour of the type it becomes; every other wire whose type is neither number nor solid its type, `curve` or `curve · arc` when the
 * kind is known, in its own colour; a number or solid wire none. `converted` and the type chips are shown when the wire is hovered, focused or selected (the
 * failed and converted ones always: see `chipAlways`).
 */
export function chipOf( d : EdgeData ) : Chip | null {
    if (d.failed) return { text : `× ${d.src ?? "nothing"} → ${d.dst ?? "port"}`, token : null, failed : true };
    if (d.src == null) return null;
    if (d.verdict == "converted" && d.dst != null) return { text : `${d.src} → ${d.dst}`, token : FAMILIES[d.dst].token, failed : false };
    if (d.src == "number" || d.src == "solid") return null;
    return { text : d.kind != null ? `${d.src} · ${d.kind}` : d.src, token : FAMILIES[d.src].token, failed : false };
}

/** The text of the chip of a wire, or null when it has none. */
export function chipText( d : EdgeData ) : string | null {
    return chipOf( d )?.text ?? null;
}

/** Whether the chip of a wire is shown at rest: the chip of a converted wire and of a failed one. The others show on hover, focus and selection. */
export function chipAlways( d : EdgeData ) : boolean {
    return d.failed || d.verdict == "converted";
}

/**
 * What a screen reader says of a wire: `{source node} {output} ({type}) to {target node} {input} ({type})`, ending `, converted` for a converted wire
 * and `, failed` for a failed one, so colour is never the only signal.
 */
export function edgeAria( srcNode : string, srcPort : string, srcType : string, dstNode : string, dstPort : string, dstType : string, state? : "converted" | "failed" ) : string {
    return `${srcNode} ${srcPort} (${srcType}) to ${dstNode} ${dstPort} (${dstType})${state == null ? "" : ", " + state}`;
}

// the words of an edge: the nodes as sentences name them, the ports by the label their row shows
function edgeLabel( doc : GraphDocument, typeOf : TypeOf, library : Library, e : Omit<WireEdge, "ariaLabel"> ) : string {
    const name = ( id : string ) => nodeName( doc.nodes[id]?.label, typeOf( id )?.title ?? id, id );
    const from = typeOf( e.source ), to = typeOf( e.target );
    const out = from == null ? undefined : rowsOf( from ).outputs.find( o => o.key == e.sourceHandle );
    const inp = to == null ? undefined : rowsOf( to ).inputs.find( i => i.key == e.targetHandle );
    const srcPort = out?.merged != null ? outputLook( doc, e.source, library )?.label ?? e.sourceHandle : e.sourceHandle;
    const dstPort = inp?.merged != null ? inputLook( doc, e.target, library )?.label ?? e.targetHandle : inp?.port.label ?? e.targetHandle;
    return edgeAria( name( e.source ), srcPort, e.data.src ?? "geometry", name( e.target ), dstPort, e.data.dst ?? "value", e.data.failed ? "failed" : e.data.verdict == "converted" ? "converted" : undefined );
}

/**
 * What the row of a failed wire reads (the target row, in the bad colour): `× Point (p) gives a point`, the source named as sentences name it. The
 * engine's message, which says what to do next, shows in the readout below.
 */
export function failedText( doc : GraphDocument, typeOf : TypeOf, e : { source : string, data : EdgeData } ) : string {
    const name = nodeName( doc.nodes[e.source]?.label, typeOf( e.source )?.title ?? e.source, e.source );
    return e.data.src == null ? `× ${name} gives nothing` : `× ${name} gives ${a( e.data.src )}`;
}

/** The one-line meaning of a lossless conversion, from the library's table, for the title of a converted wire (null when the table has none for this pair). */
export function conversionNote( src : WireType, dst : WireType ) : string | null {
    return Wires.CONVERSIONS.entries.find( x => x.from == src && x.to == dst )?.note ?? null;
}

/** One row of the Port types legend: a type, the name of its family, and `from {type}` for a type a lossless conversion makes. */
export interface LegendRow {
    type : Shown;
    family : string;
    from : string | null;
}

/**
 * The Port types legend (UI spec, "Types legend"): the 15 types and geometry (sketch and region since #323, in the curves family), in the spec's order, each with its family from `FAMILIES`
 * and its `from {type}` from the lossless entries of `Wires.CONVERSIONS`. It is a table, so it needs no evaluation and cannot fail.
 */
export const LEGEND : ReadonlyArray<LegendRow> = Object.freeze( ( ["point", "vector", "plane", "domain", "curve", "sketch", "region", "surface", "solid", "mesh", "number", "integer", "boolean", "text", "colour", "geometry"] as Array<Shown> )
    .map( ( type ) : LegendRow => {
        const from = Wires.CONVERSIONS.entries.filter( c => c.lossless && c.to == type ).map( c => c.from );
        return Object.freeze( { type : type, family : FAMILIES[type].family, from : from.length == 0 ? null : `from ${from.join( ", " )}` } );
    } ) );

/**
 * The text a wired input row reads, `← {node}` and through a conversion `← {node} (as vector)`, or null when the input holds no
 * reference. The node is shown by its label, else its id.
 */
export function wiredTextOf( doc : GraphDocument, typeOf : TypeOf, id : string, k : string, library : Library = doc.components ?? {} ) : string | null {
    const r = ref( doc.nodes[id]?.in?.[k] );
    if (r == null) return null;
    const own = typeOf( id )?.inputs[k], s = givenBy( doc, typeOf, library, r[0], r[1] );
    const want = own == null ? null : Graph.portType( own );
    const as = s != null && typeof want == "string" && Wires.accepts( want, s.type ).verdict == "converted" ? want : undefined;
    return wiredText( doc.nodes[r[0]]?.label ?? r[0], as );
}

// ---------------------------------------------------------------- values written in a port
/** What reading the text of a value gives: the value in the type's JSON form, or why the text is refused. */
export type Parsed = { ok : true, value : unknown } | { ok : false, reason : string };

// a number as it is written, like 1, -2.5, .5, 1e-3 (anything else in a list is an expression over number nodes)
const NUMERAL = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/;

// the items of a comma-separated list, split at the commas that are not inside brackets (an expression may call `max( a, b )`)
function items( text : string ) : Array<string> {
    const out : Array<string> = [];
    let depth = 0, from = 0;
    for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (c == "(" || c == "[") depth++;
        else if (c == ")" || c == "]") depth--;
        else if (c == "," && depth == 0) { out.push( text.slice( from, i ) ); from = i + 1; }
    }
    out.push( text.slice( from ) );
    return out.map( x => x.trim() );
}

/**
 * A value as the text of its control shows it: a point, a vector or a domain as comma-separated values (`1, w * 2, 0`: a number
 * as a number, an expression as written), a plane, a curve or a surface as JSON, a boolean, an integer or a colour as itself.
 */
export function literalText( type : WireType, value : unknown ) : string {
    if ((type == "point" || type == "vector" || type == "domain") && Array.isArray( value )) return value.map( x => String( x ) ).join( ", " );
    if (typeof value == "string") return value;
    if (typeof value == "number" || typeof value == "boolean") return String( value );
    return JSON.stringify( value ) ?? "";
}

/**
 * Reads the text of a control into the type's JSON form, checked as the compiler checks it (`Wires.check`), so a value the
 * control accepts is a value `Graph.compile` accepts: a point, a vector or a domain from comma-separated values (each a number
 * where it is written as one and an expression otherwise), a plane, a curve or a surface from JSON, a boolean from `true` or
 * `false`, an integer from a whole number or an expression, a colour as written (`#B5653A`). A refusal gives `Wires.check`'s
 * reason. A parsed object is returned as it is parsed and read by its known keys only, never spread into another.
 */
export function parseLiteral( type : WireType, text : string ) : Parsed {
    const t = text.trim();
    const check = ( value : unknown ) : Parsed => { const bad = Wires.check( type, value ); return bad == null ? { ok : true, value : value } : { ok : false, reason : bad }; };
    switch (type) {
        case "point": case "vector": case "domain": {
            const parts = items( t );
            if (parts.some( x => x == "" )) return { ok : false, reason : `${Wires.article( type )} ${type} has no empty value: write each as a number or an expression` };
            return check( parts.map( x => NUMERAL.test( x ) ? Number( x ) : x ) );
        }
        case "plane": case "curve": case "surface": {
            let parsed : unknown;
            try { parsed = JSON.parse( t ); } catch (e) { return { ok : false, reason : `${Wires.article( type )} ${type} is written as JSON: ${(e as Error).message}` }; }
            return check( parsed );
        }
        case "boolean": return check( t == "true" ? true : t == "false" ? false : t );
        case "integer": return t == "" ? { ok : false, reason : "an integer is a whole number or an expression" } : check( NUMERAL.test( t ) ? Number( t ) : t );
        case "colour": return check( t );
        default: return { ok : false, reason : `${Wires.article( type )} ${type} is wired, not written` };
    }
}

/** What a control of a value says it takes (its tooltip while the text is a value): `a point: three values, numbers or expressions, separated by commas`. */
export function literalHint( type : WireType ) : string {
    switch (type) {
        case "point": case "vector": return `${capital( a( type ) )}: three values, numbers or expressions, separated by commas`;
        case "domain": return "A domain: two values, from and to, numbers or expressions, separated by commas";
        case "plane": return 'A plane as JSON: { "origin" : [x, y, z], "x" : [x, y, z], "y" : [x, y, z] }';
        case "curve": return 'A NURBS curve as JSON: { "degree", "knots", "points", "weights" }';
        case "surface": return 'A NURBS surface as JSON: { "degreeU", "degreeV", "knotsU", "knotsV", "points", "weights" }';
        case "colour": return "A colour written #rrggbb";
        case "boolean": return "true or false";
        case "integer": return "A whole number, or an expression over number nodes";
        default: return capital( a( type ) );
    }
}

/** Writes a value into an input of a node, as a copy: the document never shares an object with a control. */
export function writeLiteral( node : GraphNode, port : string, value : unknown ) : void {
    node.in = { ...node.in, [port] : JSON.parse( JSON.stringify( value ) ) };
}

// ---------------------------------------------------------------- writing a wire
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
 * so a curve wired into a pipe's `path` takes the place of the pipe's `x`, `y` and `z`, and a sketch's region an extrusion's `profile`. Nothing else changes. The deleted
 * ports take their defaults again when the wire is removed. `typeOf` gives a node's type (the registry's by default; the
 * editor passes its own, which also knows components). The ends are the document's own ports; `route` finds them for the
 * editor's merged handles.
 */
export function connect( doc : GraphDocument, c : Link, typeOf : TypeOf = registryTypes( doc ) ) : void {
    const n = doc.nodes[c.target];
    if (n == null || c.targetHandle == null) return;
    const src = typeOf( c.source ), first = src == null ? null : Object.keys( src.outputs )[0];
    const to = c.sourceHandle == null || c.sourceHandle == "" || c.sourceHandle == first ? "@" + c.source : "@" + c.source + "." + c.sourceHandle;
    const p = typeOf( c.target )?.inputs[c.targetHandle];
    const inputs = { ...n.in, [c.targetHandle] : to };
    if (p != null && (p.kind == "curve" || p.kind == "geometry" || p.kind == "region")) for (const r of p.replaces ?? []) delete inputs[r];
    n.in = inputs;
}

/**
 * Writes a wire dropped on the canvas, as `connect` does, but for the handles of the editor's merged rows (D-12): a drop on a
 * transform's one input is written into "of" for a source that gives a solid and into "geometry" otherwise (the other port is
 * deleted, so the document never holds both), and a drag from a transform's one output is written `"@{id}"` (its solid) or
 * `"@{id}.geometry"`, by what it gives now (`Graph.resolvedType`): a solid is written the first way, anything else the second,
 * and while its input is not wired, the first way into a port that takes a solid and the second way into any other. One call is one edit.
 */
export function route( doc : GraphDocument, c : Link, typeOf : TypeOf = registryTypes( doc ), library : Library = doc.components ?? {} ) : void {
    const from = typeOf( c.source ), to = typeOf( c.target );
    if (from == null || to == null || c.targetHandle == null) { connect( doc, c, typeOf ); return; }
    const out = rowsOf( from ).outputs.find( o => o.key == (c.sourceHandle || Object.keys( from.outputs )[0]) );
    const input = rowsOf( to ).inputs.find( i => i.key == c.targetHandle );
    // what the source gives: the merged output by the document, any other by its declared type
    let have : WireType | null;
    if (out?.merged != null) have = mergedGives( doc, c.source, library );
    else have = givenBy( doc, typeOf, library, c.source, out?.key ?? "" )?.type ?? null;
    // the handle to write the reference from: a merged output is "solid" for a solid, "geometry" for the rest; while unknown, by what the port takes
    let sourceHandle = c.sourceHandle;
    if (out?.merged != null) {
        const takesSolid = input == null ? false : input.merged != null || Graph.accepts( input.port, "solid" ).verdict != "refused";
        sourceHandle = have == "solid" || (have == null && takesSolid) ? out.key : out.merged;
    }
    const merged = input?.merged != null;
    const targetHandle = merged && have != null && have != "solid" ? input!.merged! : c.targetHandle;
    connect( doc, { source : c.source, target : c.target, sourceHandle : sourceHandle, targetHandle : targetHandle }, typeOf );
    // a solid goes to "of" and takes the place of "geometry"; the other way round `connect` deletes "of" (the geometry port's `replaces`)
    if (merged && targetHandle == input!.key) { const n = doc.nodes[c.target]; if (n.in != null) delete n.in[input!.merged!]; }
}

// ---------------------------------------------------------------- dragging a wire
/** How a port fares against the wire being dragged: it fits as it is, it fits through a conversion, or it is refused. */
export type DragClass = "exact" | "converted" | "refused";

/**
 * Whether a wire that gives `have` (a type, `geometry` for any of the four kinds, or the list of types it may give) fits a port that
 * takes `want` (`wantOf`), in the table's words: `exact` when one of the types fits as it is, else `converted` when one fits through
 * a lossless conversion, else `refused`; always `refused` when both ends are the same node. The port's `accept` is the table's verdict.
 */
export function classify( have : Shown | ReadonlyArray<WireType>, want : WireType | WireKinds | null, sameNode = false ) : { class : DragClass, accept : WireAccept } {
    const refused : WireAccept = { verdict : "refused", why : "none" };
    if (sameNode || want == null) return { class : "refused", accept : refused };
    const list = typeof have == "string" ? (have == "geometry" ? Wires.GEOMETRY : [have]) : have;
    const all = list.map( t => Wires.accepts( want, t ) );
    const best = all.find( x => x.verdict == "exact" ) ?? all.find( x => x.verdict == "converted" ) ?? all[0] ?? refused;
    return { class : best.verdict, accept : best };
}

/** The conversion card shown while a wire is dragged over a port that converts it: `point → vector: {the note of the library's table}`. */
export function conversionCard( src : WireType, dst : WireType ) : string {
    const c = Wires.CONVERSIONS.entries.find( x => x.from == src && x.to == dst );
    return c == null ? `${src} → ${dst}` : `${src} → ${dst}: ${c.note}`;
}

/** Why a wire is refused: the ends are the wrong way round, a node cannot take its own output, or the type does not fit the port. */
export type Refusal =
    | { why : "ends" }
    | { why : "own", node : string }
    | { why : "type", from : string, have : Shown, to : string, port : string, want : WireType | WireKinds, accept : WireAccept };

/**
 * The sentence for a refused wire (UI spec, "Copywriting Contract": five templates, D-04): what each side is, and what to do, the next
 * step last. Nodes are named as `Pipe (pipe1)` (`nodeName`), ports by their label in quotes. The converter named for a lossy
 * conversion and the kinds a generic port takes come from the library's tables. No sentence says "invalid", "error" or "oops".
 */
export function refusalText( r : Refusal ) : string {
    if (r.why == "ends") return "Connect an output (on the right) to an input (on the left).";
    if (r.why == "own") return `${r.node} cannot take its own output. Connect an output of another node instead.`;
    const head = `${r.from} gives ${a( r.have )}, but ${r.to} takes`;
    if (typeof r.want != "string") {
        const kinds = Wires.kinds( r.want.geometry );
        return `${r.to} takes ${kinds} at "${r.port}", not ${a( r.have )}. Connect ${kinds} output instead.`;
    }
    const lossy = r.accept.verdict == "refused" && r.accept.why == "lossy" ? r.accept.conversion?.converter : undefined;
    if (lossy != null) return `${head} ${a( r.want )} at "${r.port}". Turning ${a( r.have )} into ${a( r.want )} loses information, so it is never done silently. `
        + `Add a "${Graph.REGISTRY[lossy].title}" node between them.`;
    return `${head} ${a( r.want )} at "${r.port}". ${capital( a( r.have ) )} cannot become ${a( r.want )}. Connect ${a( r.want )} output instead.`;
}

/** The end of a wire being dragged, or a port under it: a node's handle, and which side of the node it is on (an output is a source). */
export interface End {
    node : string;
    handle : string;
    side : "source" | "target";
}

// what an output gives now: the types it may give, and the one it shows (`geometry` while a transform's input is not wired)
function gives( doc : GraphDocument, typeOf : TypeOf, library : Library, e : End ) : { types : ReadonlyArray<WireType>, shown : Shown } | null {
    const t = typeOf( e.node );
    const out = t == null ? undefined : rowsOf( t ).outputs.find( o => o.key == e.handle );
    if (out == null) return null;
    if (out.merged != null) {
        const g = mergedGives( doc, e.node, library );
        return g == null ? { types : Wires.GEOMETRY, shown : "geometry" } : { types : [g], shown : g };
    }
    const s = givenBy( doc, typeOf, library, e.node, e.handle );
    return s == null ? { types : Wires.GEOMETRY, shown : "geometry" } : { types : [s.type], shown : s.type };
}

// the input row at a handle, with what it takes and the label it shows
function takes( doc : GraphDocument, typeOf : TypeOf, library : Library, e : End ) : { want : WireType | WireKinds | null, label : string, shown : Shown } | null {
    const t = typeOf( e.node );
    const row = t == null ? undefined : rowsOf( t ).inputs.find( i => i.key == e.handle );
    if (row == null) return null;
    if (row.merged != null) {
        const look = inputLook( doc, e.node, library );
        return { want : wantOf( row ), label : look?.label ?? row.port.label, shown : "geometry" };
    }
    const want = wantOf( row );
    return { want : want, label : row.port.label, shown : typeof want == "string" ? want : "geometry" };
}

/** The type of the wire a drag from this end carries, for the colour and width of the line while it is dragged. */
export function dragType( doc : GraphDocument, typeOf : TypeOf, d : End, library : Library = doc.components ?? {} ) : Shown {
    if (d.side == "source") return gives( doc, typeOf, library, d )?.shown ?? "geometry";
    const t = takes( doc, typeOf, library, d );
    return t == null ? "geometry" : t.shown;
}

/** What the wire being dragged from `drag` does at the port `over`: its class, and the card's sentence (the conversion or the refusal; null when it fits as it is). */
export interface Judgement {
    class : DragClass;
    text : string | null;
}

/**
 * The verdict on the wire from the end `drag` to the port `over`, from the document and the library's table: null when `over` is the
 * dragged handle itself. The sentence is `conversionCard` for a converted wire and `refusalText` for a refused one; the source of a
 * transform's one output whose input is not wired is `geometry`, and it is judged by the kinds it may give.
 */
export function judge( doc : GraphDocument, typeOf : TypeOf, drag : End, over : End, library : Library = doc.components ?? {} ) : Judgement | null {
    if (drag.node == over.node && drag.handle == over.handle && drag.side == over.side) return null;
    const name = ( id : string ) => nodeName( doc.nodes[id]?.label, typeOf( id )?.title ?? id, id );
    if (drag.node == over.node) return { class : "refused", text : refusalText( { why : "own", node : name( drag.node ) } ) };
    if (drag.side == over.side) return { class : "refused", text : refusalText( { why : "ends" } ) };
    const src = drag.side == "source" ? drag : over, dst = drag.side == "source" ? over : drag;
    const g = gives( doc, typeOf, library, src ), p = takes( doc, typeOf, library, dst );
    if (g == null || p == null || p.want == null) return { class : "refused", text : null };
    const c = classify( g.types, p.want );
    if (c.class == "exact") return { class : "exact", text : null };
    if (c.class == "converted") return { class : "converted", text : c.accept.verdict == "converted" && g.shown != "geometry" ? conversionCard( g.shown, c.accept.conversion.to ) : null };
    return { class : "refused", text : refusalText( { why : "type", from : name( src.node ), have : g.shown, to : name( dst.node ), port : p.label, want : p.want, accept : c.accept } ) };
}

/** The class a handle takes while `drag` is dragged: `drag-exact`, `drag-converted`, `drag-refused`, or "" for the dragged handle itself. */
export function dragClass( doc : GraphDocument, typeOf : TypeOf, drag : End, over : End, library : Library = doc.components ?? {} ) : string {
    const j = judge( doc, typeOf, drag, over, library );
    return j == null ? "" : "drag-" + j.class;
}
