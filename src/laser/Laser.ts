import { ProfilePath, ProfileSpec } from "../solid/Extrusion.js";
import { ProfileOffset } from "../solid/ProfileOffset.js";

// The significant decimal digits of a double: the most an error message shows of a length.
const DOUBLE_DIGITS = 17;
// How ProfileOffset words an offset that is larger than a feature of the path (src/solid/ProfileOffset.ts).
const FEATURE_REFUSED = /larger than a feature of the profile/;

/**
 * A feature of a profile no wider than the laser's kerf (#690): a gap (a hole, a slot, a notch in the outer path) the beam
 * cannot enter, so it cannot be cut as drawn. It names the path, gives the feature's narrowest width and by how much it
 * falls short of the kerf. Known limit: a step or a chamfer shorter than about the kerf, at a concave corner, is refused
 * the same way, as a feature that wide, though the exact cut path exists (see `Laser`).
 */
export class KerfError extends Error {
    /** The path whose gap is too narrow: its `name`, or "the outer path", or "hole k" (k from 0). */
    public readonly path : string;
    /** The feature's narrowest width: twice the largest offset the path takes, to within the call's `tol`. */
    public readonly width : number;
    /** The kerf asked for. */
    public readonly kerf : number;
    /** By how much the gap is too narrow: `kerf - width`. */
    public readonly short : number;

    public constructor( path : string, width : number, kerf : number, digits : number ) {
        const show = (x : number) : string => String( Number( x.toFixed( digits ) ) );
        super( `Laser.kerf: ${path} has a feature ${show( width )} wide at its narrowest, no wider than the kerf ${show( kerf )} (short by ${show( kerf - width )}): a gap the beam cannot enter, or a step or chamfer shorter than about the kerf, which the offset cannot pass yet` );
        this.name = "KerfError";
        this.path = path;
        this.width = width;
        this.kerf = kerf;
        this.short = kerf - width;
    }
}

/**
 * The cut path of a profile for a laser of the given kerf: the region grown by kerf / 2, each path keeping its name
 * (and a circle its id; the ids of a path's segments are not kept, since the offset adds and trims segments). Cubics
 * are offset within `tol`, and a refused feature's width is found within it. A kerf of 0 returns the profile. Throws a
 * `KerfError` for a feature no wider than the kerf (see `Laser` for its known limit).
 */
function cutPath( profile : ProfileSpec, kerf : number, tol : number ) : ProfileSpec {
    if (!(kerf >= 0) || !isFinite( kerf )) throw new Error( "Laser.kerf: the kerf is a length, 0 or more" );
    if (!(tol > 0) || !isFinite( tol )) throw new Error( "Laser.kerf: the tolerance is a positive length" );
    if (kerf == 0) return profile;
    const d = kerf / 2;
    const holes = profile.holes ?? [];
    // Each path on its own first, so that the one too narrow is named. A hole shrinks as the region grows, which is
    // the region inside the hole shrunk: the hole is offset as an outer path, by -d.
    const paths = [{ path : profile.outer, outer : true, what : label( profile.outer, "the outer path" ) }]
        .concat( holes.map( (h, k) => ({ path : h, outer : false, what : label( h, `hole ${String( k )}` ) }) ) );
    for (const p of paths) if (!fits( p.path, p.outer, d, tol ))
        throw new KerfError( p.what, width( p.path, p.outer, d, tol ), kerf, digits( tol ) );
    // Then the whole region, with every path's offset known to exist. Growing a region moves its paths apart (the
    // outer one out, the holes in), so they cannot run into each other, and no hole is dropped.
    const cut = ProfileOffset.region( profile, d, tol );
    if (cut == null || (cut.holes ?? []).length != holes.length) throw new Error( "Laser.kerf: the offset lost a path that offset alone" );
    const outer = named( cut.outer, profile.outer );
    const inner = (cut.holes ?? []).map( (h, k) => named( h, holes[k] ?? h ) );
    return inner.length > 0 ? { outer : outer, holes : inner } : { outer : outer };
}

// The path's name in an error: its own name, quoted, or where it stands in the profile.
function label( path : ProfilePath, where : string ) : string {
    return path.name != null ? `the path "${path.name}" (${where})` : where;
}

