# Sketch parameters: the valid domain (#350)

The research asked for in #350: which values of a sketch's parameters are valid, when the limit of one parameter
depends on the others (the owner's example: "at x = 20, the angle a cannot exceed 45°"). It reads the sources, measures
what the sketch solver does today on two cases, and ends with a proposal for the owner's decisions (section 8). Nothing
here is built yet.

**The answer in short.**

1. **What valid means.** The valid domain of a sketch is the set of parameter values for which it solves on the branch
   it was drawn on, with no degeneracy, and which the current values reach without leaving that set. This is van der
   Meiden's "intended solution", Hidalgo and Joan-Arinyo's "domain for a fixed index" and Hoffmann and Kim's "reached
   by continuous change". A value outside it is a named error that says which limit was crossed. It is never clamped.
2. **One gap must be closed first.** Today the solver does not record every branch. In the owner's own example, a
   triangle drawn with C near B (the angle at C obtuse) lands on the other solution without any error at 128 of 3,649
   sampled settings (section 5.1). The sign that tells the two apart is not among the signs the sketch records. Van der
   Meiden names it (whether the angle at C is acute), and so do Hidalgo and Joan-Arinyo (the sign of the step).
3. **A slider's range is a 1D slice, and it is cheap.** Done by stepping out from the current value and bisecting on the
   solver's answer, it finds the owner's 45° to 1e-9 in 40 solves (7 to 15 ms). It gives every slider of the TV stand
   its range, with the reason for each end, in 1,515 solves and 1 to 2.3 s (section 5.2). This replaces the
   continuation #350 asked for, for a reason given in 6.2. The exact form, from the
   constructive layer (#326), comes later and replaces the bisection where it applies.
4. **Three kinds of limits stay apart.** The sketch's own domain is computed. Declared inequalities between parameters
   are written by the author and checked at each solve. The kernel's present limits are named, found by probing the
   built parts, and temporary. A slider fed to several sketches gets the intersection of their slices.
5. **The full multi-dimensional boundary is not worth building.** In general it is doubly exponential, and even
   deciding whether a 1D domain is empty is NP-hard. A 2D picture of two parameters, like the one in section 5.1, is
   affordable for a check page or on request.
6. **The theory guides, the solver decides.** The results on Cayley configuration spaces (section 3) say where a
   range ends and when it is one interval, but they assume "generic" values: no two bars of the same length, no zero
   length, at most one pair of adjacent bars aligned. Real sketches have equal sides, right angles and aligned edges,
   so the computed slice (6.2) stays the reference, and the theory says where to look for its ends.

## 1. What exists today

* **Ranges are guessed.** A sketch parameter wired in a graph gets a slider from `min(0, v)` to `max(4v, 50)`, with step
  0.5 (`Graph.sketchType`, src/model/Graph.ts; a component's inputs get the same guess). The comment there says so: a
  guess from the value, and nothing is ever clamped to it.
  Parameter metadata (type, range, step, unit) is #174.
* **The solver says when a solve fails, after the fact** (docs/sketch.md). A value can end in one of these ways:
  * the status `flipped`: a recorded orientation sign turned the other way (decision D1: never jump branch);
  * the status `not-converged` (state `conflict`): no solution near the drawing;
  * the status `conflict`: the constraints contradict each other, whatever the values;
  * the status `not-fully-constrained`, when the document asks for a fully constrained sketch;
  * a named check: `zero-length`, `zero-radius`, `negative-radius`, `crossing`, `not-checked` (a curve too short to
    test), `coincident-by-chance`, `aligned-by-chance`;
  * a refusal before solving, `bad-value`: for example a negative diameter.

  None of them says which limit was crossed or where the limit lies.
* **The recorded signs** are each corner's turn, each arc's side of its chord, the side of a line, whether two arcs
  touch inside or outside, each triangle's orientation, and each dimensioned angle's half turn. The limits section of
  docs/sketch.md already says that not every branch has a sign, with the example of a point on a circle held by a
  distance. Section 5.1 shows the same gap in the owner's own example.
* **Probes exist for one sample.** The batten bracket's probe (#285: 373, then 425 settings, all sliders at random and
  every pair of slider ends) counts the parts that are not closed 2-manifolds. It found 25 bad settings of 373 at one
  commit. It looks at the built part, not at the sketches.

## 2. Three kinds of limits

The TV stand (#620, comment of 2026-12-19 on #350) showed limits that do not have the same nature. They should be named
apart, because they are found, explained and fixed differently.

| Kind | Example from the TV stand | Who knows it | How it is found |
|---|---|---|---|
| **The sketch's own domain** | the rail sketch stops solving when its width reaches 27 mm: two of its curves cross | the solver | computed (sections 4 and 5) |
| **Declared inequalities** | the print clearance must not be negative; the clip's width `r - 2*m` must stay positive | the author | written in the document, checked at each solve |
| **The kernel's present limits** | the exploded view's gap must be at least 15 mm, or the union fuses the parts; the window cannot be exactly 3 mm deep, where its floor is tangent to the web's fillet | the built part | found by probing the built part (#285's probe), named, temporary |

A fourth situation is not a kind of its own: a limit between a sketch and the solid around it (the logo's letters must
stay inside the façade, the rail must go into the front wall). The sketch alone cannot see it. Until the graph can
check it, it is a declared inequality on the graph (section 6.3).

## 3. What the sources teach

Each source is given with what it defines, how it computes, what it costs and what we take. The papers were read in
full unless said otherwise. The list of sources, with how each was read, is in section 10.

### Hoffmann and Kim 2001: the definition, and "range = nearest event"

They start from the general question (the valid ranges of a parametric solid's dimensions) and narrow it twice. Choosing
a valid root among all the roots is NP-hard (Bouma et al. 1995; Fudos and Hoffmann 1997). So they ask instead: starting
from a valid solution already built, how far can each value change continuously and still give a valid shape? The full
answer would be a complicated semi-algebraic set, so they vary one dimension at a time.

They solve it for a rectilinear polygon with only horizontal and vertical distances. The constraints form a tree: cutting
one constraint splits the segments into a moving group and the rest. The range of that constraint is the nearest
collision of the moving group with a visible segment outside it, up and down. All ranges cost O(dn), d the tree's
height. After a change, the visibility pairs stay and only the distances are updated.

**We take** the definition (continuous change from the current solution, no change of topology), the presentation of a
range as how far each value can go up and down from where it is, and the update after a change.

### van der Meiden 2008, chapter 6: critical values, then one test per interval

The method of van der Meiden and Bronsvoort (SPM 2005; *Computer-Aided Design* 38(4), 2006), read in its thesis version:

1. Find the construction steps that depend on the parameter, directly or through other steps.
2. Remove the parameter's constraint. The system now has one degree of freedom.
3. For each dependent step, add each of its **degenerate cases** as a constraint, solve, and measure the parameter. Each
   value is a critical value. The cases per step are listed:
   * a triangle from three distances: three points collinear (three ways) or two coincident (three ways);
   * a circle met by a ray (two sides and an angle not between them): the ray tangent to the circle;
   * two angles: the two rays parallel.

   A case that makes the system over-constrained never happens and gives nothing.
4. Sort the critical values. Solve once inside each interval between them. The intervals where it solves, merged, are
   the range.

Solvability can change only at a critical value, so one test decides a whole interval. The range can be made of several
pieces: his 3D example gives δ(B,C) in [1.49, 1.90] ∪ [2.50, 6.76], which sampling would easily miss.

His **intended solution** is chosen by orientation signs, our recorded signs. For the triangle with two sides and an
angle it is chosen by whether the angle at the far corner is acute, which is not an orientation sign. It counts only
where it is reached continuously from the drawing: his figure 4.9 shows a real solution that is excluded because it
cannot be reached.

**Limits he states:** one parameter at a time; the system must be well constrained and decomposable; the worst case is
exponential, because the new sub-problems a degenerate case creates have no recorded signs, so all their solutions must
be generated.

**We take** the definition of the intended solution, the two phases, and the table of degenerate cases per construction
step.

### Hidalgo and Joan-Arinyo 2012: the same method, implemented and proved

They implement van der Meiden's method on a ruler-and-compass solver and prove it computes exactly the critical points.
The **index** (one sign per quadratic step) fixes the intended solution. The domain of λ for a fixed index is a union of
disjoint intervals. For a step that depends on λ only through other steps, they swap λ for a stand-in constraint µ on the
step's own points, read µ's critical values, and measure λ in each realisation.

Their dictionary gives the domain of each basic construction in closed form. Two rows matter here:

* three sides: |d1 − d2| ≤ λ ≤ d1 + d2;
* two sides and an angle not between them, |ab| = d1, |bc| = d2, angle λ at a: feasible while |sin λ| ≤ d2/d1 when
  d1 ≥ d2, and always when d1 < d2. As printed, the table's inequality reads the wrong way round; the text states it
  correctly.

The second row is the owner's example: with |ab| = 20 and |bc| = 20·sin 45° ≈ 14.14, the angle stops at 45°, and the
limit moves with x as asin(14.14 / x). At the limit the ray touches the circle and the two roots merge, so the sign of
the step is undefined there: the limit is also where the branch would change.

Their slider-crank example (a piston and connecting rod) gives the domain [1, 11] ∪ [17, 27] for one choice of signs,
and an empty domain for two of the four choices.

**We take** the dictionary form for the construction steps we build in #326, and the proof that the method is complete
for one parameter.

### Joan-Arinyo and Mata 1998: interval arithmetic through the plan

The free parameter becomes an interval ([0, ∞] for a distance), the construction plan runs in interval arithmetic, and
each intersection narrows the pencils of lines and circles to the part where it exists. One pass gives an enclosure of
the feasible range. Their four-bar example: d2 in [0, 17.36]. The method keeps both roots of each intersection, so it
ignores the branch, and its ends are bounds, not exact.

**We take** nothing for now. It is a safe outer bound if we ever need one without the exact method.

### Shapiro and Vossler 1995: a family is relative to a prototype

A position paper. A parametric family (the values of a CSG expression's parameters) and a variational family (the solids
whose boundary stays similar to a given one) are different sets, and neither contains the other. A consistent family is
their intersection, so it needs both the parameters and a prototype. Systems then used hand-set "safe" ranges, too
cautious and without theory, or regenerated by trial and error. They say the domain may be disconnected.

**We take** the frame: the drawing is the prototype, and our recorded signs are a cheap and exact stand-in for "the same
kind of figure as the drawing".

### Sitharam and her coauthors 2008 to 2011: Cayley configuration spaces

For sketches made of distances (points and bars), the set of lengths a missing bar can take is a **Cayley configuration
space**. Fixing the orientation of each construction step gives the **oriented** space, which is our recorded branch.

* Its ends are where one construction triangle goes flat (an "extreme linkage"). Along a continuous change, one recorded
  sign changes at a time, and only at an end (Gao and Sitharam 2008; Sitharam, Wang, Sims and Gao, arXiv 1112.6008).
* With only the signs of the construction steps fixed, which is all we record, the 1D domain can already have 2^(k−1)
  intervals after k steps. Deciding whether it is empty is NP-hard. With more signs recorded (the "reverse" ones), it is
  one interval, computed in O(n²), for the class they call "low Cayley complexity".
* For several distance parameters at once, the joint domain is a **convex polytope**, the triangle inequalities, if and
  only if each parameter's component is a partial 2-tree (Sitharam and Gao 2010). A four-bar loop or an angle breaks
  this.
* The ends of a constructive sketch's range are not always constructive themselves. Then a numeric solve finds them.
* Whether a range is one interval or several depends on the graph **and** on the values. For a partial 2-tree it is one
  interval whatever the lengths. Outside that class, the same sketch can have one interval for some lengths and two for
  others: it cannot be decided from the graph alone (Sitharam, Wang and Gao, arXiv 1112.6009).
* Their theorems assume **generic** values: no zero length, all bars of different lengths, and at most one pair of
  adjacent bars aligned in any position (Sitharam, Wang, Sims and Gao). A rectangle, an equal-sided bracket or a
  horizontal edge is not generic.
* Finding every end exactly, by building every extreme linkage, works, but takes time exponential in the size of the
  sketch and in the number of pieces (Gao and Sitharam). Only for low Cayley complexity does each piece cost time linear
  in its number of ends, and then there are at most two paths of continuous motion between two positions.
* Their theorems also hold when the bars are given as length intervals instead of lengths (Sitharam and Gao 2010), which
  is the form a declared limit (6.3) takes.
* A non-constructive sketch can be made constructive by dropping a constraint and adding an easier one, then scanning
  the easier one's range for the value where the dropped constraint holds again ("optimal Cayley modification", Baker,
  Sitharam, Wang and Willoughby 2015). It is a way to solve, not to bound, and is not taken now.

**We take:**

* the confirmation that our branch is their oriented space, with its ends where one sign is zero;
* the warning that recording only the construction steps' signs can split a range into many pieces;
* the polytope as the one cheap case of a joint domain;
* the genericity condition, as the reason the numeric slice stays the reference: our sketches are rarely generic.

### Tang, Zou and Gao 2022: the range if the others may move too

When several parameters will be edited in turn, the slice through the current values (van der Meiden's) is not the whole
story. Their **complete range** of a parameter is the projection of everything still feasible when the other free
parameters may move too. In their quadrilateral example, the slice gives d1 in [0, 22.91], and the complete range
[0, ∞). They compute it by a Lagrange system solved with a random particle swarm (25 s to 570 s in MATLAB), and they do
not handle the choice of root.

**We take** the notion, to offer later on request. We do not take the method: it is random (forbidden in `src/`) and
ignores the branch.

### What they agree on

* Every source treats **one parameter at a time**, the others fixed. Two or three parameters drawn as a region would
  help a designer (van der Meiden), but no source computes more in general.
* The domain is defined relative to the **current solution and its branch**, and only the part reached continuously
  counts.
* **Degeneracies are the critical values**: collinear, coincident, tangent, parallel. On our recorded branch, an end is
  where one recorded sign reaches zero, or where two points that a step needs apart coincide.
* None gives an exact method for a sketch that is not constructive. They support continuation along the branch, stopped
  where a sign, a needed distance or the Jacobian's determinant reaches zero.

## 4. Defining the valid domain

For a sketch S with parameters p, recorded positions and recorded signs σ:

* **S solves on its branch at p** when the solve converges, every recorded sign keeps its value, and no check fails (no
  zero length, no zero or negative radius, no crossing, no curve too short to check, no coincidence or alignment by
  chance).
* **The valid domain D(S)** is the connected part, containing the sketch's own values, of the set of p where S solves on
  its branch.
* **A slider's range** for one parameter is the 1D slice of D(S) through the current values of the others. It is one
  interval, because D(S) is taken connected along the slice. Other pieces may exist further on (Hidalgo's
  [1, 11] ∪ [17, 27]). Reaching them means passing a degeneracy, and the sketch refuses that, as decision D1 already
  says.
* **Declared inequalities** cut D(S) further. Each one adds its own ends, where it becomes an equality.
* **The ends are open** when the sign that bounds them is zero there (the figure is degenerate at the end itself). They
  are closed when the end comes from a declared inequality that allows equality.

Two consequences follow.

* **The branch must be fully recorded**, or D(S) is not well defined. Where the solver can land on another solution
  without a flip, "solves on its branch" cannot be checked. Section 5.1 shows that this happens today, and section 6.1
  proposes the fix.
* **A value outside the domain is a named error**, not "not converged". It names the parameter, the limit crossed and its
  cause (the sign that would flip, the check that would fail, or the declared inequality).

## 5. Measured on the solver today

Measured on 19 December 2026, in Node, on main (1c37ba3e). The scripts are beside this page in
`docs/research/sketch-domains/`. `ssa.mjs` draws the first picture and `tv-slices.mjs` the second, both from the built
repository. Each sketch below was solved by `solveSketch` as it is; nothing was changed in the solver.

### 5.1 The owner's example, and the branch that is not recorded

The sketch is a triangle with |AB| = x horizontal, |AC| = b = 10·√2 ≈ 14.142 mm, and the angle a at B. By the closed
form, a solution exists while x·sin a ≤ b, so at x = 20 the angle cannot exceed 45°. While x > b there are two
solutions, C far from B (the angle at C acute) or C near B (the angle at C obtuse). The sketch was drawn both ways and
solved at 3,649 settings of (x, a) on a grid: x from 10 to 30 by 0.5, a from 1° to 89° by 1°.

![The domain of the triangle in (x, a), as the solver answers, with the closed form drawn over it](sketch-domains/ssa-domain.svg)

| Drawn | Inside its domain, solved on it | Outside, refused | Outside, solved on the other solution with no error | Inside, solved on the other solution |
|---|---|---|---|---|
| C far from B | 2,164 | 1,484 (not converged) | 0 | 0 |
| C near B | 1,361 | 675 flipped, 1,484 not converged | **126** | **2** |

One more point in each row is the tangent point itself (x = 20, a = 45°), where the two solutions are one.

* **The far drawing is exact.** The solver's answer matches the closed form at every point. Bisection on its answer finds
  the limit at x = 20 to be 45° within 1e-9, in 40 solves. `ssa.mjs` times them. One solve away from the limit takes
  0.1 ms, and the 40 solves of the bisection take 7 to 10 ms, because Newton needs more steps near the fold. Other
  runs measured 0.2 to 0.3 ms and 15 ms: the times vary with the machine's load.
* **The near drawing jumps without an error** at 128 settings (red in the picture). For x < b the near solution does not
  exist: C would lie behind B. Below about 76° Newton lands on the mirror figure, under AB, and the solver refuses it
  because its angle, corners and triangle all flip (orange). Above it, Newton lands on the far solution, and the solver
  returns it as solved. The two solutions have the same triangle orientation and the same corner turns: nothing the
  sketch records tells them apart. Van der Meiden tells them apart by whether the angle at C is acute. Hidalgo and
  Joan-Arinyo do it by the sign of the circle-and-line step.
* **Two of the jumps are inside the domain** (x = 14.5, a = 76° and 77°). There the near solution still exists, and the
  solver returns the far one anyway, because Newton starts from the drawing and converges to the far one. These are the
  worst case: a value the drawing allows, answered with another figure.
* **Out of the domain, the answer is "not converged".** It is right, but it does not say that the angle passed 45°, nor
  why.

### 5.2 The TV stand: every slider's slice, with the reason for each end

For each of the 12 sliders of the TV stand sample (#620), each sketch it feeds was solved with the slider moved away
from its default, the other sliders at their defaults. The program steps out from the default by growing steps, then
bisects to 1e-7 of the value. A slider that feeds several sketches gets the intersection of their slices. The run took
1,515 solves and 1.0 to 2.3 s over four runs, about 1 to 1.5 ms a solve. The run grows each step by 1.6 with no cap,
so it does not follow the rule of 6.2 that caps the step: a thin bad interval could have been missed.

![For each slider of the TV stand, its guessed range and the range where every sketch it feeds still solves](sketch-domains/tv-slices.svg)

What the picture shows:

* **Most of a guessed range is not valid.** The rail's width (24 mm) has a slider from 0 to 96. The four sketches it
  feeds all solve only from 12.8 to 27.0: 15 % of the slider. Below 12.8 the clip's section flips. Above 27.0 two
  curves of the rail sketch cross.
* **Each end has a reason**, as the solver gives it:
  * `flipped`: a corner turned;
  * `crossing`: two curves touch;
  * `not-checked`: a curve became too short to check;
  * `refused: bad-value`: a computed dimension became negative, for example the logo's anchor `166 - w/2` past
    w = 332.

  That reason is what a named error would say.
* **The sketches allow what the part should not.** The print clearance solves from −1.5 to 1.5 mm: a negative clearance
  is a valid sketch, so it must be a declared inequality (m ≥ 0). The logo sketch alone solves down to w = −111. Its
  letters leaving the façade is a limit between the sketch and the solid, which the sketch cannot see.
* **Two sliders feed no sketch.** They are the plate's thickness (an extrusion) and the exploded view's gap (a move).
  Only the built parts can say their limits. The gap's limit of 15 mm, found by hand on #620, is a kernel limit (the
  union fuses the parts).
* **This is a slice, not a box.** Each range holds with the other sliders at their defaults. Moving two sliders at once
  can fail inside both ranges. The cross in the picture of 5.1 shows it on the triangle: (x, a) = (25, 40°) does not
  solve, although a = 40° is inside the angle's slice at x = 20 (up to 45°) and x = 25 is inside the side's slice at
  a = 30° (up to 28.3).

## 6. How to compute it

### 6.1 First, record the branch everywhere

Two ways, which are not exclusive.

* **(a) The sign of each construction step, with #326.** The constructive layer places each point by a step with
  finitely many roots (two circles, a circle and a line), and records which root, as Hidalgo's index. This is the exact
  form. It covers what the layer can construct.
* **(b) Now, in the numeric solver: record the turning sign of the solution.** At a fully constrained solution, the
  square Jacobian of the remaining equations has a determinant. The two branches that meet at a fold (like the tangent
  point of section 5.1) have determinants of opposite signs.

  The triangle of section 5.1, reduced to its essential part: C is the unknown, and the equations are |AC|² = b² and
  "C on the ray from B". The determinant is −2 (C·u), with u the ray's direction, that is ∓2√(b² − x² sin² a): one
  sign at each solution. The solver's own system has more unknowns (B's position) and residuals scaled to millimetres.
  It is block triangular, with B fixed by the equations that do not involve C, so its determinant is the one above
  times factors that do not change sign.

  Recording the sign of the determinant at the drawing, and refusing a solve where it changes, turns every jump through
  a fold into a named flip, whatever the constraints. It costs one determinant per solve, of a matrix the solver already
  has.

  **Limits.** It applies to fully constrained sketches only, whose remaining system is square. It does not separate two
  solutions that are not neighbours on a fold. Near a fold in the drawing itself, the sign is not recorded, as with
  `SIGN_TOLERANCE`. The turning-point property is standard in numerical continuation (Allgower and Georg 1990, cited
  from memory, not read for this note).

The test that proves it: the near drawing of section 5.1 gives 0 settings solved on the other solution, out of 3,649.

### 6.2 The 1D slice of one parameter

#350 asked for continuation on the numeric part. Continuation follows the branch: each step starts Newton from the
previous step's solution, so the solver cannot jump to a solution that is closer to the drawing. `solveSketch` always
starts from the recorded drawing instead (docs/sketch.md: "the result depends only on the document and the
parameters"), and that is why section 5.1 jumps. This note proposes stepping and bisection on `solveSketch` as it is,
for two reasons:

* the range must agree with what the sketch will answer for each value of the slider, and the sketch answers from the
  drawing, not from the previous value;
* with the branch fully recorded (6.1), a solve that lands elsewhere is refused, so stepping from the drawing and
  following the branch give the same set.

Real continuation, warm started along the branch with a step control near folds, would add two things: it finds an end
without depending on 6.1 being complete, and it gives the solution all along, which a drag can use. It costs a second
way of solving, whose answers could then differ from the sketch's own. It belongs with dragging, not with the range of
a slider.

* **Now, numeric: step out and bisect.** From the current value, step out by growing steps until the sketch stops
  solving on its branch, then bisect between the last good value and the first bad one. The reason for the bad answer
  is the end's reason. Measured: 40 solves for 1e-9 on the triangle, 1,515 solves for every slider of the TV stand
  (section 5).

  Its limit: a too large step can jump over a thin bad interval and miss an end. This is the risk of every sampling
  method, and van der Meiden's example of two pieces shows it. Two rules keep it small.
  * **The step is capped** by the sketch's own scale, for example a tenth of the value or of the smallest length of the
    sketch.
  * **A sign that changes between two good steps is refused**, because the solver already checks every sign at each
    step.

  With 6.1(b) recorded, a fold cannot hide between two steps either.
* **Better numeric: locate the end exactly.** Once bisection has bracketed an end, replace the parameter's constraint
  by the end's own condition, and solve that system with Newton. The condition is the sign that reaches zero, the two
  points that coincide, or the Jacobian's determinant. This is van der Meiden's "add the degenerate case and measure",
  done numerically, and it gives the end to the solver's own precision in a few iterations.
* **Exact, with #326: critical values, then one test per interval.** For a sketch the constructive layer can build, the
  ends come in closed form from a dictionary per construction step (Hidalgo), and one evaluation per interval decides
  which pieces are valid. Where an end is not constructive (Gao and Sitharam), the numeric location above finds it.

### 6.3 Declared inequalities

A declared inequality is written in the document beside the parameters, over the same names, with the grammar of the
dimensions. It has an id and a reason, and it is checked at each solve. Breaking it is the named error `limit`, which
names it. Three examples from the TV stand:

```json
"limits": [
  { "id": "clearance", "holds": "m >= 0", "why": "a negative print clearance makes the clip wider than its groove" },
  { "id": "clip-width", "holds": "r - 2*m > 0", "why": "the clip's width" },
  { "id": "shoulder", "holds": "2*ep < r", "why": "the rail's middle, r - 2*ep, must keep a width" }
]
```

The same field on a graph holds the limits that cross sketches and parts, over the graph's sliders. An example is
"the logo's width stays below the façade's width less two walls". Each inequality also gives the slider its own ends,
where it becomes an equality: for an inequality linear in the parameter, in closed form; otherwise by the same
bisection.

### 6.4 The kernel's present limits

They are not a domain, and they should not be folded into one. The probe of #285, run on a sample, finds the settings
where the built part is not a closed 2-manifold of the expected genus. Each one found is named in the sample's page
(the TV stand's gap of 15 mm, the window's 3 mm), with an issue to fix the kernel. Shrinking a slider to avoid it would
hide a bug of the kernel behind a range.

### 6.5 In a graph

A slider's range is the intersection of the slices of every sketch it feeds, and of the graph's declared inequalities.
Section 5.2 does exactly this. The editor can draw it on the slider, with each end's reason on hover. It can mark the
part of the slider beyond it, never stop the value there silently, and show the named error when a value is typed
beyond it.

## 7. The full multi-dimensional boundary

* **Cost.** In general the domain of several parameters is the projection of a semi-algebraic set: cylindrical
  algebraic decomposition, doubly exponential in the number of parameters (Tang et al. 2022). Even in one dimension,
  with only the construction steps' signs fixed, deciding whether the domain is empty is NP-hard (Sitharam et al.).
* **The cheap case.** For distance parameters whose components are partial 2-trees, the joint domain is a convex
  polytope of triangle inequalities, computable in linear time (Sitharam and Gao 2010). Angles and four-bar loops leave
  that case, and the TV stand's sketches are full of angles.
* **Worth.** Low for editing. A designer moves one slider at a time, and its slice is recomputed after each move, in
  milliseconds (Hoffmann and Kim do the same). Two things are worth having on request.
  * **A 2D picture of two parameters**, like section 5.1. It costs a grid of solves (3,649 solves for one drawing,
    half a second to a second, for that picture), or tracing the boundary curve by continuation along the end's condition.
  * **The complete range of Tang et al.** (how far a parameter can go if the others may move too), for one parameter at
    a time.

## 8. Proposal: decisions for the owner

Each decision comes with options, a recommendation, and the concrete case it is judged on, with its picture. The
first picture is the triangle of section 5.1, the owner's example. The second is the TV stand of section 5.2.

**D1. A value outside the domain.**
* (a) The named error `out-of-domain`, which names the parameter, the limit (its value) and the cause (the sign, the
  check or the declared inequality). The editor marks the slider beyond the limit and shows the error when a value goes
  there. **Recommended**: no hidden error, as the owner decided on 2026-12-13.
* (b) The editor stops the slider at the limit. Rejected: a value typed or wired from elsewhere would still need the
  error, and stopping the slider hides where the limit lies.
* **The case:** the triangle at x = 20, the circle on the first picture. Past 45° the solver answers today
  `not-converged`. With (a) it would answer "a is past its limit of 45°: the ray no longer meets the circle of radius
  |AC|".

**D2. The branch that is not recorded (section 5.1).**
* (a) Record the sign of the Jacobian's determinant now, in the numeric solver (6.1 b), and the construction steps'
  signs with #326 (6.1 a). **Recommended**: it closes the 128 silent jumps of section 5.1 at once, for every sketch, at
  the cost of one determinant per solve.
* (b) Wait for #326. The jumps stay until then, and the domain stays ill defined for these sketches.
* **The case:** the triangle drawn with C near B, the right half of the first picture. With (a) the red area becomes
  refused, and the two red points inside the domain (x = 14.5, a = 76° and 77°) give the near solution or a named flip.

**D3. How a slider's range is computed before #326.**
* (a) Step out and bisect on the solver's answer, then locate each end exactly with Newton (6.2). **Recommended**: it
  works on every sketch the solver solves, today, and costs milliseconds per slider.
* (b) Nothing until the exact method of #326. The sliders keep their guessed ranges until then.
* **The case:** the TV stand, the second picture. With (a) each blue bar is the slider's range, and each end has its
  reason. With (b) the sliders keep the grey ranges, of which the rail's width is 85 % invalid.

**D4. Declared inequalities.**
* (a) A `limits` field in the sketch document and in the graph, checked at each solve, its error named (6.3).
  **Recommended.**
* (b) Only on the graph. Simpler, but a sketch kept in a library would lose its own limits, and the owner wants sketches
  reusable across projects.
* **The case:** the print clearance, the first row of the second picture. The sketches solve from −1.5 to 1.5 mm, but a
  negative clearance makes no part. The limit `m >= 0` in the clip's sketch cuts the bar at 0 and names the error.

**D5. The kernel's present limits.**
* (a) Found by the sample probe (#285), named on the sample's page, each with an issue to fix the kernel. They are never
  folded into a slider's range. **Recommended.**
* (b) Folded into the ranges as if they were geometry. Rejected: it would hide the kernel's bugs.
* **The case:** the exploded view's gap, the last row of the second picture. It feeds no sketch, so no bar can be drawn
  for it. Its limit of 15 mm was found by hand on #620. **There is no picture of a kernel limit yet:** it needs #285's
  probe run on the TV stand, which is follow-up 6.

**D6. More than one parameter at once.**
* (a) 1D slices only, recomputed after each change. A 2D picture is drawn for check pages and on request. The complete
  range of Tang et al. may come later, on request. **Recommended.**
* (b) The full boundary. Rejected for its cost (section 7).
* **The case:** the cross on the first picture, (x, a) = (25, 40°). Each value lies inside its own slice, but the pair
  is outside the domain. With (a) the slider of a is recomputed once x moves to 25, and shows its new limit, 34.4°.

## 9. Follow-up issues (once the decisions are taken)

1. **Record the turning sign, and name the error out of the domain** (D1, D2). Sketch v0 records the sign of the
   Jacobian's determinant at the drawing for a fully constrained sketch, and refuses a solve where it changes. An answer
   outside the domain becomes `out-of-domain`, with its cause.
   * Tests: section 5.1's near drawing gives 0 settings solved on the other solution out of 3,649.
   * Every refused setting names its cause.
2. **`sketchDomain( doc, parameter )`**: the 1D slice by stepping and bisection, then the exact end by Newton on the
   end's condition, with each end's value and reason (D3).
   * Tests: the triangle's 45° at x = 20 to 1e-9.
   * Three distances: |d1 − d2| and d1 + d2.
   * A four-bar's slice against its closed form.
   * The TV stand's slices of section 5.2, recomputed.
3. **Declared limits** in the sketch document and the graph (D4).
   * Tests: the TV stand's clearance at −0.1 gives the named error `limit` "clearance".
   * The slider's end from a linear limit is exact.
4. **The editor draws each slider's range** from the graph (6.5), with each end's reason. It comes after 2 and 3.
5. **On #326, a note rather than an issue.** The constructive layer records each step's root and gives the exact ends
   from a dictionary per step (Hidalgo and Joan-Arinyo). It then replaces the bisection where it applies.
6. **The kernel limits of the TV stand** (D5): run #285's probe on it and file what it finds.

## 10. Sources

Read in full:

* C. M. Hoffmann, K.-J. Kim, "Towards valid parametric CAD models", *Computer-Aided Design* 33(1), 81–90, 2001,
  doi:10.1016/S0010-4485(00)00073-7. The authors' manuscript of February 2000.
* M. Hidalgo, R. Joan-Arinyo, "Computing parameter ranges in constructive geometric constraint solving: implementation
  and correctness proof", *Computer-Aided Design* 44(7), 709–720, 2012, doi:10.1016/j.cad.2012.02.012. The preprint
  submitted in November 2011.
* H. A. van der Meiden, *Semantics of Families of Objects*, PhD thesis, Delft University of Technology, 2008: chapters
  6 and 7, section 8.3 and appendices A and B in full; the rest in part. Chapter 6 contains van der Meiden and
  Bronsvoort, "A constructive approach to calculate parameter ranges for systems of geometric constraints", Proc. ACM
  SPM 2005, 135–142, doi:10.1145/1060244.1060260, and *Computer-Aided Design* 38(4), 275–283, 2006,
  doi:10.1016/j.cad.2006.01.006, which were not read in their own form.
* R. Joan-Arinyo, N. Mata, "Interval analysis applied to constraint feasibility in geometric constraint solving",
  report LSI-98-3-R, Universitat Politècnica de Catalunya, 1998. The journal paper that follows it, "Applying
  constructive geometric constraint solvers to geometric problems with interval parameters", *Nonlinear Analysis* 47(1),
  213–224, 2001, was not read.
* V. Shapiro, D. L. Vossler, "What is a parametric family of solids?", Proc. 3rd ACM Symposium on Solid Modeling and
  Applications, 43–54, 1995, doi:10.1145/218013.218029. The authors' copy.
* M. Sitharam, H. Gao, "Characterizing graphs with convex and connected Cayley configuration spaces", *Discrete &
  Computational Geometry* 43(3), 594–625, 2010, doi:10.1007/s00454-009-9160-8. The arXiv preprint, 0809.3935.
* M. Sitharam, M. Wang, W. Sims, H. Gao, "Cayley configuration spaces of a common class of mechanisms in two
  dimensions", arXiv 1112.6008 (version 9, 2025; first posted in 2011 as part I of "Cayley configuration spaces of 2D
  mechanisms").
* Z. Tang, Q. Zou, S. Gao, "Towards computing complete parameter ranges in parametric modeling", arXiv 2206.08698, 2022.

Read in part:

* H. Gao, M. Sitharam, "Characterizing 1-dof Henneberg-I graphs with efficient configuration spaces", arXiv 0810.1997,
  2008 (Proc. ACM SAC 2009): sections 1 to 4.
* M. Sitharam, M. Wang, H. Gao, "Cayley configuration spaces of 1-dof tree-decomposable linkages, part II", arXiv
  1112.6009, 2012: sections 1 to 4.

Not read:

* T. Baker, M. Sitharam, M. Wang, J. Willoughby, "Optimal decomposition and recombination of isostatic geometric
  constraint systems for designing layered materials", *Computer Aided Geometric Design* 40, 1–25, 2015: cited for the
  idea of optimal Cayley modification only.
* E. L. Allgower, K. Georg, *Numerical Continuation Methods: An Introduction*, Springer, 1990: cited from memory for the
  sign of the Jacobian at a turning point.

## 11. Limits of this research

* The measurements are on two cases: one triangle and one sample's 15 sketches. The four-bar and a sketch with arcs
  tangent to each other were not measured.
* The turning sign of 6.1(b) was shown on the triangle by hand (the 2 × 2 determinant). It was not built or run in the
  solver. The follow-up issue's test is what proves it.
* The slices of section 5.2 are each sketch's own. They do not see the kernel's limits nor the limits between a sketch
  and the solid around it.
* The thinnest bad interval that the stepping can miss was not measured. The rules of 6.2 bound the risk; they do not
  remove it.
