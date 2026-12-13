// The node editor: a React Flow canvas over a graph document (docs/visual-programming.md). The document is the truth;
// the canvas's nodes and edges are derived from it, and every edit is written back into it and sent to the worker.
import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState, createContext, useContext, useMemo } from "react";
import { ReactFlow, ReactFlowProvider, Handle, Position, BaseEdge, EdgeLabelRenderer, getBezierPath, useNodesState, useEdgesState, useReactFlow, useConnection, Background, Controls, MiniMap } from "@xyflow/react";
import type { Node, Edge, EdgeProps, Connection, NodeProps, FinalConnectionState } from "@xyflow/react";
import flowCss from "@xyflow/react/dist/style.css";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { Graph, Expr, EngineClient } from "../src/index.js";
import type { GraphDocument, GraphPort, GraphValue, ModelValue, WireType } from "../src/index.js";
import { SAMPLES } from "./samples.js";
import { History } from "./history.js";
import { NumberField, ToggleField, ChoiceField } from "./controls/NumberField.js";
import { ParamMenu } from "./controls/ParamMenu.js";
import type { ParamMeta } from "./controls/ParamMenu.js";
import { resolve as resolveRange } from "./controls/math.js";
import { layout } from "./shelf.js";
import { portWire, edgesOf, route, ref, rowsOf, inputLook, outputLook, lookFor, handleTitle, connectText, wiredTextOf, judge, dragClass, dragType, FAMILIES,
    literalText, literalHint, parseLiteral, writeLiteral, chipOf, chipAlways, conversionNote, failedText, LEGEND } from "./wires.js";
import type { End, Shown, InputRow, EdgeData, Failure } from "./wires.js";
import { encode, fromLink, restore, autosave, saveFile, saveBinary, openFile, forgetFile, LINK_KEY, inViewer, zip } from "./storage.js";
import type { ShelfSpec, Box } from "./shelf.js";
import { typeOf, makeComponent, unpack, usage } from "./components.js";
import { starterSketch, dimensionsOf, setDimension, setParameter, addParameter } from "./sketch.js";
import { dress, PRESETS } from "./looks.js";
import { readout, valueKey, isPreviewable, previewToggle, previewing, togglePreview, hoverCard } from "./values.js";
import { buildPreviews, setResolution, scaleMarks, pickPreview, light as lightPreview, viewLabel, dispose as disposePreviews, tokens as previewTokens } from "./previews.js";
import type { Look } from "./looks.js";

declare const WORKER_SOURCE : string;
// a document the build opens on (EDITOR_START), or ""
declare const START_DOC : string;

const REGISTRY = Graph.REGISTRY;
const clone = <T,>( x : T ) : T => JSON.parse( JSON.stringify( x ) ) as T;

const isGraph = ( d : unknown ) : d is GraphDocument => typeof d == "object" && d != null && (d as GraphDocument).version === 2 && typeof (d as GraphDocument).nodes == "object";
// the document the editor opens with: the last one autosaved in this browser, else the first sample (a document in the
// link, #g=..., replaces it as soon as it is decoded)
const SAVED = restore();
const START = (() => { try { const d = START_DOC ? JSON.parse( START_DOC ) as unknown : null; return isGraph( d ) ? d : null; } catch { return null; } })();
let DOC : GraphDocument = isGraph( SAVED ) ? SAVED : START != null ? clone( START ) : clone( SAMPLES[0].doc );
// The graph on the canvas: the document, or one of its components being edited (SCOPES: the components opened, the
// innermost last, by name in the document's `components`). Undo, autosave, files and links are of the whole document.
const SCOPES : Array<string> = [];
const G = () : GraphDocument => { const s = SCOPES[SCOPES.length - 1]; return s != null && DOC.components?.[s] != null ? DOC.components[s] : DOC; };
const setG = ( g : GraphDocument ) => { const s = SCOPES[SCOPES.length - 1]; if (s != null && DOC.components?.[s] != null) DOC.components[s] = g; else DOC = { ...g, components : DOC.components }; };
const LIB = () => DOC.components ?? {};
// a node's type: the registry's, or an instance's, from its component
const T = ( id : string ) => typeOf( G().nodes[id], LIB() );
// what the graph builds for a solid node: "@id", or an instance's first output
const solidRef = ( id : string ) => {
    if (G().nodes[id]?.type != "component") return "@" + id;
    const o = Object.keys( T( id )?.outputs ?? {} )[0];
    return o == null ? "@" + id : `@${id}.${o}`;
};
// what the worker builds: the document, or the component being edited with the document's library
const evalDoc = () : GraphDocument => G() === DOC ? DOC : { ...G(), components : LIB() };
// the solid node the 3D view shows: the one asked for with Show, else the document's first output
const shownNode = () : string => {
    const s = G().view?.show;
    if (typeof s == "string" && G().nodes[s] != null) return s;
    return ref( Object.values( G().outputs ?? {} )[0] )?.[0] ?? "";
};
// the name of the output that exports a node, if any; adding one names it after the node, removing the last is refused
const outputOf = ( id : string ) : string | null => Object.entries( G().outputs ?? {} ).find( ([, v]) => ref( v )?.[0] == id )?.[0] ?? null;
const toggleOutput = ( id : string ) => {
    const name = outputOf( id );
    if (name == null) G().outputs = { ...G().outputs, [id] : solidRef( id ) };
    else if (Object.keys( G().outputs ).length > 1) delete G().outputs[name];
};
const view = () => { const g = G(); g.view = g.view ?? {}; g.view.nodes = g.view.nodes ?? {}; return g.view.nodes; };

// ---------------------------------------------------------------- undo: a snapshot of the document after each edit
// One user action can reach the document through several callbacks (deleting a node also deletes its wires), so the
// snapshot is taken once, after the current event, from everything recorded during it. A key names a stream of edits
// that merge into one step (one slider); edits with different keys in the same event do not merge.
const history = new History<GraphDocument>();
const history_ = window.history;
history.reset( DOC );
let recordQueued = false, recordKey : string | null = null, historyListener = () => {};
function record( key : string | null = null ) {
    recordKey = recordQueued && recordKey != key ? null : key;
    if (recordQueued) return;
    recordQueued = true;
    queueMicrotask( () => {
        recordQueued = false;
        if (history.commit( DOC, recordKey, performance.now() )) { historyListener(); autosave( DOC ); }
        recordKey = null;
    } );
}

// ---------------------------------------------------------------- evaluation: one job in flight, the latest edit wins
// A mesh as the worker sends it: positions, triangles, and per triangle the index of its face's persistent name.
// The analysis mesh comes first; the view mesh (from the exact shell, within 0.1 mm) replaces it when ready (refine).
interface Mesh { pos? : Float32Array; idx? : Uint32Array; face? : Uint32Array; names? : Array<string>; normal? : Float32Array; refine? : boolean; deviation? : number | null;
    looks? : Array<Look> }
interface Result extends Mesh { seq : number; ok : boolean; ms : number; error? : string; volume? : number; faces? : number;
    verdict? : { kind : string, reasons : string[] }; nodes? : Record<string, string>; model? : unknown; shelf? : boolean; params? : Record<string, number>;
    off? : Array<string>;
    // where an evaluation failed (the fields of a GraphError): the node and port a wire fails at are drawn failed
    failure? : Failure;
    // every value of the document (`Graph.values`): its type, kind, persistent name and value; with the data to draw it for the nodes
    // in view.preview (a shelf's summary has none). Read by the readouts and the previews (Plans 08 and 09)
    values? : Array<GraphValue> }
// one output of a shelf evaluation, sent as soon as it is built, and again with its view mesh
interface Part extends Mesh { seq : number; part : string; pos : Float32Array; idx : Uint32Array; verdict : string }
// the engine, in a worker of its own (editor/worker.ts); the editor's one view of it evaluates the document on display
const engine = new EngineClient( new Worker( URL.createObjectURL( new Blob( [WORKER_SOURCE], { type : "text/javascript" } ) ) ) );
const shown3d = engine.view( "editor" );
// the camera frames the solid of the first evaluation sent after a document is opened (fitAt), not a stale one
let fitWanted = true, fitAt = 0;
// SHELF: every output at once. A shelf request is sent at once, even while one is running: the worker drops a shelf
// as soon as a newer request arrives, and parts of an older one are ignored here
let SHELF = false;
let busy = false, pending = false, seq = 0, listener : ( r : Result ) => void = () => {}, partListener : ( p : Part ) => void = () => {},
    refineListener : ( m : Mesh ) => void = () => {};
// ---------------------------------------------------------------- parameters
// How a number node shows lives in view.params[id] (it never changes what is built). Its range is fixed for the session
// once seen (a range recomputed from the current value would move under the thumb), and soft: typing beyond is allowed.
const metaOf = ( id : string ) : ParamMeta => ((G().view as { params? : Record<string, ParamMeta> } | undefined)?.params ?? {})[id] ?? {};
const setMeta = ( id : string, m : ParamMeta ) => {
    G().view = G().view ?? {};
    const v = G().view as { params? : Record<string, ParamMeta> };
    v.params = { ...(v.params ?? {}), [id] : m };
};
const sessionRange = new Map<string, { min : number, max : number, step : number }>(), openValue = new Map<string, number>();
const forgetSession = () => { sessionRange.clear(); openValue.clear(); };
function rangeOf( key : string, value : number, given : { min? : number, max? : number, step? : number }, whole : boolean, tame : boolean ) {
    const k = `${key}|${given.min}|${given.max}|${given.step}`;
    if (!sessionRange.has( k )) sessionRange.set( k, resolveRange( isFinite( value ) ? value : 0, given, whole, tame ) );
    if (!openValue.has( key ) && isFinite( value )) openValue.set( key, value );
    return sessionRange.get( k )!;
}
// Live or on release: decided at the start of each gesture from the median of the last three rebuilds, with
// hysteresis (live below 120 ms, on release above 250 ms)
const times : Array<number> = [];
let liveMode = true;
function noteTime( ms : number ) {
    times.push( ms );
    if (times.length > 3) times.shift();
    const m = [...times].sort( (a, b) => a - b )[Math.floor( times.length / 2 )];
    if (liveMode && m > 250) liveMode = false; else if (!liveMode && m < 120) liveMode = true;
}
const typicalMs = () => times.length ? [...times].sort( (a, b) => a - b )[Math.floor( times.length / 2 )] : 0;
// what each evaluation was of, to offer the last buildable state back
const sent = new Map<number, string>();
let lastGood : string | null = null;

function evaluate() {
    if (busy && !SHELF) { pending = true; return; }
    busy = true;
    const shown = shownNode();
    shown3d.evaluate( { seq : ++seq, doc : evalDoc(), output : shown == "" ? undefined : solidRef( shown ), shelf : SHELF } );
    sent.set( seq, JSON.stringify( DOC ) );
    for (const k of sent.keys()) if (k < seq - 20) sent.delete( k );
    if (fitWanted) { fitWanted = false; fitAt = seq; }
}
shown3d.listen( r => {
    // the end of a request's work: nothing to show
    if (r.kind == "done") return;
    // a refusal has the seq of the request when it could be read; it ends the job like a failed result
    const at = typeof r.seq == "number" ? r.seq : seq;
    if (at != seq && (SHELF || r.kind == "part")) return;
    if (r.kind == "part") { partListener( r ); return; }
    // a finer mesh of the solid on display: not a new evaluation
    if (r.kind == "refine") { if (at == seq) refineListener( r ); return; }
    // anything else an engine may send an editor that does not know it
    if (r.kind != "result" && r.kind != "shelf" && r.kind != "refused") return;
    busy = false;
    listener( r.kind == "refused" ? { seq : at, ok : false, ms : 0, error : r.error } : r );
    if (pending) { pending = false; evaluate(); }
} );

