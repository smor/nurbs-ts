import { NurbsCurveData, Point } from "../core/Data.js";
import { Fdlibm } from "../core/Fdlibm.js";
import { Eval } from "../eval/Eval.js";
import { Modify } from "../eval/Modify.js";
import { Extrusion, ProfilePath, ProfilePoint, ProfileSpec } from "../solid/Extrusion.js";

/** How `Svg.profiles` lays out the drawing. */
export interface SvgOptions {
    /** A margin round the drawing, in mm (default 0). */
    margin? : number;
    /**
     * The names of the profiles, when several are written: each path's id is `{name}.{path's name}`. By default
     * `profile0`, `profile1`, ...; a single profile's paths are named by their own names alone (`outer`, `hole0`).
     */
    names? : Array<string>;
}

/** An SVG file, and how far its curves are from the exact ones. */
export interface SvgDocument {
    /** The file's text. */
    svg : string;
    /** The largest distance, in mm, between a curve written approximately and the exact curve; 0 when all are exact. */
    error : number;
}

/** Path data (the `d` attribute) for one curve or one path, with its bounding box in the model's coordinates. */
export interface SvgPathData {
    /** The commands, coordinates in mm with y negated (see `Svg`). */
    d : string;
    /** The largest distance, in mm, between what is written approximately and the exact curve; 0 when all is exact. */
    error : number;
    /** [x0, y0, x1, y1], in the model's coordinates (y up): exact for lines, arcs and polynomial Béziers, else the box of the control points. */
    box : [number, number, number, number];
}

/** An id of a path, or the name of a profile: letters, digits, `_` and `-` (the same rule as `Extrusion`'s ids). */
const SVG_NAME = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/;

/**
 * The deepest split of a curve that is approximated by cubic Béziers: 2^24 pieces, far past any tolerance that a
 * drawing in millimetres can ask for. A curve that is not within the tolerance by then is written as it stands, and
 * the error says by how much.
 */
const MAX_SPLITS = 24;

/**
 * The most cubic Béziers that one Bézier piece of a curve is approximated by. A tolerance below what rounding allows
 * at the curve's size would otherwise split every branch down to MAX_SPLITS; past this count the pieces left are
 * written as they stand, and the error says by how much.
 */
const MAX_PIECES = 4096;

/** How many interior points of each approximating cubic are compared with the exact curve. */
const ERROR_SAMPLES = 16;

/**
 * The longest semi-axis of an ellipse arc written as `A`, as a multiple of its chord. Past it the conic is nearly a
 * parabola (its middle weight rounds close to 1), its radii run to 1e9 and beyond, and a reader's rounding of them
 * moves the arc further than any tolerance: it is approximated by cubics instead, with its error measured.
 */
const ELLIPSE_MAX_AXIS = 1e4;

/**
 * The SVG file of one profile, or of several: one `<path>` per path of each profile, closed, with no fill.
 *
 * @param list a profile or a list of them, in mm
 * @param tol the distance, in mm, within which a curve that no SVG command holds exactly is approximated
 * @param options a margin, and the profiles' names
 */
function profiles( list : ProfileSpec | Array<ProfileSpec>, tol : number, options : SvgOptions = {} ) : SvgDocument {
    const all = Array.isArray( list ) ? list : [list];
    if (all.length == 0) throw new Error( "Svg: there is no profile to write" );
    const margin = options.margin ?? 0;
    if (!(margin >= 0) || !isFinite( margin )) throw new Error( "Svg: the margin is a number of mm, 0 or more" );
    const names = options.names;
    if (names != null && names.length != all.length)
        throw new Error( `Svg: ${String( names.length )} names are given for ${String( all.length )} profiles` );
    const out : Array<string> = [];
    const ids = new Set<string>();
    const box = new Box();
    let error = 0;
    all.forEach( (profile, k) => {
        const given = names == null ? undefined : item( names, k );
        const prefix = given ?? (all.length > 1 ? "profile" + String( k ) : null);
        if (prefix != null && !SVG_NAME.test( prefix )) throw new Error( `Svg: the profile name "${prefix}" holds characters other than letters, digits, _ and -` );
        const paths = [{ path : profile.outer, name : "outer" }].concat( (profile.holes ?? []).map( (h, i) => ({ path : h, name : "hole" + String( i ) }) ) );
        for (const p of paths) {
            const own = p.path.name ?? p.name;
            const id = prefix == null ? own : prefix + "." + own;
            if (ids.has( id )) throw new Error( `Svg: two paths have the id "${id}"; give the paths or the profiles other names` );
            ids.add( id );
            const data = path( p.path, tol, p.name );
            error = Math.max( error, data.error );
            box.add( data.box[0], data.box[1] ); box.add( data.box[2], data.box[3] );
            out.push( `<path id="${id}" d="${data.d}"/>` );
        }
    } );
    const [x0, y0, x1, y1] = box.get();
    const w = x1 - x0 + 2 * margin, h = y1 - y0 + 2 * margin;
    const svg = [
        `<?xml version="1.0" encoding="UTF-8"?>`,
        `<svg xmlns="http://www.w3.org/2000/svg" version="1.1" width="${number( w )}mm" height="${number( h )}mm" viewBox="${number( x0 - margin )} ${number( -y1 - margin )} ${number( w )} ${number( h )}">`,
        `<g fill="none" stroke="#000000" stroke-width="0.1">`,
        ...out,
        `</g>`,
        `</svg>`,
        "" ].join( "\n" );
    return { svg : svg, error : error };
}

