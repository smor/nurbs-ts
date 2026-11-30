# The editor, the viewer and the engine: which 3D engine, and what we build ourselves

Research for a new direction on the apps: the node editor (`editor/`), the viewer (`viewer/`) and the evaluation engine
behind them. The brief:

* take the editor, the viewer and the engine (kernel and view alike) as far as we can;
* do not tie our code to one 3D framework: another project hit limits in three.js, in speed and in developer
  experience;
* look at xeokit (the successor of xeogl, whose author built a view cube, sections and large-model handling for that
  project) and at other open-source engines, and use what exists rather than build it, exploded views first;
* 507 is the first user of whatever the kernel makes, and extends it as it needs;
* customizers that hide the graph, and pure NURBS viewers;
* our 3D can be put in any page, with the set of features the page chooses.

Engine facts are from each package as published on npm on 2026-11-29 (licence, version, and the files in the package,
read here), and from each project's own documentation pages. Where a feature was found in the source, the text says
so; where only in documentation, it names the page.

## 1. What we have

* **The kernel** (`src/`) has no rendering. `view/Inspect` turns curves, surfaces, B-reps and meshes into plain layers
  (`View`: points, lines and meshes as flat arrays, with exact normals, picking indices and scalar fields). The layer
  check (`npm run layers`) keeps three.js out of the library.
* **The engine** is the graph evaluator (`src/model/Graph.ts`) running in a worker (`editor/worker.ts`). It caches by
  content hash, so an edit rebuilds only the nodes downstream of it. Each solid is sent twice: the Booleans' analysis
  mesh at once, then a view mesh tessellated from the exact shell within 0.1 mm. A newer request stops older work.
  Print meshes (STL within 0.02 mm) are made on request. This is the same split Grasshopper uses: cached display
  meshes, downstream recompute, and baking on demand.
* **The apps** draw with three.js r187 (MIT). The editor's 3D view lives inside `editor/main.tsx` next to the React
  Flow canvas (34 `THREE.` uses there, 12 in `looks.ts`). The viewer (`viewer/main.ts`, 45 uses) draws `Inspect`
  layers.

So the kernel is already free of any framework. What is tied to three.js is the apps' drawing code, and it is
written twice: once in the editor and once in the viewer. Neither can be put in another page as a component.

## 2. The engines

| | licence | drawing API | view cube | sections | exploded view | large models | built for |
|---|---|---|---|---|---|---|---|
| **xeokit SDK** 2.6.114 | AGPL-3.0, or a commercial licence from Creoox AG | WebGL | `NavCubePlugin` | `SectionPlanesPlugin`, `FaceAlignedSectionPlanesPlugin`, capped sections (`scene/sectionCaps`) | none in the package | XKT format, double precision, data textures (`dtxEnabled`), `ViewCullPlugin`, `FastNavPlugin` | BIM and IFC |
| **three.js** r187 | MIT | WebGL 2 and WebGPU (`three.webgpu.js`, TSL shaders) | `ViewHelper` (axes, clickable) | clipping planes, `ClippingGroup` | none | `BatchedMesh`, instancing; no precision help | a toolkit, not a viewer |
| **Babylon.js** 9.38 | Apache-2.0 | WebGL and WebGPU | none built in | six scene clip planes | none | instances, thin instances, frozen materials | games and product viewers; a Viewer web component |
| **PlayCanvas** 2.24 | MIT | WebGL 2 and WebGPU (with compute) | none | none built in | none | batching, instancing | games and configurators; web components |
| **That Open engine** 3.6 | MIT | three.js | `ViewCube` (UI package) | `Clipper`, plane by double click | `Exploder`: each IFC storey moved by a fixed distance | "fragments", loaded in a worker | IFC and BIM |
| **Speckle viewer** 2.31 | Apache-2.0 | three.js | none found | `SectionTool`: a six-plane box, `SectionOutlines` | `ExplodeExtension`: radial from the scene centre | automatic batching, instancing, multi-level BVH, relative-to-eye rendering | Speckle's object model |
| **three-cad-viewer** 5.2 | MIT | three.js | an axes marker (`OrientationMarker`) | clipping planes | radial from the centre | per-part groups | CadQuery and build123d (OCP) |
| **Online3DViewer** 0.18 | MIT | three.js | none | none | none | none | opening files (STEP, IGES, 3DM, 3MF, …) |

Commercial engines, for reference only: HOOPS Visualize (Tech Soft 3D, which absorbed HOOPS Communicator) and
Autodesk's Platform Services viewer both have exploded views, sections and view cubes, and both need a licence per
product.

### xeokit

xeokit has the most of what the brief lists: a view cube, section planes with caps, measurements (distance and
angle), annotations, a tree view, transform gizmos, and real large-model work (double precision, a compact binary
format, data textures, culling while moving). Three things count against building on it:

1. **AGPL-3.0.** Its README: "any modifications or integrations of xeokit SDK into a project must also be
   open-sourced under AGPLv3", with "flexible commercial licensing options" from Creoox for closed products. A
   component meant to be put in any page, our own and other people's, cannot carry that unless every user buys a
   licence. We have no licence or contract with Creoox and do not intend to get one, so xeokit is a reference for
   design only: no xeokit code is copied or imported here.
2. **Built for BIM.** Its loaders, its format (XKT, converted from IFC) and its plugins (storeys, zones, BCF) serve
   buildings. We have exact B-reps with named faces; most of what makes xeokit fast is about millions of small
   triangulated building elements, which is not our case.
3. **WebGL only, and the next version stalled.** There is no WebGPU path. A rewrite was published as `@xeokit/sdk`
   and stopped at 0.1.5-alpha in April 2025.

What is worth taking from it is design, not code: the view cube's behaviour (faces, edges and corners clickable, the
cube turning with the camera), sections with caps, and moving to a cheaper drawing while the camera moves.

### three.js

three.js is the base the other open-source CAD and BIM viewers chose (That Open, Speckle, three-cad-viewer,
Online3DViewer). It is a toolkit. The limits that hurt in practice come from using its scene graph as the model: one
`Mesh` per object means one draw call each, ray picking walks every triangle unless a BVH is added, coordinates far
from the origin lose precision in 32-bit floats, and GPU memory must be freed by hand. Speckle shows how these are
handled on top of it: batching, multi-level BVHs, instancing and relative-to-eye rendering. With `BatchedMesh` and the
WebGPU renderer, three.js r187 has the pieces; what it lacks is a viewer around them.

### Babylon.js and PlayCanvas

Both are complete engines, each with WebGPU and web components, and both have permissive licences. Neither has CAD
tools: no view cube, no section caps, no explode, no exact measurement. Moving to either would cost a rewrite of the
drawing code and give no CAD feature in return. Either could be a second drawing backend later if the boundary in §4
holds.

## 3. Exploded views

Every open-source exploded view found does the same thing, read in the source:

* Speckle's `ExplodeExtension` moves each object along the line from the scene's centre to the centre of the object's
  bounding box, by a slider times the scene size.
* three-cad-viewer's `explode()` does the same per group, at 2.5 times the distance, animated.
* That Open's `Exploder` lifts each IFC storey by a fixed height.