// ---------------------------------------------------------------- print files
// The STL of an output (or of any solid node, "@id"), meshed by the worker from the exact faces within 0.02 mm.
interface StlReply { ok : boolean; data? : ArrayBuffer; triangles? : number; deviation? : number | null; verdict? : string; error? : string }
let stlSeq = 0;
// (no `name`: the file's header is `<key>, from nurbs-ts`, as the editor has always written it)
async function requestStl( output : string, name : string ) : Promise<StlReply> {
    const r = await engine.export( { id : `${name}#${++stlSeq}`, doc : evalDoc(), output, format : "stl" } );
    return r.kind == "file" ? r : { ok : false, error : r.error };
}
const fileName = ( s : string ) => s.normalize( "NFD" ).replace( /[\u0300-\u036f]/g, "" ).replace( /[^A-Za-z0-9_-]+/g, "-" ).replace( /^-|-$/g, "" ) || "graph";

// ---------------------------------------------------------------- nodes
interface Edit {
    // a value while a gesture lasts (rebuilt live when rebuilds are quick), and the gesture's end (an undo step)
    preview( id : string, k : string, v : number ) : void;
    commit( id : string, k : string, v : number | string, key : string ) : void;
    holding( on : boolean ) : void;
    menu( id : string, at : { x : number, y : number } ) : void;
    locate( id : string ) : void;
    params : Record<string, number>;
}
interface ComponentActions { open( id : string ) : void; unpack( id : string ) : void }
// `drag` is the end of the wire being dragged (null at rest): every port takes a class that says whether the wire fits it. `failed` is the
// text of each input row whose wire is drawn failed ("node.handle"), `hover` and `focus` the edge the pointer is over and the one with the focus
// `values` is the latest result's values by `valueKey( node, port )`: the readouts of the output rows (they stay until the next result replaces them)
const Ctx = createContext<{ status : Record<string, string>, shown : string, changed : ( key? : string ) => void, edit : Edit | null, comp : ComponentActions | null, drag : End | null,
    failed : Record<string, string>, hover : string | null, focus : string | null, values : ReadonlyMap<string, GraphValue>, shelf : boolean }>(
    { status : {}, shown : "", changed : () => {}, edit : null, comp : null, drag : null, failed : {}, hover : null, focus : null, values : new Map(), shelf : false } );
// how an instance's input shows: as the component shows that number node
const instanceMeta = ( id : string, k : string ) : ParamMeta | null => {
    const n = G().nodes[id];
    if (n?.type != "component" || !n.use?.startsWith( "#" )) return null;
    return ((LIB()[n.use.slice( 1 )]?.view as { params? : Record<string, ParamMeta> } | undefined)?.params ?? {})[k] ?? {};
};
// an instance input's default: the component's number node, as it is there (a number or an expression)
const instanceDefault = ( id : string, k : string ) : ModelValue | undefined => {
    const n = G().nodes[id];
    const v = n?.type == "component" && n.use?.startsWith( "#" ) ? LIB()[n.use.slice( 1 )]?.nodes[k]?.in?.value : undefined;
    return typeof v == "number" || typeof v == "string" ? v : undefined;
};

// A number input of a node, or a parameter of the panel: a number node shows as its kind (number, switch, choice);
// another node's number port as a compact number with a range tamed to its value
function ParamControl( { id, k, port, full } : { id : string, k : string, port : Extract<GraphPort, { kind : "number" }>, full? : boolean } ) {
    const { edit } = useContext( Ctx );
    if (edit == null) return null;
    const isParam = G().nodes[id].type == "number";
    const inst = instanceMeta( id, k );
    const meta = isParam ? metaOf( id ) : inst ?? {};
    const raw = G().nodes[id].in?.[k] ?? (inst != null ? instanceDefault( id, k ) : undefined);
    const value : number | string = typeof raw == "number" || typeof raw == "string" ? raw : port.value;
    // an expression's value now: a number node's own parameter, or an instance's (named under its id); a sketch's input
    // has none to show (its id__name parameters are its published points, not its inputs)
    const computed = typeof value == "string" && G().nodes[id].type != "sketch" ? edit.params[isParam ? id : `${id}__${k}`] ?? null : null;
    const label = full && isParam ? (G().nodes[id].label ?? id) : port.label;
    const fid = `p-${id}-${k}${full ? "-panel" : ""}`;
    if (meta.kind == "toggle" || (!isParam && inst == null && port.integer && port.min == 0 && port.max == 1)) return <ToggleField label={label} id={fid} value={Number( value ) || 0} onCommit={( v, key ) => edit.commit( id, k, v, key )} />;
    if (meta.kind == "choice" && meta.presets && meta.presets.length > 1)
        return <ChoiceField label={label} id={fid} value={Number( value )} options={meta.presets} segments={full ? 5 : 3} onCommit={( v, key ) => edit.commit( id, k, v, key )} />;
    const n = typeof value == "number" ? value : computed ?? port.value;
    const own = isParam || inst != null;
    const range = rangeOf( `${id}.${k}`, n, own ? { min : meta.min, max : meta.max, step : meta.step } : { min : port.min, max : port.max, step : port.step }, !!port.integer, !own );
    return <NumberField label={label} id={fid} value={value} computed={computed} range={range} compact={!full} unit={meta.unit ?? port.unit}
        hard={port.integer ? { integer : true } : undefined} defaultValue={meta.default ?? openValue.get( `${id}.${k}` )}
        presets={meta.kind == "choice" ? undefined : meta.presets} live={() => liveMode}
        onPreview={v => edit.preview( id, k, v )} onCommit={( v, key ) => edit.commit( id, k, v, key )} onHolding={edit.holding}
        onMenu={isParam ? at => edit.menu( id, at ) : undefined} onLocate={full ? () => edit.locate( id ) : undefined} />;
}

// the class a port's handle takes while a wire is dragged ("" at rest): drag-exact, drag-converted or drag-refused
const dragging = ( drag : End | null, node : string, handle : string, side : End["side"] ) : string => {
    if (drag == null) return "";
    const c = dragClass( G(), T, drag, { node, handle, side }, LIB() );
    return c == "" ? "" : " " + c;
};
// a long wired text also reads whole in its title (the row cuts it with an ellipsis)
const wholeIfLong = ( text : string ) : string | undefined => text.length > 28 ? text : undefined;

function NumberInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "number" }> } ) {
    const { drag, failed } = useContext( Ctx );
    const r = ref( G().nodes[id].in?.[k] );
    const name = handleTitle( port.label, "number" );
    const bad = failed[`${id}.${k}`];
    const text = bad ?? (r ? wiredTextOf( G(), T, id, k, LIB() )! : "");
    return <div className="row">
        <Handle type="target" position={Position.Left} id={k} className={"h-number" + dragging( drag, id, k, "target" )} title={name} aria-label={name} />
        {r ? <><span className="lbl">{port.label}</span><span className={bad != null ? "wired bad" : "wired"} title={wholeIfLong( text )}>{text}</span></> : <ParamControl id={id} k={k} port={port} />}
    </div>;
}

// a port that takes a solid: always a wire, as it always was
function SolidInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "solid" }> } ) {
    const { drag, failed } = useContext( Ctx );
    const name = handleTitle( port.label, "solid" );
    const bad = failed[`${id}.${k}`];
    const text = bad ?? (ref( G().nodes[id].in?.[k] ) ? wiredTextOf( G(), T, id, k, LIB() )! : port.optional ? "nothing" : connectText( "solid" ));
    return <div className="row">
        <Handle type="target" position={Position.Left} id={k} className={"h-solid" + dragging( drag, id, k, "target" )} title={name} aria-label={name} />
        <span className="lbl">{port.label}</span>
        <span className={bad != null ? "wired bad" : "wired"} title={wholeIfLong( text )}>{text}</span></div>;
}

// a port that takes a wire of its own type (a pipe's path takes a curve): the dot, the label, the type in words, and the
// node it is wired to; its title and name say the type too. A geometry port that stands alone is drawn as the generic port
function WireInput( { id, k, port, type } : { id : string, k : string, port : GraphPort, type : Shown } ) {
    const { drag, failed } = useContext( Ctx );
    const r = ref( G().nodes[id].in?.[k] );
    const name = handleTitle( port.label, type, port.kind == "geometry" ? port.kinds : undefined );
    const optional = "optional" in port && port.optional === true;
    const bad = failed[`${id}.${k}`];
    const text = bad ?? (r ? wiredTextOf( G(), T, id, k, LIB() )! : optional ? "nothing" : connectText( type ));
    return <div className="row">
        <Handle type="target" position={Position.Left} id={k} className={"h-" + type + dragging( drag, id, k, "target" )} title={name} aria-label={name} />
        <span className="lbl">{port.label}</span><span className="ty">{type}</span>
        <span className={bad != null ? "wired bad" : "wired"} title={r ? wholeIfLong( text ) : undefined}>{text}</span>
    </div>;
}

// the row of a port that holds a value written in the document: its handle, then the control the type has (`children`)
function ValueRow( { id, k, port, type, tag = true, children } : { id : string, k : string, port : GraphPort, type : WireType, tag? : boolean, children : React.ReactNode } ) {
    const { drag } = useContext( Ctx );
    const name = handleTitle( port.label, type );
    return <div className="row">
        <Handle type="target" position={Position.Left} id={k} className={"h-" + type + dragging( drag, id, k, "target" )} title={name} aria-label={name} />
        {tag && <><span className="lbl">{port.label}</span><span className="ty">{type}</span></>}
        {children}
        {!tag && <span className="ty">{type}</span>}
    </div>;
}

// a point, a vector or a domain as comma-separated values (numbers or expressions), a plane, a curve or a surface as JSON: the text
// is kept as typed until it is a value of the type (`Wires.check`), then written into the document as one edit; a value that is not
// marks the field bad, with the reason in its title and name
function LiteralInput( { id, k, port, type } : { id : string, k : string, port : GraphPort, type : WireType } ) {
    const { changed } = useContext( Ctx );
    const v = literalText( type, G().nodes[id].in?.[k] ?? ("value" in port ? port.value : undefined) );
    const [text, setText] = useState( v );
    const [bad, setBad] = useState<string | null>( null );
    useEffect( () => { setText( v ); setBad( null ); }, [v] );
    const set = ( x : string ) => {
        if (x.trim() == v) { setBad( null ); return; }
        const r = parseLiteral( type, x );
        if (!r.ok) { setBad( r.reason ); return; }
        writeLiteral( G().nodes[id], k, r.value ); setBad( null ); changed();
    };
    return <ValueRow id={id} k={k} port={port} type={type}>
        <input className={"nodrag val wide lit" + (bad != null ? " bad" : "")} aria-label={bad != null ? `${port.label}: ${bad}` : port.label} aria-invalid={bad != null}
            title={bad ?? literalHint( type )} value={text} onChange={e => setText( e.target.value )} onBlur={() => set( text )}
            onKeyDown={e => { if (e.key == "Enter") (e.target as HTMLInputElement).blur(); }} />
    </ValueRow>;
}

// a switch: writes true or false
function BooleanInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "boolean" }> } ) {
    const { changed } = useContext( Ctx );
    const given = G().nodes[id].in?.[k];
    const on = typeof given == "boolean" ? given : port.value;
    return <ValueRow id={id} k={k} port={port} type="boolean" tag={false}>
        <ToggleField label={port.label} id={`p-${id}-${k}`} value={on ? 1 : 0} onCommit={v => { writeLiteral( G().nodes[id], k, v != 0 ); changed(); }} />
    </ValueRow>;
}

