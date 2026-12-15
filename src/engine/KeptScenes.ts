import type { GraphResult } from "../model/Graph.js";
import { Scenes } from "../scene/Scene.js";
import type { Scene } from "../scene/Scene.js";
import { Meshes } from "./Meshes.js";
import { Parts } from "./Parts.js";
import type { MeshTolerance } from "../solid/ShellMesher.js";

/** Which of an output's two scenes: the analysis mesh's or the view mesh's. */
export type KeptKind = "analysis" | "view";

/** A scene to send, with the buffers to hand over (`Scenes.transfer`), and the view mesh's deviation when it has one. */
export interface SentScene {
    scene : Scene;
    transfer : Array<ArrayBuffer>;
    deviation? : number | null;
}

/** Why a scene could not be built (not kept), with the view mesh's deviation when it has one. */
export interface NoScene {
    sceneError : string;
    deviation? : number | null;
}

// One kept scene: its own copy, never transferred; the trace it was built under (what it depends on, recorded when it
// was built and verified before it is taken again); and room for its fingerprint, a hash of its bytes that #315 fills
// once, when the scene is built, so that a kept scene never needs hashing again.
interface Kept {
    trace : string;
    surfaces : Float64Array;
    scene : Scene;
    deviation? : number | null;
    fingerprint : string | null;
}

// The one entry of an output: the result its scenes were built from (the solid, and the lattice that fills it when the
// output is one), and its two scenes (the analysis mesh's, the view mesh's), each with its own trace.
interface KeptOutput {
    result : object;
    lattice : object | null;
    analysis? : Kept;
    view? : Kept;
}

type Faces = GraphResult["result"]["faces"];

// the same numbers, bit for bit (Object.is: -0 is not 0)
const sameNumbers = ( a : Float64Array, b : Float64Array ) : boolean => a.length == b.length && a.every( ( x, i ) => Object.is( x, b[i] ) );

// The trace of a scene, apart from the result object and its surfaces, which are compared as they are. A scene is a pure
// function of what is listed here, so a scene whose trace verifies is the bytes a fresh build would give:
//  - the result object: the graph's content-hash cache gives the same object only when the output's node, its inputs
//    and every upstream result (components' contents included, read through the engine's `resolve`) are unchanged; any
//    change gives a new object, and the entry starts afresh;
//  - the lattice object, when the output is a lattice: its scene is the lattice's own mesh (`Graph.exportMesh`), and the
//    model keeps the solid it fills (the result object) across an edit of the lattice's values alone, so the result
//    object alone does not show that edit. The lattice is cached by its own hash the same way, so its object is the same
//    exactly when its values and the solid are (#194, the owner's decision of 2026-12-13, issuecomment-7672570447);
//  - the result's surfaces, bit for bit, which the result object would not show if anything moved them in place.
//    Building the exact shell did, until #220 (it wrote its edges' ends into some of them); it now works on copies, and
//    the view mesh leaves the result as it was. The faces' trim loops (f.loops), the result's mesh (R.mesh) and its
//    corner parameters (R.cornerUV) are not compared: nothing changes them once the result is made;
//  - the output's name (the part's id), its face names and its looks (a look changes no result, only the scene);
//  - which mesh, with the settings it is made with: the analysis mesh (the Booleans' own, no setting) or the view mesh
//    (`Meshes.DISPLAY`, `Meshes.ON_FACE`). They are constants today; listed so that a request option that sets them one
//    day is part of the trace. The document's view settings (a shelf's rows and columns, a camera) are not in it: the
//    scene does not depend on them, the page lays the shelf out.
// The reuse is decided by verifying this trace each time, not by a flag set elsewhere when something changes: the
// verifying traces of Mokhov, Mitchell and Peyton Jones, "Build Systems a la Carte", ICFP 2018. An output is kept under
// its name, and a name now given to another node finds another result object, so a renamed or swapped output never takes
// the old entry's scenes.
const traceOf = ( kind : KeptKind, name : string, r : GraphResult, tolerance : MeshTolerance | null ) : string =>
    JSON.stringify( [kind, kind == "view" ? [tolerance ?? Meshes.DISPLAY, Meshes.ON_FACE] : null, name, r.faceNames, Parts.looks( r ) ?? null] );

/**
 * The scenes of the outputs an engine has sent, per view, so that an edit does not build again the scene of an output it
 * left unchanged (#194, the owner's decision of 2026-12-12). One entry per output name, with the result its scenes were
 * built from; a scene is taken again only when its trace verifies (`traceOf` above says what it covers and why): then it
 * is the bytes a fresh build would give. Anything else builds the scene again and keeps the new one.
 *
 * What is sent is a copy (its buffers `slice`d), so the transfer to a page never detaches what is kept. The memory is
 * the bytes of the scenes of the outputs of each view's latest document: an output that leaves the document is let go
 * at the view's next request (`prune`), and everything when the connection goes. Pure: no DOM, no worker global.
 */