/**
 * The path data of one closed path of a profile, from its start: a line as `L`, an arc as one `A`, a cubic as `C`,
 * a spline as its Béziers (`Svg.curve`), a circle as two half-circle `A`s from its point at angle 0; then `Z`. The
 * path is checked as `Extrusion` checks it, and written in the order its segments are given.
 *
 * @param p the path, in mm
 * @param tol the distance, in mm, within which a curve that no SVG command holds exactly is approximated
 * @param name what the error messages call the path (default "path")
 */
function path( p : ProfilePath, tol : number, name : string = "path" ) : SvgPathData {
    checkTol( tol );
    // the same checks as an extrusion's, and the exact curves of its splines
    const pieces = Extrusion.pieces( p, name );
    const box = new Box();
    if (p.kind == "circle") {
        const [cx, cy] = p.center, r = p.r;
        const a : ProfilePoint = [cx + r, cy], b : ProfilePoint = [cx - r, cy];
        box.add( cx - r, cy - r ); box.add( cx + r, cy + r );
        // counter-clockwise in the model, so clockwise (sweep 0) once y is negated
        const half = (to : ProfilePoint) => `A ${number( r )} ${number( r )} 0 0 0 ${xy( to )}`;
        return { d : `M ${xy( a )} ${half( b )} ${half( a )} Z`, error : 0, box : box.get() };
    }
    let at : ProfilePoint = p.start;
    box.add( at[0], at[1] );
    const out = [`M ${xy( at )}`];
    let error = 0;
    p.segments.forEach( (s, k) => {
        // the last segment ends at the start exactly, as in the extrusion
        const to : ProfilePoint = k == p.segments.length - 1 ? p.start : s.to;
        if (s.type == "line") {
            out.push( `L ${xy( to )}` );
            box.add( to[0], to[1] );
        } else if (s.type == "arc") {
            out.push( arc( at, s.via, to, box ) );
        } else if (s.type == "cubic") {
            out.push( `C ${xy( s.c1 )} ${xy( s.c2 )} ${xy( to )}` );
            bezierBox( [at, s.c1, s.c2, to], box );
        } else {
            const piece = item( pieces, k );
            if (piece == null) throw new Error( `Svg: ${name}: segment ${String( k )} has no curve` );
            const c = curve( piece.curve, tol );
            // its commands after the `M` (its first point is `at`, written already), the last point written from the
            // spec's floats
            const words = c.d.split( " " ).slice( 3, -2 );
            out.push( words.join( " " ) + " " + xy( to ) );
            error = Math.max( error, c.error );
            box.add( c.box[0], c.box[1] ); box.add( c.box[2], c.box[3] );
        }
        at = to;
    } );
    out.push( "Z" );
    return { d : out.join( " " ), error : error, box : box.get() };
}