// Whether one path survives an offset of s: the outer path grown by s (its notches close), a hole shrunk by s (it
// closes). ProfileOffset returns null for a path that turns over and refuses, with an error that says so, a path whose
// offset is "larger than a feature of the profile" (a segment used up, or the path running into itself); any other error
// (a malformed path) is the caller's and goes on.
function fits( path : ProfilePath, outer : boolean, s : number, tol : number ) : boolean {
    try {
        return ProfileOffset.region( { outer : path }, outer ? s : -s, tol ) != null;
    } catch (e) {
        if (e instanceof Error && FEATURE_REFUSED.test( e.message )) return false;
        throw e;
    }
}

// The narrowest width of a path's feature: twice the largest offset the path takes. A circular hole's is its
// diameter, exactly; otherwise the offset is bisected in [0, d], where 0 fits and d does not, until the width is
// known within tol (the offset within tol / 2).
function width( path : ProfilePath, outer : boolean, d : number, tol : number ) : number {
    if (path.kind == "circle" && !outer) return 2 * path.r;
    let lo = 0, hi = d;
    while (hi - lo > tol / 2) {
        const mid = (lo + hi) / 2;
        if (fits( path, outer, mid, tol )) lo = mid; else hi = mid;
    }
    return lo + hi;
}

// The decimals that show a length known within tol: the first power of ten down to tol (at most a double's 17
// significant digits, for a tol of 1e-17 or below).
function digits( tol : number ) : number {
    let k = 0;
    for (let t = tol; t < 1 && k < DOUBLE_DIGITS; t *= 10) k++;
    return k;
}

// An offset path with the drawn path's name, and a circle's id (an offset circle is the same side, moved).
function named( cut : ProfilePath, drawn : ProfilePath ) : ProfilePath {
    if (cut.kind == "circle") {
        const id = drawn.kind == "circle" ? drawn.id : undefined;
        return { ...cut, ...(id != null ? { id : id } : {}), ...(drawn.name != null ? { name : drawn.name } : {}) };
    }
    return drawn.name != null ? { ...cut, name : drawn.name } : cut;
}

/**
 * Laser cutting on exact profiles (#380). The first step, kerf compensation (#690): the path the beam's centre follows so
 * that the part comes out as drawn.
 *
 * A laser burns away a line `kerf` wide, centred on the path it follows. Cut on the drawn outline, a part comes out kerf / 2
 * too small all round and a hole kerf / 2 too big. The cut path is therefore the profile's region grown by kerf / 2: the
 * outer path moves out and the holes shrink, through `ProfileOffset.region` (Tiller and Hanson, "Offsets of
 * two-dimensional profiles", IEEE Computer Graphics and Applications 4(9), 1984, for cubics). Lines stay lines at kerf / 2
 * from the drawn ones and arcs and circles keep their centres, exactly; the part's convex corners come out as arcs of
 * radius kerf / 2 round the drawn corner, which is the shape the round beam cuts anyway, and the hole's corners stay sharp.
 *
 * What is refused, never changed silently: a gap narrower than the kerf (a hole, a slot, or a notch cut into the outer
 * path), which the beam cannot enter. A hole that would close up is not dropped, as `ProfileOffset.region` drops it when
 * growing a region: it is refused with a `KerfError` that names it and says by how much it is too narrow. A part is never
 * too thin for the kerf: the cut path moves away from the material, so a thin web or tab is cut as drawn (the beam's heat
 * on it is a matter for the fits of #693).
 *
 * Limits: one profile at a time, of one outer path and its holes; a gap's width is found by bisection on the offset that
 * closes it, to within `tol`; cubics are offset within `tol` (`ProfileOffset`). A gap exactly as wide as the kerf is
 * refused (its cut path would be a line). A step or a chamfer shorter than about the kerf at a concave corner is refused as
 * a feature that wide: `ProfileOffset` throws when the offset uses such a segment up, where the exact offset drops the
 * segment and meets its neighbours. That is the way to fix it, in `ProfileOffset` (#699).
 */
export const Laser = Object.freeze( { kerf : cutPath } );