// a whole number (or an expression over number nodes): the number control, in steps of 1
function IntegerInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "integer" }> } ) {
    const whole : Extract<GraphPort, { kind : "number" }> = { kind : "number", label : port.label, value : typeof port.value == "number" ? port.value : 0, min : port.min, max : port.max, step : 1, integer : true };
    return <ValueRow id={id} k={k} port={port} type="integer" tag={false}><ParamControl id={id} k={k} port={whole} /></ValueRow>;
}

// a colour, #rrggbb: a text field and the swatch picker
function ColourInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "colour" }> } ) {
    const { changed } = useContext( Ctx );
    const v = literalText( "colour", G().nodes[id].in?.[k] ?? port.value );
    const [text, setText] = useState( v );
    const [bad, setBad] = useState<string | null>( null );
    useEffect( () => { setText( v ); setBad( null ); }, [v] );
    const set = ( x : string ) => {
        if (x.trim() == v) { setBad( null ); return; }
        const r = parseLiteral( "colour", x );
        if (!r.ok) { setBad( r.reason ); return; }
        writeLiteral( G().nodes[id], k, r.value ); setBad( null ); changed();
    };
    return <ValueRow id={id} k={k} port={port} type="colour">
        <input className={"nodrag val lit" + (bad != null ? " bad" : "")} aria-label={bad != null ? `${port.label}: ${bad}` : port.label} aria-invalid={bad != null}
            title={bad ?? literalHint( "colour" )} value={text} onChange={e => setText( e.target.value )} onBlur={() => set( text )}
            onKeyDown={e => { if (e.key == "Enter") (e.target as HTMLInputElement).blur(); }} />
        {/^#[0-9a-fA-F]{6}$/.test( text ) && <input type="color" className="nodrag swatch" aria-label={`${port.label}: pick`} value={text.toLowerCase()}
            onChange={e => { setText( e.target.value ); setBad( null ); writeLiteral( G().nodes[id], k, e.target.value ); changed(); }} />}
    </ValueRow>;
}

// a port that takes a wire of a type with a written form: wired, it reads `← node`; with a value of its own, its control
function ValueInput( { id, k, port, type } : { id : string, k : string, port : GraphPort, type : WireType } ) {
    const wired = ref( G().nodes[id].in?.[k] ) != null;
    if (wired || !("value" in port) || port.value === undefined) return <WireInput id={id} k={k} port={port} type={type} />;
    return port.kind == "integer" ? <IntegerInput id={id} k={k} port={port} />
        : port.kind == "boolean" ? <BooleanInput id={id} k={k} port={port} />
        : port.kind == "colour" ? <ColourInput id={id} k={k} port={port} />
        : <LiteralInput id={id} k={k} port={port} type={type} />;
}

// a transform's one input (D-12, D-18): a solid, a curve, a surface or a mesh goes in, and the row shows what is wired: the
// released solid row for a solid, the type's own dot, label and tag for the rest, the generic port only while nothing is wired
function GeometryInput( { id, row } : { id : string, row : InputRow } ) {
    const { drag, failed } = useContext( Ctx );
    const look = inputLook( G(), id, LIB() )!;
    const bad = failed[`${id}.${row.key}`], text = bad ?? look.text;
    return <div className="row">
        <Handle type="target" position={Position.Left} id={row.key} className={look.class + dragging( drag, id, row.key, "target" )} title={look.title} aria-label={look.title} />
        <span className="lbl">{look.label}</span>{look.tag != null && <span className="ty">{look.tag}</span>}
        <span className={bad != null ? "wired bad" : "wired"} title={wholeIfLong( text )}>{text}</span>
    </div>;
}

function TextInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "text" | "choice" | "function" | "profile" | "points" }> } ) {
    const { changed } = useContext( Ctx );
    const v = String( G().nodes[id].in?.[k] ?? port.value );
    const [text, setText] = useState( v );
    useEffect( () => setText( v ), [v] );
    const set = ( x : string ) => { const n = G().nodes[id]; n.in = { ...n.in, [k] : x }; changed(); };
    return <div className="row">
        <span className="lbl">{port.label}</span>
        {port.kind == "function" && <span className="expr-tag" title={`An expression of ${port.variable}, from 0 to 1, and number nodes`}>ƒ({port.variable})</span>}
        {port.kind == "choice"
            ? <select className="nodrag" aria-label={port.label} value={v} onChange={e => set( e.target.value )}>
                {port.options.map( o => <option key={o}>{o}</option> )}</select>
            : <input className="nodrag val wide" aria-label={port.label} value={text} onChange={e => setText( e.target.value )}
                onBlur={() => set( text )} onKeyDown={e => { if (e.key == "Enter") (e.target as HTMLInputElement).blur(); }} />}
        {k == "color" && /^#[0-9a-fA-F]{6}$/.test( text ) && <input type="color" className="nodrag swatch" aria-label={`${port.label}: pick`} value={text.toLowerCase()}
            onChange={e => { setText( e.target.value ); set( e.target.value ); }} />}
    </div>;
}

// a profile (JSON { outer, holes }), edited as JSON: kept as typed until it parses
function OutlineInput( { id, k, port } : { id : string, k : string, port : Extract<GraphPort, { kind : "outline" }> } ) {
    const { changed } = useContext( Ctx );
    const v = JSON.stringify( G().nodes[id].in?.[k] ?? port.value );
    const [text, setText] = useState( v );
    const [bad, setBad] = useState( false );
    useEffect( () => { setText( v ); setBad( false ); }, [v] );
    const set = ( x : string ) => {
        try { const n = G().nodes[id]; n.in = { ...n.in, [k] : JSON.parse( x ) }; setBad( false ); changed(); } catch { setBad( true ); }
    };
    return <div className="row">
        <span className="lbl">{port.label}</span>
        <input className={"nodrag val wide" + (bad ? " bad" : "")} aria-label={port.label} title="A profile as JSON: { outer, holes }" value={text}
            onChange={e => setText( e.target.value )} onBlur={() => set( text )} onKeyDown={e => { if (e.key == "Enter") (e.target as HTMLInputElement).blur(); }} />
    </div>;
}

// a sketch node's own rows (#323): its dimensions, each value a number or an expression of the parameters, and the "+"
// that adds a parameter (an input of the node by its name, usable in the dimensions). The sketch is written in code for
// now; drawing it is #332
function SketchCard( { id } : { id : string } ) {
    const { changed, edit } = useContext( Ctx );
    const n = G().nodes[id];
    const [adding, setAdding] = useState( false );
    const [name, setName] = useState( "" );
    const [why, setWhy] = useState<string | null>( null );
    const add = () => {
        const r = addParameter( n, name, 10 );
        setWhy( r );
        if (r == null) { setAdding( false ); setName( "" ); changed(); }
    };
    return <div className="sketch-card">
        {dimensionsOf( n ).map( d => d.measured
            // a measured dimension drives nothing: its value is the solved sketch's, read when the sketch publishes it (id_name)
            ? <div className="row" key={d.index}><span className="lbl" title="A measured dimension: it drives nothing, it reads the solved sketch">{d.name}</span>
                <span className="muted small">{edit?.params[`${id}_${d.name}`] != null ? `= ${String( +edit.params[`${id}_${d.name}`].toFixed( 6 ) )} (measured)` : "measured (publish it to read its value)"}</span></div>
            : <DimensionRow key={d.index} id={id} index={d.index} name={d.name} value={d.value} /> )}
        {adding
            ? <div className="row"><input className="nodrag val wide" aria-label="Name of the new parameter" placeholder="name" value={name} autoFocus
                onChange={e => setName( e.target.value )} onKeyDown={e => { if (e.key == "Enter") add(); if (e.key == "Escape") setAdding( false ); }} />
                <button className="nodrag show" onClick={add}>Add</button></div>
            : <div className="row"><button className="nodrag show" title="Add a parameter: an input of this node by its name, usable in the dimensions"
                onClick={() => { setAdding( true ); setWhy( null ); }}>+ parameter</button></div>}
        {why != null && <p className="muted small" role="alert">{why}</p>}
    </div>;
}
function DimensionRow( { id, index, name, value } : { id : string, index : number, name : string, value : string } ) {
    const { changed } = useContext( Ctx );
    const [text, setText] = useState( value );
    useEffect( () => setText( value ), [value] );
    const set = () => { if (text != value) { setDimension( G().nodes[id], index, text ); changed(); } };
    return <div className="row">
        <span className="lbl" title="A dimension of the sketch: a number, or an expression of its parameters">{name}</span>
        <input className="nodrag val wide" aria-label={`Dimension ${name}`} value={text} onChange={e => setText( e.target.value )}
            onBlur={set} onKeyDown={e => { if (e.key == "Enter") (e.target as HTMLInputElement).blur(); }} />
    </div>;
}

function GraphNodeView( { id } : NodeProps ) {
    const nd = G().nodes[id], t = T( id );
    const { status, shown, changed, comp, drag, values, shelf } = useContext( Ctx );
    if (nd == null) return null;
    if (t == null) return <div className="gn cat-component broken"><div className="gn-head"><span className="gn-title">{nd.label ?? id}</span></div>
        <p className="muted small">{nd.type == "component" ? `Uses "${nd.use ?? ""}", which this document's components do not have` : `Unknown node type "${nd.type}"`}</p></div>;
    const state = status[id] ?? "idle";
    const isSolid = Object.values( t.outputs ).includes( "solid" );
    // the ports that a wired port stands in for (a curve in a pipe's path stands in for x, y and z, a sketch's region for
    // an extrusion's profile) are not drawn
    const replaced = new Set<string>();
    for (const [k, p] of Object.entries( t.inputs )) if ((p.kind == "curve" || p.kind == "region") && ref( nd.in?.[k] )) for (const r of p.replaces ?? []) replaced.add( r );
    return <div className={"gn" + (shown == id ? " shown" : "") + " cat-" + t.category} title={t.help}>
        <div className="gn-head">
            <span className="gn-title">{nd.label ?? t.title}</span>
            {state != "parameter" && <span className={"pill " + state}>{state}</span>}
        </div>
        <div className="gn-type">{nd.type == "component" ? "Component" : t.title} · <code>{id}</code></div>
        {nd.type == "look/material" && <div className="row gn-presets">{PRESETS.map( pr => <button key={pr.name} className="nodrag show" title={`${pr.name}: ${pr.values.color}, roughness ${pr.values.roughness}`}
            style={{ borderLeft : `10px solid ${pr.values.color}` }} onClick={() => { nd.in = { ...nd.in, ...pr.values }; changed(); }}>{pr.name}</button> )}</div>}
        {nd.type == "component" && comp && <div className="row gn-comp">
            <button className="nodrag show" onClick={() => comp.open( id )} title="Open the component to edit it: every instance of it changes">Edit component</button>
            <button className="nodrag show" onClick={() => comp.unpack( id )} title="Put the component's nodes in place of this instance">Unpack</button></div>}
        {rowsOf( t ).inputs.filter( r => !replaced.has( r.key ) ).map( r => {
            const k = r.key, p = r.port;
            return r.merged != null ? <GeometryInput key={k} id={id} row={r} />
                : p.kind == "number" ? <NumberInput key={k} id={id} k={k} port={p} />
                : p.kind == "solid" ? <SolidInput key={k} id={id} k={k} port={p} />
                : p.kind == "geometry" ? <WireInput key={k} id={id} k={k} port={p} type="geometry" />
                : p.kind == "mesh" ? <WireInput key={k} id={id} k={k} port={p} type="mesh" />
                : p.kind == "curve" || p.kind == "integer" || p.kind == "boolean" || p.kind == "colour" || p.kind == "domain" || p.kind == "point" || p.kind == "vector"
                    || p.kind == "plane" || p.kind == "surface" ? <ValueInput key={k} id={id} k={k} port={p} type={portWire( p )!} />
                : p.kind == "outline" ? <OutlineInput key={k} id={id} k={k} port={p} />
                : p.kind == "region" ? <WireInput key={k} id={id} k={k} port={p} type="region" />
                : <TextInput key={k} id={id} k={k} port={p} />;
        } )}
        {nd.type == "sketch" && <SketchCard id={id} />}
        {rowsOf( t ).outputs.map( o => {
            // a transform's one output follows its input; every other output shows the type it gives
            const look = o.merged != null ? outputLook( G(), id, LIB() )! : lookFor( o.type, o.key );
            const solidOut = isSolid && (o.merged == null || look.type == "solid" || look.type == "geometry");
            // the readout of a value that has no place in space (domain, integer, boolean, text, colour), once there is one to read
            const ro = readout( values.get( valueKey( id, o.key ) ) ?? ( o.merged != null ? values.get( valueKey( id, o.merged ) ) : undefined ) );
            // a Preview toggle for an output that is drawn in space: its state is the document's view.preview, never anything built
            const preview = isPreviewable( look.type ) ? previewToggle( look.label, look.type, previewing( G(), id ), shelf ) : null;
            return <div className="row out" key={o.key}>
                {solidOut && <button className="nodrag show" aria-pressed={shown == id} onClick={() => { G().view = { ...G().view, show : id }; changed(); }}>
                    {shown == id ? "Shown" : "Show"}</button>}
                {solidOut && <button className="nodrag show out-toggle" aria-pressed={outputOf( id ) != null} title="Export this solid as an output of the graph file"
                    onClick={() => { toggleOutput( id ); changed(); }}>{outputOf( id ) != null ? "Output: " + outputOf( id ) : "Make output"}</button>}
                {preview != null && <button className="nodrag show" aria-pressed={preview.pressed} aria-label={preview.label} title={preview.title} disabled={preview.disabled}
                    onClick={() => { togglePreview( G(), id ); changed(); }}>{preview.text}</button>}
                {ro != null && <span className="out-value" title={ro.title}>
                    {ro.swatch != null && <span className="swatch" style={{ background : ro.swatch }} aria-hidden="true" />}
                    {ro.pill != null ? <span className={"pill " + ro.pill}>{ro.text}</span> : ro.text}</span>}
                <span className="lbl">{look.label}</span>{look.tag != null && <span className="ty">{look.tag}</span>}
                <Handle type="source" position={Position.Right} id={o.key} className={look.class + dragging( drag, id, o.key, "source" )} title={look.title} aria-label={look.title} /></div>;
        } )}
    </div>;
}
const nodeTypes = { g : GraphNodeView };

