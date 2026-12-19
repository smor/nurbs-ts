// The GPU preview in the editor (#497): while a slider is dragged (every gesture: rebuilds wait for its release), the
// 3D view shows the part as the GPU resolves it from its operands, at every frame, dimmed, with the word "Preview" on the
// view. The exact build runs on release, as before, but the preview stays the view: it is drawn again at each later change
// of the document, and comes off only when the editor cancels it (another document, the shelf, a failed build) or when it
// cannot draw the part (docs/scene.md, "The GPU preview"; docs/visual-programming.md, "Dragging: the GPU preview").
//
// How it is drawn: a second canvas (`createPreview` of @nurbs-ts/draw-three, its own WebGL 2 context) laid over the
// drawing's, the same size and pixel ratio, drawn from the drawing's camera as it is at each frame (`currentCamera`), so the
// preview sits where the exact part is drawn. The canvas is opaque: the older solid under it does not show through. It
// takes no pointer events, so the view still turns under it. Each change computes the tree and the plan on this thread
// (`Graph.previewTree`, `PreviewPlans.plan`: no solid is built and no Boolean is run; the worker's model and its cache are
// not touched), and hands the plan to the preview, which sets uniforms alone while the tree keeps its shape.
import { createRayPreview } from "@nurbs-ts/draw-three";
import type { Drawing, Preview } from "@nurbs-ts/draw-three";
import { Graph, PreviewPlans, Shelf } from "../src/index.js";
import type { GraphDocument, PreviewPlan, ModelPreview, CanonicalForm, CanonicalShape } from "../src/index.js";
import type { ShelfSpec, ShelfLayout } from "./shelf.js";
import { FOV, fitCamera } from "./fit.js";

type Box = { min : [number, number, number], max : [number, number, number] } | null;
// a shape's box in its own frame (a cylinder's from its ends and radius, a prism's from its outline's points)
const shapeBox = ( s : CanonicalShape ) : Box => {
    switch (s.kind) {
        case "box": return { min : [...s.min], max : [...s.max] };
        case "cylinder": {
            // a cap's circle reaches r sqrt(1 - a_i^2) along axis i, a the axis's direction (none along the axis itself)
            const d = [0, 1, 2].map( i => s.to[i]! - s.from[i]! ), len = Math.hypot( d[0]!, d[1]!, d[2]! ) || 1;
            const e = d.map( v => s.radius * Math.sqrt( Math.max( 0, 1 - (v / len) * (v / len) ) ) );
            return { min : [0, 1, 2].map( i => Math.min( s.from[i]!, s.to[i]! ) - e[i]! ) as [number, number, number],
                     max : [0, 1, 2].map( i => Math.max( s.from[i]!, s.to[i]! ) + e[i]! ) as [number, number, number] };
        }
        case "cone": { const r = Math.max( s.radius, s.top ); return { min : [-r, -r, 0], max : [r, r, s.height] }; }
        case "prism": return { min : [Math.min( ...s.outline.map( p => p[0] ) ), Math.min( ...s.outline.map( p => p[1] ) ), 0],
                               max : [Math.max( ...s.outline.map( p => p[0] ) ), Math.max( ...s.outline.map( p => p[1] ) ), s.height] };
        case "tube": {
            const pts = s.spine.controlPoints.map( hp => [hp[0]! / hp[3]!, hp[1]! / hp[3]!, hp[2]! / hp[3]!] );
            const k = [0, 1, 2] as const;
            return { min : k.map( i => Math.min( ...pts.map( p => p[i]! ) ) - s.radius ) as [number, number, number],
                     max : k.map( i => Math.max( ...pts.map( p => p[i]! ) ) + s.radius ) as [number, number, number] };
        }
        case "extrusion": {
            // the control points bound the region's curves (positive weights), between the two heights
            const pts = s.pieces.flatMap( p => p.curve.controlPoints.map( hp => [hp[0]! / hp[3]!, hp[1]! / hp[3]!] ) );
            return { min : [Math.min( ...pts.map( p => p[0]! ) ), Math.min( ...pts.map( p => p[1]! ) ), s.z0],
                     max : [Math.max( ...pts.map( p => p[0]! ) ), Math.max( ...pts.map( p => p[1]! ) ), s.z1] };
        }
        case "revolution": {
            // the control points bound a curve with positive weights: the largest radius, the lowest and highest heights
            const pts = s.pieces.flatMap( p => p.curve.controlPoints.map( hp => [hp[0]! / hp[3]!, hp[1]! / hp[3]!] ) );
            const r = Math.max( ...pts.map( p => Math.abs( p[0]! ) ) );
            return { min : [-r, -r, Math.min( ...pts.map( p => p[1]! ) )], max : [r, r, Math.max( ...pts.map( p => p[1]! ) )] };
        }
        case "polyhedron": {
            const pts = s.faces.flatMap( f => f.points );
            return { min : [0, 1, 2].map( k => Math.min( ...pts.map( p => p[k]! ) ) ) as [number, number, number],
                     max : [0, 1, 2].map( k => Math.max( ...pts.map( p => p[k]! ) ) ) as [number, number, number] };
        }
    }
};
/**
 * A box that holds the part, from its preview tree alone (no mesh, no solid): each leaf's box placed by its matrix
 * (its eight corners), then combined as the expression combines the leaves: a union's boxes joined, an intersection's
 * crossed, a difference's first box kept (a cut only removes). It may be larger than the part, never smaller.
 */
