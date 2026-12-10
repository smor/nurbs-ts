import type { GraphResult } from "../model/Graph.js";
import { Scenes } from "../scene/Scene.js";
import type { Scene } from "../scene/Scene.js";
import type { PackedMesh } from "./Meshes.js";
import type { EngineLook } from "./Protocol.js";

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
     * The one-part scene of a result and its packed mesh: `Scenes.part` on the mesh (its `normal` becomes the part's
     * corner normals, bit for bit) with the result's looks. The mesh's arrays are read, never changed.
     *
     * @param id the output's name, the part's name
     * @param r the result
     * @param mesh the result's packed mesh (`Meshes.analysis` or `Meshes.view`)
     */
    public static of( id : string, r : GraphResult, mesh : PackedMesh ) : { scene : Scene } {
        return { scene : Scenes.part( { id, mesh, edges : { pos : new Float32Array( 0 ), idx : new Uint32Array( 0 ) }, seams : { pos : new Float32Array( 0 ), idx : new Uint32Array( 0 ) }, looks : Parts.looks( r ) ?? [] } ) };
    }
}