/**
 * The path data of a planar NURBS curve (in the plane z = 0 when it has three coordinates): `M` at its start, then
 * one command for each of its Bézier pieces: `L` for a line, `Q` or `C` for a polynomial quadratic or cubic (a
 * rational quadratic whose weights make it a parabola is one), `A` for an arc of a circle or an ellipse (a rational
 * quadratic with its normalised middle weight below 1). Any other piece (a hyperbola, a rational curve that is not a
 * conic, a degree above 3) is approximated by cubic Béziers that match its ends and its end tangents (Hermite),
 * split in half until each one is within `tol` of the curve at the same parameters, measured at 16 points. So is an
 * ellipse so flat that its semi-axis passes 10^4 times its chord (a weight that rounds near a parabola's), whose
 * radii no reader would round well. A quadratic whose middle point is within `tol` of its chord is written `L`, and
 * a curve with three coordinates must lie within `tol` of the plane z = 0.
 *
 * The ellipse of a rational quadratic Bézier (P0, P1, P2) with end weights 1 and middle weight w < 1 has its centre
 * at C = (M - w² P1) / (1 - w²), where M is the middle of P0 P2, and the conjugate semi-diameters
 * u = w (P1 - M) / (1 - w²) and v = (P2 - P0) / (2 sqrt(1 - w²)); the arc runs over angles -φ to φ with cos φ = w
 * (Lee, "Rational Bézier representation for conics", in Farin (ed.), Geometric Modeling: Algorithms and New
 * Trends, SIAM, 1987). Its axes are the singular values of [u v].
 *
 * @param c the curve, in mm
 * @param tol the distance, in mm, within which a piece that no SVG command holds exactly is approximated
 */
