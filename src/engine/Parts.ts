import type { GraphResult } from "../model/Graph.js";
import { Scenes } from "../scene/Scene.js";
import type { Scene, SceneLines } from "../scene/Scene.js";
import { FaceEdges } from "../solid/FaceEdges.js";
import type { EdgeLines } from "../solid/FaceEdges.js";
import { ShellMesher } from "../solid/ShellMesher.js";
import { Meshes } from "./Meshes.js";
import type { PackedMesh } from "./Meshes.js";
import type { EngineLook } from "./Protocol.js";

/** The edges and seams of a result, as `Parts.lines` computes them. */
export interface PartLines {
    edges : SceneLines;
    seams : SceneLines;
}

/**
 * Parts of a scene from the engine's results (#194): what the engine shows for one output, as glTF. Pure (no DOM, no
 * worker globals); every member is static and names the class, never `this`.
 */
export class Parts {

    /**
     * The looks of a result, each with the names of the faces it covers (a mesh's faces are named, in any order), or
     * undefined when the result has none. The recipe of the engine's replies.
     *
     * @param r the result
     */
    public static looks( r : GraphResult ) : Array<EngineLook> | undefined {
        return r.looks?.map( l => ({ ...l, faces : l.faces.map( i => r.faceNames[i] ) }) );
    }

    /**
     * The edges and seams of a result's exact faces, computed once (#194): `FaceEdges.lines` (trims, then natural edges,
     * and the seams) thinned to the view mesh's chordal tolerance, the same for the analysis part and the view part. A
     * lattice has no exact faces and so no lines. The arrays are the caller's own, never part of a scene's buffer:
     * `Parts.of` writes them into the buffer of each scene, so one reply's transfer never detaches another reply's
     * lines.
     *
     * @param r the result
     */
    public static lines( r : GraphResult ) : PartLines {
        const none : SceneLines = { pos : new Float32Array( 0 ), idx : new Uint32Array( 0 ) };
        if (r.lattice != null) return { edges : none, seams : none };
        const l = FaceEdges.lines( r.result, ShellMesher.tolerance( Meshes.DISPLAY ).chordal );
        return { edges : Parts.join( l.trim, l.natural ), seams : Parts.join( l.seam ) };
    }

    /**
     * The one-part scene of a result and its packed mesh: `Scenes.part` on the mesh (its `normal` becomes the part's
     * corner normals, bit for bit) with the result's looks and the result's edges and seams (`Parts.lines`, computed
     * here unless the caller gives them). The scene has a buffer of its own: it shares no array with the mesh or with
     * `lines`, which are read, never changed.
     *
     * @param id the output's name, the part's name
     * @param r the result
     * @param mesh the result's packed mesh (`Meshes.analysis` or `Meshes.view`)
     * @param lines the result's edges and seams, when `Parts.lines( r )` has been called already
     */
    public static of( id : string, r : GraphResult, mesh : PackedMesh, lines : PartLines = Parts.lines( r ) ) : { scene : Scene } {
        return { scene : Scenes.part( { id, mesh, edges : lines.edges, seams : lines.seams, looks : Parts.looks( r ) ?? [] } ) };
    }

    // line sets as one, each later set's indices offset past the earlier ones' vertices
    private static join( ...sets : Array<EdgeLines> ) : SceneLines {
        const pos : Array<number> = [], idx : Array<number> = [];
        for (const s of sets) {
            const base = pos.length / 3;
            for (const x of s.positions) pos.push( x );
            for (const i of s.indices) idx.push( base + i );
        }
        return { pos : Float32Array.from( pos ), idx : Uint32Array.from( idx ) };
    }
}
