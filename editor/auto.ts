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
 * How many warm latencies a part on trial is measured before it is judged against `AUTO_BAR_MS` (their median). A first
 * round, taken before them and dropped, warms the preview engine's channel, the plan's caches and the GPU's program.
 */
export const AUTO_PROBES = 3;
/**
 * The page is quiet for Auto's trial once its event loop has turned within `AUTO_QUIET_LAG_MS` of each other for
 * `AUTO_QUIET_SPAN_MS` together, with the part drawn by rays (its program compiled): the exact result built, its meshes
 * uploaded. Measured on 2026-12-21 on a recent laptop GPU: probes taken while the page opened judged the vase, the vine
 * column and the fern sprout at 36 to 65 ms on one load and 21 to 28 ms on the next, their warm latency; a turn of the
 * idle page takes well under a millisecond, a mesh's upload or a build's message tens.
 */
export const AUTO_QUIET_LAG_MS = 8;
/** How long the page's turns must stay within `AUTO_QUIET_LAG_MS` for the page to be quiet, in ms. */
export const AUTO_QUIET_SPAN_MS = 250;
/**
 * The longest Auto waits for the page to be quiet before a trial, in ms: past it the part is not judged on noisy probes;
 * it keeps the view it has (the rays, on trial) and the menu says it was not timed. Its drags' own latencies judge it.
 */
export const AUTO_QUIET_WAIT_MS = 8000;
/**
 * How many of a part's latest real drag latencies are judged against `AUTO_BAR_MS` (their median), reaching back over as
 * many drags as it takes: the trial's estimate gives a part its starting view, its drags then hold it to the bar.
 */
export const AUTO_WINDOW = 7;
/**
 * The most of a part's `AUTO_WINDOW` latencies one drag may give (its latest ones): it measures how much one drag weighs in
 * the verdict. Under a majority of the window (3 of 7), so that no single drag (the GPU in a passing slow mode, #683, or
 * the page busy meanwhile) holds the median, and short drags of a few values each still fill the window.
 */
export const AUTO_DRAG_SHARE = 3;
/**
 * The fewest drags a part's full `AUTO_WINDOW` comes from: what `AUTO_DRAG_SHARE` makes it (3 + 3 + 1), checked as well,
 * so that no single drag decides.
 */
export const AUTO_DRAGS = Math.ceil( AUTO_WINDOW / AUTO_DRAG_SHARE );
/** How many times the GPU may drop the rays' drawing context while a part is drawn before the part keeps the mesh. */
export const AUTO_LOST_LIMIT = 2;

/**
 * How long the shelf on trial may be drawn as the analysis mesh while its rays' program compiles, in ms, before Auto asks
 * the view mesh for it, once and only while no ray picture of it has been drawn. A single part never asks it while it
 * compiles: its program compiled in under a second on a recent laptop GPU (the vine column, the fern sprout, 2026-12-21),
 * and the analysis mesh stands in meanwhile; the pottery's shelf of 73 pots took from 2 s to more than 100 s.
 */
export const AUTO_COMPILE_WAIT_MS = 1500;
/**
 * How long after a live value's input (a slider whose rebuilds are quick, #476) the rays' picture of the result counts as
 * that value's latency for Auto, in ms; a result later than this is not timed.
 */
export const AUTO_LIVE_WINDOW_MS = 1000;

/**
 * What a part's latency at rest leaves out of a drag's, in ms, added to each probe and to each live value's rays picture:
 * the input's dispatch, the volume by rays at each value, the dress, the mesh drawn under the rays and the canvas's
 * composition. Measured on 2026-12-21 on a recent laptop GPU (`tools/exact-view/latency.cjs` under Rays against Auto's
 * estimate): 7 ms on the vine column, 10 on the fern sprout, 18 on the helix tube (its volume by rays costs the most). The
 * median is taken: the trial is an estimate that gives a part its starting view, and the part's real drags then hold it to
 * `AUTO_BAR_MS` (with `AUTO_TRIAL_BAND_MS`, a part on rays can run up to about 16 ms over the bar until `AUTO_WINDOW` of
 * its drag values are in, over at least `AUTO_DRAGS` drags). A held drag's latency is measured as it happens and takes no margin.
 */
