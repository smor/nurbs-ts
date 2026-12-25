// What the View menu says under Auto and the note under Rays (#650 slice 7e), kept out of the editor's own state. The rays'
// feed tells the page after each timed value (a trial's probe, a drag's value): held in the editor's state, each tell set a
// new object and rendered the whole editor again, 16 ms on the pottery's page, which the next value's tree then waited for.
// The status changes only when the words it shows change, and only the menu and the note read it.
import { autoWords } from "./auto.js";
import type { AutoState } from "./auto.js";
import type { RaysFeed } from "./rays.js";

/** The words shown: the note under Rays (null for none) and the View menu's words under Auto. */
export interface ViewStatusWords { readonly note : string | null; readonly auto : string }

/** The status of the 3D view's menus, told by the rays' feed, read by the View menu and the Rays note. */
export class ViewStatus {
    private words : ViewStatusWords = { note : null, auto : autoWords( null ) };
    private readonly listeners = new Set<() => void>();
    /** How many times the words changed, so that the menu and the note were rendered again. */
    changes = 0;

    /**
     * Tells how the view is drawn now; the readers are told only when a word they show changed.
     *
     * @param note the note under Rays, null for none
     * @param state how Auto draws now (`autoWords` gives its words)
     * @returns whether the words changed
     */
    tell( note : string | null, state : AutoState ) : boolean {
        const auto = autoWords( state );
        if (note === this.words.note && auto === this.words.auto) return false;
        this.words = { note, auto };
        this.changes++;
        for (const l of this.listeners) l();
        return true;
    }

    /** The words shown now (the same object until they change, as `useSyncExternalStore` asks). */
    readonly get = () : ViewStatusWords => this.words;

    /** Calls `listener` when the words change; returns the call that stops it. */
    readonly subscribe = ( listener : () => void ) : ( () => void ) => {
        this.listeners.add( listener );
        return () => { this.listeners.delete( listener ); };
    };
}

/**
 * How Auto draws now, as the feed and the Rays adapter say: by rays with the latency measured for the part, or as the mesh
 * with why.
 *
 * @param rays the Rays adapter: whether it draws, and why not
 * @param feed the rays' feed
 */
export function autoStateOf( rays : { fallback() : string | null, drawing() : boolean }, feed : RaysFeed ) : AutoState {
    return rays.drawing() ? { rays : true, ms : feed.shownLatency(), estimated : !feed.shownMeasured(), live : feed.shownLive(), pending : feed.shownPending(), busy : feed.shownBusy(), timesDrag : feed.drawsDrag() }
        : { rays : false, reason : rays.fallback() ?? "the rays are not drawn" };
}
