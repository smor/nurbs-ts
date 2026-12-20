// Main's mesh view as the first view adapter (#650, slice 1): the drawing of `createDrawing`, unchanged, answering the
// overlay layer through `ViewAdapter`. It reads the drawing's interface only (no three.js import here).
import type { ViewAdapter, ViewCapabilities } from "./ViewAdapter.js";
import type { Drawing } from "./View.js";

/**
 * What main's mesh view can draw: the one solid lit, in reflection lines or in mean curvature (#256); a pick that names a
 * face, a previewed value or a piece of the shelf; the shelf; the previews.
 */
export const MESH_CAPABILITIES : ViewCapabilities = Object.freeze( {
    shadings : Object.freeze( ["studio", "zebra", "curvature"] as const ),
    picks : Object.freeze( ["face", "preview", "piece"] as const ),
    shelf : true,
    previews : true,
} );

/**
 * The view adapter of a drawing made by `createDrawing`: every answer is the drawing's own (its camera, its projection,
 * its pick), so what is drawn and picked stays main's.
 *
 * @param draw the drawing, which the caller keeps driving (parts, shelf, previews) and disposes
 */
export function meshAdapter( draw : Drawing ) : ViewAdapter {
    return {
        id : "mesh",
        label : "Mesh",
        capabilities : () => MESH_CAPABILITIES,
        camera : () => draw.currentCamera(),
        project : at => draw.project( at ),
        size : () => draw.size(),
        pick : ( x, y ) => draw.pick( x, y ),
        unlight : () => { draw.unlight(); },
        onFrame : listener => draw.onFrame( listener ),
        // the mesh is always drawn its own way
        fallback : () => null,
    };
}
