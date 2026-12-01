import { Graph } from "../model/Graph.js";
import type { GraphResult } from "../model/Graph.js";
import { Meshes } from "./Meshes.js";
import type { EngineLook, EngineReply, EvaluateRequest, Extras } from "./Protocol.js";

/** Hands a reply to whoever asked, with the buffers it owns to transfer (a `postMessage` list). */
export type EngineSend = ( reply : EngineReply & Extras, transfer : Array<ArrayBuffer> ) => void;

// the looks of a result, each with the names of the faces it covers (a mesh's faces are named, in any order)
const looksOf = ( r : GraphResult ) : Array<EngineLook> | undefined => r.looks?.map( l => ({ ...l, faces : l.faces.map( i => r.faceNames[i] ) }) );

// let a newer request in: one macrotask, so that a message already queued is delivered before the work goes on
const yieldToQueue = () => new Promise<void>( res => setTimeout( res, 0 ) );

/**
 * The graph engine: evaluates graph documents for pages, workers and Node scripts, and answers each request with
 * typed messages (`Protocol.ts`). One `Graph` lives here, so its content-hash cache survives between requests and is
 * shared by every view that talks to the engine.
 *
 * It is pure: it imports no package, and it touches no worker or DOM global but the `send` it is handed. A request
 * comes in through `handle`; the replies go out through `send`, in the order result, refine, done.
 */
export class Engine {

    private readonly graph = new Graph();
    // the newest seq of each view: the work of an older one stops when it sees that
    private readonly latest = new Map<string, number>();

    /**
     * Answers one request. Never throws: an exception of the evaluation is a reply, and so is a request that is not
     * understood. The returned promise settles when the request's work is over (after its `done` reply).
     *
     * An evaluate request for one output is answered by `result` (the analysis mesh, volume, faces, verdict, node states,
     * parameters and looks, or the failure), then `refine` (the view mesh and its deviation, unless a newer request of the
     * same view came in or the view mesh could not be built), then `done`. Any other request is refused.
     *
     * @param request the message received
     * @param send where the replies go
     */
    public async handle( request : unknown, send : EngineSend ) : Promise<void> {
        try {
            const q = request as Partial<EvaluateRequest> | null;
            // the view and seq to answer to, when the request has them
            const to = { view : typeof q?.view == "string" ? q.view : undefined, seq : typeof q?.seq == "number" ? q.seq : undefined };
            if (q == null || typeof q != "object" || q.kind != "evaluate" || to.view == null || to.seq == null || q.doc == null || typeof q.doc != "object") {
                send( { kind : "refused", error : "not an evaluate request", ...to }, [] );
                return;
            }
            if (q.shelf) {
                send( { kind : "refused", error : "the shelf is not handled yet", ...to }, [] );
                return;
            }
            await this.evaluate( q as EvaluateRequest, send );
        } catch (err) {
            try { send( { kind : "refused", error : (err as Error).message }, [] ); } catch { /* the port is gone: nothing is left to tell */ }
        }
    }

    // one output: the analysis mesh at once, then the view mesh unless a newer request has arrived in between
    private async evaluate( q : EvaluateRequest, send : EngineSend ) : Promise<void> {
        const { view, seq, doc, output } = q;
        this.latest.set( view, seq );
        const t = performance.now();
        let r : GraphResult;
        try { r = this.graph.evaluate( doc, { output } ); }
        catch (err) {
            send( { kind : "result", view, seq, ok : false, error : (err as Error).message, ms : performance.now() - t }, [] );
            send( { kind : "done", view, seq, superseded : false }, [] );
            return;
        }
        const a = Meshes.analysis( r );
        send( { kind : "result", view, seq, ok : true, pos : a.pos, idx : a.idx, face : a.face, names : a.names, normal : a.normal, ms : performance.now() - t,
            volume : r.result.report.volume, faces : r.faceNames.length, verdict : { kind : r.verdict.kind, reasons : r.verdict.reasons }, nodes : r.nodes,
            model : r.model, params : r.parameters, looks : looksOf( r ) }, a.transfer );
        await yieldToQueue();
        if (this.latest.get( view ) != seq) {
            send( { kind : "done", view, seq, superseded : true }, [] );
            return;
        }
        const v = Meshes.view( this.graph, r );
        if (v != null) send( { kind : "refine", view, seq, refine : true, pos : v.pos, idx : v.idx, face : v.face, names : v.names, normal : v.normal, deviation : v.deviation }, v.transfer );
        send( { kind : "done", view, seq, superseded : false }, [] );
    }
}
