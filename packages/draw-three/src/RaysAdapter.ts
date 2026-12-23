// The Rays adapter (#650, slice 2): the editor's 3D view drawn by rays from the operands' formulas (`createRayView`),
// laid over main's mesh drawing, which it keeps: the drawing turns the camera, draws the grid, the previews and the shelf,
// and stands in, as it is, wherever the rays cannot draw. The rays' canvas takes no pointer events, follows the drawing's
// camera after each of its frames, and is shown only once its program for the current part has been drawn: until then,
// and whenever the rays fall back, the mesh is what is seen, and `fallback()` says why in words for the overlay.
// It falls back on a software GPU (one picture by rays there takes the page's thread for seconds to a minute, #614), for
// a part with an operand the rays do not cover, and wherever the editor says so (the shelf, a part that cannot be built).
import { createRayView, RAY_OWN_VECTORS } from "./RayView.js";
import { createWorkerRayView, workerCanvasSupported } from "./RayViewWorker.js";
import type { WorkerRayView } from "./RayViewWorker.js";
import { createRayViewPair } from "./RayViewPair.js";
import type { RayViewPair } from "./RayViewPair.js";
import type { RayBox, RayData, RayGeneric, RayPick, RayShading, RayView, RayVolume, FrameTime } from "./RayView.js";
import type { ViewAdapter, ViewCapabilities } from "./ViewAdapter.js";
import type { Drawing } from "./View.js";
import type { DrawLook, DrawMaterial, DrawPick } from "./Types.js";

/**
 * What the Rays adapter can draw: the one solid, lit in its looks, in reflection lines or in its mean curvature (slice 5,
 * from the exact surfaces the rays meet); the shelf, every output in one tree (slice 6); a pick that names a face, or on
 * the shelf a piece. No previews.
 */
export const RAYS_CAPABILITIES : ViewCapabilities = Object.freeze( {
    shadings : Object.freeze( ["studio", "zebra", "curvature"] as const ),
    picks : Object.freeze( ["face", "piece"] as const ),
    shelf : true,
    previews : false,
} );

/** How the Rays adapter is made. */
export interface RaysOptions {
    /**
     * Tells the software renderer this browser draws WebGL with (`softwareRenderer`), or null for a GPU; asked once, when
     * the rays are first needed (the editor passes the name it read when its view was made). With a name, the rays are
     * never drawn: the mesh stands in and `fallback()` names the renderer.
     */
    software() : string | null;
    /** The largest pixel ratio drawn. */
    maxPixelRatio : number;
    /** The camera's vertical field of view, in degrees (the drawing's). */
    fov : number;
    /** The part's colour and the colour behind it, as CSS colours. */
    color : string;
    background : string;
    /** The tone mapping's exposure, as the drawing's (`RayViewOptions.exposure`). */
    exposure? : number;
    /** The roughness and metalness of a face with no look, as the drawing's plain material's. */
    plain? : Pick<DrawMaterial, "roughness" | "metalness">;
    /** Called when what the view shows changes: the rays drawn, or the mesh with its reason (`fallback()`). */
    onChange() : void;
    /**
     * Makes a worker that runs `serveRayView` (RayWorker.ts), to draw the rays in (#650 slice 7b, D-09): a program's
     * compile at its first draw then holds the worker, not the page. Left out, or where the browser cannot draw a canvas
     * from a worker (`workerCanvasSupported`) or the worker gets no WebGL 2, the rays draw on the page.
     */
    worker? : () => Worker;
    /**
     * Whether the rays draw in two workers (#650 slice 7c, the owner's decision of 2026-12-22; true when left out): a
     * program's first draw, which holds its worker's thread, runs in the one not on screen (`createRayViewPair`). Where the
     * second worker cannot be made or cannot draw, one worker draws alone.
     */
    pair? : boolean;
    /**
     * The generic program (nurbs-ts `RayPlans.GENERIC` and `GENERIC_WIDTH`, #650 slice 7c): compiled once when the view is
     * made, it draws every part's first picture with no compile, the part's own program taking over. Left out, each
     * part's first picture waits for its own program, as in slice 7b.
     */
    generic? : RayGeneric | null;
}

