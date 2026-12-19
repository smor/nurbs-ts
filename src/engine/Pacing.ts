import { Quality } from "./Quality.js";
import type { QualityProfile } from "./Quality.js";

/**
 * Live or on release (the editor's rule since #154, moved here by #476 so that every page that drives an engine uses
 * it): from the median of the last few build times, builds run live while a gesture lasts when they are quick, and only
 * on release when they are slow. Hysteresis between the two thresholds keeps it from flipping at the boundary, as a
 * level of detail does between its distances. Decide at the start of a gesture (`live`), not during it.
 */
export class Pacing {

    private readonly times : Array<number> = [];
    private liveNow = true;

    /** @param rule the thresholds and the window (default: the `editing` profile's) */
    public constructor( private readonly rule : QualityProfile["pacing"] = Quality.PROFILES.editing.pacing ) {}

    /**
     * Notes the time of a build that finished.
     *
     * @param ms the build's time, in ms
     */
    public note( ms : number ) : void {
        this.times.push( ms );
        while (this.times.length > this.rule.window) this.times.shift();
        const m = this.typical();
        if (this.liveNow && m > this.rule.releaseAbove) this.liveNow = false;
        else if (!this.liveNow && m < this.rule.liveBelow) this.liveNow = true;
    }

    /** True when builds run live while a gesture lasts; false when they wait for its release. */
    public get live() : boolean {
        return this.liveNow;
    }

    /** The median of the build times noted in the window (the upper one of an even count), or 0 before any. */
    public typical() : number {
        if (this.times.length == 0) return 0;
        return [...this.times].sort( (a, b) => a - b )[Math.floor( this.times.length / 2 )] ?? 0;
    }
}
