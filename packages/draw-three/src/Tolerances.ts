// The drawing adapter's named tolerances (#195). Every length the drawing compares against is here, with what it measures
// (AGENTS.md, "Tolerances"); the shaders' guards against a division by zero are GLSL, in Looks.ts.

/**
 * How close, in millimetres, the two ends of a previewed curve's polyline must lie for the curve to be drawn as closed: with
 * its start dot and no arrowhead (Overlay.ts). The ends of a closed curve are the same point evaluated at both ends of its
 * domain, so they agree far below this; the ends of an open curve lie at least a modelled length apart.
 */
export const CLOSED_TOLERANCE = 1e-6;