function curve( c : NurbsCurveData, tol : number ) : SvgPathData {
    checkTol( tol );
    const first = item( c.controlPoints, 0 );
    if (first == null) throw new Error( "Svg: a curve has control points" );
    const dim = first.length;
    if (dim != 3 && dim != 4) throw new Error( "Svg: a curve has points (x, y) or (x, y, z)" );
    for (const hp of c.controlPoints) {
        const w = item( hp, dim - 1 ) ?? Number.NaN;
        if (!(w > 0) || !isFinite( w )) throw new Error( "Svg: a curve's weights are positive" );
        if (dim == 4 && Math.abs( (item( hp, 2 ) ?? 0) / w ) > tol) throw new Error( "Svg: a curve lies in the plane z = 0" );
    }
    const plane = (hp : Point) : ProfilePoint => { const w = item( hp, dim - 1 ) ?? 1; return [(item( hp, 0 ) ?? 0) / w, (item( hp, 1 ) ?? 0) / w]; };
    const out = [`M ${xy( plane( first ) )}`];
    const box = new Box();
    let error = 0;
    for (const b of Modify.decomposeCurveIntoBeziers( c )) {
        const pts = b.controlPoints.map( plane );
        const ws = b.controlPoints.map( hp => item( hp, dim - 1 ) ?? 1 );
        const w0 = item( ws, 0 ) ?? 1, w2 = item( ws, -1 ) ?? 1;
        const rational = ws.some( w => w != w0 );
        const p0 = item( pts, 0 ) ?? [0, 0], last = item( pts, -1 ) ?? [0, 0];
        if (b.degree == 1) {
            out.push( `L ${xy( last )}` );
            bezierBox( pts, box );
            continue;
        }
        if (!rational && b.degree <= 3) {
            out.push( (b.degree == 2 ? "Q " : "C ") + pts.slice( 1 ).map( xy ).join( " " ) );
            bezierBox( pts, box );
            continue;
        }
        if (b.degree == 2) {
            const p1 = item( pts, 1 ) ?? [0, 0], w1 = item( ws, 1 ) ?? 1;
            const w = w1 / Math.sqrt( w0 * w2 );
            const ex = last[0] - p0[0], ey = last[1] - p0[1], chord = Fdlibm.hypot( ex, ey );
            // the curve lies in the triangle of its points (its weights are positive), so it is within the middle
            // point's distance of the segment p0 p2 (not of its line: past an end, the curve doubles back)
            const along = chord > 0 ? Math.min( 1, Math.max( 0, ((p1[0] - p0[0]) * ex + (p1[1] - p0[1]) * ey) / (chord * chord) ) ) : 0;
            const bulge = Fdlibm.hypot( p1[0] - p0[0] - along * ex, p1[1] - p0[1] - along * ey );
            if (bulge <= tol) {
                // its three points on a line, within tol: a segment
                out.push( `L ${xy( last )}` );
                error = Math.max( error, bulge );
                for (const q of pts) box.add( q[0], q[1] );
                continue;
            }
            if (w == 1) {
                // a parabola: the polynomial Bézier on the same points
                out.push( `Q ${xy( p1 )} ${xy( last )}` );
                bezierBox( pts, box );
                continue;
            }
            const written = w < 1 ? ellipse( p0, p1, last, w ) : null;
            if (written != null && written.axis <= ELLIPSE_MAX_AXIS * chord) {
                out.push( written.command );
                for (const q of pts) box.add( q[0], q[1] );
                continue;
            }
        }
        // no SVG command holds it: cubic Béziers within tol
        const at = (u : number) : ProfilePoint => { const q = Eval.rationalCurvePoint( b, u ); return [item( q, 0 ) ?? 0, item( q, 1 ) ?? 0]; };
        const tangent = (u : number) : ProfilePoint => { const d = item( Eval.rationalCurveDerivatives( b, u, 1 ), 1 ) ?? [0, 0]; return [item( d, 0 ) ?? 0, item( d, 1 ) ?? 0]; };
        // the Hermite cubic over [u0, u1] and its largest distance from the curve at the same parameters
        interface Span { u0 : number, u1 : number, q0 : ProfilePoint, q1 : ProfilePoint, q2 : ProfilePoint, q3 : ProfilePoint, e : number, depth : number }
        const fit = (u0 : number, u1 : number, q0 : ProfilePoint, q3 : ProfilePoint, depth : number) : Span => {
            const h = (u1 - u0) / 3, d0 = tangent( u0 ), d1 = tangent( u1 );
            const q1 : ProfilePoint = [q0[0] + h * d0[0], q0[1] + h * d0[1]], q2 : ProfilePoint = [q3[0] - h * d1[0], q3[1] - h * d1[1]];
            let e = 0;
            for (let i = 1; i <= ERROR_SAMPLES; i++) {
                const t = i / (ERROR_SAMPLES + 1), s = 1 - t;
                const q = at( u0 + t * (u1 - u0) );
                const x = s * s * s * q0[0] + 3 * s * s * t * q1[0] + 3 * s * t * t * q2[0] + t * t * t * q3[0];
                const y = s * s * s * q0[1] + 3 * s * s * t * q1[1] + 3 * s * t * t * q2[1] + t * t * t * q3[1];
                e = Math.max( e, Fdlibm.hypot( x - q[0], y - q[1] ) );
            }
            return { u0, u1, q0, q1, q2, q3, e, depth };
        };
        // halved level by level, so that the pieces stay even when MAX_PIECES stops the splitting
        let spans = [fit( item( b.knots, 0 ) ?? 0, item( b.knots, -1 ) ?? 1, p0, last, 0 )];
        for (let split = true; split;) {
            split = false;
            const next : Array<Span> = [];
            spans.forEach( (sp, i) => {
                // (the pieces there would be after this split: those made so far, this one's two, those still to see)
                if (sp.e > tol && sp.depth < MAX_SPLITS && next.length + 2 + (spans.length - i - 1) <= MAX_PIECES) {
                    const um = 0.5 * (sp.u0 + sp.u1), qm = at( um );
                    next.push( fit( sp.u0, um, sp.q0, qm, sp.depth + 1 ), fit( um, sp.u1, qm, sp.q3, sp.depth + 1 ) );
                    split = true;
                } else next.push( sp );
            } );
            spans = next;
        }
        for (const sp of spans) {
            error = Math.max( error, sp.e );
            out.push( `C ${xy( sp.q1 )} ${xy( sp.q2 )} ${xy( sp.q3 )}` );
            for (const q of [sp.q0, sp.q1, sp.q2, sp.q3]) box.add( q[0], q[1] );
        }
    }
    return { d : out.join( " " ), error : error, box : box.get() };
}

/**
 * A number as the shortest decimal that reads back as the same float (JavaScript's own conversion, at most 17
 * significant digits), written out without an exponent, which some SVG readers refuse; -0 is written 0.
 */