// a node without a place on the canvas (a document written by hand or by a program) gets one: a column per step of
// the longest chain of wires leading to it, so wires run left to right
function placeUnplaced() {
    const v = view(), depth : Record<string, number> = {}, rows : Record<number, number> = {};
    const at = ( id : string, seen : Set<string> ) : number => {
        if (depth[id] != null) return depth[id];
        if (seen.has( id )) return 0;
        seen.add( id );
        let d = 0;
        for (const x of Object.values( G().nodes[id]?.in ?? {} )) { const r = ref( x ); if (r && G().nodes[r[0]] != null) d = Math.max( d, at( r[0], seen ) + 1 ); }
        return depth[id] = d;
    };
    for (const id of Object.keys( G().nodes )) {
        if (v[id] != null) continue;
        const c = at( id, new Set() ), r = rows[c] ?? 0;
        rows[c] = r + 1;
        v[id] = { x : c * 300, y : r * 230 };
    }
}
const toNodes = () : Node[] => (placeUnplaced(), Object.keys( G().nodes )).map( id => ({ id, type : "g", position : view()[id] ?? { x : 0, y : 0 }, data : {}, dragHandle : ".gn-head" }) );
// where the last evaluation failed, which draws the wire it names failed (a wire the table refuses is drawn failed from the document alone)
let FAILURE : Failure | null = null;
const toEdges = () : Array<Edge<EdgeData>> => edgesOf( G(), T, LIB(), FAILURE );

// ---------------------------------------------------------------- the wires and their chips
// A wire is a bezier path as React Flow draws it, with a chip at its midpoint (UI spec): a converted wire says `point → vector` at rest, a type
// wire says `curve` on hover, focus and selection, a failed wire says `× point → solid` in the bad colour; a number or solid wire says nothing.
// The chip is 16px high and never interactive. A converted wire carries the table's note as its title.
function WireEdge( p : EdgeProps<Edge<EdgeData>> ) {
    const { hover, focus } = useContext( Ctx );
    const [path, x, y] = getBezierPath( { sourceX : p.sourceX, sourceY : p.sourceY, sourcePosition : p.sourcePosition, targetX : p.targetX, targetY : p.targetY, targetPosition : p.targetPosition } );
    const d = p.data;
    const chip = d == null ? null : chipOf( d );
    const note = d != null && d.verdict == "converted" && d.src != null && d.dst != null && d.dst != "geometry" ? conversionNote( d.src, d.dst ) : null;
    const shown = chip != null && d != null && (chipAlways( d ) || p.selected || hover == p.id || focus == p.id);
    return <>
        {note != null && <title>{note}</title>}
        <BaseEdge id={p.id} path={path} style={p.style} markerEnd={p.markerEnd} interactionWidth={p.interactionWidth} />
        {shown && <EdgeLabelRenderer>
            <div className={"wire-chip nodrag nopan" + (chip.failed ? " failed" : "")} style={{ transform : `translate(-50%, -50%) translate(${x}px, ${y}px)`, ...(chip.token != null ? { borderColor : `var(${chip.token})` } : {}) }}>
                <i style={chip.token != null ? { background : `var(${chip.token})` } : undefined} />{chip.text}</div>
        </EdgeLabelRenderer>}
    </>;
}
const edgeTypes = { wire : WireEdge };