This is not the industry's exploded view. In SolidWorks, Inventor, Onshape or Creo, an exploded view is a list of
steps. Each step moves chosen parts along a chosen direction, usually an axis of a mate (a bolt leaves its hole along
the hole's axis); trail lines show the path back; the steps are saved with the assembly and can be played as an
animation. Radial explosion moves a bolt sideways out of its hole, through the plate.

The method for doing it automatically is published. W. Li, M. Agrawala, B. Curless and D. Salesin, "Automated
generation of interactive 3D exploded view diagrams", *ACM Transactions on Graphics* 27(3), SIGGRAPH 2008, build an
explosion graph from **blocking relations**: for each pair of parts in contact, the directions in which one can move
away without passing through the other. Parts are taken off in an order in which each is free, each along a direction
in which nothing left blocks it, and nested sub-assemblies explode inside their parents. Directions come from the
contact geometry, and distances are chosen so parts do not overlap.

That needs geometry no viewer has, and the kernel already has most of it: exact B-reps with named faces, contacts and
clearances between posed solids (#150), and joints with axes (#152, a revolute joint's axis is the direction a pin
leaves its bore). So:

* **The exploded view belongs in the kernel**, as data: for each part, a list of steps (direction, distance, order),
  computed from blocking relations and joint axes, editable, saved in the document like a pose. Any viewer plays it by
  moving parts, which every engine can do. This is what 507 built for itself; here it would serve 507 and every
  other user.
* **Radial explosion** is ten lines in the viewer and is kept as the fallback for parts with no contacts.

There is no free library to take it from; there is a paper to implement, and the kernel is the right place for it.

## 4. The proposal: four layers, the framework only in the last

```
  kernel           src/                     exact geometry, no drawing (exists)
  engine           packages/engine          graph evaluation in a worker, a message protocol (exists inside the editor)
  scene            packages/scene           what to show, as plain data, and the CAD tools that compute on it
  drawing          packages/draw-three      one adapter per 3D framework: three.js first
  components       <nurbs-view>, <nurbs-customizer>, <nurbs-editor>   web components, features chosen per page
```

### Engine

Take `editor/worker.ts` and `editor/meshes.ts` out of the editor into a package with a typed message protocol:
evaluate a document (one output or all), stream analysis then view meshes, make export files, report node states.
The editor, the viewer, a customizer, 507 and Node scripts all use the same one. It owns the cache, so two
components on one page can share a worker.

### Scene

A plain-data description of what is shown, extending `Inspect`'s `View`:

* **parts**: a mesh as transferable arrays, a face name per triangle, exact normals, edges and seams as polylines,
  a look, and a transform (so poses and exploded views move parts without re-meshing);
* curves, points, planes and frames, once they are wires (#175, #179);
* section planes, exploded steps, measurements, annotations, camera views.

The CAD tools compute here, on exact geometry, not on triangles:

* **sections with caps**: the plane cuts the B-rep exactly (the surface/surface intersection we have), so the cap is
  a planar face with exact edges, not a stencil trick. Its outline can be dimensioned and exported.
* **measurement**: distances, angles and radii between named faces, edges and points, on the NURBS.
* **picking**: a triangle gives a face name; the face gives the node that made it (#179).
* **exploded views** (§3).

The scene is what 507 or any other project consumes when it wants our results and its own drawing.

### Drawing

One small interface, the only code that knows a framework: put a scene, update parts (mesh, transform, look,
visibility), set sections, set the camera, pick at a pixel, render to an image. three.js first, because both apps use
it, it is MIT, and r187 has WebGPU (with a WebGL 2 fallback, §7) and `BatchedMesh`; the adapter takes what Speckle shows (batches, a BVH or a GPU
id buffer for picking, coordinates relative to the eye) so the scene graph is never the model. A Babylon.js adapter can
follow if one is needed; the test of the boundary is that the second adapter needs no change above
it.

Rendering for tests (#169, headless GL) goes through the same interface.

### Components

Web components, so they go in plain HTML, React, 507 or any other page, with features chosen by attributes:

* `<nurbs-view>`: a pure NURBS viewer. Takes a scene, a STEP file, or a document and an output. Features: view
  cube, sections, explode, measure, tree, zebra and curvature, export. The current `viewer/` becomes a page using it.
* `<nurbs-customizer>`: a document with the graph hidden. Its number nodes already carry ranges and labels
  (`view.params`); the component lays them out as a form and shows the result. Which parameters show, and which
  export buttons, are set per page.
* `<nurbs-editor>`: the current editor, with the view replaced by `<nurbs-view>`.

The view cube is a component of our own: a small scene drawn in a corner by the same adapter, following xeokit's
design. It is small enough that taking a library for it would cost more than it saves.

## 5. What this gives the brief

| asked | how |
|---|---|
| not tied to a framework | only the drawing adapter imports one; the layer check enforces it, as it does for the kernel now |
| view cube, sections, large models | ours, on exact geometry; designs taken from xeokit and Speckle |
| exploded views, industry style | in the kernel, from contacts and joints (Li et al. 2008); radial as the fallback |
| 507 first | it uses the whole stack and changes only what it must, through extension points in each layer (§7) |
| customizers, pure NURBS viewers | `<nurbs-customizer>` and `<nurbs-view>` |
| our 3D anywhere, features chosen | web components with feature attributes |

## 6. Order

1. Engine package: the worker and its protocol out of the editor, used by both apps.
2. Scene and the three.js adapter: one drawing code for both apps; the editor and the viewer move onto it with no
   visible change.
3. `<nurbs-view>` with the view cube and sections with exact caps.
4. `<nurbs-customizer>`.
5. Exploded views in the kernel, after the contacts of #150 and the joint axes of #152.
6. Measurement and picking to nodes, with #179.

## 7. Decisions

Decided:

* **xeokit** is a reference for design only (AGPL-3.0, and no commercial licence will be sought).
* **WebGPU now, with a WebGL 2 fallback.** The three.js adapter uses the WebGPU renderer (`three.webgpu.js`), which
  falls back to WebGL 2 where WebGPU is missing. Our shaders (zebra, curvature, section highlights, face ids for
  picking) are written in TSL, which compiles to both WGSL and GLSL, so there is one code for both. Compute shaders
  (picking, culling and level of detail for large scenes, explode animation) are speed-ups with a CPU path, never
  needed for a correct picture. GPUs still work in 32-bit floats, so drawing stays relative to the eye; exact
  geometry stays in the kernel. Headless tests (#169) need a WebGPU implementation in Node (Dawn) or the WebGL 2
  path.
* **507 uses as much of the stack as it can, and changes only what it must.** It takes the engine, the scene, the
  three.js adapter and the components as they are, and adapts them where it differs. So every layer is built to be
  extended without forking: the engine's protocol and the scene accept extra fields that unknown code passes through;
  the adapter takes added drawing features (a material, an overlay, a tool) through a registration call; the
  components expose their engine, scene and adapter, and each feature (view cube, sections, explode, measure) is a
  module a page can leave out or replace. What 507 changes, it tries in 507 first; what turns out general moves back
  here.
