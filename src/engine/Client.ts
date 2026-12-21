import type { GraphDocument } from "../model/Graph.js";
import { Engine } from "./Engine.js";
import type { EngineSend } from "./Engine.js";
import type { EnginePort, EngineReply, Extras, FileReply, PreviewReply, RefusedReply } from "./Protocol.js";
import { Quality } from "./Quality.js";
import type { QualityOverride, QualityOverrides, QualityTask } from "./Quality.js";

/** What a view hears: every reply to one of its requests, as received. */
export type EngineListener = ( reply : EngineReply & Extras ) => void;

// a caller's request of a view: what an evaluate request holds besides `kind` and `view`, which the view sets
type ViewRequest = { seq? : number, doc : GraphDocument, output? : string, shelf? : boolean, task? : QualityTask, quality? : QualityOverride } & Extras;

/** What a view is opened with. */
export interface ViewOptions {
    /** Changes to the quality profiles, by task, for this view's requests (`Quality`, #476): after the engine's, before a request's own. */
    quality? : QualityOverrides;
}

// a caller's export request: what an export request holds besides `kind`, with an `id` the client makes up when it is absent
type ExportCall = { doc : GraphDocument, output? : string, format : "stl", name? : string, id? : string, task? : QualityTask, quality? : QualityOverride } & Extras;

// a counter from 1: the seq numbers of a view made on its own
const counter = () : ( () => number ) => { let n = 0; return () => ++n; };

/**
 * A caller's channel to an engine: it asks, and hears the replies to what it asked. Views of one client share its
 * port, and, through the engine, its cache. Get one from `EngineClient.view`.
 */
export class EngineView {

    private open = true;

    /**
     * @param id the name the engine knows this view by
     * @param post sends a request to the engine
     * @param listenTo adds a listener of this view's replies, and gives the function that removes it
     * @param release tells the client the view is closed
     * @param next gives the next seq of this view's name; the client keeps it per name, so a view reopened under a name
     * never reuses a seq of the view that had it before (whose replies may still be on their way)
     * @param options the view's own changes to the quality profiles (`ViewOptions`)
     */
    public constructor(
        public readonly id : string,
        private readonly post : ( message : object ) => void,
        private readonly listenTo : ( listener : EngineListener ) => () => void,
        private readonly release : () => void = () => {},
        private readonly next : () => number = counter(),
        private readonly options : ViewOptions = {},
    ) {}

    /**
     * Closes the view: its listeners are dropped and its name is free again. The replies that still come for it (to a request
     * sent before) reach the client's own listener (`EngineClient.listen`). Closing twice does nothing.
     */
    public close() : void {
        if (!this.open) return;
        this.open = false;
        this.release();
    }

    /**
     * Sends an evaluate request. The replies reach the listeners (`listen`).
     *
     * @param request the document, the output (default: the document's first), and `seq` (default: the next number of this
     * view's name on its client, which goes on counting when a view of the same name is closed and opened again), the
     * task (default `"editing"`) and changes to its profile, which come after the view's own (`ViewOptions`); any other
     * field is an extra, which the engine echoes on every reply
     */
    public evaluate( request : ViewRequest ) : void {
        if (!this.open) throw new Error( `the view "${this.id}" is closed` );
        const quality = Quality.merge( Quality.pick( this.options.quality, request.task ?? "editing" ), request.quality );
        this.post( { ...request, ...(quality != null ? { quality } : {}), kind : "evaluate", view : this.id, seq : request.seq ?? this.next() } );
    }

    /**
     * Asks for an output's preview tree (`PreviewRequest`, #650) and waits for it: resolves with the preview reply of this
     * request (or the refusal). It starts and stops no evaluation of this view or any other.
     *
     * @param request the document, the output (default: the document's first; `outputs : "all"`: every output's tree) and `seq` (default: the next number of this
     * view's name); any other field is an extra, which the engine echoes
     */
    public preview( request : { seq? : number, doc : GraphDocument, output? : string, outputs? : "all" } & Extras ) : Promise<( PreviewReply | RefusedReply ) & Extras> {
        if (!this.open) throw new Error( `the view "${this.id}" is closed` );
        const seq = request.seq ?? this.next();
        return new Promise( resolve => {
            const stop = this.listen( reply => {
                if (reply.seq != seq || (reply.kind != "preview" && reply.kind != "refused")) return;
                stop();
                resolve( reply );
            } );
            this.post( { ...request, kind : "preview", view : this.id, seq } );
        } );
    }

    /**
     * Adds a listener of every reply to this view's requests, as received (no field removed or renamed).
     *
     * @param listener called once per reply
     * @returns a function that removes this listener
     */
    public listen( listener : EngineListener ) : () => void {
        if (!this.open) throw new Error( `the view "${this.id}" is closed` );
        return this.listenTo( listener );
    }

