// The overlay layer's labels (#650, slice 1): HTML laid over the 3D view at model points, the shelf's row and column
// labels today. They are placed from the active view adapter's projection after each frame it draws, as three's
// CSS2DRenderer placed them inside the drawing before (r187, examples/jsm/renderers/CSS2DRenderer.js): the same element
// styles, the same transform string, hidden outside the depth range, stacked by distance to the camera. So the labels
// keep their pixels while no longer belonging to any renderer. This file reads only the adapter's interface.
import type { DrawLabel, DrawVec, ViewAdapter } from "@nurbs-ts/draw-three";

/** The labels laid over a view: what `createLabels` returns. */
export interface Labels {
    /** Replaces the labels; they are placed at the adapter's next frame. */
    set( list : ReadonlyArray<DrawLabel> ) : void;
    /** Shows the labels, or hides them all (the shelf's labels show only with the shelf). */
    show( on : boolean ) : void;
    /** The layer's element (its class is the one given). */
    readonly element : HTMLElement;
    /** Stops following the adapter and takes the layer off the page. */
    dispose() : void;
}

interface Placed { element : HTMLElement; at : DrawVec; cx : number; cy : number }

/**
 * Lays a labels layer over a view: a `div` appended to `host` (over what is already there, the adapter's canvases), the
 * view's size, that places each label at the point the adapter projects it to, after each of its frames.
 *
 * @param host the view's element, which the layer covers
 * @param adapter the active view adapter: its projection, size, camera and frames
 * @param className the layer's CSS class
 */
export function createLabels( host : HTMLElement, adapter : ViewAdapter, className : string ) : Labels {
    const layer = document.createElement( "div" );
    layer.className = className;
    layer.style.overflow = "hidden";
    host.appendChild( layer );
    let placed : Array<Placed> = [], shown = false, size = "";

    const frame = () => {
        const { width, height } = adapter.size(), s = `${String( width )}x${String( height )}`;
        if (s != size) { size = s; layer.style.width = `${String( width )}px`; layer.style.height = `${String( height )}px`; }
        if (!shown) { for (const p of placed) p.element.style.display = "none"; return; }
        const eye = adapter.camera().position;
        const distance = new Map<Placed, number>();
        for (const p of placed) {
            const v = adapter.project( p.at ), e = p.element;
            e.style.display = v.visible ? "" : "none";
            if (v.visible) {
                e.style.transformOrigin = `${String( p.cx )}% ${String( p.cy )}%`;
                e.style.transform = `translate(${String( -p.cx )}%, ${String( -p.cy )}%) translate(${String( v.x )}px, ${String( v.y )}px) rotate(0rad)`;
                if (e.parentNode !== layer) layer.appendChild( e );
            }
            const dx = eye[0] - p.at[0], dy = eye[1] - p.at[1], dz = eye[2] - p.at[2];
            distance.set( p, dx * dx + dy * dy + dz * dz );
        }
        // the nearest on top (CSS2DRenderer's zOrder: sorted by squared distance, z-index from the count down)
        const sorted = [...placed].sort( ( a, b ) => (distance.get( a ) ?? 0) - (distance.get( b ) ?? 0) );
        sorted.forEach( ( p, i ) => { p.element.style.zIndex = String( sorted.length - i ); } );
    };
    const stop = adapter.onFrame( frame );

    return {
        set( list ) {
            for (const p of placed) p.element.remove();
            placed = list.map( l => {
                const div = document.createElement( "div" );
                div.className = l.className;
                div.textContent = l.text;
                if (l.note != null && l.note != "") { const s = document.createElement( "small" ); s.textContent = l.note; div.appendChild( s ); }
                div.style.position = "absolute";
                div.style.userSelect = "none";
                div.setAttribute( "draggable", "false" );
                // the point of the box put on the label's point, in per cent of the box: its centre, or its right end
                return { element : div, at : [l.at[0], l.at[1], l.at[2]], cx : l.anchor == "end" ? 100 : 50, cy : 50 };
            } );
        },
        show( on ) { shown = on; },
        element : layer,
        dispose() { stop(); layer.remove(); },
    };
}
