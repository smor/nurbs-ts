// A vessel's half-section as a sketch (#416): the outer wall, the rim, the cavity wall, the floor, the hollow foot and
// the segment along the axis, one closed region in the (r, z) plane, its walls splines through the drawing's points.
// Turned by "Revolve profile", it is the vessel: no Boolean, nothing above the rim.
//
// The sketch has two parameters, H (the height, the rim's top) and D (the widest diameter), and every point is
// dimensioned as a fraction of one of them (its height above the base, its distance from the axis), so a number wired
// into H or D resizes the pot while its section keeps its shape. The values written are the vessel's real size.
//
// `vesselSketch(outer, cavity, foot)` takes the three point lists that `freeform/vessel` took ([r, z] in mm, from the base
// up; the cavity reaching OPEN_MM above the rim, the foot from OPEN_MM below the base, as scripts/aippd-profile.mjs
// writes them) and returns the sketch document. Used by scripts/aippd.mjs and scripts/convert-vessels.mjs.

/** Digits kept in a fraction of H or D: a point lands within 5e-6 of the vessel's size (0.002 mm at 40 cm) of where it
 * was drawn, well under the 0.1 mm the profiles are written to. */
const FRACTION_DIGITS = 5;

/** Parses "r z; r z" into [[r, z], ...], or null for an empty field. */
export function parsePoints( text ) {
    const t = String( text ?? "" ).trim();
    if (t == "") return null;
    // (an empty entry, as after a trailing ";", is left out, as the removed node's reader did)
    return t.split( ";" ).map( p => p.trim() ).filter( p => p != "" ).map( ( p, i ) => {
        const xy = p.split( /[\s,]+/ ).map( Number );
        if (xy.length != 2 || !xy.every( Number.isFinite )) throw new Error( `vessel-sketch: point ${i + 1} ("${p}") is not two numbers "r z"` );
        return xy;
    } );
}

// the radius of a profile at height z, on the straight piece between the two points that bracket it
function radiusAt( pts, z ) {
    for (let i = 1; i < pts.length; i++) {
        const [r0, z0] = pts[i - 1], [r1, z1] = pts[i];
        if ((z0 - z) * (z1 - z) <= 0 && z1 != z0) return r0 + (r1 - r0) * (z - z0) / (z1 - z0);
    }
    throw new Error( `vessel-sketch: the profile does not reach the height ${z}` );
}

/**
 * The sketch of a vessel.
 * @param outer [r, z] from z = 0 to the rim
 * @param cavity [r, z] from the floor to above the rim, or null for a solid shape
 * @param foot [r, z] from below the base to the roof of the hollow foot, or null for a flat base
 */