    /**
     * Evaluates and collects the replies: resolves with every reply of this request, in the order received, once its
     * `done` (or a refusal) arrives.
     *
     * @param request as `evaluate`
     */
    public run( request : ViewRequest ) : Promise<Array<EngineReply & Extras>> {
        const seq = request.seq ?? this.next();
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
// (closing either end ends the channel: what is posted afterwards, or still on its way, is dropped, as a MessagePort does)
const channel = () : [EnginePort, EnginePort] => {
    const listeners : [Array<( event : { data : unknown } ) => void>, Array<( event : { data : unknown } ) => void>] = [[], []];
    let closed = false;
    const end = ( me : 0 | 1 ) : EnginePort => ({
        postMessage( message : unknown, transfer : Array<ArrayBuffer> ) {
            if (closed) return;
            const data = structuredClone( message, { transfer } );
            setTimeout( () => { if (!closed) for (const l of listeners[1 - me]) l( { data } ); }, 0 );
        },
        close() { closed = true; listeners[0].length = 0; listeners[1].length = 0; },
        addEventListener( _type : "message", listener : ( event : { data : unknown } ) => void ) { listeners[me].push( listener ); },
    });
    return [end( 0 ), end( 1 )];
};

/**
 * The page's side of the engine: sends requests through a port (a `Worker`, a `MessagePort`, or the in-process pair of
 * `local`) and hands each reply to the view it belongs to.
 */
export class EngineClient {

    // the open views, by id, with their listeners
    private readonly views = new Map<string, Set<EngineListener>>();
    // the exports waiting for their file, by id (the same id twice waits in order)
    private readonly exports = new Map<string, Array<( reply : ( FileReply | RefusedReply ) & Extras ) => void>>();
    private readonly unclaimed = new Set<EngineListener>();
    // the last seq given under each view name: it outlives the view, so that a view reopened under a name never reuses a
    // seq whose replies may still come (the engine would also take the new request for the old one, and not supersede it)
    private readonly seqs = new Map<string, number>();
    private count = 0;
    private exported = 0;
    private closed = false;

    /**
     * @param port the port the engine listens on, at its other end; started here when it has to be
     */
    public constructor( private readonly port : EnginePort ) {
        port.addEventListener( "message", e => {
            if (this.closed) return;
            const reply = e.data as ( EngineReply & Extras ) | null;
            if (reply == null || typeof reply != "object") return;
            // a file or a refusal with the id of an export that waits is its answer: looked at first, because a refused
            // export may carry a `view` (an extra the engine refuses), and its promise must still settle
            const waiting = ( reply.kind == "file" || reply.kind == "refused" ) && typeof reply.id == "string" ? this.exports.get( reply.id ) : undefined;
            if (waiting != null && waiting.length > 0) {
                waiting.shift()!( reply as ( FileReply | RefusedReply ) & Extras );
                if (waiting.length == 0) this.exports.delete( reply.id as string );
                return;
            }
            // a reply for a view that is open goes to it; one for a view that is closed or unknown goes to `listen`
            const mine = typeof reply.view == "string" ? this.views.get( reply.view ) : undefined;
            if (mine != null) { for (const l of [...mine]) l( reply ); return; }
            for (const l of [...this.unclaimed]) l( reply );
        } );
        port.start?.();
    }

    /**
     * A view: a named stream of requests and their replies. A newer request of a view supersedes its older ones, and only
     * those: other views of this client, and views of other clients (even with the same name), are not touched.
     *
     * @param id the view's name (default: `view-1`, `view-2`, ... the first not open)
     * @param options the view's own changes to the quality profiles, by task (`ViewOptions`, #476)
     * @throws Error when a view of this id is open on this client (close it first), or when `options.quality` is wrong
     */
    public view( id? : string, options : ViewOptions = {} ) : EngineView {
        if (id == null) { do id = "view-" + ++this.count; while (this.views.has( id )); }
        else if (this.views.has( id )) throw new Error( `a view "${id}" is already open on this client` );
        // a wrong override throws before the name is taken
        for (const task of Quality.TASKS) Quality.resolve( task, Quality.pick( options.quality, task ) );
        const name = id, set = new Set<EngineListener>();
        this.views.set( name, set );
        return new EngineView( name, m => this.port.postMessage( m, [] ), listener => {
            set.add( listener );
            return () => { set.delete( listener ); };
        }, () => { if (this.views.get( name ) === set) this.views.delete( name ); set.clear(); }, () => {
            const n = ( this.seqs.get( name ) ?? 0 ) + 1;
            this.seqs.set( name, n );
            return n;
        }, options );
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
     * Closes the client: every view and listener is dropped, replies that arrive afterwards are ignored, and the port is
     * closed when it can be (a `MessagePort`, a `local` pair); a `Worker` is left to its owner to terminate. Call it when
     * the client is done: an open `MessagePort` keeps a Node process alive. An export still waiting for its file is never
     * answered.
     */
    public close() : void {
        this.closed = true;
        for (const set of this.views.values()) set.clear();
        this.views.clear();
        this.exports.clear();
        this.unclaimed.clear();
        this.port.close?.();
    }

    /**
     * A client with an engine in the same realm, as a worker would be: each message is copied with `structuredClone` at
     * post time and delivered on a later macrotask, so the engine sees copies, and in the order, a worker's would. Each
     * client made for one engine is a connection of its own (see `Engine.handle`), sharing the engine's cache.
     *
     * @param engine the engine to talk to (default: a new one); pass the same engine to several clients to share it
     */
    public static local( engine : Engine = new Engine() ) : EngineClient {
        const [page, inside] = channel();
        // one `send` for the life of this client: it is the connection the engine keeps the views' newest requests under
        const send : EngineSend = ( reply, transfer ) => inside.postMessage( reply, transfer );
        inside.addEventListener( "message", e => { void engine.handle( e.data, send ); } );
        return new EngineClient( page );
    }
}