const treeBox = ( tree : ModelPreview ) : Box => {
    if (tree.unsupported != null) return null;
    const leafBox = ( j : number ) : Box => {
        const l = tree.leaves[j], b = l == null ? null : shapeBox( l.shape );
        if (l == null || b == null) return null;
        const m = l.matrix, min : [number, number, number] = [Infinity, Infinity, Infinity], max : [number, number, number] = [-Infinity, -Infinity, -Infinity];
        for (let c = 0; c < 8; c++) {
            const p = [c & 1 ? b.max[0] : b.min[0], c & 2 ? b.max[1] : b.min[1], c & 4 ? b.max[2] : b.min[2]];
            for (let i = 0; i < 3; i++) {
                const r = m[i]!, v = r[0] * p[0]! + r[1] * p[1]! + r[2] * p[2]! + r[3];
                min[i] = Math.min( min[i]!, v ); max[i] = Math.max( max[i]!, v );
            }
        }
        return { min, max };
    };
    const of = ( f : CanonicalForm ) : Box => {
        if (typeof f == "number") return leafBox( f );
        const bs = f.op == "difference" ? [of( f.of[0]! )] : f.of.map( of );
        if (bs.some( b => b == null )) return f.op == "union" ? null : bs[0] ?? null;
        const ok = bs as Array<NonNullable<Box>>;
        const pick = f.op == "intersection" ? [Math.max, Math.min] : [Math.min, Math.max];
        const min = [0, 1, 2].map( i => pick[0]!( ...ok.map( b => b.min[i]! ) ) ) as [number, number, number];
        const max = [0, 1, 2].map( i => pick[1]!( ...ok.map( b => b.max[i]! ) ) ) as [number, number, number];
        return min.every( (v, i) => v <= max[i]! ) ? { min, max } : null;
    };
    return of( tree.form );
};

/** How far a prism's display mesh may be from its arcs, in mm: the check page's preview draws at the same tolerance. */
const PREVIEW_TOLERANCE = 0.01;
/** How much of the part's colour the preview keeps (`PreviewOptions.dim`): dimmed, so that it is not taken for the exact part. */
const PREVIEW_DIM = 1;
/**
 * The volume's grid: N x N rays across the part's box, jittered in their cells. While a slider is dragged, 160 (25,600
 * rays: the picture still follows the slider within one frame, about 15 ms on the batten bracket); otherwise 480
 * (230,400 rays, once per change: the bracket's volume within 0.12 % of the exact one, a plate with a bore within 0.01 %).
 */