export const AUTO_REST_MARGIN_MS = 10;
/**
 * How far past `AUTO_BAR_MS` a part's trial estimate may be and still start on rays, in ms, its real drags then deciding:
 * the measured spread of the gaps above the median margin (the helix tube's 18 ms less `AUTO_REST_MARGIN_MS`' 10, on
 * 2026-12-21), so that a part the estimate overstates (the vine column estimated 34 to 37 ms, dragging at 23.5) is judged
 * on its drags, not on the estimate. A part on rays can then run up to about 16 ms over the bar (this band and the margin's
 * own spread) until `AUTO_WINDOW` of its drag values are in, over at least `AUTO_DRAGS` drags; a shelf whose rebuilds are
 * slow has no timed drags and stays pending. Past the band the part keeps the mesh.
 */
export const AUTO_TRIAL_BAND_MS = 8;

/**
 * The latency counted for a probe the GPU did not answer, in ms: what `RayView.frameTime` waits at most (its
 * `FENCE_WAIT_MS`), past any bar, so that a part whose pictures never finish keeps the mesh rather than stay on trial.
 */
export const AUTO_NO_ANSWER_MS = 2000;
/**
 * How many times the trial's first frame, dropped, is asked again while the GPU does not answer it (#650 slice 7b): the
 * first frame offscreen compiles the program kept for a render target (three builds it apart from the canvas's). On a
 * recent laptop GPU (2026-12-22) the vase's faster program took 5.9 s there, three times `FENCE_WAIT_MS`, and the probes
 * after a single dropped frame waited on that compile and counted `AUTO_NO_ANSWER_MS` each (the vase, the fern, the
 * tulip and the 507's wheel judged at about 2000 ms).
 */
export const AUTO_WARM_TRIES = 6;

/**
 * What Auto has decided for a part: on `trial` (drawn by rays while its first latencies are measured), drawn by `rays`, or
 * the `mesh`, with why in words. The mesh is final for the part (its plan's key) for the life of the page.
 */
export type AutoVerdict = { kind : "trial" | "rays" } | { kind : "mesh", reason : string };

// the median of a list of numbers (the upper middle one of an even count: the slower of the two)
const median = ( xs : ReadonlyArray<number> ) : number => { const s = [...xs].sort( ( a, b ) => a - b ); return s[s.length >> 1] ?? NaN; };
const ms = ( x : number ) => `${Math.round( x ).toString()} ms`;

// a part's drag latencies as the chooser judges them, oldest first: the latest AUTO_WINDOW, reaching back over as many
// drags as it takes, each drag giving at most its latest AUTO_DRAG_SHARE (the older values of a drag past its share are
// never judged again, as the drag's newer ones come first)
const dragWindow = ( all : ReadonlyArray<DragLatency> ) : Array<DragLatency> => {
    const kept : Array<DragLatency> = [], per = new Map<number, number>();
    for (let i = all.length - 1; i >= 0 && kept.length < AUTO_WINDOW; i--) {
        const d = all[i];
        if (d == null) continue;
        const n = per.get( d.drag ) ?? 0;
        if (n >= AUTO_DRAG_SHARE) continue;
        per.set( d.drag, n + 1 );
        kept.unshift( d );
    }
    return kept;
};

/** What the chooser keeps of a part. */
interface DragLatency { drag : number; ms : number; measured : boolean }
interface AutoPart { verdict : AutoVerdict; pending : boolean; trial : Array<number>; drags : Array<DragLatency>; losses : number; measured : boolean }

/** Where a real drag latency comes from (`AutoChooser.sample`): its drag, and whether it was measured whole as it happened. */
export interface AutoDrag {
    /** The drag it was taken in (a number the feed gives each held or live gesture). */
    drag : number;
    /** Whether it was measured whole as it happened (a held drag's value, input to fence), not partly estimated. */
    measured : boolean;
}

/**
 * The chooser of Auto: a verdict per part, from the latencies measured on this device. A part is keyed by its ray plan's
 * program key (`RayData.key`: the structure of its tree, not its values, so a slider moving keeps it; the shelf is one
 * part). A new part is on trial: drawn by rays while `AUTO_PROBES` estimated latencies are measured, then drawn by rays
 * if their median is within `AUTO_TRIAL_BAND_MS` past `AUTO_BAR_MS`, as the mesh otherwise: the trial gives the starting
 * view; a part started past the bar is `pending` until its drags judge it. Then real drags decide:
 * once its latest `AUTO_WINDOW` real drag latencies are in, from `AUTO_DRAGS` drags or more, `AUTO_DRAG_SHARE` at most from
 * each, their median above `AUTO_BAR_MS` sends
 * the part to the mesh (on trial too, a part never timed at rest). The mesh is final for the part: a part changes its way
 * of drawing at most once, so a GPU that falls in and out of a slow mode (#683) cannot make it flap between the two, and
 * the bar needs no hysteresis.
 */
