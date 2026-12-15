import { ShellMesher } from "../solid/ShellMesher.js";
import type { MeshTolerance } from "../solid/ShellMesher.js";

/**
 * What a build is for: the work an engine does for it depends on it (`QualityProfile`). `moving`: a gesture lasts (a
 * slider or a handle is held); `editing`: a value is committed (a release, a typed value, a wire); `viewing`: a document is
 * opened to be looked at; `export`: a file is asked for; `analysis`: a measure, a check, a check page's numbers.
 */
export type QualityTask = "moving" | "editing" | "viewing" | "export" | "analysis";

/** How a preview is made, before the exact part (#478): the operands as they are, or a mesh Boolean of their meshes. */
export interface QualityPreview {
    method : "operands" | "mesh-boolean";
    /** The scale of the operands' face grids, 1 being their own. */
    grid : number;
}

/**
 * What one task gets: which work is done and how fine each mesh is. A profile never reaches the model: the exact result
 * (its faces, volume, verdict and content hashes) is the same under every profile; only what is sent with it changes.
 */
export interface QualityProfile {
    /** The task this profile is for. */
    task : QualityTask;
    /** A preview before the exact part, or null for none. Read by #478; the engine does not make previews yet. */
    preview : QualityPreview | null;
    /**
     * When the exact part is built: `always`, only `when-live` (the pacing rule says builds are quick), or `never` (a
     * preview only). A client reads it to decide whether to ask; the engine builds whatever it is asked to.
     */
    exact : "always" | "when-live" | "never";
    /** The meshes sent with the exact part. */
    meshes : {
        /** The analysis mesh (the Booleans' own) as the result's scene. */
        analysis : boolean;
        /** The view mesh's tolerance (a `refine` reply), or null for no view mesh. */
        view : MeshTolerance | null;
        /** The print mesh's tolerance (an export's file). */
        print : MeshTolerance;
    };
    /**
     * Live or on release, as the editor decides it (`Pacing`): live while the median of the last `window` build times is
     * under `liveBelow` ms, on release once it passes `releaseAbove` ms (hysteresis between the two).
     */
    pacing : { liveBelow : number; releaseAbove : number; window : number };
    /** The times the task should meet, in ms (null: no budget yet), read by the speed rows of #481. */
    budget : { previewMs : number | null; exactMs : number | null };
}

/** Changes to one profile: any field, and any field of `meshes`, `pacing` and `budget`; a tolerance or a preview is replaced whole. */
export interface QualityOverride {
    preview? : QualityPreview | null;
    exact? : QualityProfile["exact"];
    meshes? : Partial<QualityProfile["meshes"]>;
    pacing? : Partial<QualityProfile["pacing"]>;
    budget? : Partial<QualityProfile["budget"]>;
}

/** Changes to any of the profiles, by task: what an engine or a view overrides. */
export type QualityOverrides = { [T in QualityTask]? : QualityOverride };

// today's tolerances, from the mesher's presets: the profiles name them, they do not restate them
const VIEW : MeshTolerance = { ...ShellMesher.tolerance( "view" ) };
const PRINT : MeshTolerance = { ...ShellMesher.tolerance( "print" ) };
// the editor's rule since #154: live under 120 ms, on release over 250 ms, from the median of the last three builds
const PACING = { liveBelow : 120, releaseAbove : 250, window : 3 };
const NO_BUDGET = { previewMs : null, exactMs : null };

const TASKS : ReadonlyArray<QualityTask> = ["moving", "editing", "viewing", "export", "analysis"];

const profile = ( task : QualityTask, p : Omit<QualityProfile, "task" | "pacing" | "budget"> ) : QualityProfile =>
    ({ task, ...p, pacing : { ...PACING }, budget : { ...NO_BUDGET } });

// a profile frozen to its leaves: the defaults are shared by every engine of a realm, so none may change them
const frozen = ( p : QualityProfile ) : QualityProfile => {
    for (const v of [p.preview, p.meshes, p.meshes.view, p.meshes.print, p.pacing, p.budget]) if (v != null) Object.freeze( v );
    return Object.freeze( p );
};

