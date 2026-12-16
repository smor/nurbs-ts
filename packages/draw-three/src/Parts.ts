// What the drawing makes of one part of a glTF scene (#194, D-17, D-20; moved from editor/geometry.ts by #195, as it was):
// a three.js geometry made straight from the scene's typed views. The engine's worker splits the vertices per face when it
// writes the scene, so the drawing does no split and computes no normal.
import * as THREE from "three";
import type { DrawPart } from "./Types.js";
import { exactAttributes } from "./ExactSurface.js";

// the colour of a vertex at rest, and of a vertex of the face under the pointer
const BASE = new THREE.Color( 1, 1, 1 ), LIT = new THREE.Color( 1.25, 0.78, 0.45 );

/** What a part's geometry keeps beside its attributes: per triangle its face index (`face`), per vertex its face, the names, the face lit. */
export interface PartData { face : Uint32Array, names : Array<string>, vface : Uint32Array, lit : number, looks? : Array<THREE.Material> }

/** The data `geometryOf` keeps on a geometry, or null for a geometry it did not make. */
export const partData = ( g : THREE.BufferGeometry ) : PartData | null => {
    const u = g.userData as Partial<PartData>;
    return u.face instanceof Uint32Array && Array.isArray( u.names ) && u.vface instanceof Uint32Array ? u as PartData : null;
};

/**
 * The geometry drawn for a scene part, shaded face by face: the part's vertices are already split per face (a vertex
 * shared by two faces is two vertices), so normals are smooth within each face (one exact surface) and sharp where faces
 * meet. `position`, `normal` and the index are the part's own views of the scene's buffer (no copy); a `color` attribute
 * of ones lets a face be lit up (`light`). `userData` holds a `PartData`. A part with no triangles gives an empty geometry.
 *
 * The scene lists a part's triangles grouped by material; `dress` (Looks.ts) regroups them by style, and a style lies
 * within one material.
 *
 * @param part a part of a scene, as `Scenes.parts` gives it; null for an empty geometry
 */
export function geometryOf( part : DrawPart | null ) : THREE.BufferGeometry {
    if (part == null) return fromViews( new Float32Array( 0 ), new Float32Array( 0 ), new Float32Array( 0 ), new Uint32Array( 0 ), [] );
    return fromViews( part.vertices.position, part.vertices.normal, part.vertices.face, part.index, part.names );
}

// the geometry of a part's views (geometryOf), or of none: what an empty part gives
function fromViews( position : Float32Array, normal : Float32Array, vf : Float32Array, index : Uint32Array, names : Array<string> ) : THREE.BufferGeometry {
    const nTri = index.length / 3, nVert = position.length / 3;
    const face = new Uint32Array( nTri );
    for (let t = 0; t < nTri; t++) face[t] = vf[index[3 * t] ?? 0] ?? 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute( "position", new THREE.BufferAttribute( position, 3 ) );
    g.setAttribute( "normal", new THREE.BufferAttribute( normal, 3 ) );
    g.setAttribute( "color", new THREE.BufferAttribute( new Float32Array( 3 * nVert ).fill( 1 ), 3 ) );
    g.setIndex( new THREE.BufferAttribute( index, 1 ) );
    g.computeBoundingBox();
    const data : PartData = { face, names, vface : Uint32Array.from( vf ), lit : -1 };
    g.userData = data;
    return g;
}

/**
 * Lights up one face of a geometry from `geometryOf` (or none: -1), through its colour attribute.
 *
 * @param g the geometry
 * @param f the face's index into the part's names, or -1
 */
export function light( g : THREE.BufferGeometry, f : number ) : void {
    const u = partData( g );
    const col = g.getAttribute( "color" ) as THREE.BufferAttribute | undefined;
    if (u == null || col == null || u.lit == f) return;
    for (let i = 0; i < u.vface.length; i++) {
        const c = u.vface[i] == f ? LIT : BASE;
        col.setXYZ( i, c.r, c.g, c.b );
    }
    col.needsUpdate = true;
    u.lit = f;
}

/**
 * The geometry of a part with exact data (#256): as `geometryOf`, but with one vertex per triangle corner (the index runs
 * 0, 1, 2, …), so that each corner carries its own (u, v) and its triangle's B-rep face (`exactAttributes`): a vertex on a
 * closed surface's seam has two (u, v), and a vertex shared by two B-rep faces has one per face. Positions and normals
 * are copied from the part's vertices; the face data, the colours and the lighting work as in `geometryOf`.
 *
 * @param part a part whose `exact` is set, its `cornerUV` 2 per corner and its `brepFace` one per triangle
 */
export function exactGeometryOf( part : DrawPart & { exact : NonNullable<DrawPart["exact"]> } ) : THREE.BufferGeometry {
    const idx = part.index, n = idx.length, src = part.vertices;
    if (part.exact.cornerUV.length != 2 * n || part.exact.brepFace.length * 3 != n) throw new Error( "draw-three: the part's exact data does not have one (u, v) per corner and one face per triangle" );
    const position = new Float32Array( 3 * n ), normal = new Float32Array( 3 * n ), face = new Float32Array( n ), index = new Uint32Array( n );
    for (let c = 0; c < n; c++) {
        const v = idx[c] ?? 0;
        for (let k = 0; k < 3; k++) { position[3 * c + k] = src.position[3 * v + k] ?? 0; normal[3 * c + k] = src.normal[3 * v + k] ?? 0; }
        face[c] = src.face[v] ?? 0; index[c] = c;
    }
    const g = fromViews( position, normal, face, index, part.names );
    exactAttributes( g, part.exact );
    return g;
}
