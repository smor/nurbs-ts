// The view adapters (#650): the one interface through which an app's 3D view is drawn, picked and laid over. An adapter
// draws the view its own way (main's mesh today, `meshAdapter`; rays from the operands' formulas next), and answers the
// overlay layer (the HTML laid over the view: labels, cards, menus) with plain data only: where the camera is, where a
// model point falls on the screen, what is under a pixel, and what it can draw. Types only, with no three.js import, so
// that the overlay can read them without pulling a renderer in (`npm run layers`, docs/packages.md).
import type { DrawShading } from "./ExactSurface.js";
import type { DrawCamera, DrawPick, DrawVec } from "./Types.js";

/** What an adapter can draw: a menu over the view offers only these. */
export interface ViewCapabilities {
    /** How it can shade the one solid, in the order a menu shows them (`Drawing.shading`'s modes for people). */
    shadings : ReadonlyArray<DrawShading>;
    /** What its pick can name under a pixel: a face of the solid, a previewed value, a piece of the shelf. */
    picks : ReadonlyArray<DrawPick["kind"]>;
    /** Whether it draws the shelf (every output at once). */
    shelf : boolean;
    /** Whether it draws previewed values beside the solid. */
    previews : boolean;
}

/** Where a model point falls on the view. */
export interface ViewPoint {
    /** From the view's left edge, in CSS pixels. */
    x : number;
    /** From the view's top edge, in CSS pixels. */
    y : number;
    /** Its depth in clip space, from -1 (the near plane) to 1 (the far plane). */
    depth : number;
    /** Whether it lies between the near and far planes (a label there is shown; elsewhere hidden). */
    visible : boolean;
}

/**
 * A way of drawing the 3D view. The overlay layer asks it only for its camera, its projection, its pick and its
 * capabilities; it never reaches the renderer behind it.
 */
export interface ViewAdapter {
    /** A short, stable name: "mesh", "rays". */
    readonly id : string;
    /** The name a menu shows: "Mesh". */
    readonly label : string;
    /** What it can draw (the same object each time). */
    capabilities() : ViewCapabilities;
    /** Where the camera is now: the pointer turns it. */
    camera() : DrawCamera;
    /**
     * Where a point of the model falls on the view, by the camera as it is now (moved since the last frame drawn, it
     * answers for the new place), on the view's size of the last resize.
     */
    project( at : DrawVec ) : ViewPoint;
    /** The view's size in CSS pixels, as it was at the last resize. */
    size() : { width : number, height : number };
    /** What is under the pointer at these client coordinates, lit up (a preview, else a face, or a piece); null for nothing. */
    pick( x : number, y : number ) : DrawPick | null;
    /** Lights nothing. */
    unlight() : void;
    /**
     * Calls `listener` after each frame is drawn (the camera may have moved, the view may have been resized); returns the
     * function that stops it.
     */
    onFrame( listener : () => void ) : () => void;
    /**
     * Why the view is not drawn this adapter's way just now, in words for people ("the GPU is emulated in software here
     * (SwiftShader): …, so the mesh is drawn"), or null when it is. An adapter that stands in with another drawing says so
     * here, and the overlay shows it.
     */
    fallback() : string | null;
}