function number( x : number ) : string {
    if (!isFinite( x )) throw new Error( `Svg: ${String( x )} is not a finite number` );
    if (x == 0) return "0";
    const s = String( x );
    const m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec( s );
    if (m == null) return s;
    const sign = item( m, 1 ) ?? "", digits = (item( m, 2 ) ?? "") + (item( m, 3 ) ?? ""), point = 1 + Number( item( m, 4 ) );
    if (point <= 0) return sign + "0." + "0".repeat( -point ) + digits;
    if (point >= digits.length) return sign + digits + "0".repeat( point - digits.length );
    return sign + digits.slice( 0, point ) + "." + digits.slice( point );
}

/**
 * SVG export of exact planar curves and profiles (#329), for laser cutting, documentation and other tools.
 *
 * Each curve leaves as the SVG command that holds it exactly: a segment as `L`, a circle or ellipse arc as `A`, a
 * quadratic or cubic Bézier (a parabola is one) as `Q` or `C`. A spline is split into its Béziers. Only a curve that
 * no SVG command holds (a hyperbola, a rational curve that is not a conic, a degree above 3) is approximated, by cubic
 * Béziers within a named tolerance, and the distance found is reported.
 *
 * Coordinates are millimetres. SVG's y axis points down, the model's up: every point is written as (x, -y), and the
 * `viewBox` is the model's box with y negated, so the drawing is the right way up and a reader recovers the model's
 * floats by negating y (a negation is exact, a shift would not be). Numbers are written with the shortest decimal that
 * reads back as the same float (at most 17 significant digits, never an exponent), so a round trip finds the same
 * floats. Each path's `id` is its name (`outer`, `hole0`, or the name given to the path). See docs/svg.md.
 */
export const Svg = {
    /** The SVG file of one profile or several. */
    profiles : profiles,
    /** The path data of one closed path of a profile. */
    path : path,
    /** The path data of a planar NURBS curve. */
    curve : curve,
    /** A number as the shortest decimal that reads back as the same float, with no exponent. */
    number : number,
} as const;

// a point (x, y) of the model, written (x, -y)
function xy( p : ProfilePoint ) : string {
    return number( p[0] ) + " " + number( -p[1] );
}

function checkTol( tol : number ) : void {
    if (!(tol > 0) || !isFinite( tol )) throw new Error( "Svg: the tolerance is a positive number of mm" );
}

// an SVG flag
function flag( b : boolean ) : string {
    return b ? "1" : "0";
}

// the arc from a through m to b as one `A` command (the centre as `Extrusion`'s arc finds it), its extreme points
// added to the box
function arc( a : ProfilePoint, m : ProfilePoint, b : ProfilePoint, box : Box ) : string {
    const d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]));
    const s = (p : ProfilePoint) => p[0] * p[0] + p[1] * p[1];
    const cx = (s( a ) * (m[1] - b[1]) + s( m ) * (b[1] - a[1]) + s( b ) * (a[1] - m[1])) / d;
    const cy = (s( a ) * (b[0] - m[0]) + s( m ) * (a[0] - b[0]) + s( b ) * (m[0] - a[0])) / d;
    const r = Fdlibm.hypot( a[0] - cx, a[1] - cy );
    const ccw = d > 0;
    const ang = (p : ProfilePoint) => Fdlibm.atan2( p[1] - cy, p[0] - cx );
    const a0 = ang( a );
    // the angle swept from a to the direction t, in the arc's direction, in (0, 2π]
    const swept = (t : number) => { let x = ccw ? t - a0 : a0 - t; while (x <= 0) x += 2 * Math.PI; while (x > 2 * Math.PI) x -= 2 * Math.PI; return x; };
    const total = swept( ang( b ) );
    box.add( a[0], a[1] ); box.add( b[0], b[1] );
    // the circle's extreme points that the arc passes
    const extremes : Array<ProfilePoint> = [[cx + r, cy], [cx, cy + r], [cx - r, cy], [cx, cy - r]];
    extremes.forEach( (e, q) => { if (swept( q * Math.PI / 2 ) < total) box.add( e[0], e[1] ); } );
    // counter-clockwise in the model is clockwise once y is negated: sweep flag 0
    return `A ${number( r )} ${number( r )} 0 ${flag( total > Math.PI )} ${flag( !ccw )} ${xy( b )}`;
}