export function vesselSketch( outer, cavity, foot ) {
    if (outer == null || outer.length < 2) throw new Error( "vessel-sketch: an outer profile has two points or more" );
    const H = outer[outer.length - 1][1];
    const D = 2 * Math.max( ...outer.map( p => p[0] ) );
    const entities = [], constraints = [], at = {};
    // a length as a fraction of a parameter, named by the caller (never told apart by value: H and D can be equal)
    const fr = ( x, name ) => `${+(x / (name == "H" ? H : D)).toFixed( FRACTION_DIGITS )} * ${name}`;
    const point = ( id, r, z ) => { entities.push( { id, kind : "point", at : [+r.toFixed( 2 ), +z.toFixed( 2 )] } ); at[id] = [r, z]; return id; };
    const segment = ( id, from, to ) => entities.push( { id, kind : "segment", from, to } );
    // a point's dimensions: its distance from the axis (r) and its height above the base (z), each when not already
    // held by a merge (on the axis, on the base, or level with a point held)
    const dimR = ( p ) => constraints.push( { kind : "distance", of : [p, "axis_line"], value : fr( at[p][0], "D" ) } );
    const dimZ = ( p ) => constraints.push( { kind : "distance", of : [p, "ground_line"], value : fr( at[p][1], "H" ) } );

    // the anchor: the origin, on the axis at the base; and the two lines every point is dimensioned from, the axis and
    // the ground, as helper segments fixed long and still. (The section's own axis and base can be a few millimetres
    // long: measured from such a short segment's line, a point's distance is ill-conditioned, and a solve after H
    // doubled once turned the whole section over about it.)
    point( "O", 0, 0 ); point( "Z", 0, 100 ); point( "X", 100, 0 );
    entities.push( { id : "axis_line", kind : "segment", from : "O", to : "Z", auxiliary : true },
        { id : "ground_line", kind : "segment", from : "O", to : "X", auxiliary : true } );
    constraints.push( { kind : "fixed", of : ["O"] }, { kind : "fixed", of : ["Z"] }, { kind : "fixed", of : ["X"] } );

    // the hollow foot, cut at the base: its roof on the axis (A), the roof's edge (R), its wall down to the base (F)
    let bottom = "O", baseFrom = "O", footIds = null;
    if (foot != null) {
        const roof = foot[foot.length - 1], r0 = radiusAt( foot, 0 );
        const inside = foot.filter( p => p[1] > 0 && p[1] < roof[1] ).reverse();
        point( "A", 0, roof[1] ); point( "R", roof[0], roof[1] );
        footIds = ["R", ...inside.map( (p, k) => point( `F${k + 1}`, p[0], p[1] ) ), point( "F", r0, 0 )];
        bottom = "A"; baseFrom = "F";
        constraints.push( { kind : "vertical", of : ["O", "A"] }, { kind : "horizontal", of : ["O", "F"] } );
    }

    // the outer wall from the base (B0) to the rim (B<n>)
    const outerIds = outer.map( (p, k) => point( `B${k}`, p[0], k == 0 ? 0 : p[1] ) );
    const rim = outerIds[outerIds.length - 1];

    // the cavity, cut at the rim: from the rim's inner edge (C) down to its floor; its floor's edge joined to the axis
    let top = null, cavityIds = null, floorAxis = null;
    if (cavity != null) {
        const below = cavity.filter( p => p[1] < H );
        const rimInner = radiusAt( cavity, H );
        const down = below.slice().reverse();
        cavityIds = [point( "C", rimInner, H ), ...down.map( (p, k) => point( `C${k + 1}`, p[0], p[1] ) )];
        const floor = down[down.length - 1];
        if (floor[0] > 0) { floorAxis = point( "P", 0, floor[1] ); top = floorAxis; }
        else top = cavityIds[cavityIds.length - 1];
    } else {
        top = point( "P", 0, H );
    }

    // the loop: axis (top -> bottom), [roof, foot wall], base, outer wall, rim, cavity wall, floor
    segment( "axis", top, bottom );
    if (footIds != null) {
        segment( "roof", "A", "R" );
        entities.push( { id : "foot", kind : "spline", through : footIds } );
    }
    segment( "base", baseFrom, outerIds[0] );
    entities.push( { id : "outer", kind : "spline", through : outerIds } );
    if (cavityIds != null) {
        segment( "rim", rim, "C" );
        entities.push( { id : "cavity", kind : "spline", through : cavityIds } );
        if (floorAxis != null) segment( "floor", cavityIds[cavityIds.length - 1], floorAxis );
    } else {
        segment( "rim", rim, top );
    }

    // what holds each point
    constraints.push( { kind : "vertical", of : ["axis"] }, { kind : "horizontal", of : ["base"] } );
    if (footIds != null) constraints.push( { kind : "horizontal", of : ["roof"] }, { kind : "distance", of : ["A", "ground_line"], value : fr( at.A[1], "H" ) } );
    if (cavityIds != null) {
        constraints.push( { kind : "horizontal", of : ["rim"] } );
        if (floorAxis != null) constraints.push( { kind : "horizontal", of : ["floor"] } );
    } else constraints.push( { kind : "horizontal", of : ["rim"] } );
    // radii
    for (const p of [...(footIds ?? []), ...outerIds, ...(cavityIds ?? [])]) if (at[p][0] > 0) dimR( p );
    // heights: every point not levelled by a horizontal (R by the roof, C by the rim, F and B0 by the base); P, on the
    // axis, is levelled by the floor, or by the rim when there is no cavity, so it needs none either
    const levelled = new Set( ["R", "C", footIds ? "F" : null, outerIds[0]] );
    for (const p of [...(footIds ?? []), ...outerIds, ...(cavityIds ?? [])]) if (!levelled.has( p )) dimZ( p );
    return { sketch : 1, params : { H : +H.toFixed( 4 ), D : +D.toFixed( 4 ) }, requireFull : true, entities, constraints };
}

// Five-point Gauss–Legendre nodes and weights on [−1, 1]: exact for polynomials up to degree 9.
const GAUSS = [[-0.906179845938664, 0.2369268850561891], [-0.5384693101056831, 0.4786286704993665], [0, 0.5688888888888889],
    [0.5384693101056831, 0.4786286704993665], [0.906179845938664, 0.2369268850561891]];

/**
 * The volume a closed (r, z) loop sweeps turning about the axis, by Green's theorem: V = |∮ π r² dz| (Pappus). On a
 * segment the integral is a cubic in closed form; on a cubic spline, r(t)² z'(t) is a polynomial of degree 8 on each knot
 * span, so five-point Gauss–Legendre gives it exactly (to rounding). `pieces` are a region loop's pieces
 * (packages/sketch, sketchRegions), `curveOf` the spline's curve (`splineCurve`), `derivs` the kernel's
 * `Eval.rationalCurveDerivatives`.
 */
export function turnedVolume( pieces, curveOf, derivs ) {
    let s = 0;
    for (const p of pieces) s += p.kind == "segment" ? segmentTerm( p.from, p.to ) : curveTerm( curveOf( p.shape ), derivs );
    return Math.abs( s );
}
function segmentTerm( p, q ) { return Math.PI * (q[1] - p[1]) * (p[0] * p[0] + p[0] * q[0] + q[0] * q[0]) / 3; }
function curveTerm( c, derivs ) {
    const ks = [...new Set( c.knots )];
    let s = 0;
    for (let i = 1; i < ks.length; i++) {
        const a = ks[i - 1], b = ks[i];
        for (const [x, w] of GAUSS) {
            const d = derivs( c, (a + b) / 2 + (b - a) / 2 * x, 1 );
            s += w * (b - a) / 2 * Math.PI * d[0][0] * d[0][0] * d[1][1];
        }
    }
    return s;
}

/**
 * What a vessel's cavity holds, filled to the rim (mm³): the room between its cavity wall and the axis, from the floor to
 * the rim's height, from a solved sketch's cavity spline (its first point at the rim, its last on the floor). 0 for a
 * vessel with no cavity.
 */
export function capacityOf( cavity, curveOf, derivs ) {
    if (cavity == null) return 0;
    // the closed loop: the cavity wall from the rim down, the floor in to the axis, the axis up, the rim's level out. Only
    // the wall adds to the integral of pi r^2 dz: the floor and the rim's level are horizontal (dz = 0), the axis has r = 0
    return Math.abs( curveTerm( curveOf( cavity ), derivs ) );
}