const VOLUME_GRID_MOVING = 160, VOLUME_GRID = 480;
/** The uniform vectors the preview's own shader takes besides a plan's (`Preview.uniformVectors`). */
const OWN_VECTORS = 24;

/** What the editor asks of a GPU preview. */
export interface GpuPreview {
    /** A gesture begins: the preview is drawn from the next frame on, with the document as it is then. */
    begin() : void;
    /** A value changed during the gesture: the next frame draws the document again. */
    change() : void;
    /** The preview is drawn on the view without a gesture (a document opened, an edit), with the document as it is now. */
    show() : void;
    /** The gesture ended: a preview on the view stays there, and later changes (`change`) draw it again. */
    release() : void;
    /**
     * Whether the exact part of the values drawn is built: the preview is then drawn in the part's whole colour, and
     * dimmed again while a change waits for its build.
     */
    built( yes : boolean ) : void;
    /** The preview is taken off at once, whatever state it is in (another document, the shelf, a failed build). */
    cancel() : void;
    /** Whether a gesture is drawing the preview now (begun and not yet released): its values go to the preview. */
    dragging() : boolean;
    /**
     * The persistent name of the face under the pointer (client coordinates), found by one ray against the part as the
     * preview draws it, with no mesh; the face is lit up on the preview. Null off the part (and nothing is lit).
     */
    pick( clientX : number, clientY : number ) : string | null;
    /** Whether the preview can draw the document as it is now (asked before a build: such a build needs no mesh). */
    drawable() : boolean;
    /** Frames the drawing's camera on the part from its preview tree (no mesh); false when there is none. */
    fit() : boolean;
    /** On the shelf, the output whose piece is under the pointer (client coordinates), found by one ray; null off every piece. */
    piece( clientX : number, clientY : number ) : string | null;
    /** Nothing is lit up on the preview any more. */
    unlight() : void;
    /** Whether the preview is on the view now. */
    shown() : boolean;
    dispose() : void;
}

/** What the editor gives the preview: the drawing, its host, the document and output to draw, the part's colour, and whom to tell. */
export interface GpuPreviewHost {
    draw : Drawing;
    host : HTMLElement;
    doc() : GraphDocument;
    output() : string | undefined;
    color() : string;
    /** The preview went on or off the view. */
    onShown( shown : boolean ) : void;
    /** Why no preview can be drawn now (an unsupported tree, values the exact part would refuse, no WebGL 2). */
    onRefused( reason : string ) : void;
    /** The part's volume in mm³, measured by rays from the plan just drawn (null when it cannot be measured). */
    onMeasure?( volume : number | null ) : void;
    /** On the shelf: where the document puts its outputs (null for a grid); null when one solid is shown. */
    shelf?() : { spec : ShelfSpec | null } | null;
    /** On the shelf, where its pieces and labels are, laid out from the pieces' preview trees (each new plan's). */
    onShelfLayout?( layout : ShelfLayout ) : void;
}

/**
 * The shelf as one preview tree (#194, #497): every output's tree, moved where the shelf puts it (`Shelf.layout`, from
 * each tree's box), its leaves one after the other and their forms under one union; each leaf's paint taken in its own
 * piece's box. With, for each leaf, the output it is a piece of.
 */