export class AutoChooser {
    private readonly parts = new Map<string, AutoPart>();

    /** @param bar the bar, in ms (`AUTO_BAR_MS`; a test gives another to see both verdicts on one device) */
    constructor( private readonly bar = AUTO_BAR_MS ) {}

    private part( key : string ) : AutoPart {
        let p = this.parts.get( key );
        if (p == null) { p = { verdict : { kind : "trial" }, pending : false, trial : [], drags : [], losses : 0, measured : false }; this.parts.set( key, p ); }
        return p;
    }

    /** The part's verdict (a part never seen is on trial). */
    verdict( key : string ) : AutoVerdict {
        return this.parts.get( key )?.verdict ?? { kind : "trial" };
    }

    /** The median of the part's latest latencies, in ms (its real drags' once there are any, else its trial's), or null before any. */
    latency( key : string ) : number | null {
        const p = this.parts.get( key );
        if (p == null) return null;
        const xs = p.drags.length > 0 ? p.drags.map( d => d.ms ) : p.trial;
        return xs.length == 0 ? null : median( xs );
    }

    /** Whether the part's latency (`latency`) comes from live values alone (their pictures timed, their rebuilds left out). */
    live( key : string ) : boolean {
        const p = this.parts.get( key );
        return p != null && p.drags.length > 0 && p.drags.every( d => !d.measured );
    }

    /** Whether the part's latency (`latency`) holds a drag's latency measured as it happened, not only estimates. */
    measured( key : string ) : boolean {
        return this.parts.get( key )?.measured ?? false;
    }

    /** Whether the part was started on rays with an estimate past the bar (within `AUTO_TRIAL_BAND_MS`) and its drags have not judged it yet. */
    pending( key : string ) : boolean {
        return this.parts.get( key )?.pending ?? false;
    }

    /** Forgets every verdict: each part is on trial again (choosing Auto again in the View menu). */
    reset() : void {
        this.parts.clear();
    }

    /** Whether the part has had its trial's latencies (it is drawn by rays or keeps the mesh); false while on trial. */
    judged( key : string ) : boolean {
        return this.verdict( key ).kind != "trial";
    }

