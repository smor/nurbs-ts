# Crossings of plane curves

`Crossings.of(a, b, tol)` (`src/eval/Crossings.ts`, #327) finds where two curves of a plane meet. Sketches (#328
regions, the arrangement and the names of pieces) and the kernel's region Booleans (#186) both use it: there is one
implementation, in `eval`.

## The rule

Two curves are **in contact** wherever they are within `tol` of each other. `tol` is a length in the curves' units,
passed by the caller (for example `1e-6` mm); nothing else is a tolerance. A connected stretch of contact is a **zone**,
and each zone gives exactly one result (one exception below: two ends that are not a corner). The tolerance only defines the zones: results are never merged afterwards at
some multiple of it (as `Intersect.curves` does at `tolerance * 5`).

| Result | When | Example |
|---|---|---|
| `overlap` | the zone holds ends of the curves more than `tol` apart along both curves | two collinear segments; two arcs of one circle; an arc on a circle; two equal circles |
| point, `end` | an end of either curve is in the zone | a T-junction; an arc ending on a line; a shared corner; collinear segments meeting end to end |
| point, `cross` | both curves go on, and the second passes from one side of the first to the other | an X; a line through a circle; a cubic through its inflection tangent |
| point, `touch` | both curves go on, and the second leaves on the side it came from | a line tangent to a circle; two circles touching |

Each point gives its parameter and its position on both curves (`u0`, `point0`, `u1`, `point1`), and names the ends it
holds (`end0`, `end1`: `"start"`, `"end"` or `null`). An end in a zone is reported exactly at that end. An overlap gives
its interval on the first curve (increasing) and the matching interval on the second, and whether they run the same way.
Results are sorted along the first curve, which is the order in which a sketch names repeated crossings
(`a×b#1`, `a×b#2`, proposal §3.4).

### What the rule implies

* A line at distance `d` from the centre of a circle of radius `r` gives two `cross` points when `d < r − tol`, one
  `touch` when `r − tol ≤ d ≤ r + tol`, and nothing beyond. A line dipping into a circle by less than `tol` is a touch,
  because the curves never separate by more than `tol` between the two true crossings.
* Two circles of radii `r0`, `r1` with centres `D` apart: two crossings when `|r0 − r1| + tol < D < r0 + r1 − tol`, a
  touch within `tol` of either bound, nothing outside.
* An end short of a curve by less than `tol` lies on it (`end`); by more, there is no contact.
* Two ends in one zone make one corner point (both `end0` and `end1`) when they are within `tol` of each other. When
  each lies on the other curve but they are farther apart (two segments nearly meeting at an angle), the zone gives
  one `end` point per end, so that every point's `point0` and `point1` stay within `tol`.
* A straight NURBS curve need not run at constant speed: a piece counts as straight only when it follows its chord in
  parameter too (the bound is in `flatness`, `src/eval/Crossings.ts`), so its crossings are found where they are.
* A segment that ends at a shallow angle within `tol` of another gives one `end`, even when the carrier lines cross
  further on: the zone holds the end, so topologically the segment ends on the other.
* A NURBS curve whose two ends are within `tol` is closed: it has no ends, and a zone may run across its seam.

## Curves

| `kind` | Fields | Parameter |
|---|---|---|
| `segment` | `from`, `to` | 0 at `from` to 1 at `to` |
| `circle` | `centre`, `radius` | angle in degrees, counter-clockwise from +x, in [0, 360) |
| `arc` | `centre`, `radius`, `start` (degrees), `sweep` (degrees, negative = clockwise, 0 < \|sweep\| < 360; a whole turn is a `circle`) | degrees turned from the start, 0 to \|sweep\| |
| `nurbs` | `curve` (control points with 2 coordinates, or 3 with z exactly 0; weights > 0) | its own |

Angles go through `Degrees.sinCos`, so an arc's ends are exact at quarter turns. A segment must be longer than `tol`,
and a radius and an arc larger; anything else is refused with a `CrossingError` naming its `reason`: `bad-tolerance`,
`not-finite`, `too-short`, `not-planar`, `bad-weight`, `too-deep`.

## How