export class KeptScenes {

    private readonly outputs = new Map<string, KeptOutput>();

    /**
     * A scene with buffers of its own (each `slice`d) and its own glTF JSON: what is handed over is never the kept copy,
     * so a transfer cannot detach it. Static, and called through the class, so that a measurement can time it
     * (scripts/check-page/speed.mjs counts it in the scene's time).
     *
     * @param s the scene
     */
    public static copy( s : Scene ) : Scene {
        return { gltf : structuredClone( s.gltf ), buffers : s.buffers.map( b => b.slice( 0 ) ) };
    }

    /**
     * Every number a result's surfaces are evaluated from (degrees, knots, homogeneous control points), with their counts,
     * in order: what a kept scene is checked against. Static and called through the class, as `copy`.
     *
     * @param faces the result's faces
     */
    public static surfaces( faces : Faces ) : Float64Array {
        const out : Array<number> = [faces.length];
        for (const f of faces) {
            const s = f.surface;
            out.push( s.degreeU, s.degreeV, s.knotsU.length, ...s.knotsU, s.knotsV.length, ...s.knotsV, s.controlPoints.length );
            for (const row of s.controlPoints) {
                out.push( row.length );
                for (const q of row) { out.push( q.length ); for (const x of q) out.push( x ); }
            }
        }
        return Float64Array.from( out );
    }

    /** The number of outputs that have a kept scene, and the bytes of their buffers. */
    public size() : { outputs : number, bytes : number } {
        let bytes = 0;
        for (const o of this.outputs.values()) for (const k of [o.analysis, o.view]) if (k != null) for (const b of k.scene.buffers) bytes += b.byteLength;
        return { outputs : this.outputs.size, bytes };
    }

    /**
     * Lets go of every output that is not among `names` (the outputs of the document a view asks for now).
     *
     * @param names the output names to keep
     */
    public prune( names : ReadonlyArray<string> ) : void {
        const keep = new Set( names );
        for (const n of [...this.outputs.keys()]) if (!keep.has( n )) this.outputs.delete( n );
    }

    /**
     * The scene of an output's result: a copy of the kept one when it would be built the same, otherwise `build`'s, kept
     * (a copy of it) for the next time. `build` gives the scene to send (which is handed over as it is) or, when there is
     * none, why (`sceneError`, not kept, and the kept scene of that kind let go) or null (no view mesh, the same).
     *
     * @param kind the analysis mesh's scene or the view mesh's
     * @param name the output's name
     * @param r the output's result
     * @param build builds the scene when the kept one cannot be taken
     * @param tolerance the view mesh's tolerance, when not the display preset (a quality profile's, #476): a scene kept at
     * another tolerance is not taken
     */
    public sceneOf( kind : KeptKind, name : string, r : GraphResult, build : () => SentScene | NoScene, tolerance? : MeshTolerance | null ) : SentScene | NoScene;
    public sceneOf( kind : KeptKind, name : string, r : GraphResult, build : () => SentScene | NoScene | null, tolerance? : MeshTolerance | null ) : SentScene | NoScene | null;
    public sceneOf( kind : KeptKind, name : string, r : GraphResult, build : () => SentScene | NoScene | null, tolerance : MeshTolerance | null = null ) : SentScene | NoScene | null {
        const trace = traceOf( kind, name, r, tolerance );
        let o = this.outputs.get( name );
        const lattice = r.lattice ?? null;
        if (o == null || o.result !== r.result || o.lattice !== lattice) { o = { result : r.result, lattice }; this.outputs.set( name, o ); }
        const k = o[kind], surfaces = KeptScenes.surfaces( r.result.faces );
        if (k != null && k.trace == trace && sameNumbers( k.surfaces, surfaces )) {
            const scene = KeptScenes.copy( k.scene );
            return { scene, transfer : Scenes.transfer( scene ), ...("deviation" in k ? { deviation : k.deviation } : {}) };
        }
        const built = build();
        if (built == null || "sceneError" in built) {
            if (kind == "analysis") delete o.analysis; else delete o.view;
            return built;
        }
        // kept with the surfaces as they were before it was built: the edges and seams it holds may have been computed then
        o[kind] = { trace, surfaces, scene : KeptScenes.copy( built.scene ), ...("deviation" in built ? { deviation : built.deviation } : {}), fingerprint : null };
        return built;
    }
}
