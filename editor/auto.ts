// Auto, the View menu's default (#650, slice 7; the owner's decision of 2026-12-20): the 3D view drawn by rays where this
// machine draws the part quickly enough, the mesh elsewhere. It decides per part, by measuring on the device: a part is
// drawn by rays while its measured latency, from a slider's input to the new picture, meets the bar of #650 (XV-16), and
// as the mesh once it does not (a software GPU, a part the rays do not cover, a shader that did not compile, a context the
// GPU keeps dropping, or previewed values beside the part, which only the mesh drawing draws). Where the mesh is drawn,
// and only there, the view mesh is asked of the engine (#640: a mesh only for export, printing and the verdict); the
// analysis mesh, the verdict and the STL are as on main.
import type { DrawPick, ViewAdapter, ViewCapabilities } from "@nurbs-ts/draw-three";

/**
 * The bar a part's latency must meet to be drawn by rays under Auto, in ms from a slider's input to the new picture
 * (#650, XV-16: the vine column's bar, which the krater and the helix tube were measured against too).
 */
export const AUTO_BAR_MS = 35;
/**
 * The latency past which a part drawn by rays goes to the mesh, in ms: above the bar, so that a part measured close to it
 * does not change its way of drawing at every slower run (hysteresis). The spike's krater bar (about 45 ms, #650).
 */
export const AUTO_LEAVE_MS = 45;
/** How many latencies a part on trial is measured before it is judged against `AUTO_BAR_MS`. */
export const AUTO_PROBES = 3;
/** How many of a part's latest latencies, once it is drawn by rays, are judged against `AUTO_LEAVE_MS` (their median). */
export const AUTO_WINDOW = 7;
/** How many times the GPU may drop the rays' drawing context while a part is drawn before the part keeps the mesh. */
export const AUTO_LOST_LIMIT = 2;

/**
 * How long a part on trial may be drawn as the analysis mesh while its rays' program compiles, in ms, before Auto asks
 * the view mesh for it. A single part's program compiled in well under a second on a recent laptop GPU; the pottery's
 * shelf of 73 pots took more than 100 s on 2026-12-21, which the coarse analysis mesh must not stand in for.
 */
export const AUTO_COMPILE_WAIT_MS = 1500;

/**
 * What a part's latency at rest leaves out of a drag's, in ms, added to each probe: the input's dispatch, the volume by
 * rays at each value, the dress, the mesh drawn under the rays and the canvas's composition. Measured on 2026-12-21 on a
 * recent laptop GPU (`tools/exact-view/latency.cjs` under Rays against Auto's estimate): 7 ms on the vine column, 10 on
 * the fern sprout, 18 on the helix tube (its volume by rays costs the most). The lower part is taken, so that a part is
 * not refused on a gap that only one part has; the drags' own latencies, held to `AUTO_LEAVE_MS`, correct the rest.
 */
export const AUTO_REST_MARGIN_MS = 10;

/**
 * The latency counted for a probe the GPU did not answer, in ms: what `RayView.frameTime` waits at most (its
 * `FENCE_WAIT_MS`), past any bar, so that a part whose pictures never finish keeps the mesh rather than stay on trial.
 */
export const AUTO_NO_ANSWER_MS = 2000;

/**
 * What Auto has decided for a part: on `trial` (drawn by rays while its first latencies are measured), drawn by `rays`, or
 * the `mesh`, with why in words. The mesh is final for the part (its plan's key) for the life of the page.
 */
export type AutoVerdict = { kind : "trial" | "rays" } | { kind : "mesh", reason : string };

// the median of a list of numbers (the upper middle one of an even count: the slower of the two)
const median = ( xs : ReadonlyArray<number> ) : number => { const s = [...xs].sort( ( a, b ) => a - b ); return s[s.length >> 1] ?? NaN; };
const ms = ( x : number ) => `${Math.round( x ).toString()} ms`;

/** What the chooser keeps of a part. */
interface AutoPart { verdict : AutoVerdict; samples : Array<number>; losses : number }

/**
 * The chooser of Auto: a verdict per part, from the latencies measured on this device. A part is keyed by its ray plan's
 * program key (`RayData.key`: the structure of its tree, not its values, so a slider moving keeps it; the shelf is one
 * part). A new part is on trial: drawn by rays while `AUTO_PROBES` latencies are measured, then drawn by rays if their
 * median meets `AUTO_BAR_MS`, as the mesh otherwise. A part drawn by rays goes to the mesh only when the median of its last
 * `AUTO_WINDOW` latencies passes `AUTO_LEAVE_MS`. The mesh is final for the part: a part changes its way of drawing at
 * most once, so a GPU that falls in and out of a slow mode (#683) cannot make it flap between the two.
 */
export class AutoChooser {
    private readonly parts = new Map<string, AutoPart>();

    /**
     * @param bar the bar of a part on trial, in ms (`AUTO_BAR_MS`; a test gives another to see both verdicts on one device)
     * @param leave the latency past which a part drawn by rays goes to the mesh (`AUTO_LEAVE_MS`), at or above `bar`
     */
    constructor( private readonly bar = AUTO_BAR_MS, private readonly leave = Math.max( bar, AUTO_LEAVE_MS ) ) {}

