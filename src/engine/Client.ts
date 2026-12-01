import type { GraphDocument } from "../model/Graph.js";
import { Engine } from "./Engine.js";
import type { EnginePort, EngineReply, Extras, FileReply, RefusedReply } from "./Protocol.js";

/** What a view hears: every reply to one of its requests, as received. */
export type EngineListener = ( reply : EngineReply & Extras ) => void;

// a caller's request of a view: what an evaluate request holds besides `kind` and `view`, which the view sets
type ViewRequest = { seq? : number, doc : GraphDocument, output? : string, shelf? : boolean } & Extras;

// a caller's export request: what an export request holds besides `kind`, with an `id` the client makes up when it is absent
type ExportCall = { doc : GraphDocument, output? : string, format : "stl", name? : string, id? : string } & Extras;

/**
 * A caller's channel to an engine: it asks, and hears the replies to what it asked. Views of one client share its
 * port, and, through the engine, its cache. Get one from `EngineClient.view`.
 */
export class EngineView {

    private counter = 0;

    /**
     * @param id the name the engine knows this view by
     * @param post sends a request to the engine
     * @param listenTo adds a listener of this view's replies, and gives the function that removes it
     */
    public constructor(
        public readonly id : string,
        private readonly post : ( message : object ) => void,
        private readonly listenTo : ( listener : EngineListener ) => () => void,
    ) {}

    /**
     * Sends an evaluate request. The replies reach the listeners (`listen`).
     *
     * @param request the document, the output (default: the document's first), and `seq` (default: this view's own counter);
     * any other field is an extra, which the engine echoes on every reply
     */
    public evaluate( request : ViewRequest ) : void {
        this.post( { ...request, kind : "evaluate", view : this.id, seq : request.seq ?? ++this.counter } );
    }

    /**
     * Adds a listener of every reply to this view's requests, as received (no field removed or renamed).
     *
     * @param listener called once per reply
     * @returns a function that removes this listener
     */
    public listen( listener : EngineListener ) : () => void {
        return this.listenTo( listener );
    }

    /**
     * Evaluates and collects the replies: resolves with every reply of this request, in the order received, once its
     * `done` (or a refusal) arrives.
     *
     * @param request as `evaluate`
     */
    public run( request : ViewRequest ) : Promise<Array<EngineReply & Extras>> {
        const seq = request.seq ?? ++this.counter;
        return new Promise( resolve => {
            const replies : Array<EngineReply & Extras> = [];
            const stop = this.listen( reply => {
                if (reply.seq != seq) return;
                replies.push( reply );
                if (reply.kind == "done" || reply.kind == "refused") { stop(); resolve( replies ); }
            } );
            this.evaluate( { ...request, seq } );
        } );
    }
}

// the two ends of an in-process channel: a message is copied at post time (transferring the buffers it lists) and
// delivered on a later macrotask, so each side sees the copies and the ordering a worker would give it
const channel = () : [EnginePort, EnginePort] => {
    const listeners : [Array<( event : { data : unknown } ) => void>, Array<( event : { data : unknown } ) => void>] = [[], []];
    const end = ( me : 0 | 1 ) : EnginePort => ({
        postMessage( message : unknown, transfer : Array<ArrayBuffer> ) {
            const data = structuredClone( message, { transfer } );
            setTimeout( () => { for (const l of listeners[1 - me]) l( { data } ); }, 0 );
        },
        addEventListener( _type : "message", listener : ( event : { data : unknown } ) => void ) { listeners[me].push( listener ); },
    });
    return [end( 0 ), end( 1 )];
};

/**
 * The page's side of the engine: sends requests through a port (a `Worker`, a `MessagePort`, or the in-process pair of
 * `local`) and hands each reply to the view it belongs to.
 */
export class EngineClient {

    private readonly views = new Map<string, Set<EngineListener>>();
    // the exports waiting for their file, by id (the same id twice waits in order)
    private readonly exports = new Map<string, Array<( reply : ( FileReply | RefusedReply ) & Extras ) => void>>();
    private readonly unclaimed = new Set<EngineListener>();
    private count = 0;
    private exported = 0;

    /**
     * @param port the port the engine listens on, at its other end; started here when it has to be
     */
    public constructor( private readonly port : EnginePort ) {
        port.addEventListener( "message", e => {
            const reply = e.data as ( EngineReply & Extras ) | null;
            if (reply == null || typeof reply != "object") return;
            if (typeof reply.view == "string") { for (const l of [...this.views.get( reply.view ) ?? []]) l( reply ); return; }
            // a file or a refusal of an export is the answer its `export` waits for
            const waiting = ( reply.kind == "file" || reply.kind == "refused" ) && typeof reply.id == "string" ? this.exports.get( reply.id ) : undefined;
            if (waiting != null && waiting.length > 0) { waiting.shift()!( reply as ( FileReply | RefusedReply ) & Extras ); return; }
            for (const l of [...this.unclaimed]) l( reply );
        } );
        port.start?.();
    }

    /**
     * A view: a named stream of requests and their replies. A newer request of a view supersedes its older ones.
     *
     * @param id the view's name (default: `view-1`, `view-2`, ...)
     */
    public view( id = "view-" + ++this.count ) : EngineView {
        return new EngineView( id, m => this.port.postMessage( m, [] ), listener => {
            const set = this.views.get( id ) ?? new Set<EngineListener>();
            this.views.set( id, set );
            set.add( listener );
            return () => { set.delete( listener ); };
        } );
    }

    /**
     * Asks for a file of one output (an STL of its print mesh) and waits for it. The engine's evaluations go on beside it:
     * an export neither starts nor stops one.
     *
     * @param request the document, the output (default: the document's first), the format, the name for the file's header
     * (default: the id) and `id` (default: `export-1`, `export-2`, ...); any other field is an extra, which the engine echoes
     * @returns the file reply, or the refusal when the engine could not take the request
     */
    public export( request : ExportCall ) : Promise<( FileReply | RefusedReply ) & Extras> {
        const id = request.id ?? "export-" + ++this.exported;
        return new Promise( resolve => {
            this.exports.set( id, [...this.exports.get( id ) ?? [], resolve] );
            this.port.postMessage( { ...request, kind : "export", id }, [] );
        } );
    }

    /**
     * Adds a listener of the replies no view and no export claims.
     *
     * @param listener called once per reply
     * @returns a function that removes this listener
     */
    public listen( listener : EngineListener ) : () => void {
        this.unclaimed.add( listener );
        return () => { this.unclaimed.delete( listener ); };
    }

    /**
     * A client with an engine in the same realm, as a worker would be: each message is copied with `structuredClone` at
     * post time and delivered on a later macrotask, so the engine sees copies, and in the order, a worker's would.
     *
     * @param engine the engine to talk to (default: a new one)
     */
    public static local( engine : Engine = new Engine() ) : EngineClient {
        const [page, inside] = channel();
        inside.addEventListener( "message", e => { void engine.handle( e.data, ( reply, transfer ) => inside.postMessage( reply, transfer ) ); } );
        return new EngineClient( page );
    }
}