/** The Rays adapter: a view adapter, and what the editor tells it. */
export interface RaysAdapter extends ViewAdapter {
    /**
     * The part to draw: a plan (nurbs-ts `RayPlans.plan`, whose `maxVectors` is `maxVectors()`), or why there is none, in
     * words, which `fallback()` then gives while the mesh stands in.
     */
    show( part : RayData | { unsupported : string } ) : void;
    /**
     * The looks the part wears, by the built part's face names, and the built part's box (`RayView.looks`), as the drawing's
     * `solid` takes them; kept for the parts given after (a dragged value's), and drawn again now if the rays are on screen.
     */
    looks( looks : ReadonlyArray<DrawLook> | null, box : RayBox | null, leafBoxes? : ReadonlyArray<RayBox | null> ) : void;
    /**
     * How the part is shaded (`RayView.shading`), kept for a view made later, and drawn again now if the rays are on screen
     * (to or from Curvature, once its program is compiled: `settled`).
     */
    shading( mode : RayShading ) : void;
    /** Resolves true once the ray view shows its latest program (a plan's, or a shading's variant), false if it cannot. */
    settled() : Promise<boolean>;
    /**
     * How many vec4 of uniforms a plan may take on this device, or null when the rays are never drawn here (a software
     * GPU) or the limit is unknown just now (a lost context: the adapter calls `onChange` once it is restored).
     */
    maxVectors() : number | null;
    /** Whether the adapter is the active one: an inactive adapter hides its canvas and draws nothing. */
    activate( on : boolean ) : void;
    /** Whether the rays are on screen now (else the mesh is). */
    drawing() : boolean;
    /** Sets the part's colour and the colour behind it, as CSS colours (the theme changed), and draws again. */
    colors( color : string, background : string ) : void;
    /**
     * Whether the part is being dragged: while it is, the rays draw one device pixel per CSS pixel (a quarter of a ratio 2
     * screen's, sooner); once it ends, the picture is drawn again at the screen's ratio.
     */
    moving( on : boolean ) : void;
    /**
     * The volume of the part given last, by n by n rays (`RayView.volume`), or null when the rays cannot draw it (the mesh
     * stands in for good: a software GPU, an operand they do not cover, a lost context) or cannot measure it.
     */
    volume( n : number, box? : RayBox, island? : number ) : Promise<RayVolume | null>;
    /**
     * How long this device takes to draw the part given last as a drag draws it (one device pixel per CSS pixel, on the
     * drawing's size), in ms, offscreen (`RayView.frameTime`), once the program the view keeps for it is drawn (its faster
     * program swapped in, #650 slice 7b: `RayView.kept`); or why there is none
     * (`FrameTime`: `none` where the rays cannot draw it here, `superseded` when another part was given meanwhile, `lost`
     * for a context lost meanwhile, `timeout` when the GPU did not finish in time) (#650, slice 7: what Auto measures a
     * part by).
     */
    frameTime() : Promise<FrameTime>;
    /** When the GPU has finished the rays' commands sent so far, as `performance.now()` (`RayView.settled`), or null. */
    finished() : Promise<number | null>;
    /**
     * Whether the picture on screen is drawn by the program the view keeps for the part given last (`RayView.keeping`):
     * false while its first program draws and its faster one compiles (#650 slice 7b), so that Auto times only the program
     * the part keeps.
     */
    keeping() : boolean;
    /** How many times the GPU has dropped the rays' drawing context since the adapter was made. */
    losses() : number;
    /** Why the part given last cannot be drawn by rays because its shader did not compile or link (the driver's log), or null. */
    failure() : string | null;
    dispose() : void;
}

// the renderers that draw WebGL on the CPU: Chrome's SwiftShader, Mesa's llvmpipe and softpipe, Microsoft's WARP ("Basic
// Render Driver"), and any that calls itself software
const SOFTWARE = /SwiftShader|llvmpipe|softpipe|Basic Render|Software/i;
// what `softwareRenderer` says when the browser gives no WebGL 2 context at all
const NO_WEBGL2 = "no WebGL 2";

/**
 * The software renderer this browser draws WebGL 2 with, in a word for people ("SwiftShader", "llvmpipe"), or null when it
 * has a GPU; "no WebGL 2" when there is none. Read from the renderer's name (WEBGL_debug_renderer_info, or RENDERER where
 * the browser gives the real name there). Given a canvas that already draws with WebGL 2 (the mesh drawing's), it reads
 * that context's name and makes none: a new context waits on the GPU's process, which may be busy drawing (140 ms of
 * the page's thread on SwiftShader after a few edits, seen 2026-12-20). With none, it makes one for the purpose and drops
 * it at once, and also counts a browser that refuses `failIfMajorPerformanceCaveat` (Chrome does on SwiftShader) as slow.
 *
 * @param existing a canvas whose WebGL 2 context is read, or null to make one
 */
