// What Auto changes in the editor's requests (#650, slice 7; #640: a mesh only for export, printing and the verdict): an
// evaluate request asks the view mesh only where the mesh is what is drawn. Where Auto expects the rays to draw what a
// request asks (one output, or the shelf), it asks none; the analysis mesh (the verdict's), the verdict and the exact
// result are the same either way, and the STL is meshed by its own export request, as on main. Should Auto stop expecting
// the rays for a result that came with no view mesh (a part the rays do not draw, a part judged too slow here, a context
// the GPU dropped, previewed values beside the part), the view mesh is asked once, by sending the same document again:
// the model's cache makes that a mesh, not a build. The editor (main.tsx) only calls this; it decides nothing itself.
import type { QualityOverride } from "../src/index.js";

/** The request's quality where Auto expects the rays to draw: no view mesh, and so no exact part carried with one. */
export const NO_VIEW_MESH : QualityOverride = Object.freeze( { meshes : Object.freeze( { view : null, brep : false } ) } );

/** How many of the latest requests' choices are kept (the editor keeps the records of its 20 latest requests too). */
const KEPT_REQUESTS = 20;

/** The readout's line for a result that came with no view mesh because the rays draw it (D-09). */
export const RAYS_NO_VIEW_MESH = "Drawn by rays from the exact formulas: no view mesh is made; the STL is meshed from the exact faces when asked.";

/** What `AutoView` reads of the rays' feed (`RaysFeed.expects`). */
export interface AutoExpects {
    expects( shelf : boolean, output? : string ) : boolean;
}

/**
 * The view mesh under Auto, request by request: which requests ask none (`request`), and whether the result shown must
 * have it asked now (`ask`, once per result).
 */
export class AutoView {
    // the requests sent with no view mesh, and those whose view mesh was asked since, by seq
    private readonly meshless = new Set<number>();
    private readonly asked = new Set<number>();

    /** @param feed the rays' feed, which says whether Auto expects the rays to draw an output or the shelf */
    constructor( private readonly feed : AutoExpects ) {}

    /**
     * The quality an evaluate request takes: `NO_VIEW_MESH` where Auto expects the rays to draw what it asks, else none
     * (the view's own profile, today's view mesh).
     *
     * @param seq the request's seq
     * @param shelf whether it asks the shelf
     * @param output the output it asks (undefined for the document's own)
     */
    request( seq : number, shelf : boolean, output? : string ) : QualityOverride | undefined {
        for (const k of this.meshless) if (k < seq - KEPT_REQUESTS) { this.meshless.delete( k ); this.asked.delete( k ); }
        if (!this.feed.expects( shelf, output )) return undefined;
        this.meshless.add( seq );
        return NO_VIEW_MESH;
    }

    /** Whether the result of request `seq` came with no view mesh, by Auto's choice. */
    withoutViewMesh( seq : number ) : boolean {
        return this.meshless.has( seq );
    }

    /**
     * Whether the view mesh of the result shown must be asked now: it came with none, Auto no longer expects the rays to
     * draw it, and it was not asked already (once per result: a view mesh that cannot be built is not asked in a loop).
     * True marks it asked; the caller then sends the document again.
     *
     * @param seq the seq of the result shown (null: none)
     * @param shelf whether it is the shelf's
     * @param output the output it is of
     */
    ask( seq : number | null, shelf : boolean, output? : string ) : boolean {
        if (seq == null || !this.meshless.has( seq ) || this.asked.has( seq ) || this.feed.expects( shelf, output )) return false;
        this.asked.add( seq );
        return true;
    }
}