function shelfTree( trees : { [output : string] : ModelPreview }, spec : ShelfSpec | null ) : { tree : ModelPreview, outputs : Array<string>, layout? : ShelfLayout } {
    const boxes : { [output : string] : NonNullable<Box> } = {};
    for (const [name, t] of Object.entries( trees )) {
        if (t.unsupported != null) return { tree : { unsupported : `${name}: ${t.unsupported}`, feature : t.feature }, outputs : [] };
        const b = treeBox( t );
        if (b != null) boxes[name] = b;
    }
    const L = Shelf.layout( boxes, spec );
    const leaves : Extract<ModelPreview, { leaves : unknown }>["leaves"] = [], forms : Array<CanonicalForm> = [], outputs : Array<string> = [];
    let parameters : { [name : string] : number } = {};
    const shift = ( f : CanonicalForm, by : number ) : CanonicalForm => typeof f == "number" ? f + by : { op : f.op, of : f.of.map( g => shift( g, by ) ) };
    for (const name of Object.keys( boxes )) {
        const t = trees[name], m = L.move[name], b = boxes[name];
        if (t == null || t.unsupported != null || m == null || b == null) continue;
        const at = leaves.length;
        for (const l of t.leaves) {
            const matrix = l.matrix.map( (r, i) => [r[0], r[1], r[2], r[3] + m[i]!] ) as typeof l.matrix;
            const box = { center : [(b.min[0] + b.max[0]) / 2 + m[0], (b.min[1] + b.max[1]) / 2 + m[1]] as [number, number], from : b.min[2] + m[2], to : b.max[2] + m[2] };
            leaves.push( { ...l, matrix, ...(l.look != null ? { look : { ...l.look, box } } : {}) } );
            outputs.push( name );
        }
        forms.push( shift( t.form, at ) );
        parameters = { ...parameters, ...t.parameters };
    }
    if (forms.length == 0) return { tree : { unsupported : "the shelf has no piece to draw", feature : "" }, outputs };
    return { tree : { leaves, form : forms.length == 1 ? forms[0]! : { op : "union", of : forms }, parameters }, outputs, layout : L };
}

// the colour behind the view: the first ancestor's background that is not transparent (the preview's canvas is opaque)
const backgroundOf = ( el : HTMLElement ) : string => {
    for (let e : HTMLElement | null = el; e != null; e = e.parentElement) {
        const c = getComputedStyle( e ).backgroundColor;
        if (c != "" && c != "transparent" && !/^rgba\(.*,\s*0\)$/.test( c )) return c;
    }
    return "#ffffff";
};

/**
 * Makes the editor's GPU preview over a drawing. The preview's canvas and WebGL context are made on the first gesture,
 * not before.
 */