export function softwareRenderer( existing : HTMLCanvasElement | null = null ) : string | null {
    const own = existing?.getContext( "webgl2" ) ?? null;
    const caveat = own ?? document.createElement( "canvas" ).getContext( "webgl2", { failIfMajorPerformanceCaveat : true } );
    const gl = caveat ?? document.createElement( "canvas" ).getContext( "webgl2" );
    if (gl == null) return NO_WEBGL2;
    const info = gl.getExtension( "WEBGL_debug_renderer_info" );
    const name = String( gl.getParameter( info != null ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER ) );
    if (own == null) gl.getExtension( "WEBGL_lose_context" )?.loseContext();
    const soft = SOFTWARE.exec( name );
    if (soft != null) return soft[0];
    return caveat == null ? "a renderer the browser marks as slow" : null;
}

/**
 * The Rays adapter over a drawing made by `createDrawing` in `host`: the rays' canvas is put just after the drawing's
 * canvas (under the overlay's labels and the editor's other layers).
 *
 * @param draw the drawing, which the caller keeps driving (its parts, shelf and previews are what the mesh shows) and disposes
 * @param host the element the drawing draws in
 * @param options the software renderer, colours, field of view and whom to tell of a change
 */
export function raysAdapter( draw : Drawing, host : HTMLElement, options : RaysOptions ) : RaysAdapter {
    let canvas : HTMLCanvasElement | null = null, view : RayView | null = null, failed : string | null = null;
    // two workers' view (#650 slice 7c): its canvas on screen changes when they change roles, and its other canvas
    let pair : RayViewPair | null = null, spare : HTMLCanvasElement | null = null;
    // the canvas the rays show on now
    const surface = () : HTMLCanvasElement | null => pair?.front() ?? canvas;
    // (disposed: the context let go on dispose is not a loss to tell, and no view is made again)
    let active = false, visible = false, lost = false, disposed = false, losses = 0;
    // the colours a view made later starts with (the theme may change before)
    const colours = { color : options.color, background : options.background };
    // the software renderer, once asked (undefined before)
    let soft : string | null | undefined;
    const software = () : string | null => { if (soft === undefined) soft = options.software(); return soft; };
    // the part asked for: a plan, or a reason; and a counter of what was asked, so a late program does not show an older part
    let part : RayData | { unsupported : string } | null = null, asked = 0;
    // the looks and box given (`looks`), which a view made later takes too
    let dress : { looks : ReadonlyArray<DrawLook> | null, box : RayBox | null, leafBoxes? : ReadonlyArray<RayBox | null> } = { looks : null, box : null };
    let shade : RayShading = "studio";

    const setVisible = ( v : boolean ) => {
        if (v == visible) return;
        visible = v;
        // (two workers: the pair keeps it across their change of roles)
        const c = surface();
        if (pair != null) pair.display( v ); else if (c != null) c.style.display = v ? "block" : "none";
        options.onChange();
    };
    // the context lost: the mesh shows at once, a picture being finished is never shown (`asked`), and the editor is told
    // the new reason, also when the canvas was already hidden (a shader compiling)
    const contextLost = () => {
        if (disposed) return;
        lost = true;
        losses++;
        asked++;
        visible = false;
        const c = surface();
        if (pair != null) pair.display( false ); else if (c != null) c.style.display = "none";
        options.onChange();
    };
    // once restored, the programs it lost are dropped and the part is given again: it compiles anew, and the canvas is
    // shown only once it has been drawn (the mesh stands in until then); the editor is told, to plan the part it shows if
    // it could not while the context was lost
    const contextRestored = () => {
        if (disposed) return;
        lost = false;
        view?.forget();
        if (part != null) adapter.show( part ); else options.onChange();
    };
    // a canvas for the rays, put just after the drawing's
    const canvasFor = () : HTMLCanvasElement => {
        const c = document.createElement( "canvas" );
        c.className = "rays-view";
        c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none";
        const first = host.querySelector( "canvas" );
        host.insertBefore( c, first != null ? first.nextSibling : host.firstChild );
        return c;
    };
    const viewOptions = () => ({ maxPixelRatio : options.maxPixelRatio, fov : options.fov, color : colours.color, background : colours.background, grid : true,
        ...(options.generic != null ? { generic : options.generic } : {}),
        ...(options.exposure != null ? { exposure : options.exposure } : {}), ...(options.plain != null ? { plain : options.plain } : {}), changed : () => { if (visible) repaint(); } });
    // a view made: dressed as the adapter was told
    const dressed = ( v : RayView ) => { v.looks( dress.looks, dress.box, dress.leafBoxes ); v.shading( shade ); };
    // the rays drawn on the page, on a canvas of their own (where a worker cannot draw, or its view failed)
    const onPage = () : RayView | null => {
        const c = canvasFor();
        try {
            view = createRayView( c, viewOptions() );
            dressed( view );
            canvas = c;
            // listened to after the view's renderer (three), which listens when it is made: a listener runs in the order
            // it was added, so the renderer has marked its context lost, or made its state anew, before these run
            c.addEventListener( "webglcontextlost", e => { e.preventDefault(); contextLost(); } );
            c.addEventListener( "webglcontextrestored", contextRestored );
        } catch (e) {
            c.remove();
            failed = `this browser gave no WebGL 2 context (${e instanceof Error ? e.message : String( e )})`;
            options.onChange();
        }
        return view;
    };
    // the rays drawn in a worker (D-09): the view answers once the worker has made its own; one that cannot (no WebGL 2 in
    // a worker, its script throws, it cannot be made) gives way to the page's, on a new canvas (a canvas given to a worker
    // is the worker's for good); so does one that breaks later (a call throws in it), the part given again on the page
    let starting = false;
    const toPage = () => {
        usePage = true;
        if (onPage() != null && part != null && active) adapter.show( part ); else options.onChange();
    };
    const inWorker = ( make : () => Worker ) : RayView | null => {
        let w : Worker;
        try { w = make(); } catch (e) {
            console.warn( `nurbs-ts rays: no worker could be made, the rays are drawn on the page: ${e instanceof Error ? e.message : String( e )}` );
            toPage();
            return view;
        }
        // the second worker (#650 slice 7c, D-05): none made, the first draws alone
        let w2 : Worker | null = null;
        if (options.pair !== false) {
            try { w2 = make(); } catch (e) { console.warn( `nurbs-ts rays: no second worker could be made, one draws alone: ${e instanceof Error ? e.message : String( e )}` ); }
        }
        const c = canvasFor(), c2 = w2 != null ? canvasFor() : null;
        const two = w2 != null && c2 != null ? createRayViewPair( [c, c2], viewOptions(), [w, w2] ) : null;
        const v : WorkerRayView = two ?? createWorkerRayView( c, viewOptions(), w );
        const letGo = () => { v.dispose(); c.remove(); c2?.remove(); };
        v.onContext( contextLost, contextRestored );
        v.onBroken( () => {
            if (disposed || view !== v) return;
            view = null; canvas = null; pair = null; spare = null; visible = false; asked++;
            letGo();
            toPage();
        } );
        starting = true;
        void v.ready.then( ok => {
            starting = false;
            // (disposed meanwhile: the workers, their contexts and their canvases let go)
            if (disposed) { letGo(); return; }
            if (ok) { view = v; canvas = c; pair = two; spare = c2; dressed( v ); if (part != null && active) adapter.show( part ); else options.onChange(); return; }
            letGo();
            toPage();
        } );
        return null;
    };
    // a part given to its view: the program it has (uniforms) shown at once, another compiled while the mesh stays
    const put = ( v : RayView, given : RayData, n : number ) => {
        // the view at the drawing's size before a new program draws its first picture: a view just made, its canvas
        // hidden, would draw that picture at the canvas's default 300 x 150 and be resized at once to the drawing's
        // size for the next. On a real GPU, the pottery shelf's first full-size picture after that
        // resize took about 1.2 s of GPU (0.18 to 0.35 s when the first picture is full-size) and lost the GPU
        // process, and with it every WebGL context of the page, on 5 fresh loads in 10; sized first, on none of 14
        // (#650, slice 6)
        // (a drawing not laid out yet, 0 x 0, gives no size: the view keeps the one it has)
        const s = draw.size();
        if (s.width > 0 && s.height > 0) v.size( s.width, s.height, dragged ? 1 : undefined );
        v.update( given );
        if (v.current()) { setVisible( true ); paint(); options.onChange(); return; }
        // another tree: its program compiles in the background, the mesh stays on screen until it is drawn; with the generic
        // program (#650 slice 7c), which draws it with no compile, the picture before stays a frame, and gives way to the
        // mesh only if the new one is not drawn by then (the generic program not compiled yet: a fresh start)
        const quick = options.generic != null && given.code != null;
        if (quick) requestAnimationFrame( () => { if (n == asked && !v.current() && visible) { setVisible( false ); options.onChange(); } } );
        else setVisible( false );
        options.onChange();
        void v.drawn().then( ok => {
            if (n != asked || !active || lost) return;
            // a shader that did not compile: the mesh stays, and `fallback()` says why
            if (!ok) { if (v.failure() != null) options.onChange(); return; }
            setVisible( true );
            paint();
        } );
    };
    let usePage = false;
    // the latest pick asked of a worker's view (an answer to an older one lights nothing)
    let picked = 0;
    // a ray pick lit, and named as the editor names it: on the shelf, the piece the leaf is of, as the mesh's shelf names it
    const named = ( hit : RayPick | null ) : DrawPick | null => {
        light( hit?.leaf ?? -1, hit?.face ?? -1 );
        const pieces = part != null && !("unsupported" in part) ? part.pieces : undefined;
        if (hit != null && pieces != null) return { kind : "piece", name : pieces[hit.leaf] ?? "" };
        return hit == null ? null : { kind : "face", name : hit.name };
    };
    // the rays' view, made once, when first needed; null on a software GPU, when the browser gives no WebGL 2, and while a
    // worker makes its own
    const make = () : RayView | null => {
        if (view != null || failed != null || disposed || starting || software() != null) return view;
        if (options.worker != null && !usePage && workerCanvasSupported()) return inWorker( options.worker );
        return onPage();
    };
    // a picture by rays from the drawing's camera, at the drawing's size; `paint` draws it always (a new part, a face lit),
    // `follow` only when the camera or the size moved since the last picture (the drawing draws its frames for other
    // reasons too: a face lit by its own pick, a preview, the shelf's labels, which change nothing the rays show)
    let painted = "", dragged = false;
    const paint = () => {
        if (view == null || !visible) return;
        const s = draw.size(), c = draw.currentCamera();
        painted = JSON.stringify( [c, s, dragged] );
        view.size( s.width, s.height, dragged ? 1 : undefined );
        view.camera( c );
        view.render();
    };
    const follow = () => { if (visible && JSON.stringify( [draw.currentCamera(), draw.size(), dragged] ) != painted) paint(); };
    const stopFrames = draw.onFrame( follow );
    // a picture at the next animation frame, once however often it is asked for before then (a face lit under a pointer
    // that moves at the screen's rate costs one picture a frame)
    let frame = 0;
    const repaint = () => { if (frame == 0) frame = requestAnimationFrame( () => { frame = 0; paint(); } ); };
    // the face lit up (leaf -1 for none): a picture only when it changes, not at each move of the pointer over one face
    let lit = "-1 -1";
    const light = ( leaf : number, face : number ) => {
        const key = `${String( leaf )} ${String( face )}`;
        if (view == null || key == lit) return;
        lit = key;
        view.highlight( leaf, face );
        repaint();
    };

    const adapter : RaysAdapter = {
        id : "rays",
        label : "Rays",
        capabilities : () => RAYS_CAPABILITIES,
        camera : () => draw.currentCamera(),
        project : at => draw.project( at ),
        size : () => draw.size(),
        pick( x, y ) : DrawPick | null {
            const shownOn = surface();
            if (view == null || shownOn == null || !visible) return draw.pick( x, y );
            const r = shownOn.getBoundingClientRect(), cx = x - r.left, cy = y - r.top;
            // (drawn in a worker, the rays' answer comes later: until it has, the mesh answers, which names the same face
            // off the outline, and the face is lit once the rays' answer comes, if this pick is still the latest)
            const w = view as Partial<WorkerRayView>;
            if (w.pickKnown != null && w.pickAt != null) {
                const known = w.pickKnown( cx, cy );
                if (known == null) {
                    const n = ++picked;
                    void w.pickAt( cx, cy ).then( hit => { if (n == picked && !disposed) light( hit?.leaf ?? -1, hit?.face ?? -1 ); } );
                    return draw.pick( x, y );
                }
                picked++;
                return named( known.hit );
            }
            return named( view.pick( cx, cy ) );
        },
        unlight() { draw.unlight(); light( -1, -1 ); },
        onFrame : listener => draw.onFrame( listener ),
        fallback() {
            if (!active) return null;
            const sw = software();
            if (sw == NO_WEBGL2) return "this browser gives no WebGL 2 context, so the mesh is drawn";
            if (sw != null) return `the GPU is emulated in software here (${sw}): a picture by rays would hold the page up for seconds, so the mesh is drawn`;
            if (failed != null) return `${failed}, so the mesh is drawn`;
            const broken = part != null && !("unsupported" in part) ? view?.failure() ?? null : null;
            if (broken != null) return `the rays' shader for this part did not compile (${broken.split( "\n" )[0] ?? ""}): the mesh is drawn`;
            if (lost) return "the GPU dropped the rays' drawing context: the mesh is drawn until it is back";
            if (part != null && "unsupported" in part) return `${part.unsupported}: the mesh is drawn`;
            if (!visible && part != null) return "the mesh is drawn while the rays' shader is built";
            return null;
        },
        show( given ) {
            part = given;
            const n = ++asked;
            if ("unsupported" in given) { setVisible( false ); options.onChange(); return; }
            const v = active ? make() : null;
            if (v == null || lost) { options.onChange(); return; }
            put( v, given, n );
        },
        looks( looks, box, leafBoxes ) {
            dress = { looks, box, ...(leafBoxes != null ? { leafBoxes } : {}) };
            if (view == null) return;
            view.looks( looks, box, leafBoxes );
            if (visible) repaint();
        },
        shading( mode ) {
            shade = mode;
            if (view == null) return;
            view.shading( mode );
            if (visible) repaint();
            void view.drawn().then( ok => { if (ok && visible) repaint(); } );
        },
        settled() { return view == null ? Promise.resolve( false ) : view.drawn(); },
        maxVectors() {
            if (software() != null || lost) return null;
            const n = make()?.uniformVectors() ?? null;
            return n == null ? null : n - RAY_OWN_VECTORS;
        },
        activate( on ) {
            if (on == active) return;
            active = on;
            if (!on) { setVisible( false ); light( -1, -1 ); options.onChange(); return; }
            if (part != null) adapter.show( part );
            else options.onChange();
        },
        drawing() { return visible; },
        colors( color, background ) { colours.color = color; colours.background = background; view?.colors( color, background ); paint(); },
        moving( on ) {
            if (on == dragged) return;
            dragged = on;
            view?.moving( on );
            repaint();
        },
        volume( n, box, island ) {
            // (also while the part's picture program compiles: the volume waits for a program of its own)
            if (view == null || lost || part == null || "unsupported" in part) return Promise.resolve( null );
            return view.volume( n, box, island );
        },
        async frameTime() : Promise<FrameTime> {
            if (lost) return { missed : "lost" };
            if (view == null || part == null || "unsupported" in part) return { missed : "none" };
            const v = view, given = part, before = losses;
            // (the program the view keeps for the part given must be on the canvas first: a compile is not a frame, and the
            // first program of a part with a faster one is not what the part is drawn by; a loss meanwhile: none)
            const ok = await v.kept();
            if (losses != before) return { missed : "lost" };
            if (part !== given) return { missed : "superseded" };
            if (!ok) return { missed : "none" };
            const s = draw.size();
            return v.frameTime( s.width, s.height );
        },
        finished() { return view == null || lost ? Promise.resolve( null ) : view.settled(); },
        keeping() { return view != null && !lost && view.keeping(); },
        losses() { return losses; },
        failure() { return part != null && !("unsupported" in part) ? view?.failure() ?? null : null; },
        dispose() { disposed = true; stopFrames(); cancelAnimationFrame( frame ); view?.dispose(); canvas?.remove(); spare?.remove(); view = null; canvas = null; pair = null; spare = null; },
    };
    // (a worker started at once: it loads, parses and makes its context while the page's first part is built, not after;
    // started when first needed, the vase's first picture by rays came about 1 s later than on the page, measured
    // 2026-12-22 on a recent laptop GPU)
    if (options.worker != null) make();
    return adapter;
}