    private part( key : string ) : AutoPart {
        let p = this.parts.get( key );
        if (p == null) { p = { verdict : { kind : "trial" }, samples : [], losses : 0 }; this.parts.set( key, p ); }
        return p;
    }

    /** The part's verdict (a part never seen is on trial). */
    verdict( key : string ) : AutoVerdict {
        return this.parts.get( key )?.verdict ?? { kind : "trial" };
    }

    /** The median of the part's latest latencies, in ms (its trial's, then its last `AUTO_WINDOW`), or null before any. */
    latency( key : string ) : number | null {
        const p = this.parts.get( key );
        return p == null || p.samples.length == 0 ? null : median( p.samples );
    }

    /** Whether the part has had its trial's latencies (it is drawn by rays or keeps the mesh); false while on trial. */
    judged( key : string ) : boolean {
        return this.verdict( key ).kind != "trial";
    }

    /**
     * A latency of the part, in ms from a slider's input to the new picture, measured on this device (at rest, its parts
     * added up; during a drag, as it happened). Returns the part's verdict after it. Not a finite, non-negative number: ignored.
     */
    sample( key : string, latency : number ) : AutoVerdict {
        const p = this.part( key );
        if (p.verdict.kind == "mesh" || !Number.isFinite( latency ) || latency < 0) return p.verdict;
        p.samples.push( latency );
        if (p.verdict.kind == "trial") {
            if (p.samples.length < AUTO_PROBES) return p.verdict;
            const m = median( p.samples );
            p.verdict = m <= this.bar ? { kind : "rays" } : { kind : "mesh", reason : `its picture took ${ms( m )} from a value to the picture here, past the ${ms( this.bar )} bar` };
            p.samples = p.samples.slice( -AUTO_WINDOW );
            return p.verdict;
        }
        if (p.samples.length > AUTO_WINDOW) p.samples.splice( 0, p.samples.length - AUTO_WINDOW );
        if (p.samples.length == AUTO_WINDOW) {
            const m = median( p.samples );
            if (m > this.leave) p.verdict = { kind : "mesh", reason : `its pictures took ${ms( m )} from a value to the picture here, past ${ms( this.leave )}` };
        }
        return p.verdict;
    }

    /** The part's shader did not compile or link (`why`, the driver's first line): it keeps the mesh. */
    failed( key : string, why : string ) : AutoVerdict {
        const p = this.part( key );
        if (p.verdict.kind != "mesh") p.verdict = { kind : "mesh", reason : `its shader did not compile here (${why})` };
        return p.verdict;
    }

    /** The GPU dropped the rays' drawing context while the part was drawn: after `AUTO_LOST_LIMIT` times, it keeps the mesh. */
    lost( key : string ) : AutoVerdict {
        const p = this.part( key );
        if (p.verdict.kind == "mesh") return p.verdict;
        if (++p.losses >= AUTO_LOST_LIMIT) p.verdict = { kind : "mesh", reason : `the GPU dropped the rays' drawing context ${p.losses.toString()} times while drawing it` };
        return p.verdict;
    }
}

/**
 * How the view is drawn under Auto just now: by rays, or as the mesh with why (in words for the View menu); null before
 * anything is known (the first part is being planned).
 */
export type AutoState = { rays : true, ms? : number | null } | { rays : false, reason : string } | null;

/** The words the View menu gives under Auto for how the view is drawn now. */
export function autoWords( s : AutoState ) : string {
    if (s == null) return "Choosing how to draw this part…";
    // (the reason is the Rays note's words, which end by saying the mesh is drawn: said once, at the start)
    if (!s.rays && s.reason.startsWith( "the mesh is drawn " )) return `Drawn as the mesh ${s.reason.slice( "the mesh is drawn ".length )}`;
    if (!s.rays) return `Drawn as the mesh: ${s.reason.replace( /(?:: |, so )the mesh is drawn( until it is back)?$/, ( _m, back : string | undefined ) => back == null ? "" : `, ${back.trim()}` )}`;
    return s.ms == null ? "Drawn by rays, from the exact formulas" : `Drawn by rays, from the exact formulas: about ${ms( s.ms )} from a value to the picture here (the bar is ${ms( AUTO_BAR_MS )})`;
}

/**
 * The Auto view adapter: the mesh adapter's camera, projection and frames (the rays follow the mesh drawing's camera); the
 * pick, capabilities and fallback of the way the part is drawn now, the Rays adapter's while the rays are on screen, the
 * mesh's otherwise.
 *
 * @param mesh the mesh adapter
 * @param rays the Rays adapter, whose `drawing()` says whether the rays are on screen
 */
export function autoAdapter( mesh : ViewAdapter, rays : ViewAdapter & { drawing() : boolean } ) : ViewAdapter {
    const now = () : ViewAdapter => rays.drawing() ? rays : mesh;
    return {
        id : "auto",
        label : "Auto",
        capabilities : () : ViewCapabilities => now().capabilities(),
        camera : () => mesh.camera(),
        project : at => mesh.project( at ),
        size : () => mesh.size(),
        pick : ( x, y ) : DrawPick | null => now().pick( x, y ),
        unlight() { rays.unlight(); mesh.unlight(); },
        onFrame : listener => mesh.onFrame( listener ),
        // (Auto falling back to the mesh is its normal work, not a warning: the View menu says how it draws, `autoWords`)
        fallback : () => null,
    };
}
