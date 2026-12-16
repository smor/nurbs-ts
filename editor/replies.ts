// What the editor keeps of the engine's mesh replies (#194, D-17), kept out of main.tsx so that test/testEditorScene.cjs can
// bundle and check it: how a shelf part that arrives replaces the one before it, which shelf pieces are drawn again or
// dropped, and which parts could not be drawn.
import type { Scene, ScenePart } from "../src/index.js";

/**
 * A mesh as the engine sends it: a one-part glTF scene (`scene`), read once into `scenePart`; or, when the scene could not
 * be built or read, why (`sceneError`). `refine` marks the view mesh, which replaces the analysis mesh when ready.
 * `fingerprint` names the scene (#315): a reply with a fingerprint and no scene says that the page already holds it.
 */
export interface Mesh { scene? : Scene; sceneError? : string; scenePart? : ScenePart; refine? : boolean; deviation? : number | null; fingerprint? : string }

/**
 * The mesh a reply stands for, `old` being the one the page holds for the same output (#315). A reply that carries a
 * fingerprint and neither a scene nor a scene error names a scene the page already holds: it keeps that one's scene,
 * its read part (the very object, so that the geometry drawn from it is kept, not made again), whether it is the view
 * mesh, and its deviation. Should the page not hold it (the engine was told otherwise), the reply is a scene error,
 * and nothing of an older edit stays drawn for it. Any other reply is the mesh as it came.
 */
export function kept<M extends Mesh>( old : Mesh | null | undefined, m : M ) : M {
    if (m.scene != null || m.sceneError != null || m.fingerprint == null) return m;
    if (old == null || old.fingerprint != m.fingerprint || old.scenePart == null)
        return { ...m, sceneError : "the engine sent no scene, for a fingerprint this page does not hold" };
    return { ...m, scene : old.scene, scenePart : old.scenePart, refine : m.refine === true || old.refine === true, deviation : "deviation" in m ? m.deviation : old.deviation };
}

/**
 * What a request tells the engine the page holds (`have`, #315): by output name (the scene part's id), the fingerprint
 * of each mesh drawn from a scene.
 *
 * @param meshes the meshes on display
 */
export function haveOf( meshes : Iterable<Mesh | null | undefined> ) : { [output : string] : string } {
    const out : { [output : string] : string } = {};
    for (const m of meshes) if (m?.scenePart != null && m.fingerprint != null) out[m.scenePart.id] = m.fingerprint;
    return out;
}

/** One output of a shelf evaluation, sent as soon as it is built (`seq`: the evaluation's), and again with its view mesh. */
export interface Part extends Mesh { seq : number; part : string; verdict : string }

/**
 * The part an output has once `p` arrives, `old` being the one it had. A view mesh that could not be built or read keeps
 * the analysis mesh of the same evaluation, drawn, with why the view mesh is missing (as the one-solid view keeps it);
 * anything else replaces what came before, so a part of a newer evaluation whose scene failed leaves nothing of an older
 * one to draw.
 */
export function arrived( old : Part | undefined, p : Part ) : Part {
    p = kept( old, p );
    if (p.refine && p.scenePart == null && old != null && old.seq == p.seq && old.scenePart != null && !old.refine)
        return { ...old, sceneError : p.sceneError ?? "the view mesh could not be drawn" };
    return p;
}

/**
 * The shelf pieces to draw (again) and to drop, `drawn` being the part each piece on the shelf was drawn from. A part
 * with no scene part takes its output's piece off the shelf: that piece was drawn from an earlier edit, and showing it
 * would pass it off as this one's (shelfErrors says why the output is missing). A part with the same scene part as the
 * drawn one (a scene the page held, #315: `kept`) is neither drawn again nor dropped.
 */
export function shelfChanges( drawn : ReadonlyMap<string, Part>, parts : ReadonlyMap<string, Part> ) : { draw : Array<string>, drop : Array<string> } {
    const draw : Array<string> = [], drop : Array<string> = [];
    for (const [name, p] of parts) {
        const d = drawn.get( name );
        if (d === p || (d != null && p.scenePart != null && d.scenePart === p.scenePart)) continue;
        if (p.scenePart != null) draw.push( name ); else if (drawn.has( name )) drop.push( name );
    }
    for (const name of drawn.keys()) if (!parts.has( name )) drop.push( name );
    return { draw, drop };
}

/**
 * The parts whose scene could not be drawn, with why, in the order they arrived; `analysis` when the analysis mesh is
 * drawn in place of a view mesh that failed, false when nothing of the output is drawn.
 */
export function shelfErrors( parts : ReadonlyMap<string, Part> ) : Array<{ part : string, error : string, analysis : boolean }> {
    const out : Array<{ part : string, error : string, analysis : boolean }> = [];
    for (const [name, p] of parts) if (p.sceneError != null) out.push( { part : name, error : p.sceneError, analysis : p.scenePart != null } );
    return out;
}

/**
 * The result on display once its view mesh `m` arrives (a refine reply). A view mesh drawn replaces the analysis mesh and
 * clears the error an analysis mesh that could not be drawn left, so the readout never says "could not be drawn" over a
 * drawn mesh; one that could not be drawn leaves the analysis mesh drawn, and says why.
 */
export function refined<R extends Mesh>( r : R, m : Mesh ) : R {
    return m.scenePart != null ? { ...r, ...m, sceneError : undefined } : { ...r, sceneError : m.sceneError ?? "the view mesh could not be drawn" };
}
