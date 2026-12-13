// What the editor's 3D view draws for one part of a glTF scene (#194, D-17, D-20): a three.js geometry made straight from
// the scene's typed views. The engine's worker splits the vertices per face when it writes the scene (Scenes.part, PD-16),
// so the page does no split and computes no normal: the split the editor used to make here is made once, in the worker.
import * as THREE from "three";
import type { ScenePart } from "../src/index.js";
import type { Mesh } from "./replies.js";

// the colour of a vertex at rest, and of a vertex of the face under the pointer
const BASE = new THREE.Color( 1, 1, 1 ), LIT = new THREE.Color( 1.25, 0.78, 0.45 );

/**
 * The geometry the editor draws for a scene part, shaded face by face: the part's vertices are already split per face
 * (a vertex shared by two faces is two vertices), so normals are smooth within each face (one exact surface) and sharp
 * where faces meet. `position`, `normal` and the index are the part's own views of the scene's buffer (no copy); a
 * `color` attribute of ones lets a face be lit up (`light`). `userData` holds, per triangle, its face index into
 * `names` (`face`, from its first vertex: a triangle lies on one face), the per-vertex face (`vface`), the names, and
 * the face lit up (`lit`, -1: none). A part with no triangles gives an empty geometry.
 *
 * The scene lists a part's triangles grouped by material (PD-3); editor/looks.ts `dress` regroups them by style, and a
 * style lies within one material, so it makes the index and groups it made from the page's own split.
 *
 * @param part a part of a scene (`Scenes.parts`)
 */
export function geometryOf( part : ScenePart ) : THREE.BufferGeometry {
    return fromViews( part.vertices.position, part.vertices.normal, part.vertices.face, part.index, part.names );
}

// the geometry of a part's views (geometryOf), or of none: what an empty part gives
function fromViews( position : Float32Array, normal : Float32Array, vf : Float32Array, index : Uint32Array, names : Array<string> ) : THREE.BufferGeometry {
    const nTri = index.length / 3, nVert = position.length / 3;
    const face = new Uint32Array( nTri );
    for (let t = 0; t < nTri; t++) face[t] = vf[index[3 * t]];
    const g = new THREE.BufferGeometry();
    g.setAttribute( "position", new THREE.BufferAttribute( position, 3 ) );
    g.setAttribute( "normal", new THREE.BufferAttribute( normal, 3 ) );
    g.setAttribute( "color", new THREE.BufferAttribute( new Float32Array( 3 * nVert ).fill( 1 ), 3 ) );
    g.setIndex( new THREE.BufferAttribute( index, 1 ) );
    g.computeBoundingBox();
    g.userData = { face, names, vface : Uint32Array.from( vf ), lit : -1 };
    return g;
}

/**
 * Lights up one face of a geometry from `geometryOf` (or none: -1), through its colour attribute.
 *
 * @param g the geometry
 * @param f the face's index into the part's names, or -1
 */
export function light( g : THREE.BufferGeometry, f : number ) : void {
    const u = g.userData as { vface? : Uint32Array, lit? : number };
    const col = g.getAttribute( "color" ) as THREE.BufferAttribute | undefined;
    if (u.vface == null || col == null || u.lit == f) return;
    for (let i = 0; i < u.vface.length; i++) {
        const c = u.vface[i] == f ? LIT : BASE;
        col.setXYZ( i, c.r, c.g, c.b );
    }
    col.needsUpdate = true;
    u.lit = f;
}

/**
 * The geometry the one-solid view draws once `result` is on display, or null to leave the view as it is. A result whose
 * scene part was read gives that part's geometry. An evaluation that succeeded with no scene part to draw (its scene
 * could not be built or read: `sceneError`) gives an empty geometry: the solid of an older edit is taken off, since
 * leaving it drawn beside this result's readout would pass it off as this edit's (the readout says why nothing is
 * drawn), and a view mesh of the same evaluation drawn later draws again (#194, the owner's decision of 2026-12-13,
 * issuecomment-7672570447). Null, the view left as it is: no result yet, the shelf shown, a shelf's summary (it has no
 * solid of its own), or an evaluation that failed (the last solid stays, with the error beside it).
 *
 * @param result the result on display
 * @param shelf whether the shelf is shown instead of one solid
 */
export function solidGeometry( result : ( Mesh & { ok : boolean, shelf? : boolean } ) | null, shelf : boolean ) : THREE.BufferGeometry | null {
    if (shelf || result == null || !result.ok || result.shelf === true) return null;
    if (result.scenePart == null) return fromViews( new Float32Array( 0 ), new Float32Array( 0 ), new Float32Array( 0 ), new Uint32Array( 0 ), [] );
    return geometryOf( result.scenePart );
}
