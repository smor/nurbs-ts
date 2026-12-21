# SVG export

`Svg.profiles(profiles, tol, options)` writes one profile (`ProfileSpec`) or a list of them as an SVG file, for laser
cutting (#329, the first step of #380), documentation and other tools.

```ts
import { Svg } from "nurbs-ts";
import { writeFileSync } from "node:fs";

const { svg, error } = Svg.profiles(profile, 0.001, { margin : 5 });
writeFileSync("part.svg", svg);
```

## What is written

- One `<path>` per path of each profile, closed (`Z`), with no fill and a 0.1 mm black stroke. Its `id` is the path's
  name: `outer`, `hole0`, ... or the name given to the path. With several profiles, the id is `{profile}.{path}`, the
  profile's name from `options.names` or `profile0`, `profile1`, ...; two paths with one id are refused.
- Each segment is the SVG command that holds it exactly: a line `L`, an arc one `A`, a cubic `C`, a circle two
  half-circle `A`s from its point at angle 0. A spline is split into its Béziers (`Q` or `C`, a straight piece `L`).
- Millimetres: `width` and `height` in mm, the `viewBox` in the same units. The model's y axis points up and SVG's
  down: every point is written (x, -y), and the `viewBox` is the model's box with y negated, so the drawing is the right
  way up. Negating is exact, so a reader recovers the model's floats; a shift would round them.
- Numbers are the shortest decimal that reads back as the same float (at most 17 significant digits), with no
  exponent: a round trip finds the same floats.

## Other curves

`Svg.curve(curve, tol)` writes any planar NURBS curve: a line `L`, a polynomial quadratic or cubic `Q` or `C`, a
parabola `Q`, a circle or ellipse arc `A` (from a rational quadratic piece: its centre and conjugate diameters, then
its axes). A piece that no SVG command holds (a hyperbola, a rational curve that is not a conic, a degree above 3) is
approximated by cubic Béziers that match its ends and end tangents, halved until each is within `tol` of the curve
at the same parameters, measured at 16 points of each cubic. The largest distance found is returned as `error` (by
`Svg.profiles` too), 0 when everything is exact.

## Limits

- A sketch's regions are not written yet: they follow when #328 lands, in their own pull request (the owner's decision
  of 2026-12-21 on #329).
- The approximation's error is measured at sample points of each cubic, not proven between them. A piece is split
  into 4096 cubics at most: a tolerance below what rounding allows at the curve's size stops there, and `error` says
  how far it got. An ellipse flatter than 10^4 times its chord (a weight rounded near a parabola's) is approximated
  too, since no reader rounds radii of 1e9 well.
- An arc of nearly half a circle is ill-conditioned for any SVG reader: a radius rounded one unit in the last place
  above half the chord moves the reader's centre by about r sqrt(2 eps), 2e-7 mm at r = 5 mm. `error` does not count
  it.
- The laser program's export profile (colours, stroke width per operation for Trotec Ruby) is #691.