// research note docs/research/interactive-builds.md, section 3: what each task makes. `editing` is today's behaviour
const PROFILES : { readonly [T in QualityTask] : QualityProfile } = Object.freeze( {
    moving : frozen( profile( "moving", { preview : { method : "mesh-boolean", grid : 0.25 }, exact : "when-live", meshes : { analysis : true, view : null, print : PRINT } } ) ),
    editing : frozen( profile( "editing", { preview : { method : "mesh-boolean", grid : 1 }, exact : "always", meshes : { analysis : true, view : VIEW, print : PRINT } } ) ),
    viewing : frozen( profile( "viewing", { preview : null, exact : "always", meshes : { analysis : false, view : VIEW, print : PRINT } } ) ),
    export : frozen( profile( "export", { preview : null, exact : "always", meshes : { analysis : false, view : null, print : PRINT } } ) ),
    analysis : frozen( profile( "analysis", { preview : null, exact : "always", meshes : { analysis : true, view : null, print : PRINT } } ) ),
} );

const isObject = ( x : unknown ) : x is { [k : string] : unknown } => x != null && typeof x == "object" && !Array.isArray( x );
const positive = ( x : unknown ) : boolean => typeof x == "number" && Number.isFinite( x ) && x > 0;

// a copy that shares nothing with the defaults, so a caller may change what it gets
const copyOf = ( p : QualityProfile ) : QualityProfile => ({
    task : p.task, preview : p.preview == null ? null : { ...p.preview }, exact : p.exact,
    meshes : { analysis : p.meshes.analysis, view : p.meshes.view == null ? null : { ...p.meshes.view }, print : { ...p.meshes.print } },
    pacing : { ...p.pacing }, budget : { ...p.budget },
});

const tolerance = ( t : unknown, what : string ) : MeshTolerance => {
    if (!isObject( t ) || !positive( t.chordal )) throw new Error( `quality: ${what} needs a positive chordal tolerance` );
    for (const k of Object.keys( t )) if (k != "chordal" && k != "angle" && k != "maxEdge") throw new Error( `quality: ${what} has no field "${k}"` );
    if (t.angle != null && !positive( t.angle )) throw new Error( `quality: ${what}'s angle must be positive` );
    if (t.maxEdge != null && !positive( t.maxEdge )) throw new Error( `quality: ${what}'s maxEdge must be positive` );
    const out : MeshTolerance = { chordal : t.chordal as number };
    if (t.angle != null) out.angle = t.angle as number;
    if (t.maxEdge != null) out.maxEdge = t.maxEdge as number;
    return out;
};

// one override on a profile, checked field by field: an unknown field or a wrong value throws, so that a typo is never
// silently a default
const apply = ( p : QualityProfile, o : unknown ) : void => {
    if (o == null) return;
    if (!isObject( o )) throw new Error( "quality: an override is an object" );
    for (const [k, v] of Object.entries( o )) {
        if (v === undefined) continue;
        if (k == "preview") {
            if (v === null) { p.preview = null; continue; }
            const method = isObject( v ) ? v.method : undefined;
            if (!isObject( v ) || (method !== "operands" && method !== "mesh-boolean") || !positive( v.grid )) throw new Error( "quality: preview is null or { method : \"operands\" | \"mesh-boolean\", grid > 0 }" );
            p.preview = { method, grid : v.grid as number };
        } else if (k == "exact") {
            if (v !== "always" && v !== "when-live" && v !== "never") throw new Error( `quality: exact ${JSON.stringify( v )} is not always, when-live or never` );
            p.exact = v;
        } else if (k == "meshes") {
            if (!isObject( v )) throw new Error( "quality: meshes is an object" );
            for (const [m, t] of Object.entries( v )) {
                if (t === undefined) continue;
                if (m == "analysis") { if (typeof t != "boolean") throw new Error( "quality: meshes.analysis is true or false" ); p.meshes.analysis = t; }
                else if (m == "view") p.meshes.view = t === null ? null : tolerance( t, "meshes.view" );
                else if (m == "print") p.meshes.print = tolerance( t, "meshes.print" );
                else throw new Error( `quality: meshes has no field "${m}"` );
            }
        } else if (k == "pacing") {
            if (!isObject( v )) throw new Error( "quality: pacing is an object" );
            for (const [m, n] of Object.entries( v )) {
                if (n === undefined) continue;
                if (m != "liveBelow" && m != "releaseAbove" && m != "window") throw new Error( `quality: pacing has no field "${m}"` );
                if (!positive( n ) || (m == "window" && !Number.isInteger( n ))) throw new Error( `quality: pacing.${m} must be a positive number` + (m == "window" ? " of builds" : "") );
                p.pacing[m] = n as number;
            }
            if (p.pacing.liveBelow > p.pacing.releaseAbove) throw new Error( "quality: pacing.liveBelow is above pacing.releaseAbove" );
        } else if (k == "budget") {
            if (!isObject( v )) throw new Error( "quality: budget is an object" );
            for (const [m, n] of Object.entries( v )) {
                if (n === undefined) continue;
                if (m != "previewMs" && m != "exactMs") throw new Error( `quality: budget has no field "${m}"` );
                if (n !== null && !positive( n )) throw new Error( `quality: budget.${m} is null or a positive number of ms` );
                p.budget[m] = n as number | null;
            }
        } else throw new Error( `quality: a profile has no field "${k}"` );
    }
};