* **Segments, circles and arcs: closed form.** Along the first curve, the distance to the second minus `tol` can only
  change sign where the first curve meets the second offset by `±tol`, or the circles of radius `tol` around its ends
  (line ∩ line, line ∩ circle, circle ∩ circle). Between those breakpoints the sign is tested once, and the zones follow.
  So the counts above are exact consequences of the rule, up to round-off in the last bits of the breakpoints. The
  point of a `cross` is the intersection of the two carriers (on both curves to about 1e-16); the point of a `touch` is
  where the curves run parallel (the foot of the centre on a line, the line of centres for two circles).
* **NURBS (and a primitive paired with one).** The curves are cut into Bézier pieces, and pairs of pieces whose
  control-point boxes come within `tol` are halved (de Casteljau, in homogeneous coordinates) until both are straight to
  `tol · CROSSING_FLATNESS` (`src/core/Constants.ts`, 1/8). The zones of their chords are then joined, and classified
  as above on the curves themselves. A `cross` point is refined by Newton's method on `A(u) − B(v) = 0`; a `touch` point
  is where the tangents are parallel (bisection), or else the closest approach. A primitive enters through its exact
  NURBS form, and its parameters are put back in its own terms.
  Methods: Lane and Riesenfeld (IEEE PAMI 1980) for subdivision, pruned by the boxes of the control points;
  Patrikalakis and Maekawa, *Shape Interrogation for CAD/CAM* (Springer 2002), ch. 5, for the classification of contacts.

## Known limits

* **NURBS zones are known to `tol / 8`.** A zone's edges come from chords, so a decision whose margin is under
  `tol · CROSSING_FLATNESS` (a tangent dipping by almost exactly `tol`, an end almost exactly `tol` away) can go either
  way on the NURBS path, where the closed form decides it exactly. Refining the zone edges on the curves would remove
  this.
* **The length of a NURBS stretch** (overlap or point?) is measured by 32 chords, a lower bound of the arc length.
* **Zones are taken along the first curve.** If the second curve folds back so that two separate contacts with it sit
  within `tol` of the same stretch of the first, they make one zone. `of(a, b)` and `of(b, a)` agree on 300 drawn pairs
  of segments, circles and arcs (test), but this is not proved in general.
* **A near-parallel crossing** is well defined as a zone, but its point is ill-conditioned along the curves: it moves by
  about `tol / sin θ` for a crossing angle `θ`.
* **No certification yet.** A certified version (interval Newton, Krawczyk) would prove that each crossing exists and is
  unique; it belongs with `certify: true` for Booleans (proposal §3.3).
* **Speed of NURBS overlaps.** Every pair of pieces along an overlap is halved until flat, so the work grows with the
  overlap's length over `tol`: a NURBS circle on a circle takes about 0.3 s at radius 1 and tol 1e-6, 2.6 s at radius
  100, 19 s at radius 100 and tol 1e-8. Detecting coincident pieces before halving (Bézier clipping, or comparing the
  pieces' control points after reparametrisation) would remove this.
* **A short curve on a longer one is an overlap.** A segment 2e-3 long tangent to a unit circle stays within 1e-6 of it
  over its whole length, so the rule makes it an overlap, not a touch. Sketches that draw such short pieces should use a
  smaller `tol`.
* **A closed curve wholly within `tol` of another curve** gives one overlap: a whole period of each when the second
  curve is closed and wholly within `tol` of the first too. Otherwise (an open curve that runs once around the closed
  one and leaves it, which only NURBS can; or a closed curve that follows it but for a detour) its ends are those of
  the second curve's own zone of contact that is longest along it (by length, not parameter span), each projected onto
  the first curve, with the turn between them the whole one nearest a period. Where the second curve leaves
  tangentially those ends are known only to about √(2·r·tol). Another, shorter contact of the second curve with the
  first is not reported separately, and in the other order (the curve with the detour first) the zone holds no curve
  end, so the rule makes it one point (zones are taken along the first curve).
* **An overlap ends only at curve ends.** By the rule, an overlap runs between ends of the curves. A NURBS curve can
  also leave contact in its middle, at a corner or by bending away: an L-shaped polyline whose first leg lies on a
  segment gives one `end` point (its start), not an overlap, in either order. Likewise a curve that leaves the other
  and comes back across a gap under `2·tol` is judged on each of its own stretches of contact, never as one stretch
  through its detour. Segments, circles and arcs leave each other only at their ends, so this concerns NURBS only.
* **A corner at a shallow angle can be an overlap.** Two segments meeting at 30° with their ends 1.9·tol apart stay
  within `tol` over more than `tol` along both: an overlap by the rule (in either order).
* **Self-crossings** of one curve are not covered yet.
