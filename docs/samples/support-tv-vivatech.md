# TV stand Vivatech: a SolidCraft design rebuilt as a graph

The sample `editor/samples/support-tv-vivatech.graph.json` (#620) rebuilds the SolidCraft design "Support TV Vivatech" as a
`nurbs-ts` graph: sketches, extrusions and Booleans, with the dimensions that matter as sliders. This page says how it
was built, how close it comes to the original, and the limits it met.

## The rule: every dependency is a wire

The owner's requirement: every node of the graph is linked by a visible wire, and no link hides in a formula. No
expression names another node or parameter.

Sketch dimensions may still be computed, for example a clip's width as `r - 2*m`, under two conditions (the reading of
the rule confirmed by the owner on #620):
- the expression reads only the sketch's own parameters;
- each of those parameters is wired to a slider or to a math node.

So every dependency is a wire into the sketch, and the computation stays inside it. The spec checks it on the file:
every input is a wire, every name in a dimension is a wired parameter of its own sketch, and every output is a wire to a
node. The owner confirmed this reading on 2026-12-19 (#620), "for now": a formula, in an Expression node or a formula
field, may later replace chains of math nodes, as long as its links stay wires.

A node that feeds nothing is no hidden link: a work in progress may set nodes aside (the owner's decision, 2026-12-19).
The spec checks separately that this finished sample sets none aside, as one purpose among those a future graph checker
will offer (#627).

## Building order

Fusion's history is frozen in SolidCraft's STEP snapshots, so the order of features is not in the source. The graph's
order is inferred from the final faces. Each body is read as one or two profiles (a side view, a top view) extruded and
intersected, then joined, hollowed and cut. The sketches are drawn again with their own named parameters, faithful to
SolidCraft at the defaults (the owner's decision on #620, 2026-12-19).

## The parts

| Output | What it is | Nodes, sliders included |
|---|---|---|
| `support` | the plate with its cable comb, the pad, the upright, and the clip joined to them | 18 (4 sliders), plus the join with the clip |
| `facade` | the shell, the T-groove rail, the web, the entry with its 40° lead-ins, the window and the logo | 30 (3 sliders) |
| `attache` | the clip alone, which slides in the groove: an output of its own for print and fit tests | 9 (its length and the rail's 3 sliders) |
| `assemblage` | the Façade and the Support together, the Support pulled out of the groove by the gap chosen | 4 (the join, the gap, the move, the union) |

The sliders (12) are:
- **Rail:** the print clearance, the rail's width and its shoulder;
- **Support:** the plate's thickness, the upright's height, and the two screw holes;
- **Façade:** its width, its height above the rail, and its wall thickness;
- **Attache:** the clip's length;
- **Assemblage:** the gap of the exploded view.

The rail's width and shoulder feed both the clip and the façade's groove, so the two always fit; the print clearance
narrows the clip only.

## From 99 nodes to 61

The first build took 99 nodes. Four changes brought it to 61:

1. **Computed dimensions inside the sketches,** over wired parameters, in place of math nodes. One math node is left.
2. **Holes drawn in the sketches:** the screw holes are circles in the plate, the pad and the upright. The logo follows
   the façade's width inside its own sketch. This removed about fifteen cylinders, rotations and moves.
3. **The façade's hollow made of two sketches,** a side view and a top view, in place of a box and eight math nodes.
4. **Merged cutters:** the entry and its two 40° lead-ins form one cut, and the rail and its groove one sketch.

The nodes left are 12 sliders, 15 sketches, 15 extrusions and 15 Booleans, plus 1 cylinder, 2 moves and 1 math node.
Going further needs the limits below lifted: that is spike #622.

## Fidelity

Exact volumes are measured on the B-rep: `ShellBuilder.volume(ShellBuilder.fromResult(result, { tolerance : 1e-4 }), 12)`.
The editor's readout measures the display mesh, so it is only close.

| Output | Graph (mm³) | SolidCraft (mm³) | Bounding box | Bodies | Closed 2-manifold |
|---|---|---|---|---|---|
| support without the clip | 15624.6857 | 15624.6854 | equal | 1 | yes, genus 3 |
| attache | 1826.4375 | 1826.4375 | equal | 1 | yes |
| facade | 63684.3874 | 63684.5297 | equal | 1 | yes, genus 1 |
| support (with the clip) | 17451.1232 | the sum of the two above | | 1 | yes, genus 3 |
| assemblage (gap 25 mm) | 81135.5104 | the sum of the parts | | 2 | yes |

The Façade's 0.14 mm³ gap is the window, cut 3.01 mm deep in place of 3 mm (see the limits below).

Other settings were tried, and every part stayed closed:
- the façade at 96 × 40 with 2 mm walls;
- the clip at 32 mm long, with a 0.3 mm clearance;
- the rail at 22 mm, with a 4 mm plate and a 15 mm gap.

## Limits met

**The graph's limits.** These cost nodes, and spike #622 aims to lift them:
- **One region per extrusion** (#328). A sketch with several regions is refused, so each profile is a sketch of its own.
- **Binary Booleans** (#176, lists in the graph). Each extra operand costs one node.
- **No shell of an extrusion.** `finish/shell` refuses it ("a shell cannot yet offset the extrusion"), so the façade
  is hollowed by Booleans.
- **No assembly node.** The assembly is a union of separate bodies, so the parts may not touch.
- **No groups.** The three parts are laid out in bands that only their coordinates keep together. Named groups and
  "Make component" from a group are #621.

**The kernel's limits.** Each is worked around in the graph, never by a mesh:
- **A face 0.02 mm wide** that crosses or touches another face breaks a Boolean. The web's fillet next to the rail made
  one, so the rail is a separate sketch, extruded 42.5 mm into the front wall. Ending it exactly on the wall's inner
  face fails as well.
- **A cut tangent to a fillet.** At 3 mm deep, the window's floor is tangent to the web's 2 mm fillet, and at 3.002 mm
  the cut fails too. It is cut 3.01 mm deep.
- **Flat contact in a union.** Two parts resting on each other fuse into one body, or the union fails. So the exploded
  view starts at 15 mm: at the default length the clip has just left the groove there, and a longer clip, still partly
  inside it, does not touch it. The clip and the stand, which touch along a face, are
  meant to be one part, and their union is exact.
- **A web overlapping both the front wall and the floor** lost 1.25 mm³, so the web stands on the wall's inner face.

## Tests

`test/testSupportTvVivatech.cjs` reads its own frozen copy of the graph, `test/fixtures/support-tv/` (the gallery is no
test fixture, #623). It checks:
- the wire rule, and that the check fails on an expression in an input, on an expression node, on a dimension reading
  a name its sketch does not wire, on an unwired parameter and on an output that is no wire;
- that the sample, finished, sets no node aside (a check for that purpose, #627);
- SolidCraft's volume, box and body count at the defaults; the façade's volume, extrapolated from windows 3.01, 3.02
  and 3.03 mm deep to 3 mm, within 0.005 mm³ of SolidCraft's;
- the assembly at both ends of the gap;
- a second setting against values worked out by hand: the clip's box, its volume growing by 3 mm × L per millimetre of
  rail and by its section's area per millimetre of length, and the façade's box, its volume linear in its width and in
  its height;
- every slider at both ends of its range: each part it changes stays one closed body of the same genus, for the kernel
  and for manifold-3d.
