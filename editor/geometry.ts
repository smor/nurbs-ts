// Which part the editor's one-solid view draws (#194; the drawing itself is packages/draw-three's since #195, which makes the
// geometry of a scene part as this file did).
import type { DrawPart } from "@nurbs-ts/draw-three";
import type { GraphDocument, ScenePart } from "../src/index.js";
import type { Mesh } from "./replies.js";
import { ref } from "./wires.js";

/**
 * The solid node the one-solid view shows: the node asked for with Show (`view.show`), else the node of the document's
 * first output, or "" when there is neither. A sample whose first output is an intermediate step names its finished part
 * in `view.show` (editor/samples.ts), so that it opens on that part.
 *
 * @param doc the graph on the canvas
 */
export function shownNode( doc : GraphDocument ) : string {
    const s = doc.view?.show;
    if (typeof s == "string" && doc.nodes[s] != null) return s;
    return ref( Object.values( doc.outputs ?? {} )[0] )?.[0] ?? "";
}

/**
 * What the one-solid view draws once `result` is on display, or null to leave the view as it is. A result whose scene part
 * was read gives that part. An evaluation that succeeded with no scene part to draw (its scene could not be built or read:
 * `sceneError`) gives `{ part : null }`, an empty solid: the solid of an older edit is taken off, since leaving it drawn
 * beside this result's readout would pass it off as this edit's (the readout says why nothing is drawn), and a view mesh of
 * the same evaluation drawn later draws again (#194, the owner's decision of 2026-12-13, issuecomment-7672570447). Null, the
 * view left as it is: no result yet, the shelf shown, a shelf's summary (it has no solid of its own), or an evaluation that
 * failed (the last solid stays, with the error beside it).
 *
 * @param result the result on display
 * @param shelf whether the shelf is shown instead of one solid
 */
export function solidPart( result : ( Mesh & { ok : boolean, shelf? : boolean } ) | null, shelf : boolean ) : { part : ScenePart | null } | null {
    if (shelf || result == null || !result.ok || result.shelf === true) return null;
    return { part : result.scenePart ?? null };
}

// the drawing data of each scene part, made once: a part drawn again (a held scene, #315) is not converted again
const drawn = new WeakMap<ScenePart, DrawPart>();

/**
 * What the drawing is given for a scene part: the part itself, with its exact data (#254) when its scene carries it (the
 * view mesh's scene, when the engine's quality profile asks for `meshes.brep`), so that the solid is shaded from the exact
 * surfaces (#256). The analysis mesh's scene has none: it is shaded by its mesh normals until the view mesh arrives.
 *
 * @param part a part read by `Scenes.parts`
 */
export function drawPartOf( part : ScenePart ) : DrawPart {
    let d = drawn.get( part );
    if (d != null) return d;
    const { cornerUV, brepFace, brep } = part;
    d = cornerUV != null && brepFace != null && brep != null
        ? { names : part.names, vertices : part.vertices, index : part.index, exact : { cornerUV, brepFace, faces : brep.faces.map( f => ({ surface : f.surface }) ) } }
        : part;
    drawn.set( part, d );
    return d;
}
