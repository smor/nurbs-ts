// The overlay layer's hover (#650, slice 1): what is under the pointer over the 3D view, asked of the active view
// adapter's pick (a face of the solid, a previewed value or a piece of the shelf, lit up by the adapter), for the card
// the editor shows beside the pointer. It listens on the view's element, not on a canvas, so that any adapter's
// drawing answers the same way.
import type { DrawPick, ViewAdapter } from "@nurbs-ts/draw-three";

/** What the hover tells: the pick under the pointer (null for nothing, or when the pointer left), at client coordinates. */
export interface HoverHost {
    /** When true, nothing is picked and the hover is cleared (the editor's GPU preview stands over the view, #497). */
    blocked() : boolean;
    /**
     * Called on each pointer move over the view with no button held, and when the pointer leaves it.
     *
     * @param pick what the adapter picks under the pointer (already lit up by it), or null for nothing or when it left
     * @param x the pointer's client x in CSS pixels (0 when it left)
     * @param y the pointer's client y in CSS pixels (0 when it left)
     */
    onHover( pick : DrawPick | null, x : number, y : number ) : void;
}

/**
 * Watches the pointer over `view` while no button is held, and tells `host` what the adapter picks under it; returns the
 * function that stops watching.
 *
 * @param view the 3D view's element
 * @param adapter the active view adapter
 * @param host whom to tell, and when not to pick
 */
export function watchHover( view : HTMLElement, adapter : ViewAdapter, host : HoverHost ) : () => void {
    const leave = () => { adapter.unlight(); host.onHover( null, 0, 0 ); };
    const move = ( e : PointerEvent ) => {
        if (e.buttons != 0) return;
        if (host.blocked()) { leave(); return; }
        host.onHover( adapter.pick( e.clientX, e.clientY ), e.clientX, e.clientY );
    };
    view.addEventListener( "pointermove", move );
    view.addEventListener( "pointerleave", leave );
    return () => { view.removeEventListener( "pointermove", move ); view.removeEventListener( "pointerleave", leave ); };
}
