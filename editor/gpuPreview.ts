// The GPU preview in the editor (#497): while a slider is dragged and rebuilds wait for its release (they are slow), the
// 3D view shows the part as the GPU resolves it from its operands, at every frame, dimmed, with the word "Preview" on the
// view; the exact build runs on release, as before, and replaces the preview when it arrives (docs/scene.md, "The GPU
// preview"; docs/visual-programming.md, "Slow rebuilds: the GPU preview").
//
// How it is drawn: a second canvas (`createPreview` of @nurbs-ts/draw-three, its own WebGL 2 context) laid over the
// drawing's, the same size and pixel ratio, drawn from the drawing's camera as it is at each frame (`currentCamera`), so the
// preview sits where the exact part is drawn. The canvas is opaque: the older solid under it does not show through. It
// takes no pointer events, so the view still turns under it. Each change asks the preview engine for the tree
// (editor/previewTrees.ts, #650: its sketches are solved there, not on this thread; no solid is built and no Boolean is run,
// and the build engine's model and cache are not touched), plans it here (`PreviewPlans.plan`) and hands the plan to the
// preview, which sets uniforms alone while the tree keeps its shape. Only the newest change's tree is drawn.
import { createPreview } from "@nurbs-ts/draw-three";
import type { Drawing, Preview } from "@nurbs-ts/draw-three";
import { PreviewPlans } from "../src/index.js";
import type { GraphDocument, PreviewPlan } from "../src/index.js";
import { FOV } from "./fit.js";
import type { TreeAnswer, TreeSource } from "./previewTrees.js";

/** How far a prism's display mesh may be from its arcs, in mm: the check page's preview draws at the same tolerance. */
const PREVIEW_TOLERANCE = 0.01;
/** How much of the part's colour the preview keeps (`PreviewOptions.dim`): dimmed, so that it is not taken for the exact part. */
const PREVIEW_DIM = 0.6;
/** The uniform vectors the preview's own shader takes besides a plan's (`Preview.uniformVectors`). */
const OWN_VECTORS = 24;

/** What the editor asks of a GPU preview. */
export interface GpuPreview {
    /** A gesture begins: the preview is drawn from the next frame on, with the document as it is then. */
    begin() : void;
    /** A value changed during the gesture: the next frame draws the document again. */
    change() : void;
    /** The gesture ended: the preview stays until `exact`. */
    release() : void;
    /** The exact result arrived: the preview is taken off. */
    exact() : void;
    /**
     * The document changed outside the gesture (an undo, a redo, another document): the preview is taken off at once,
     * whatever state it is in, so that it never covers a part that is no longer the one being dragged.
     */
    cancel() : void;
    /** Whether a gesture is drawing the preview now (begun and not yet released): its values go to the preview. */
    dragging() : boolean;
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
    /** Where the trees come from (the preview engine). */
    trees : TreeSource;
    color() : string;
    /** The preview went on or off the view. */
    onShown( shown : boolean ) : void;
    /** Why no preview can be drawn now (an unsupported tree, values the exact part would refuse, no WebGL 2). */
    onRefused( reason : string ) : void;
}

// the colour behind the view: the first ancestor's background that is not transparent (the preview's and the rays' canvases are opaque)
export const backgroundOf = ( el : HTMLElement ) : string => {
    for (let e : HTMLElement | null = el; e != null; e = e.parentElement) {
        const c = getComputedStyle( e ).backgroundColor;
        if (c != "" && c != "transparent" && !/^rgba\(.*,\s*0\)$/.test( c )) return c;
    }
    return "#ffffff";
};

/**
 * Makes the editor's GPU preview over a drawing. The preview's canvas and WebGL context are made on the first gesture,
 * not before, so an editor whose rebuilds stay quick never makes them.
 */
export function createGpuPreview( h : GpuPreviewHost ) : GpuPreview {
    let canvas : HTMLCanvasElement | null = null, view : Preview | null = null, failed = false;
    let state : "off" | "drag" | "wait" = "off", on = false, dirty = false, frame = 0, plan : PreviewPlan | null = null, camera = "", lost = false;
    // the changes asked of the preview engine (each a number), and the newest tree arrived and not yet planned
    let asked = 0, arrived : TreeAnswer | null = null;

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
        h.host.appendChild( c );
        // a lost context draws nothing: the overlay comes off at once and the exact view shows; once restored, the
        // current plan is drawn again before the overlay comes back (tick shows it after a fresh draw)
        c.addEventListener( "webglcontextlost", e => { e.preventDefault(); lost = true; camera = ""; show( false ); } );
        c.addEventListener( "webglcontextrestored", () => { lost = false; dirty = true; camera = ""; loop(); } );
        try {
            view = createPreview( c, { maxPixelRatio : 2, fov : FOV, color : h.color(), background : backgroundOf( h.host ), dim : PREVIEW_DIM } );
            canvas = c;
        } catch (e) {
            c.remove();
            failed = true;
            h.onRefused( `this browser gave no WebGL 2 context (${e instanceof Error ? e.message : String( e )})` );
        }
        return view;
    };
    // the tree of the document as it is now is asked; the newest that arrives is planned at the next frame
    const ask = () => {
        const n = ++asked;
        void h.trees( h.doc(), h.output() ).then( a => {
            if (a == null || n != asked || state == "off") return;
            arrived = a;
            loop();
        } );
    };
    // the plan of a tree, or why there is none
    const planOf = ( v : Preview, a : TreeAnswer ) : PreviewPlan | string => {
        if ("error" in a) return `the exact part would be refused at these values: ${a.error}`;
        const next = PreviewPlans.plan( a.tree, { tolerance : PREVIEW_TOLERANCE, previous : plan ?? undefined, maxVectors : v.uniformVectors() - OWN_VECTORS } );
        if (next.unsupported != null) return next.feature != null ? `${next.unsupported} (${next.feature})` : next.unsupported;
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
        if (dirty) { dirty = false; ask(); }
        if (arrived != null) {
            const p = planOf( v, arrived );
            arrived = null;
            if (typeof p == "string") { show( false ); h.onRefused( p ); }
            else { v.update( p ); plan = p; draw = true; }
        }
        const c = h.draw.currentCamera(), key = JSON.stringify( c ), w = h.host.clientWidth, ht = h.host.clientHeight;
        const size = `${String( w )}x${String( ht )}`;
        if (plan != null && (draw || key + size != camera)) {
            v.size( w, ht );
            v.camera( c );
            v.render();
            camera = key + size;
            if (!on && draw) show( true );
        }
        if (state == "drag" || on) frame = requestAnimationFrame( tick );
    };
    const loop = () => { if (frame == 0) frame = requestAnimationFrame( tick ); };

    return {
        begin() { state = "drag"; dirty = true; loop(); },
        change() { if (state == "off") return; dirty = true; loop(); },
        release() { if (state == "drag") state = on ? "wait" : "off"; },
        exact() {
            if (state == "drag") return;
            state = "off";
            show( false );
        },
        cancel() { state = "off"; dirty = false; arrived = null; asked++; show( false ); },
        dragging() { return state == "drag"; },
        shown() { return on; },
        dispose() { if (frame != 0) cancelAnimationFrame( frame ); view?.dispose(); canvas?.remove(); },
    };
}
