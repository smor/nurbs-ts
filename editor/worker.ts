// Evaluates graph documents off the UI thread. One Graph lives here, so its cache survives between edits.
// A request names one output (`output`), or asks for every output (`shelf`): then each is sent as soon as it is built.
// Every solid is sent twice: first its analysis mesh (the Booleans' own, at once), then its view mesh (tessellated from
// the exact shell within 0.1 mm, with far fewer triangles), unless a newer request has arrived in between. Both carry a
// face name per triangle. The work stops early when a newer request arrives.
//
// Two fields are new with the wire types (#175), both added to what a reply already carried (no released field changes):
// * `values`: every value the document gives (`Graph.values`) with its type, the persistent name it carries and its value as
//   numbers; on a result, the nodes in the document's `view.preview` also carry the data to draw them (a curve's polyline, a
//   surface's or a mesh's triangles), their typed arrays transferred; on a shelf's summary, no preview (previews are not
//   drawn on the shelf). A result gets them whether it is ok or not: a refused document still gives the values that compile.
// * `failure`: on a failed result, where the document failed, read from the GraphError: { stage, node?, type?, port?,
//   output? }, absent parts left out, so the editor can mark the wire. Phase 1's engine (#193) carries both fields.
import { Graph, GraphError } from "../src/index.js";
import type { GraphDocument, GraphResult, GraphValue, GraphValues } from "../src/index.js";
import { analysis, view as viewOf, printStl } from "./meshes.js";

const graph = new Graph();
// the looks of a result, each with the names of the faces it covers (a mesh's faces are named, in any order)
const looksOf = ( r : GraphResult ) => r.looks?.map( l => ({ ...l, faces : l.faces.map( i => r.faceNames[i] ) }) );
let latest = 0;

// the document's values, as `Graph.values` gives them; one that cannot even be asked is reported by its message, with no values
const valuesOf = ( doc : GraphDocument, options : { preview? : Array<string> } = {} ) : GraphValues => {
    try { return graph.values( doc, options ); }
    catch (err) { return { values : [], error : (err as Error).message }; }
};
// the buffers of the previews' typed arrays, to transfer with the message (each preview made its own)
const buffersOf = ( values : Array<GraphValue> ) : Array<ArrayBuffer> => values.flatMap( v => {
    const p = v.preview;
    if (p == null) return [];
    const arrays : Array<Float32Array | Uint32Array> = "polyline" in p ? [p.polyline] : [p.pos, p.idx, ...(p.loops ?? [])];
    return arrays.map( a => a.buffer as ArrayBuffer );
} );
// where a GraphError failed, the fields a reply carries (absent parts left out)
const failureOf = ( err : unknown ) => err instanceof GraphError
    ? { stage : err.stage, ...(err.node != null ? { node : err.node } : {}), ...(err.type != null ? { type : err.type } : {}),
        ...(err.port != null ? { port : err.port } : {}), ...(err.output != null ? { output : err.output } : {}) }
    : undefined;

const post = ( msg : object, transfer : Array<ArrayBuffer> = [] ) => (self as unknown as Worker).postMessage( msg, transfer );
// let a newer request in; true when one came, and this work is stale
const superseded = async ( seq : number ) => { await new Promise( res => setTimeout( res, 0 ) ); return latest != seq; };

self.onmessage = async ( e : MessageEvent<{ seq : number, doc : GraphDocument, output? : string, shelf? : boolean, stl? : string }> ) => {
    const { seq, doc, output, shelf, stl } = e.data;
    // a print file: the output's STL, apart from the evaluations (it neither starts nor stops one)
    if (stl != null) {
        try {
            const r = graph.evaluate( doc, { output } ), f = printStl( graph, r, stl );
            post( { stl, ok : true, data : f.data, triangles : f.triangles, deviation : f.deviation, verdict : r.verdict.kind }, [f.data] );
        } catch (err) { post( { stl, ok : false, error : (err as Error).message } ); }
        return;
    }
    latest = seq;
    const t = performance.now();
    if (!shelf) {
        let r : GraphResult;
        try { r = graph.evaluate( doc, { output } ); }
        catch (err) {
            // refused or failed: still the values that can be had, and where it failed
            // (`ms` stays the time the evaluation took, as before)
            const ms = performance.now() - t, found = valuesOf( doc ), failure = failureOf( err );
            post( { seq, ok : false, error : (err as Error).message, ...(failure != null ? { failure : failure } : {}), values : found.values, ms : ms }, buffersOf( found.values ) );
            return;
        }
        const a = analysis( r ), ms = performance.now() - t, found = valuesOf( doc );
        post( { seq, ok : true, pos : a.pos, idx : a.idx, face : a.face, names : a.names, normal : a.normal, ms : ms, volume : r.result.report.volume,
            faces : r.faceNames.length, verdict : { kind : r.verdict.kind, reasons : r.verdict.reasons }, nodes : r.nodes, model : r.model, params : r.parameters, looks : looksOf( r ),
            values : found.values, ...(found.error != null ? { error : found.error } : {}) }, [...a.transfer, ...buffersOf( found.values )] );
        if (await superseded( seq )) return;
        const v = viewOf( graph, r );
        if (v != null) post( { seq, refine : true, pos : v.pos, idx : v.idx, face : v.face, names : v.names, normal : v.normal, deviation : v.deviation }, v.transfer );
        return;
    }
    // the shelf: every output, one message each, then a summary, then the view meshes
    const names = Object.keys( doc.outputs ?? {} );
    const nodes : Record<string, string> = {}, failed : Array<string> = [], off : Array<string> = [], built : Array<[string, GraphResult]> = [];
    let params : Record<string, number> = {};
    let volume = 0, buildable = 0, unproven = 0;
    for (const name of names) {
        if (await superseded( seq )) return;
        try {
            const r = graph.evaluate( doc, { output : name } );
            const a = analysis( r );
            for (const [k, v] of Object.entries( r.nodes )) if (v != "unused" && nodes[k] != "built") nodes[k] = v;
            volume += r.result.report.volume;
            params = { ...params, ...r.parameters };
            if (r.verdict.kind == "buildable") buildable++; else if (r.verdict.kind == "unproven") unproven++;
            built.push( [name, r] );
            post( { seq, part : name, pos : a.pos, idx : a.idx, face : a.face, names : a.names, normal : a.normal, verdict : r.verdict.kind, looks : looksOf( r ) }, a.transfer );
        } catch (err) {
            // an output switched off is left off the shelf, not a failure
            if (/is switched off/.test( (err as Error).message )) off.push( name ); else failed.push( `${name}: ${(err as Error).message}` );
        }
    }
    post( { seq, ok : failed.length == 0, shelf : true, off, ms : performance.now() - t, volume, faces : 0, nodes, params,
        verdict : { kind : buildable == names.length - off.length ? "buildable" : buildable + unproven == names.length - off.length ? "unproven" : "visual",
            reasons : [`${buildable} of ${names.length - off.length} outputs buildable` + (unproven > 0 ? `, ${unproven} unproven` : ""), ...(off.length ? [`switched off: ${off.join( ", " )}`] : []), ...failed] },
        error : failed.length > 0 ? failed.join( "; " ) : undefined, values : valuesOf( doc, { preview : [] } ).values } );
    for (const [name, r] of built) {
        if (await superseded( seq )) return;
        const v = viewOf( graph, r );
        if (v != null) post( { seq, part : name, refine : true, pos : v.pos, idx : v.idx, face : v.face, names : v.names, normal : v.normal, verdict : r.verdict.kind, looks : looksOf( r ) }, v.transfer );
    }
};
