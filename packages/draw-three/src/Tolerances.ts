// The drawing adapter's named tolerances (#195). Every length the drawing compares against is here, with what it measures
// (AGENTS.md, "Tolerances"); the shaders' guards against a division by zero are GLSL, in Looks.ts.

/**
 * How close, in millimetres, the two ends of a previewed curve's polyline must lie for the curve to be drawn as closed: with
 * its start dot and no arrowhead (Overlay.ts). The ends of a closed curve are the same point evaluated at both ends of its
 * domain, so they agree far below this; the ends of an open curve lie at least a modelled length apart.
 */
export const CLOSED_TOLERANCE = 1e-6;

/**
 * Where the exact shading (#256) leaves a pixel its mesh normal: at a pole, S_u x S_v squared at or below
 * `EXACT_POLE_SINE2` times |S_u|^2 |S_v|^2 (the tangents' sine squared, so they are parallel to 1e-6), or where one
 * tangent squared is at or below `EXACT_POLE_RATIO2` times the other's (one tangent under a thousandth of the other,
 * near a collapsed edge such as a revolved profile's end on the axis): there the single-precision control points leave
 * the short tangent's direction to rounding, and the normal is not known to better than a degree. The tangents are
 * measured in each patch's own parameters, so a patch a thousand times longer than it is wide (a fillet of radius 1 mm
 * along a single span of about 1.5 m) also keeps its mesh normals, though its normal would be good there.
 */
export const EXACT_POLE_SINE2 = 1e-12;
export const EXACT_POLE_RATIO2 = 1e-6;