    /**
     * A latency of the part, in ms from a slider's input to the new picture, measured on this device: an estimate of the
     * trial (no `from`: at rest, its parts added up) or a real drag's (`from`). Returns the part's verdict after it. Not a
     * finite, non-negative number: ignored. The trial's `AUTO_PROBES` estimates judge a part on trial against the bar plus
     * `AUTO_TRIAL_BAND_MS`. A drag's latencies are judged in a window of the part's latest `AUTO_WINDOW`, reaching back over
     * as many drags as it takes, each drag giving at most its latest `AUTO_DRAG_SHARE`: once the window is full and holds
     * `AUTO_DRAGS` drags or more, its median above the bar sends the part to the mesh.
     */
    sample( key : string, latency : number, from? : AutoDrag ) : AutoVerdict {
        const p = this.part( key );
        if (p.verdict.kind == "mesh" || !Number.isFinite( latency ) || latency < 0) return p.verdict;
        if (from == null) {
            if (p.verdict.kind != "trial") return p.verdict;
            p.trial.push( latency );
            if (p.trial.length < AUTO_PROBES) return p.verdict;
            const m = median( p.trial );
            p.verdict = m <= this.bar + AUTO_TRIAL_BAND_MS ? { kind : "rays" } : { kind : "mesh", reason : `its picture took ${ms( m )} from a value to the picture here, past the ${ms( this.bar )} bar` };
            p.pending = p.verdict.kind == "rays" && m > this.bar;
            return p.verdict;
        }
        if (from.measured) p.measured = true;
        p.drags.push( { drag : from.drag, ms : latency, measured : from.measured } );
        p.drags = dragWindow( p.drags );
        if (p.drags.length == AUTO_WINDOW && new Set( p.drags.map( d => d.drag ) ).size >= AUTO_DRAGS) {
            const m = median( p.drags.map( d => d.ms ) );
            p.pending = false;
            if (m > this.bar) p.verdict = { kind : "mesh", reason : `its drags took ${ms( m )} from a value to the picture here, past the ${ms( this.bar )} bar` };
            else if (p.verdict.kind == "trial") p.verdict = { kind : "rays" };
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
export type AutoState = { rays : true, ms? : number | null, estimated? : boolean, live? : boolean, pending? : boolean, busy? : boolean, timesDrag? : boolean } | { rays : false, reason : string } | null;

/** The words the View menu gives under Auto for how the view is drawn now. */
export function autoWords( s : AutoState ) : string {
    if (s == null) return "Choosing how to draw this part…";
    // (the reason is the Rays note's words, which end by saying the mesh is drawn: said once, at the start)
    if (!s.rays && s.reason.startsWith( "the mesh is drawn " )) return `Drawn as the mesh ${s.reason.slice( "the mesh is drawn ".length )}`;
    if (!s.rays) return `Drawn as the mesh: ${s.reason.replace( /(?:: |, so )the mesh is drawn( until it is back)?$/, ( _m, back : string | undefined ) => back == null ? "" : `, ${back.trim()}` )}`;
    if (s.ms == null && s.busy === true) return `Drawn by rays, from the exact formulas: not timed yet, the page stayed busy${s.timesDrag === true ? " (a drag will time it)" : ""}`;
    if (s.ms == null) return "Drawn by rays, from the exact formulas";
    // (a pending part's drags decide only where they are timed: a held drag by rays, a live value; the shelf's slow
    // rebuilds are not)
    const pending = s.pending === true ? (s.timesDrag === true ? "past the bar: its first drags decide" : "past the bar") : null;
    // (a number from live values times their pictures, not their rebuilds: it is not "from a value to the picture")
    if (s.live === true) return `Drawn by rays, from the exact formulas: about ${ms( s.ms )} to draw a value here (estimated${pending == null ? "" : `, ${pending}`}; the bar is ${ms( AUTO_BAR_MS )})`;
    return `Drawn by rays, from the exact formulas: about ${ms( s.ms )}${pending != null ? ` (estimated, ${pending})` : s.estimated === false ? "" : " (estimated)"} from a value to the picture here (the bar is ${ms( AUTO_BAR_MS )})`;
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

/** How often the page's turns are timed for `pageQuiet` once its first millisecond has passed, in ms (a timer, not a spin). */
export const AUTO_QUIET_POLL_MS = 10;

/**
 * Resolves true once the page is quiet for Auto's trial (`AUTO_QUIET_LAG_MS`, `AUTO_QUIET_SPAN_MS`) and `ready()` holds
 * (the part drawn by rays), false if that has not happened within `wait` ms. For its first millisecond the event loop's
 * turns are timed through a MessageChannel, which no timer clamps; then every `AUTO_QUIET_POLL_MS` by a timer, a turn
 * that comes more than `AUTO_QUIET_LAG_MS` late counting as busy, so that no core spins while the page is waited for.
 *
 * @param ready whether the part is drawn (its program compiled), asked at each turn
 * @param wait the longest wait, in ms
 */
export function pageQuiet( ready : () => boolean, wait = AUTO_QUIET_WAIT_MS ) : Promise<boolean> {
    return new Promise( done => {
        const channel = new MessageChannel(), start = performance.now();
        let last = start, expected = 0, quietSince = start;
        const end = ( ok : boolean ) => { channel.port1.close(); channel.port2.close(); done( ok ); };
        const turn = () => {
            const now = performance.now();
            if (now - last - expected > AUTO_QUIET_LAG_MS || !ready()) quietSince = now;
            last = now;
            if (now - quietSince >= AUTO_QUIET_SPAN_MS) { end( true ); return; }
            if (now - start >= wait) { end( false ); return; }
            if (now - start < 1) { expected = 0; channel.port2.postMessage( null ); }
            else { expected = AUTO_QUIET_POLL_MS; setTimeout( turn, AUTO_QUIET_POLL_MS ); }
        };
        channel.port1.onmessage = turn;
        channel.port2.postMessage( null );
    } );
}

/** Whether the page is hidden now (another tab, a minimised window): it draws nothing worth timing. */
export function pageHidden() : boolean {
    return typeof document != "undefined" && document.hidden;
}

let hides = 0, watchingHides = false;
/**
 * How many times the page was hidden since this was first asked: a probe that sees it change was hidden part of its time
 * and is taken again.
 */
export function pageHides() : number {
    if (!watchingHides && typeof document != "undefined") {
        watchingHides = true;
        document.addEventListener( "visibilitychange", () => { if (document.hidden) hides++; } );
    }
    return hides;
}

/** Resolves once the page is shown (at once where there is no document, or it is not hidden): a trial waits for it. */
export function pageShown() : Promise<void> {
    if (typeof document == "undefined" || !document.hidden) return Promise.resolve();
    return new Promise( done => {
        const seen = () => { if (document.hidden) return; document.removeEventListener( "visibilitychange", seen ); done(); };
        document.addEventListener( "visibilitychange", seen );
    } );
}