/** Whether `x` names a task. */
const isTask = ( x : unknown ) : x is QualityTask => typeof x == "string" && (TASKS as ReadonlyArray<string>).includes( x );

/**
 * The profile used for a task: its default, then each override in order (an application's, a view's, a request's),
 * each field replacing the one before. Throws on an unknown task, an unknown field or a value out of range.
 *
 * @param task the task
 * @param overrides changes to its profile, the last winning; null and undefined are skipped
 * @returns a new profile, which shares nothing with the defaults or the overrides
 */
const resolve = ( task : QualityTask, ...overrides : Array<QualityOverride | null | undefined> ) : QualityProfile => {
    if (!isTask( task )) throw new Error( `quality: unknown task ${JSON.stringify( task )} (${TASKS.join( ", " )})` );
    const p = copyOf( PROFILES[task] );
    for (const o of overrides) apply( p, o );
    return p;
};

/**
 * The override of one task out of overrides by task, after checking every task they name.
 *
 * @param all overrides by task (an engine's or a view's), or nothing
 * @param task the task wanted
 */
const pick = ( all : QualityOverrides | null | undefined, task : QualityTask ) : QualityOverride | undefined => {
    if (all == null) return undefined;
    if (!isObject( all )) throw new Error( "quality: overrides by task are an object" );
    for (const k of Object.keys( all )) if (!isTask( k )) throw new Error( `quality: unknown task ${JSON.stringify( k )} (${TASKS.join( ", " )})` );
    return all[task];
};

/**
 * Two overrides as one, the second's fields replacing the first's (what a view does with a request's own override).
 *
 * @param a the first
 * @param b the second
 */
const merge = ( a : QualityOverride | null | undefined, b : QualityOverride | null | undefined ) : QualityOverride | undefined => {
    if (a == null) return b ?? undefined;
    if (b == null) return a;
    if (!isObject( a ) || !isObject( b )) throw new Error( "quality: an override is an object" );
    // a field given as undefined is not given, as `resolve` reads it
    const defined = <T extends object>( o : T ) : Partial<T> => Object.fromEntries( Object.entries( o ).filter( ([, v]) => v !== undefined ) ) as Partial<T>;
    const out : QualityOverride = { ...defined( a ), ...defined( b ) };
    if (isObject( a.meshes ) && isObject( b.meshes )) out.meshes = { ...defined( a.meshes ), ...defined( b.meshes ) };
    if (isObject( a.pacing ) && isObject( b.pacing )) out.pacing = { ...defined( a.pacing ), ...defined( b.pacing ) };
    if (isObject( a.budget ) && isObject( b.budget )) out.budget = { ...defined( a.budget ), ...defined( b.budget ) };
    return out;
};

/**
 * Quality profiles per task (#476, the owner's decision of 2026-12-15 on #449): what a build makes for each task, in one
 * place, configurable per application, per view and per request. The defaults keep today's behaviour for `editing`,
 * which is the task of a request that names none. Plain data and pure functions: `TASKS` (from the most temporary to the
 * most lasting), `PROFILES` (the defaults, read-only: `resolve` gives a copy to change), `isTask`, `resolve`, `pick` and
 * `merge`.
 */
export const Quality = Object.freeze( { TASKS, PROFILES, isTask, resolve, pick, merge } );
