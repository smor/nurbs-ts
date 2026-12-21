import { ProfilePath, ProfileSpec } from "../solid/Extrusion.js";
import { ProfileOffset } from "../solid/ProfileOffset.js";

// The significant decimal digits of a double: the most an error message shows of a length.
const DOUBLE_DIGITS = 17;

/**
 * A gap of a profile narrower than the laser's kerf (#690): the beam is wider than the gap, so the gap cannot be cut as
 * drawn. It names the path, measures the gap's narrowest width and says by how much it falls short.
 */
export class KerfError extends Error {
    /** The path whose gap is too narrow: its `name`, or "the outer path", or "hole k" (k from 0). */
    public readonly path : string;
    /** The gap's narrowest width, measured on the profile to within the call's `tol`. */
    public readonly width : number;
    /** The kerf asked for. */
    public readonly kerf : number;
    /** By how much the gap is too narrow: `kerf - width`. */
    public readonly short : number;

    public constructor( path : string, width : number, kerf : number, digits : number ) {
        const show = (x : number) : string => String( Number( x.toFixed( digits ) ) );
        super( `Laser.kerf: ${path} is ${show( width )} wide at its narrowest, ${show( kerf - width )} too narrow for a kerf of ${show( kerf )}` );
        this.name = "KerfError";
        this.path = path;
        this.width = width;
        this.kerf = kerf;
        this.short = kerf - width;
    }
}

/**
 * The cut path of a profile for a laser of the given kerf: the region grown by kerf / 2, each path keeping its name
 * (and a circle its id). Cubics are offset within `tol`, a gap's width is measured within it. A kerf of 0 returns the
 * profile. Throws a `KerfError` for a gap narrower than the kerf.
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

// Whether the gap of one path survives an offset of s: the outer path grown by s (its notches close), a hole shrunk
// by s (it closes). ProfileOffset refuses a path that runs into itself and returns null for one that turns over.
function fits( path : ProfilePath, outer : boolean, s : number, tol : number ) : boolean {
    try {
        return ProfileOffset.region( { outer : path }, outer ? s : -s, tol ) != null;
    } catch {
        return false;
    }
}

// The narrowest width of a path's gap: twice the largest offset that leaves it open. A circular hole's is its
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
 * closes it, to within `tol`; cubics are offset within `tol` (`ProfileOffset`).
 */
export const Laser = Object.freeze( { kerf : cutPath } );