// the ellipse arc of the rational quadratic Bézier (p0, p1, p2) with normalised middle weight w in (0, 1), as one
// `A` command (see `curve`), and its longest semi-axis
function ellipse( p0 : ProfilePoint, p1 : ProfilePoint, p2 : ProfilePoint, w : number ) : { command : string, axis : number } {
    const k = 1 - w * w, mx = 0.5 * (p0[0] + p2[0]), my = 0.5 * (p0[1] + p2[1]), q = 1 / (2 * Math.sqrt( k ));
    // [u v] = [[a, b], [c, d]], the conjugate semi-diameters as columns
    const a = w * (p1[0] - mx) / k, c = w * (p1[1] - my) / k, b = (p2[0] - p0[0]) * q, d = (p2[1] - p0[1]) * q;
    // its singular values and the direction of the first (Blinn, "Consider the lowly 2x2 matrix", IEEE Computer
    // Graphics and Applications 16(2), 1996)
    const E = 0.5 * (a + d), F = 0.5 * (a - d), G = 0.5 * (c + b), H = 0.5 * (c - b);
    const Q = Fdlibm.hypot( E, H ), R = Fdlibm.hypot( F, G );
    const angle = 0.5 * (Fdlibm.atan2( G, F ) + Fdlibm.atan2( H, E ));
    // the axis' angle and the direction of travel change sign with y; an arc of one rational piece is under π
    return { command : `A ${number( Q + R )} ${number( Math.abs( Q - R ) )} ${number( -angle * 180 / Math.PI )} 0 ${flag( a * d - b * c < 0 )} ${xy( p2 )}`, axis : Q + R };
}

// a polynomial Bézier of degree 1 to 3's exact box: its ends, and the points where a coordinate's derivative is 0
// (the hull of the control points for a higher degree)
function bezierBox( pts : Array<ProfilePoint>, box : Box ) : void {
    for (const p of [item( pts, 0 ), item( pts, -1 )]) if (p != null) box.add( p[0], p[1] );
    if (pts.length > 4) { for (const p of pts) box.add( p[0], p[1] ); return; }
    const p0 = item( pts, 0 );
    if (pts.length < 3 || p0 == null) return;
    const cubic = pts.length == 4;
    for (const i of [0, 1] as const) {
        const c = (j : number) : number => item( pts, j )?.[i] ?? 0;
        const c0 = c( 0 ), c1 = c( 1 ), c2 = c( 2 ), c3 = c( 3 );
        // the coordinate at t, and its derivative A t² + B t + C (A = 0 for a quadratic)
        const at = (t : number) => { const s = 1 - t; return cubic ? s * s * s * c0 + 3 * s * s * t * c1 + 3 * s * t * t * c2 + t * t * t * c3 : s * s * c0 + 2 * s * t * c1 + t * t * c2; };
        const A = cubic ? 3 * (-c0 + 3 * c1 - 3 * c2 + c3) : 0;
        const B = cubic ? 6 * (c0 - 2 * c1 + c2) : 2 * (c0 - 2 * c1 + c2);
        const C = cubic ? 3 * (c1 - c0) : 2 * (c1 - c0);
        const roots : Array<number> = [];
        if (A == 0) { if (B != 0) roots.push( -C / B ); }
        else {
            const disc = B * B - 4 * A * C;
            if (disc >= 0) {
                // the root of larger magnitude first, then the other from their product: no cancellation
                const r = -0.5 * (B + (B >= 0 ? 1 : -1) * Math.sqrt( disc ));
                if (r != 0) roots.push( r / A, C / r );
                else roots.push( 0 );
            }
        }
        // (an extreme of coordinate i widens the box along i only)
        for (const t of roots) if (t > 0 && t < 1) {
            const v = at( t );
            box.add( i == 0 ? v : p0[0], i == 1 ? v : p0[1] );
        }
    }
}

// an entry of a list, counted from the end when i is negative, or undefined past its ends
function item<T>( a : ReadonlyArray<T>, i : number ) : T | undefined {
    const v : T | undefined = a[i < 0 ? a.length + i : i];
    return v;
}

// a bounding box grown point by point
class Box {
    private x0 = Infinity;
    private y0 = Infinity;
    private x1 = -Infinity;
    private y1 = -Infinity;
    public add( x : number, y : number ) : void {
        this.x0 = Math.min( this.x0, x ); this.y0 = Math.min( this.y0, y );
        this.x1 = Math.max( this.x1, x ); this.y1 = Math.max( this.y1, y );
    }
    public get() : [number, number, number, number] { return [this.x0, this.y0, this.x1, this.y1]; }
}