// ---------------------------------------------------------------- 3D view
// One solid (the shown node), or the shelf: every output at once, laid out by editor/shelf.ts, with the row and
// column labels of the document's `view.shelf`, and a card for the piece under the pointer.
const shelfSpec = () : ShelfSpec | null => {
    const s = DOC.view?.shelf as ShelfSpec | undefined;
    return s != null && Array.isArray( s.rows ) && Array.isArray( s.columns ) && typeof s.place == "object" ? s : null;
};
// A mesh as a geometry shaded face by face: a vertex shared by two faces is split, so normals are smooth within each
// face (one exact surface) and sharp where faces meet. Keeps, per triangle, its face (userData.face, .names) and a
// colour per vertex, so a face can be lit up.
const BASE = new THREE.Color( 1, 1, 1 ), LIT = new THREE.Color( 1.25, 0.78, 0.45 );
const toGeometry = ( m : Mesh ) => {
    const pos = m.pos!, idx = m.idx!, face = m.face;
    if (face == null || face.length * 3 != idx.length) {
        const g = new THREE.BufferGeometry();
        g.setAttribute( "position", new THREE.BufferAttribute( pos, 3 ) );
        g.setIndex( new THREE.BufferAttribute( idx, 1 ) );
        const c = toCreasedNormals( g, Math.PI / 6 );
        g.dispose(); c.computeBoundingBox();
        c.setAttribute( "color", new THREE.Float32BufferAttribute( new Float32Array( c.getAttribute( "position" ).count * 3 ).fill( 1 ), 3 ) );
        return c;
    }
    const at = new Map<number, number>(), p : Array<number> = [], vface : Array<number> = [], vn : Array<number> = [];
    const given = m.normal != null && m.normal.length == idx.length * 3 ? m.normal : null;

    const out = new Uint32Array( idx.length );
    for (let t = 0; t < face.length; t++) for (let k = 0; k < 3; k++) {
        const v = idx[3 * t + k], key = face[t] * pos.length + v;
        let n = at.get( key );
        if (n == null) {
            n = vface.length; at.set( key, n ); p.push( pos[3 * v], pos[3 * v + 1], pos[3 * v + 2] ); vface.push( face[t] );
            const c = 9 * t + 3 * k;
            if (given) vn.push( given[c], given[c + 1], given[c + 2] ); else vn.push( 0, 0, 0 );
        }
        out[3 * t + k] = n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute( "position", new THREE.Float32BufferAttribute( p, 3 ) );
    g.setAttribute( "color", new THREE.Float32BufferAttribute( new Float32Array( vface.length * 3 ).fill( 1 ), 3 ) );
    g.setIndex( new THREE.BufferAttribute( out, 1 ) );
    // the exact normals the worker gives, where it could; the triangles' average elsewhere
    g.computeVertexNormals();
    const nrm = g.getAttribute( "normal" ) as THREE.BufferAttribute;
    for (let i = 0; i < vface.length; i++) if (vn[3 * i] != 0 || vn[3 * i + 1] != 0 || vn[3 * i + 2] != 0) nrm.setXYZ( i, vn[3 * i], vn[3 * i + 1], vn[3 * i + 2] );
    g.computeBoundingBox();
    g.userData = { face, names : m.names ?? [], vface : Uint32Array.from( vface ), lit : -1 };
    return g;
};
// a geometry and the materials its looks made
const drop = ( g : THREE.BufferGeometry ) => { for (const m of (g.userData.looks ?? []) as Array<THREE.Material>) m.dispose(); g.dispose(); };
// what a face without a material wears: the view's own colour
const plainLook = () => ({ color : getComputedStyle( document.documentElement ).getPropertyValue( "--solid" ).trim() || "#8fa7bf", roughness : 0.45, metalness : 0.15 });
// lights up one face of a geometry (or none: -1)
const light = ( g : THREE.BufferGeometry, f : number ) => {
    const u = g.userData as { vface? : Uint32Array, lit? : number };
    const col = g.getAttribute( "color" ) as THREE.BufferAttribute | undefined;
    if (u.vface == null || col == null || u.lit == f) return;
    for (let i = 0; i < u.vface.length; i++) {
        const c = u.vface[i] == f ? LIT : BASE;
        col.setXYZ( i, c.r, c.g, c.b );
    }
    col.needsUpdate = true;
    u.lit = f;
};

interface Three {
    mesh : THREE.Mesh, shelf : THREE.Group, labels : THREE.Group, previews : THREE.Group, setPreviews : ( values : ReadonlyArray<GraphValue> ) => void, render : () => void,
    fit : ( o : THREE.Object3D, front : boolean ) => void, material : THREE.Material, pick : ( x : number, y : number ) => { name : string, value? : GraphValue } | null,
}
function Viewport( { result, parts, shelfMode, onHover } : { result : Result | null, parts : Map<string, Part>, shelfMode : boolean,
    onHover : ( name : string | null, x : number, y : number, kind : "piece" | "face" | "preview", value? : GraphValue ) => void } ) {
    const host = useRef<HTMLDivElement>( null );
    const three = useRef<Three | null>( null );
    const hover = useRef( onHover );
    hover.current = onHover;
    // how many values are drawn beside the solid (the view's accessible name counts them); the shelf draws none
    const [drawnCount, setDrawnCount] = useState( 0 );
    const onShelf = useRef( shelfMode );
    onShelf.current = shelfMode;
    useEffect( () => {
        const el = host.current!;
        const renderer = new THREE.WebGLRenderer( { antialias : true, alpha : true } );
        renderer.setPixelRatio( Math.min( devicePixelRatio, 2 ) );
        // physical materials (looks) read best through a filmic curve
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.05;
        el.appendChild( renderer.domElement );
        const css = new CSS2DRenderer();
        css.domElement.className = "labels";
        el.appendChild( css.domElement );
        const scene = new THREE.Scene();
        scene.environment = new THREE.PMREMGenerator( renderer ).fromScene( new RoomEnvironment(), 0.04 ).texture;
        const camera = new THREE.PerspectiveCamera( 35, 1, 1, 5000 );
        camera.up.set( 0, 0, 1 ); camera.position.set( 110, -150, 110 );
        const controls = new OrbitControls( camera, renderer.domElement );
        const colour = getComputedStyle( document.documentElement ).getPropertyValue( "--solid" ).trim() || "#8fa7bf";
        const material = new THREE.MeshStandardMaterial( { color : colour, metalness : 0.15, roughness : 0.45, vertexColors : true } );
        const mesh = new THREE.Mesh( new THREE.BufferGeometry(), material );
        const shelf = new THREE.Group(), labels = new THREE.Group();
        scene.add( mesh, shelf, labels );
        // the previewed values, drawn beside the solid (editor/previews.ts); the solid, the shelf and the lights are not touched
        const previews = new THREE.Group();
        scene.add( previews );
        let drawn : THREE.Group | null = null, drawnValues : ReadonlyArray<GraphValue> | null = null;
        const grid = new THREE.GridHelper( 200, 20, 0x888888, 0x888888 );
        grid.rotation.x = Math.PI / 2;
        const gm = grid.material as THREE.Material; gm.opacity = 0.18; gm.transparent = true;
        scene.add( grid );
        const render = () => {
            grid.visible = mesh.visible;
            scaleMarks( previews, camera, el.clientHeight );
            renderer.render( scene, camera );
            css.render( scene, camera );
        };
        const resize = () => {
            const w = el.clientWidth, h = el.clientHeight;
            renderer.setSize( w, h ); css.setSize( w, h );
            if (drawn != null) setResolution( drawn, w, h, renderer.getPixelRatio() );
            camera.aspect = w / Math.max( h, 1 ); camera.updateProjectionMatrix(); render();
        };
        const ro = new ResizeObserver( resize ); ro.observe( el );
        controls.addEventListener( "change", render );
        // frame an object: from the front right and above for one solid, from the front for the shelf
        const fit = ( o : THREE.Object3D, front : boolean ) => {
            const s = new THREE.Box3().setFromObject( o ).getBoundingSphere( new THREE.Sphere() );
            if (!(s.radius > 0)) return;
            const half = THREE.MathUtils.degToRad( camera.fov / 2 );
            const d = s.radius / Math.sin( Math.min( half, Math.atan( Math.tan( half ) * camera.aspect ) ) ) * (front ? 0.95 : 1.08);
            controls.target.copy( s.center );
            const dir = front ? new THREE.Vector3( 0.1, -1, 0.7 ) : new THREE.Vector3( 0.55, -0.75, 0.42 );
            camera.position.copy( s.center ).addScaledVector( dir.normalize(), d );
            camera.near = Math.max( 0.1, d / 200 ); camera.far = d * 20; camera.updateProjectionMatrix();
            controls.update();
        };
        const ray = new THREE.Raycaster();
        // what is under the pointer: on the shelf, a piece (its output's name); otherwise a previewed value nearer than the solid (lit
        // up, with the persistent name it carries), else a face of the solid, lit up (its persistent name)
        const pick = ( x : number, y : number ) : { name : string, value? : GraphValue } | null => {
            const r = renderer.domElement.getBoundingClientRect();
            ray.setFromCamera( new THREE.Vector2( (x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1 ), camera );
            if (shelf.visible) { const hit = ray.intersectObjects( shelf.children, false )[0]; return hit ? { name : hit.object.name } : null; }
            const hit = ray.intersectObject( mesh, false )[0], g = mesh.geometry, u = g.userData as { face? : Uint32Array, names? : Array<string> };
            const value = drawn == null ? null : pickPreview( drawn, ray, hit?.distance ?? Infinity );
            if (drawn != null) lightPreview( drawn, value );
            const f = value == null && hit?.faceIndex != null && u.face != null ? u.face[hit.faceIndex] : -1;
            light( g, f );
            render();
            return value != null ? { name : value.name, value : value } : f >= 0 ? { name : u.names![f] } : null;
        };
        const move = ( e : PointerEvent ) => {
            if (e.buttons != 0) return;
            const h = pick( e.clientX, e.clientY );
            hover.current( h?.name ?? null, e.clientX, e.clientY, shelf.visible ? "piece" : h?.value != null ? "preview" : "face", h?.value );
        };
        const leave = () => { if (drawn != null) lightPreview( drawn, null ); light( mesh.geometry, -1 ); render(); hover.current( null, 0, 0, "face" ); };
        renderer.domElement.addEventListener( "pointermove", move );
        renderer.domElement.addEventListener( "pointerleave", leave );
        // replaces the previews with these values, drawn in the colours the tokens have now; the old ones stay until then
        const setPreviews = ( values : ReadonlyArray<GraphValue> ) => {
            const next = buildPreviews( values, previewTokens( getComputedStyle( document.documentElement ) ),
                { width : el.clientWidth, height : el.clientHeight, pixelRatio : renderer.getPixelRatio() } );
            if (drawn != null) { previews.remove( drawn ); disposePreviews( drawn ); }
            drawn = next; drawnValues = values; previews.add( next );
            setDrawnCount( next.userData.count as number );
            render();
        };
        // the colours are read again when the theme changes (the system's, or a data-theme on the page), as for the solid
        const retheme = () => { if (drawnValues != null) setPreviews( drawnValues ); };
        const dark = window.matchMedia( "(prefers-color-scheme: dark)" );
        dark.addEventListener( "change", retheme );
        const theme = new MutationObserver( retheme );
        theme.observe( document.documentElement, { attributes : true, attributeFilter : ["data-theme"] } );
        three.current = { mesh, shelf, labels, previews, setPreviews, render, fit, material, pick };
        resize();
        return () => { dark.removeEventListener( "change", retheme ); theme.disconnect(); ro.disconnect(); if (drawn != null) disposePreviews( drawn ); renderer.dispose(); el.innerHTML = ""; };
    }, [] );
    // one solid
    useEffect( () => {
        const t = three.current;
        if (!t || shelfMode || !result?.ok || !result.pos) return;
        drop( t.mesh.geometry ); t.mesh.geometry = toGeometry( result );
        t.mesh.material = dress( t.mesh.geometry, result.looks, t.material, plainLook() );
        if (fitAt > 0 && result.seq >= fitAt) { fitAt = 0; t.fit( t.mesh, false ); }
        t.render();
    }, [result, shelfMode] );
    // the previewed values of the latest result: the previews are replaced only when a result with values arrives (never cleared when an
    // evaluation starts, so a dragged number never blanks them); the shelf summary's values are not drawn
    useEffect( () => {
        const t = three.current, values = result?.values;
        if (!t || values == null || onShelf.current) return;
        t.setPreviews( values.filter( v => isPreviewable( v.type ) && previewing( G(), v.node ) ) );
    }, [result?.values] );
    // the shelf: one mesh per output, laid out again as pieces arrive
    useEffect( () => {
        const t = three.current;
        if (!t) return;
        t.mesh.visible = !shelfMode; t.shelf.visible = shelfMode; t.labels.visible = shelfMode; t.previews.visible = !shelfMode;
        if (!shelfMode) { t.render(); return; }
        const have = new Map( t.shelf.children.map( c => [c.name, c as THREE.Mesh] ) );
        for (const [name, p] of parts) {
            const m = have.get( name );
            if (m != null && m.userData.part === p) continue;
            if (m != null) { drop( m.geometry ); t.shelf.remove( m ); }
            const g = toGeometry( p );
            const mesh = new THREE.Mesh( g, dress( g, p.looks, t.material, plainLook() ) );
            mesh.name = name; mesh.userData.part = p;
            t.shelf.add( mesh );
        }
        for (const [name, m] of have) if (!parts.has( name )) { drop( m.geometry ); t.shelf.remove( m ); }
        const boxes : { [name : string] : Box } = {};
        for (const c of t.shelf.children) {
            const b = (c as THREE.Mesh).geometry.boundingBox!;
            boxes[c.name] = { min : [b.min.x, b.min.y, b.min.z], max : [b.max.x, b.max.y, b.max.z] };
        }
        const L = layout( boxes, shelfSpec() );
        for (const c of t.shelf.children) c.position.set( ...L.move[c.name] );
        // labels: periods on the left of their rows, forms above their columns
        for (const c of [...t.labels.children]) { t.labels.remove( c ); (c as CSS2DObject).element.remove(); }
        const label = ( text : string, note : string | undefined, cls : string, x : number, z : number ) => {
            const div = document.createElement( "div" );
            div.className = "shelf-label " + cls;
            div.textContent = text;
            if (note) { const s = document.createElement( "small" ); s.textContent = note; div.appendChild( s ); }
            const o = new CSS2DObject( div );
            // a row's label ends at its anchor, left of the first column, so it covers no piece
            if (cls == "row") o.center.set( 1, 0.5 );
            o.position.set( x, 0, z );
            t.labels.add( o );
        };
        const pad = Math.max( 10, 0.04 * L.size[0] );
        for (const r of L.rows) if (r.label) label( r.label, r.note, "row", -pad, r.z + r.height / 2 );
        for (const c of L.columns) if (c.label) label( c.label, undefined, "col", c.x + c.width / 2, pad * 0.6 );
        if (fitAt > 0 && (result?.seq ?? 0) >= fitAt && result?.shelf) { fitAt = 0; t.fit( t.shelf, true ); }
        else if (t.shelf.children.length == 1 && fitAt > 0) t.fit( t.shelf, true );
        t.render();
    }, [parts, shelfMode, result] );
    return <div className="viewport" ref={host} role="img" aria-label={shelfMode ? "3D view of every output, on a shelf" : viewLabel( drawnCount )} />;
}

// ---------------------------------------------------------------- palette
const CATEGORIES : Array<[string, string]> = [["parameter", "Parameters"], ["math", "Math"], ["curve", "Curves"], ["sketch", "Sketches"], ["value", "Values"], ["point", "Points"], ["surface", "Surfaces"],
    ["freeform", "Freeform"], ["primitive", "Primitives"], ["transform", "Transforms"], ["boolean", "Booleans"], ["logic", "Switches"], ["finish", "Finishing"], ["look", "Looks"], ["mesh", "Meshes"]];

function Palette( { add, remove } : { add : ( type : string, use? : string ) => void, remove : ( name : string ) => void } ) {
    const [q, setQ] = useState( "" );
    const lib = Object.entries( LIB() ).filter( ([name, d]) => !SCOPES.includes( name ) &&
        (q == "" || (String( d.meta?.name ?? name ) + " " + name).toLowerCase().includes( q.toLowerCase() )) );
    const used = usage( DOC );
    const groups = useMemo( () => CATEGORIES.map( ([c, title]) => [title, Object.entries( REGISTRY ).filter( ([type, t]) => t.category == c &&
        (q == "" || (t.title + " " + type).toLowerCase().includes( q.toLowerCase() )) )] as const ).filter( g => g[1].length > 0 ), [q] );
    return <nav className="palette" aria-label="Add a node">
        <input id="palette-search" type="search" placeholder="Add a node…" aria-label="Search node types" value={q} onChange={e => setQ( e.target.value )} />
        <div className="palette-list">
            {lib.length > 0 && <section><h3>This document's components</h3>
                {lib.map( ([name, d]) => <div key={name} className="pal-comp">
                    <button title={String( d.meta?.description ?? `An instance of ${name}` )} onClick={() => add( "component", name )}>{String( d.meta?.name ?? name )}
                        <span className="pp-count"> {used[name] ?? 0}×</span></button>
                    {(used[name] ?? 0) == 0 && <button className="pal-del" aria-label={`Remove ${name} from the document's components`} title="Remove it: nothing uses it"
                        onClick={() => remove( name )}>×</button>}</div> )}</section>}
            {groups.map( ([title, items]) => <section key={title}><h3>{title}</h3>
                {items.map( ([type, t]) => <button key={type} title={t.help} onClick={() => add( type )}>{t.title}</button> )}</section> )}
        </div>
    </nav>;
}

// ---------------------------------------------------------------- the card of a piece on the shelf
// What the document says about an output (`meta.items[name]`): any fields, the known ones first and named
interface Item { [key : string] : unknown }
const FIELDS : Array<[string, string]> = [["form", "Form"], ["period", "Period"], ["subperiod", "Sub-period"], ["site", "Site"], ["region", "Region"],
    ["context_type", "Context"], ["funerary_function", "Use in the grave"], ["grave", "Grave"], ["ware", "Ware"], ["technique", "Made"],
    ["height_cm", "Height (cm)"], ["max_width_cm", "Width (cm)"], ["rim_diameter_cm", "Rim (cm)"], ["capacity_l", "Capacity (l)"], ["source", "Source"],
    ["aippd_id", "AIPPD record"]];
// the card of a previewed value under the pointer: the kind word, then the persistent name its value carries (a point and a curve), a
// mesh's triangle count or a vector's components (words from editor/values.ts, hoverCard)
function PreviewCard( { value, x, y } : { value : GraphValue, x : number, y : number } ) {
    const c = hoverCard( value );
    return <div className="piece-card face" style={{ left : x + 14, top : y + 14 }} role="tooltip">{c.kind}
        {c.name != null && <> <b>{c.name}</b></>}
        {c.detail != null && (c.kind == "vector" ? <> <code>{c.detail}</code></> : <> · {c.detail}</>)}</div>;
}
function PieceCard( { name, x, y } : { name : string, x : number, y : number } ) {
    const items = (DOC.meta as { items? : Record<string, Item> } | undefined)?.items;
    const it = items?.[name];
    return <div className="piece-card" style={{ left : x + 14, top : y + 14 }} role="tooltip">
        <b>{name}</b>
        {it != null && <dl>{FIELDS.filter( ([k]) => it[k] != null && it[k] !== "" ).map( ([k, label]) => <div key={k}><dt>{label}</dt><dd>{String( it[k] )}</dd></div> )}</dl>}
    </div>;
}

// ---------------------------------------------------------------- the parameters panel
// Every number node, grouped (view.params[id].group, else "Parameters"), with full controls. Hovering a row lights its
// node on the canvas; a click on the label shows it.
function ParamPanel() {
    const [closed, setClosed] = useState<Record<string, boolean>>( {} );
    const ids = Object.keys( G().nodes ).filter( id => G().nodes[id].type == "number" );
    const instances = Object.keys( G().nodes ).filter( id => G().nodes[id].type == "component" && T( id ) != null &&
        Object.keys( T( id )!.inputs ).some( k => !ref( G().nodes[id].in?.[k] ) ) );
    if (ids.length == 0 && instances.length == 0) return <p className="muted small pp-empty">This graph has no number nodes. Add one from the palette (Parameters) and wire it or name it in expressions.</p>;
    const order = ((G().view as { groups? : Array<string> } | undefined)?.groups) ?? [];
    const groups = new Map<string, Array<string>>();
    for (const g of order) groups.set( g, [] );
    for (const id of ids) { const g = metaOf( id ).group ?? "Parameters"; if (!groups.has( g )) groups.set( g, [] ); groups.get( g )!.push( id ); }
    const light = ( id : string, on : boolean ) => document.querySelector( `.react-flow__node[data-id="${CSS.escape( id )}"]` )?.classList.toggle( "lit", on );
    const port = REGISTRY["number"].inputs.value as Extract<GraphPort, { kind : "number" }>;
    return <div className="param-panel">
        {[...groups].filter( ([, list]) => list.length > 0 ).map( ([g, list]) => <section key={g}>
            <h3><button type="button" aria-expanded={!closed[g]} onClick={() => setClosed( c => ({ ...c, [g] : !c[g] }) )}>{g}<span className="pp-count">{list.length}</span></button></h3>
            {!closed[g] && list.map( id => <div key={id} className="pp-row" onMouseEnter={() => light( id, true )} onMouseLeave={() => light( id, false )}>
                {ref( G().nodes[id].in?.value ) ? <span className="muted small">{G().nodes[id].label ?? id}: wired</span> : <ParamControl id={id} k="value" port={port} full />}
            </div> )}
        </section> )}
        {instances.map( id => { const g = `${G().nodes[id].label ?? id} (component)`; const t = T( id )!; return <section key={"i-" + id}>
            <h3><button type="button" aria-expanded={!closed[g]} onClick={() => setClosed( c => ({ ...c, [g] : !c[g] }) )}>{g}
                <span className="pp-count">{Object.keys( t.inputs ).length}</span></button></h3>
            {!closed[g] && Object.entries( t.inputs ).filter( ([k]) => !ref( G().nodes[id].in?.[k] ) ).map( ([k, p]) =>
                <div key={k} className="pp-row" onMouseEnter={() => light( id, true )} onMouseLeave={() => light( id, false )}>
                    <ParamControl id={id} k={k} port={p as Extract<GraphPort, { kind : "number" }>} full /></div> )}
        </section>; } )}
    </div>;
}

// ---------------------------------------------------------------- the card over a port while a wire is dragged
// What the wire does at the port under the pointer: the conversion it goes through, or why it is refused (the same sentence the
// note shows when it is released there). One card at a time, near the pointer; nothing is drawn when the wire fits as it is.
function DragCard( { drag } : { drag : End | null } ) {
    const over = useConnection( c => c.inProgress && c.toHandle != null ? `${c.toHandle.nodeId}\n${c.toHandle.id ?? ""}\n${c.toHandle.type}` : "" );
    const [at, setAt] = useState( { x : 0, y : 0 } );
    useEffect( () => {
        if (drag == null) return;
        const move = ( e : MouseEvent | TouchEvent ) => { const p = "touches" in e ? e.touches[0] : e; if (p != null) setAt( { x : p.clientX, y : p.clientY } ); };
        window.addEventListener( "mousemove", move ); window.addEventListener( "touchmove", move );
        return () => { window.removeEventListener( "mousemove", move ); window.removeEventListener( "touchmove", move ); };
    }, [drag] );
    if (drag == null || over == "") return null;
    const [node, handle, type] = over.split( "\n" );
    const j = judge( G(), T, drag, { node, handle, side : type == "source" ? "source" : "target" }, LIB() );
    if (j == null || j.text == null) return null;
    return <div className="piece-card wire-card" style={{ left : at.x + 14, top : at.y + 14 }} role="tooltip">{j.text}</div>;
}

// ---------------------------------------------------------------- the Port types legend
// A toolbar button that opens a popover with the 13 types and geometry, each as its dot in the family colour, its name, its family and what converts into it
// (UI spec, "Types legend"). It reads a table, so it opens at once and never fails; Escape, a click outside or the button again closes it.
function LegendButton( { open, setOpen } : { open : boolean, setOpen : ( open : boolean ) => void } ) {
    const button = useRef<HTMLButtonElement>( null ), popover = useRef<HTMLDivElement>( null );
    useEffect( () => {
        if (!open) return;
        const key = ( e : KeyboardEvent ) => { if (e.key == "Escape") { setOpen( false ); button.current?.focus(); } };
        const away = ( e : PointerEvent ) => { const t = e.target instanceof Element ? e.target : null; if (!popover.current?.contains( t ) && !button.current?.contains( t )) setOpen( false ); };
        document.addEventListener( "keydown", key ); document.addEventListener( "pointerdown", away );
        return () => { document.removeEventListener( "keydown", key ); document.removeEventListener( "pointerdown", away ); };
    }, [open] );
    const at = open ? button.current?.getBoundingClientRect() : undefined;
    return <>
        <button ref={button} aria-expanded={open} aria-controls="port-types" onClick={() => setOpen( !open )} title="The colour and the name of every type of port and wire">Port types</button>
        {open && <div id="port-types" ref={popover} className="legend" role="group" aria-label="Port types" style={{ left : at?.left ?? 10, top : (at?.bottom ?? 40) + 6 }}>
            <ul>{LEGEND.map( r => <li key={r.type}>
                <i style={{ background : `var(${FAMILIES[r.type].token})` }} /><b>{r.type}</b><span className="fam">{r.family}</span>
                {r.from != null && <span className="from">{r.from}</span>}</li> )}</ul>
        </div>}
    </>;
}

// ---------------------------------------------------------------- app
function App() {
    const [nodes, setNodes, onNodesChange] = useNodesState( toNodes() );
    const [edges, setEdges, onEdgesChange] = useEdgesState<Edge<EdgeData>>( toEdges() );
    // the wire the pointer is over and the one with the focus (their type chips show), and the Port types legend
    const [hoverEdge, setHoverEdge] = useState<string | null>( null );
    const [focusEdge, setFocusEdge] = useState<string | null>( null );
    const [legend, setLegend] = useState( false );
    const [, setTick] = useState( 0 );
    const [result, setResult] = useState<Result | null>( null );
    const [tab, setTab] = useState<"params" | "graph" | "model">( Object.values( G().nodes ).some( n => n.type == "number" ) ? "params" : "graph" );
    const [holding, setHolding] = useState( false );
    const [menuAt, setMenuAt] = useState<{ id : string, x : number, y : number } | null>( null );
    const [parts, setParts] = useState<Map<string, Part>>( new Map() );
    const [shelfMode, setShelfMode] = useState( false );
    const [big, setBig] = useState( false );
    // the end of the wire being dragged (a ref too: React Flow keeps the handlers of the moment the drag began)
    const [drag, setDrag] = useState<End | null>( null );
    const dragRef = useRef<End | null>( null );
    const [hovered, setHovered] = useState<{ name : string, x : number, y : number, kind : "piece" | "face" | "preview", value? : GraphValue } | null>( null );
    // the shelf is on for a document that lays one out, and can be turned on for any document with outputs
    const setShelf = ( on : boolean ) => { SHELF = on; busy = false; setShelfMode( on ); if (!on) setHovered( null ); };
    const flow = useReactFlow();
    const file = useRef<HTMLInputElement>( null );
    // every edit of the document goes through changed (or reload, for a whole new document), which records an undo step
    const changed = ( key? : string ) => { setTick( x => x + 1 ); setEdges( toEdges() ); setNodes( ns => ns.map( n => ({ ...n, data : {} }) ) ); record( key ?? null ); evaluate(); };
    const reload = ( fit = true ) => {
        if (fit) forgetSession();
        if (fit) { fitWanted = true; setParts( new Map() ); setShelf( DOC.view?.shelf != null ); setBig( DOC.view?.shelf != null ); }
        FAILURE = null;
        setNodes( toNodes() ); setEdges( toEdges() ); setTick( x => x + 1 ); evaluate();
        if (fit) setTimeout( () => flow.fitView( { padding : 0.08 } ), 50 );
    };
    const restore = ( d : GraphDocument | null ) => { if (d != null) { DOC = d; while (SCOPES.length && DOC.components?.[SCOPES[SCOPES.length - 1]] == null) SCOPES.pop(); reload( false ); } };
    const undo = () => restore( history.undo() ), redo = () => restore( history.redo() );
    useEffect( () => {
        listener = r => {
            setResult( r );
            // the wire an evaluation failed at is drawn failed (only when it changes: new edges forget which are selected)
            const failure = r.ok ? null : r.failure ?? null;
            if (JSON.stringify( failure ) != JSON.stringify( FAILURE )) { FAILURE = failure; setEdges( toEdges() ); }
            if (r.ok) noteTime( r.ms );
            // (an unproven part is good to go back to: it passes every check, some without a proof)
            if (r.ok && r.verdict != null && r.verdict.kind != "visual" && sent.has( r.seq )) lastGood = sent.get( r.seq )!;
            // a finished shelf: drop pieces of outputs that are gone
            if (r.shelf) setParts( m => new Map( [...m].filter( ([k]) => G().outputs?.[k] != null && !(r.off ?? []).includes( k ) ) ) );
        };
        partListener = p => setParts( m => new Map( m ).set( p.part, p ) );
        refineListener = m => setResult( r => r == null ? r : { ...r, ...m } );
        setShelf( DOC.view?.shelf != null ); setBig( DOC.view?.shelf != null );
        evaluate();
        historyListener = () => setTick( x => x + 1 );
        // the focus on a wire shows its type chip (React Flow draws no focus event for edges, so the page's is read)
        const focusIn = ( e : FocusEvent ) => setFocusEdge( (e.target as Element | null)?.closest?.( ".react-flow__edge" )?.getAttribute( "data-id" ) ?? null );
        const focusOut = () => setFocusEdge( null );
        document.addEventListener( "focusin", focusIn ); document.addEventListener( "focusout", focusOut );
        // Ctrl+Z / Cmd+Z, and Shift+Ctrl+Z, Cmd+Shift+Z or Ctrl+Y to redo; a text field keeps its own undo while typing
        const keys = ( e : KeyboardEvent ) => {
            if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
            const k = e.key.toLowerCase();
            if (k != "z" && k != "y") return;
            const t = e.target as HTMLElement;
            if (t.isContentEditable || t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type != "range")) return;
            e.preventDefault();
            if (k == "y" || e.shiftKey) redo(); else undo();
        };
        window.addEventListener( "keydown", keys );
        return () => { window.removeEventListener( "keydown", keys ); document.removeEventListener( "focusin", focusIn ); document.removeEventListener( "focusout", focusOut ); };
    }, [] );

    const add = ( type : string, use? : string ) => {
        const base = (use ?? type.split( "/" ).pop()!).toLowerCase().replace( /[^a-z0-9]+/g, "_" ).replace( /^_+|_+$/g, "" ).replace( /^(\d)|^$/, "n$1" );
        let k = 1, id = base;
        while (G().nodes[id] != null || Expr.reserved( id )) id = base + ++k;
        G().nodes[id] = use != null ? { type : "component", use : "#" + use, label : String( LIB()[use]?.meta?.name ?? use ) }
            : type == "sketch" ? { type, sketch : starterSketch() } : { type };
        // a node that gives something drawn in space (a point, a curve, a surface, ...) starts with its preview on, so adding a curve draws it
        if (Object.values( T( id )?.outputs ?? {} ).some( isPreviewable )) togglePreview( G(), id );
        const r = document.querySelector( ".canvas" )!.getBoundingClientRect();
        const p = flow.screenToFlowPosition( { x : r.left + r.width / 2 - 110, y : r.top + r.height / 3 } );
        view()[id] = { x : Math.round( p.x ), y : Math.round( p.y ) };
        setNodes( toNodes() );
        changed();
    };
    const onConnect = ( c : Connection ) => { route( G(), c, T, LIB() ); changed(); };
    // a wire is removed from the port that holds it in the document (a transform's "geometry" is drawn on the handle "of")
    const onEdgesDelete = ( es : Edge[] ) => {
        for (const e of es) {
            const n = G().nodes[e.target], k = typeof e.data?.port == "string" ? e.data.port : e.targetHandle;
            if (n?.in && k != null) delete n.in[k];
        }
        changed();
    };
    const onNodesDelete = ( ns : Node[] ) => {
        // (a deleted node leaves view.preview too, so a later node with its id does not start drawn)
        for (const x of ns) { delete G().nodes[x.id]; delete view()[x.id]; if (previewing( G(), x.id )) togglePreview( G(), x.id ); }
        for (const [name, v] of Object.entries( G().outputs ?? {} )) if (G().nodes[ref( v )?.[0] ?? ""] == null) delete G().outputs[name];
        for (const n of Object.values( G().nodes )) for (const [k, v] of Object.entries( n.in ?? {} )) { const r = ref( v ); if (r && G().nodes[r[0]] == null) delete n.in![k]; }
        changed();
    };
    // the compiler's own table decides, through the one port a transform shows for "of" and "geometry"; a drop it refuses connects nothing
    const isValidConnection = ( c : Edge | Connection ) => {
        const j = judge( G(), T, { node : c.source, handle : c.sourceHandle ?? "", side : "source" }, { node : c.target, handle : c.targetHandle ?? "", side : "target" }, LIB() );
        return j != null && j.class != "refused";
    };
    const onConnectStart = ( _e : unknown, p : { nodeId : string | null, handleId : string | null, handleType : "source" | "target" | null } ) => {
        const d = p.nodeId == null || p.handleType == null ? null : { node : p.nodeId, handle : p.handleId ?? "", side : p.handleType };
        dragRef.current = d; setDrag( d );
    };
    // a release on a port the wire cannot reach connects nothing, and the note says why for 8 seconds
    const onConnectEnd = ( _e : unknown, s : FinalConnectionState ) => {
        const d = dragRef.current;
        dragRef.current = null; setDrag( null );
        if (d == null || s.toHandle == null || s.isValid !== false) return;
        const j = judge( G(), T, d, { node : s.toHandle.nodeId, handle : s.toHandle.id ?? "", side : s.toHandle.type == "source" ? "source" : "target" }, LIB() );
        if (j != null && j.class == "refused" && j.text != null) tell( j.text, 8000 );
    };
    const onNodeDragStop = ( _e : unknown, _n : Node, moved : Node[] ) => {
        for (const n of moved) view()[n.id] = { x : Math.round( n.position.x ), y : Math.round( n.position.y ) };
        setTick( x => x + 1 ); record();
    };
    const [note, setNote] = useState( "" );
    // a note stays for 4 seconds, or as long as it is told to (a refusal has to be read: 8); a new note replaces the last
    const noteTimer = useRef<ReturnType<typeof setTimeout> | null>( null );
    const tell = ( text : string, ms = 4000 ) => {
        if (noteTimer.current != null) clearTimeout( noteTimer.current );
        setNote( text );
        noteTimer.current = setTimeout( () => setNote( n => n == text ? "" : n ), ms );
    };
    const docName = () => fileName( String( DOC.meta?.name ?? "graph" ) );
    // Save: to the file the document came from or was last saved to, where the browser can write files back
    const save = async () => {
        const name = await saveFile( JSON.stringify( DOC, null, 1 ) + "\n", docName() + ".graph.json" );
        if (name) tell( `Saved ${name}` );
    };
    // whether the text was a document and replaced this one (Save then forgets the file it wrote to before)
    const openText = ( name : string, text : string ) : boolean => {
        try {
            const d = JSON.parse( text ) as unknown;
            if (!isGraph( d )) throw new Error( "not a version 2 graph document" );
            DOC = d; SCOPES.length = 0; forgetFile(); reload(); record();
            tell( `Opened ${name}` );
            return true;
        } catch (e) { setResult( { seq : 0, ok : false, ms : 0, error : `Could not open ${name}: ${(e as Error).message}` } ); return false; }
    };
    const open = async ( f : File ) => { openText( f.name, await f.text() ); };
    // (from the dialog, Save writes back to the file, once it is known to hold a document)
    const openDialog = async () => { const f = await openFile( () => file.current?.click() ); if (f && openText( f.name, f.text )) f.keep(); };
    // Share: the document in the link itself, so a colleague opens this exact graph with its parameters
    const share = async () => {
        const url = location.href.split( "#" )[0] + "#" + LINK_KEY + "=" + await encode( DOC );
        history_.replaceState( null, "", url );
        try { await navigator.clipboard.writeText( url ); tell( `Link copied (${(url.length / 1024).toFixed( 1 )} kB): it holds the whole graph` ); }
        catch { tell( "The link is in the address bar: copy it from there" ); }
    };
    // STL: the shown part, or on the shelf every output, each its own file
    const downloadStl = async () => {
        const outs = shelfMode ? Object.keys( G().outputs ) : [shownNode() == "" ? Object.keys( G().outputs )[0] : "@" + shownNode()];
        if (inViewer()) {
            // the viewer saves no .stl: every part's STL in one zip
            const files : Array<{ name : string, data : Uint8Array }> = [];
            for (const o of outs) {
                const label = o.startsWith( "@" ) ? o.slice( 1 ) : o;
                tell( `Meshing ${label} for printing…` );
                const r = await requestStl( o, label );
                if (r.ok && r.data != null) files.push( { name : `${docName()}-${fileName( label )}.stl`, data : new Uint8Array( r.data ) } );
                else tell( `Could not mesh ${label}: ${r.error}` );
            }
            if (files.length == 0) return;
            try {
                const name = await saveBinary( zip( files ), `${docName()}-stl.zip`, "application/zip" );
                if (name) tell( `${name}: ${files.length} STL file${files.length > 1 ? "s" : ""}, within 0.02 mm` );
            } catch (e) { tell( `Could not save: ${(e as Error).message}` ); }
            return;
        }
        for (const o of outs) {
            const label = o.startsWith( "@" ) ? o.slice( 1 ) : o;
            tell( `Meshing ${label} for printing…` );
            const r = await requestStl( o, label );
            if (!r.ok || r.data == null) { tell( `Could not mesh ${label}: ${r.error}` ); continue; }
            const name = await saveBinary( r.data, `${docName()}-${fileName( label )}.stl`, "model/stl" );
            if (name) tell( `${name}: ${r.triangles!.toLocaleString()} triangles, within ${r.deviation != null ? r.deviation.toFixed( 3 ) : "0.02"} mm${r.verdict == "buildable" ? "" : " (verdict: " + r.verdict + ")"}` );
        }
    };
    // a document in the link (#g=...): opened once decoded
    useEffect( () => {
        void fromLink( location.hash ).then( d => { if (isGraph( d )) { DOC = d; SCOPES.length = 0; forgetFile(); reload(); record(); tell( "Opened the graph in the link" ); } } )
            .catch( () => tell( "The link's graph could not be read" ) );
    }, [] );

    // parameter edits: previews move the value (and rebuild live when rebuilds are quick); a commit is an undo step
    const setValue = ( id : string, k : string, v : ModelValue ) => {
        const n = G().nodes[id];
        // a sketch's parameter set on its card is the document's value (an input left alone reads it, #323); an expression
        // is written on the node, as any input's
        if (n.type == "sketch" && typeof v == "number" && n.sketch?.params?.[k] != null) {
            setParameter( n, k, v );
            if (n.in?.[k] != null) { const rest = { ...n.in }; delete rest[k]; n.in = rest; }
            return;
        }
        n.in = { ...n.in, [k] : v };
    };
    const edit : Edit = {
        preview : ( id, k, v ) => { setValue( id, k, v ); if (liveMode) evaluate(); },
        commit : ( id, k, v, key ) => { setValue( id, k, v ); changed( key ); },
        holding : on => setHolding( on ),
        menu : ( id, at ) => setMenuAt( { id, ...at } ),
        locate : id => { void flow.fitView( { nodes : [{ id }], duration : 300, maxZoom : 1.2 } ); },
        params : result?.params ?? {},
    };
    // components: one undo step each (opening one is not an edit)
    const structural = () => { reload( false ); record(); };
    const makeComp = () => {
        const sel = nodes.filter( n => n.selected ).map( n => n.id );
        if (sel.length == 0) { tell( "Select the nodes first: Shift-drag a box round them, or Ctrl-click (⌘-click) each" ); return; }
        const title = window.prompt( "Name of the new component", "Part" );
        if (title == null || title.trim() == "") return;
        try {
            const m = makeComponent( G(), sel, title.trim(), LIB(), result?.params ?? {} );
            const lib = { ...LIB(), [m.name] : m.component };
            setG( m.graph );
            DOC.components = lib;
            structural();
            const k = Object.values( m.component.nodes ).filter( n => n.type == "number" ).length;
            tell( `Made the component ${title.trim()}: ${Object.keys( m.component.nodes ).length} nodes, ${k} number input${k == 1 ? "" : "s"}` );
        } catch (e) { tell( (e as Error).message ); }
    };
    const comp : ComponentActions = {
        open : id => { const n = G().nodes[id]; if (n?.use?.startsWith( "#" ) && LIB()[n.use.slice( 1 )] != null) { SCOPES.push( n.use.slice( 1 ) ); reload(); } },
        unpack : id => { try { setG( unpack( G(), id, LIB() ) ); structural(); } catch (e) { tell( (e as Error).message ); } },
    };
    const removeComp = ( name : string ) => { if (DOC.components == null) return; delete DOC.components[name]; if (Object.keys( DOC.components ).length == 0) delete DOC.components; structural(); };
    const leave = ( depth : number ) => { SCOPES.length = depth; reload(); };
    const backToGood = () => { if (lastGood == null) return; DOC = JSON.parse( lastGood ) as GraphDocument; while (SCOPES.length && DOC.components?.[SCOPES[SCOPES.length - 1]] == null) SCOPES.pop(); forgetSession(); reload( false ); record(); tell( "Back to the last buildable values" ); };
    const unbuildable = result != null && (!result.ok || (result.verdict != null && result.verdict.kind == "visual"));

    const shown = shownNode();
    const built = result?.nodes ?? {};
    const rebuilt = Object.keys( built ).filter( k => built[k] == "built" ), reused = Object.keys( built ).filter( k => built[k] == "cached" );
    // the node a failed wire goes into reads bad (its pill), and so does the input row (`× Point (p) gives a point`)
    const status : Record<string, string> = { ...built }, failedRows : Record<string, string> = {};
    for (const e of edges) if (e.data?.failed) { status[e.target] = "bad"; failedRows[`${e.target}.${e.targetHandle ?? ""}`] = failedText( G(), T, { source : e.source, data : e.data } ); }
    // the values of the latest result by node and port (the readouts keep the previous result's until the next one replaces them)
    const valueMap = useMemo( () => new Map( (result?.values ?? []).map( v => [valueKey( v.node, v.port ), v] as const ) ), [result?.values] );
    return <Ctx.Provider value={{ status, shown, changed, edit, comp, drag, failed : failedRows, hover : hoverEdge, focus : focusEdge, values : valueMap, shelf : shelfMode }}>
        <main className={"layout" + (big ? " big" : "")}>
            <Palette add={add} remove={removeComp} />
            <section className={"canvas" + (SCOPES.length ? " scoped" : "")} aria-label="Node graph">
                {SCOPES.length > 0 && <nav className="crumbs" aria-label="Where you are">
                    <button onClick={() => leave( 0 )}>{String( DOC.meta?.name ?? "Main graph" )}</button>
                    {SCOPES.map( ( s, i ) => <span key={i}> › {i < SCOPES.length - 1
                        ? <button onClick={() => leave( i + 1 )}>{String( LIB()[s]?.meta?.name ?? s )}</button>
                        : <b>{String( LIB()[s]?.meta?.name ?? s )}</b>}</span> )}
                    <span className="muted small"> · component, used {usage( DOC )[SCOPES[SCOPES.length - 1]] ?? 0}×: every instance changes with it</span>
                </nav>}
                <div className="toolbar">
                    <button onClick={undo} disabled={!history.canUndo} title="Undo (Ctrl+Z or ⌘Z)">Undo</button>
                    <button onClick={redo} disabled={!history.canRedo} title="Redo (Shift+Ctrl+Z, ⌘⇧Z or Ctrl+Y)">Redo</button>
                    <select aria-label="Open a sample" value="" onChange={e => { const s = e.target.value == "start" ? { doc : START! } : SAMPLES[+e.target.value]; if (s) { DOC = clone( s.doc ); SCOPES.length = 0; forgetFile(); reload(); record(); } }}>
                        <option value="" disabled>Open a sample…</option>
                        {START != null && <option value="start">{String( START.meta?.name ?? "This project" )} (as built)</option>}
                        {[...new Set( SAMPLES.map( s => s.group ) )].map( grp => <optgroup key={grp} label={grp}>
                            {SAMPLES.map( ( s, i ) => s.group == grp && <option key={i} value={i}>{s.title}</option> )}</optgroup> )}
                    </select>
                    <button onClick={() => void openDialog()}>Open…</button>
                    <button onClick={() => void save()} title="Save the graph file (it is also kept in this browser as you work)">Save</button>
                    {!inViewer() && <button onClick={() => void share()} title="Copy a link that holds the whole graph: whoever opens it gets this graph and its parameters">Share link</button>}
                    <button onClick={() => void downloadStl()} title="Download the shown part as STL for printing (on the shelf: every part), meshed within 0.02 mm of its exact faces">STL</button>
                    <button aria-pressed={shelfMode} onClick={() => { setShelf( !shelfMode ); fitWanted = true; evaluate(); }}
                        title="Show every output of the graph at once, side by side">Shelf</button>
                    <button aria-pressed={big} onClick={() => setBig( !big )} title="A larger 3D view">Large view</button>
                    <LegendButton open={legend} setOpen={setLegend} />
                    <button onClick={makeComp} title="Make a component of the selected nodes (Shift-drag to select): one node, its numbers as inputs, reusable from the palette">Make component</button>
                    {note && <span className="note" role="status">{note}</span>}
                    <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void open( f ); e.target.value = ""; }} />
                </div>
                <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onEdgeMouseEnter={( _e, edge ) => setHoverEdge( edge.id )} onEdgeMouseLeave={() => setHoverEdge( null )} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
                    onConnect={onConnect} onConnectStart={onConnectStart} onConnectEnd={onConnectEnd} onEdgesDelete={onEdgesDelete} onNodesDelete={onNodesDelete} isValidConnection={isValidConnection}
                    connectionLineStyle={drag == null ? undefined : { stroke : `var(${FAMILIES[dragType( G(), T, drag, LIB() )].token})`, strokeWidth : FAMILIES[dragType( G(), T, drag, LIB() )].width }}
                    onNodeDragStop={onNodeDragStop} fitView fitViewOptions={{ padding : 0.08 }} minZoom={0.2} deleteKeyCode={["Backspace", "Delete"]}>
                    <Background gap={24} size={1} /><Controls showInteractive={false} /><MiniMap pannable zoomable />
                </ReactFlow>
            </section>
            <DragCard drag={drag} />
            <aside className={"side" + (tab == "params" ? " customizing" : "")}>
                <div className="view3d">
                    <Viewport result={result} parts={parts} shelfMode={shelfMode} onHover={( name, x, y, kind, value ) => setHovered( name == null ? null : { name, x, y, kind, value } )} />
                    {hovered && (hovered.kind == "piece" ? <PieceCard name={hovered.name} x={hovered.x} y={hovered.y} />
                        : hovered.kind == "preview" && hovered.value != null ? <PreviewCard value={hovered.value} x={hovered.x} y={hovered.y} />
                        : <div className="piece-card face" style={{ left : hovered.x + 14, top : hovered.y + 14 }} role="tooltip">face <b>{hovered.name}</b></div>)}
                </div>
                <div className="readout" aria-live="polite">
                    {holding && <p className="hold-hint">Release to rebuild{typicalMs() > 0 ? ` (about ${typicalMs() < 1000 ? Math.round( typicalMs() / 100 ) / 10 : Math.round( typicalMs() / 1000 )} s)` : ""}</p>}
                    {unbuildable && lastGood != null && lastGood != JSON.stringify( DOC ) &&
                        <p className="back-good"><button type="button" onClick={backToGood}>Back to the last buildable values</button></p>}
                    {result == null ? <p className="muted">Building…</p> : result.ok ? <>
                        <div className="verdict-line">
                            <span className={"pill big " + (result.verdict!.kind == "buildable" ? "ok" : result.verdict!.kind == "unproven" ? "warn" : "bad")}>{result.verdict!.kind}</span>
                            <span className="num">{result.ms.toFixed( 0 )} ms</span>
                            <span className="num">{(result.volume! / 1000).toFixed( 2 )} cm³</span>
                            {result.shelf ? <span className="num">{parts.size} pieces</span> : <span className="num">{result.faces} faces</span>}
                        </div>
                        <p className="muted small">{result.verdict!.reasons.join( "; " )}</p>
                        {!result.shelf && result.idx && <p className="muted small">{result.refine
                            ? `View mesh: ${(result.idx.length / 3).toLocaleString()} triangles from the exact faces, within ${result.deviation != null ? result.deviation.toFixed( 2 ) : "0.1"} mm`
                            : `Analysis mesh: ${(result.idx.length / 3).toLocaleString()} triangles; meshing the exact faces…`}</p>}
                        <p className="small" title={(rebuilt.length ? "Rebuilt: " + rebuilt.join( ", " ) : "") + (reused.length ? "\nFrom cache: " + reused.join( ", " ) : "")}>
                            <b>Rebuilt</b> {rebuilt.length <= 6 ? rebuilt.join( ", " ) || "nothing" : `${rebuilt.length} nodes`}
                            {reused.length > 0 && <> · <b>from cache</b> {reused.length <= 6 ? reused.join( ", " ) : `${reused.length} nodes`}</>}</p>
                    </> : <p className="err" role="alert">{result.error}</p>}
                </div>
                <div className="json">
                    <div className="tabs" role="tablist">
                        <button role="tab" aria-selected={tab == "params"} onClick={() => setTab( "params" )}>Customize</button>
                        <button role="tab" aria-selected={tab == "graph"} onClick={() => setTab( "graph" )}>Graph file</button>
                        <button role="tab" aria-selected={tab == "model"} onClick={() => setTab( "model" )}>Model document</button>
                    </div>
                    {tab == "params" ? <ParamPanel /> : <pre>{JSON.stringify( tab == "graph" ? DOC : result?.model ?? null, null, 2 )}</pre>}
                </div>
            </aside>
            {menuAt && G().nodes[menuAt.id] && (() => {
                const v = G().nodes[menuAt.id].in?.value, n = typeof v == "number" ? v : (result?.params?.[menuAt.id] ?? 0);
                const r = rangeOf( `${menuAt.id}.value`, n, metaOf( menuAt.id ), false, false );
                return <ParamMenu label={G().nodes[menuAt.id].label ?? menuAt.id} at={menuAt} meta={metaOf( menuAt.id )} effective={r} current={n}
                    onClose={() => setMenuAt( null )} onSave={m => { setMeta( menuAt.id, m ); setMenuAt( null ); changed(); }} />;
            })()}
        </main>
    </Ctx.Provider>;
}

document.head.appendChild( Object.assign( document.createElement( "style" ), { textContent : flowCss } ) );
createRoot( document.getElementById( "app" )! ).render( <ReactFlowProvider><App /></ReactFlowProvider> );