export function createGpuPreview( h : GpuPreviewHost ) : GpuPreview {
    const graph = new Graph();
    let canvas : HTMLCanvasElement | null = null, view : Preview | null = null, failed = false;
    let dim = PREVIEW_DIM;
    let state : "off" | "drag" | "stay" = "off", on = false, dirty = false, frame = 0, plan : PreviewPlan | null = null, camera = "", lost = false, measures = 0;
    // a new tree's shader compiles in the background: the preview is off the view meanwhile (the exact view shows, and
    // the page never freezes), and it comes back drawn once the shader is ready (compiled: a fresh picture to show)
    let compiled = false, showing = 0;

    const show = ( v : boolean ) => {
        if (v == on) return;
        on = v;
        if (canvas != null) canvas.style.display = v ? "block" : "none";
        h.onShown( v );
    };
    // the canvas and its context, once; null (and said once) when the browser gives no WebGL 2
    const make = () : Preview | null => {
        if (view != null || failed) return view;
        const c = document.createElement( "canvas" );
        c.className = "gpu-preview";
        c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:none;pointer-events:none";
        // just over the drawing's own canvas, under what the drawing lays over it (the shelf's labels) and the view's buttons
        const under = h.host.querySelector( "canvas" );
        if (under != null) under.after( c ); else h.host.appendChild( c );
        // a lost context draws nothing: the overlay comes off at once and the exact view shows; once restored, the
        // current plan is drawn again before the overlay comes back (tick shows it after a fresh draw)
        c.addEventListener( "webglcontextlost", e => { e.preventDefault(); lost = true; camera = ""; show( false ); } );
        c.addEventListener( "webglcontextrestored", () => { lost = false; dirty = true; camera = ""; loop(); } );
        try {
            view = createRayPreview( c, { maxPixelRatio : 2, fov : FOV, color : h.color(), background : backgroundOf( h.host ), dim, grid : true, compileInBackground : true } );
            canvas = c;
        } catch (e) {
            c.remove();
            failed = true;
            h.onRefused( `this browser gave no WebGL 2 context (${e instanceof Error ? e.message : String( e )})` );
        }
        return view;
    };
    // the plan of the document as it is now, or why there is none
    // the tree of the plan drawn: it names the faces a ray finds
    let drawnTree : ReturnType<Graph["previewTree"]> | null = null, planned : ReturnType<Graph["previewTree"]> | null = null, lit = "";
    // on the shelf, the output each leaf of the tree drawn is a piece of
    let drawnOutputs : Array<string> = [], plannedOutputs : Array<string> = [];
    // the tree of the document as it is now: its output's, or on the shelf every output's in its place
    const treeNow = () : { tree : ModelPreview, outputs : Array<string>, layout? : ShelfLayout } => {
        const shelf = h.shelf?.() ?? null;
        if (shelf == null) return { tree : graph.previewTree( h.doc(), { output : h.output() } ), outputs : [] };
        return shelfTree( graph.previewTrees( h.doc() ), shelf.spec );
    };
    const planNow = ( v : Preview ) : PreviewPlan | string => {
        let tree, outputs : Array<string>, layout : ShelfLayout | undefined;
        try { ({ tree, outputs, layout } = treeNow()); }
        catch (e) { return `the exact part would be refused at these values: ${e instanceof Error ? e.message : String( e )}`; }
        const next = PreviewPlans.plan( tree, { tolerance : PREVIEW_TOLERANCE, previous : plan ?? undefined, maxVectors : v.uniformVectors() - OWN_VECTORS, trace : true, dataTexture : true } );
        if (next.unsupported != null) return next.feature != null ? `${next.unsupported} (${next.feature})` : next.unsupported;
        planned = tree; plannedOutputs = outputs;
        if (layout != null) h.onShelfLayout?.( layout );
        return next;
    };
    // one frame: a new plan when a value changed, and the drawing's camera when it moved (the pointer turns the view under the preview)
    const tick = () => {
        frame = 0;
        if (state == "off") return;
        if (lost) { if (state == "drag") frame = requestAnimationFrame( tick ); return; }
        const v = make();
        if (v == null) return;
        let draw = false;
        if (dirty) {
            dirty = false;
            const p = planNow( v );
            if (typeof p == "string") { show( false ); h.onRefused( p ); }
            else {
                // another tree: the volume measured for the tree before is not this one's (said again once measured)
                // each operand in its looks (the material and paint wired to it or downstream of it), placed in the part's
                // box; before the update, which compiles the looks' shading only for a tree that has a look
                if (planned != null && planned.unsupported == null) {
                    const b = treeBox( planned );
                    if (b != null) v.looks?.( planned.leaves.map( l => l.look ?? null ), { center : [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2], from : b.min[2], to : b.max[2] },
                        () => { camera = ""; loop(); } );
                }
                if (v.update( p ) == "program") h.onMeasure?.( null );
                plan = p; drawnTree = planned; drawnOutputs = plannedOutputs; draw = true;
                const wait = v.ready?.() ?? null;
                if (wait != null) {
                    show( false );
                    void wait.then( () => { if (v.ready?.() == null) { compiled = true; camera = ""; loop(); } } );
                }
                const b = drawnTree == null ? null : treeBox( drawnTree );
                const asked = ++measures;
                if (b == null || v.volume == null || drawnOutputs.length > 0) h.onMeasure?.( null );
                else void v.volume( b.min, b.max, state == "drag" ? VOLUME_GRID_MOVING : VOLUME_GRID ).then( x => { if (asked == measures) h.onMeasure?.( x ); }, () => { if (asked == measures) h.onMeasure?.( null ); } );
            }
        }
        const c = h.draw.currentCamera(), key = JSON.stringify( c ), w = h.host.clientWidth, ht = h.host.clientHeight;
        // while a value moves, one pixel per CSS pixel (a quarter of the rays on a 2x screen); at rest, the screen's own
        const ratio = state == "drag" ? Math.min( 1, devicePixelRatio ) : devicePixelRatio;
        const size = `${String( w )}x${String( ht )}@${String( ratio )}`;
        // (nothing drawn while a shader compiles: the picture would be the tree before)
        if (compiled) { draw = true; compiled = false; }
        if (plan != null && (draw || key + size != camera) && v.ready?.() == null) {
            v.size( w, ht, ratio );
            v.camera( c );
            v.render();
            camera = key + size;
            // on the view once the GPU has done the picture (a new shader's first one can take seconds), so that the
            // canvas never shows the picture it held before
            if (!on && draw) {
                const mine = ++showing;
                if (v.finished == null) show( true );
                else void v.finished().then( () => { if (mine == showing && state != "off" && v.ready?.() == null) { show( true ); loop(); } } );
            }
        }
        if (state == "drag" || on) frame = requestAnimationFrame( tick );
    };
    const loop = () => { if (frame == 0) frame = requestAnimationFrame( tick ); };

    return {
        begin() { state = "drag"; dirty = true; loop(); },
        change() { if (state == "off") return; dirty = true; loop(); },
        show() { if (state == "off") state = "stay"; dirty = true; loop(); },
        release() { if (state == "drag") state = on ? "stay" : "off"; },
        built( yes : boolean ) {
            const d = yes ? 1 : PREVIEW_DIM;
            if (d == dim) return;
            dim = d;
            view?.dim( d );
            // (drawn again at the next frame: the camera key is forgotten, and the loop runs while the preview is on)
            camera = "";
            if (on) loop();
        },
        cancel() { state = "off"; dirty = false; showing++; show( false ); this.built( false ); },
        dragging() { return state == "drag"; },
        pick( x : number, y : number ) {
            if (!on || view?.pick == null || drawnTree == null || canvas == null) return null;
            const r = canvas.getBoundingClientRect();
            const hit = view.pick( x - r.left, y - r.top );
            const key = hit == null ? "" : `${String( hit.leaf )}:${String( hit.face )}`;
            if (key != lit) { lit = key; view.highlight?.( hit?.leaf ?? -1, hit?.face ?? -1 ); camera = ""; loop(); }
            return hit == null ? null : PreviewPlans.faceName( drawnTree, hit.leaf, hit.face );
        },
        drawable() {
            if (failed) return false;
            try {
                const { tree } = treeNow();
                if (tree.unsupported != null) return false;
                const p = PreviewPlans.plan( tree, { tolerance : PREVIEW_TOLERANCE, trace : true, dataTexture : true, maxVectors : view != null ? view.uniformVectors() - OWN_VECTORS : undefined } );
                return p.unsupported == null;
            } catch { return false; }
        },
        fit() {
            let b : Box = null;
            const onShelf = h.shelf?.() != null;
            try { b = treeBox( treeNow().tree ); } catch { return false; }
            if (b == null || h.host.clientWidth == 0) return false;
            const c : [number, number, number] = [0, 1, 2].map( i => (b.min[i]! + b.max[i]!) / 2 ) as [number, number, number];
            const radius = Math.hypot( b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2] ) / 2;
            if (!(radius > 0)) return false;
            h.draw.camera( fitCamera( { center : c, radius }, h.draw.aspect(), onShelf ) );
            camera = "";
            if (on) loop();
            return true;
        },
        piece( x : number, y : number ) {
            if (!on || view?.pick == null || canvas == null || drawnOutputs.length == 0) return null;
            const r = canvas.getBoundingClientRect(), hit = view.pick( x - r.left, y - r.top );
            return hit == null ? null : drawnOutputs[hit.leaf] ?? null;
        },
        unlight() { if (lit == "") return; lit = ""; view?.highlight?.( -1, -1 ); camera = ""; if (on) loop(); },
        shown() { return on; },
        dispose() { if (frame != 0) cancelAnimationFrame( frame ); view?.dispose(); canvas?.remove(); },
    };
}
