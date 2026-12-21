// nurbs-ts entry point.
//
// Every class is available as a named export (e.g. `import { NurbsCurve } from "nurbs-ts"`), and the
// upstream namespace layout (`verb.core`, `verb.eval`, `verb.geom`) is kept on the default export, next to the new
// `verb.solid` (watertight meshes) and `verb.recipes` (parametric models) namespaces. `verb.exe`, upstream's worker
// dispatcher, is gone: verb's `...Async` methods compute on the calling thread (`geom/Promised.ts`), and evaluation off
// the main thread is the engine's, for whole documents (#193).

import { ArrayExtensions } from "./core/ArrayExtensions.js";
import { Binomial } from "./core/Binomial.js";
import { BoundingBox } from "./core/BoundingBox.js";
import { Constants } from "./core/Constants.js";
import { Plane, Ray, NurbsCurveData, NurbsSurfaceData, MeshData, PolylineData, VolumeData, Pair, Interval } from "./core/Data.js";
export type { Point, Vector, Matrix, KnotArray, Tri, UV } from "./core/Data.js";
import { CurveCurveIntersection, CurveSurfaceIntersection, MeshIntersectionPoint, PolylineMeshIntersection, SurfaceSurfaceIntersectionPoint, TriSegmentIntersection, CurveTriPoint, SurfacePoint, CurvePoint } from "./core/Intersections.js";
import { KdTree, BinaryHeap, KdPoint, KdNode } from "./core/KdTree.js";
import { LazyCurveBoundingBoxTree } from "./core/LazyCurveBoundingBoxTree.js";
import { LazyMeshBoundingBoxTree } from "./core/LazyMeshBoundingBoxTree.js";
import { LazyPolylineBoundingBoxTree } from "./core/LazyPolylineBoundingBoxTree.js";
import { LazySurfaceBoundingBoxTree } from "./core/LazySurfaceBoundingBoxTree.js";
import { Mat, LUDecomp } from "./core/Mat.js";
import { Mesh } from "./core/Mesh.js";
import { MeshBoundingBoxTree } from "./core/MeshBoundingBoxTree.js";
import { Minimizer, MinimizationResult } from "./core/Minimizer.js";
import { SerializableBase, Deserializer } from "./core/Serialization.js";
export type { ISerializable } from "./core/Serialization.js";
import { SurfaceBoundingBoxTree } from "./core/SurfaceBoundingBoxTree.js";
import { Trig } from "./core/Trig.js";
import { Degrees } from "./core/Degrees.js";
export type { SinCos } from "./core/Degrees.js";
import { Vec } from "./core/Vec.js";
import { Fdlibm } from "./core/Fdlibm.js";
import { Analyze, KnotMultiplicity } from "./eval/Analyze.js";
import { Check } from "./eval/Check.js";
import { Divide, CurveLengthSample } from "./eval/Divide.js";
import { Eval } from "./eval/Eval.js";
import { Fair } from "./eval/Fair.js";
import { THB } from "./eval/THB.js";
export type { THBSpace, THBFunction, THBBasis, THBSample, THBFitOptions } from "./eval/THB.js";
export type { FairCurveOptions, FairSurfaceOptions } from "./eval/Fair.js";
import { Fit } from "./eval/Fit.js";
import { Transfinite } from "./eval/Transfinite.js";
export type { Ribbon } from "./eval/Transfinite.js";
import { Crossings, CrossingError } from "./eval/Crossings.js";
export type { Crossing, CrossingPoint, CrossingOverlap, CrossingCurve, CrossingSegment, CrossingCircle, CrossingArc, CrossingNurbs, CurveEnd, CrossingErrorReason } from "./eval/Crossings.js";
import { Intersect as EvalIntersect } from "./eval/Intersect.js";
export type { IBoundingBoxTree } from "./eval/Intersect.js";
import { Make } from "./eval/Make.js";
import { Modify } from "./eval/Modify.js";
import { Offset } from "./eval/Offset.js";
export type { OffsetOptions, OffsetResult } from "./eval/Offset.js";
import { RotationMinimizingFrames, Sweep } from "./eval/Sweep.js";
export type { Frame, FrameOptions, SweepOptions, SweepResult } from "./eval/Sweep.js";
import { Tess, AdaptiveRefinementOptions, AdaptiveRefinementNode } from "./eval/Tess.js";
import { GridDensity } from "./eval/GridDensity.js";
export type { BezierPatch, PatchBounds, GridSpacing, CameraBox, PixelView } from "./eval/GridDensity.js";
import { Arc } from "./geom/Arc.js";
import { BezierCurve } from "./geom/BezierCurve.js";
import { Circle } from "./geom/Circle.js";
import { ConicalSurface } from "./geom/ConicalSurface.js";
import { CylindricalSurface } from "./geom/CylindricalSurface.js";
import { Ellipse } from "./geom/Ellipse.js";
import { EllipseArc } from "./geom/EllipseArc.js";
import { ExtrudedSurface } from "./geom/ExtrudedSurface.js";
export type { ICurve } from "./geom/ICurve.js";
export type { ISurface } from "./geom/ISurface.js";
import { Intersect } from "./geom/Intersect.js";
import { Line } from "./geom/Line.js";
import { NurbsCurve } from "./geom/NurbsCurve.js";
import { NurbsSurface } from "./geom/NurbsSurface.js";
import { RevolvedSurface } from "./geom/RevolvedSurface.js";
import { SphericalSurface } from "./geom/SphericalSurface.js";
import { SweptSurface } from "./geom/SweptSurface.js";
import { Welder, BrepSolid, FaceMesher } from "./solid/Brep.js";
export type { BrepFace, BrepOrigin, BrepOriginPiece, FaceCut, FaceTessellation } from "./solid/Brep.js";
import { BrepBoolean } from "./solid/BrepBoolean.js";
import { RegionGraph } from "./solid/BooleanRegions.js";
export type { RegionNode, RegionLink, RegionFace, RegionConflict } from "./solid/BooleanRegions.js";
export type { TrimmedFace, BooleanOptions, BooleanResult } from "./solid/BrepBoolean.js";
import { ShellBuilder } from "./solid/BrepShell.js";
import { PointInFace, CELL_OUTSIDE, CELL_INSIDE, CELL_MIXED } from "./solid/PointInFace.js";
export type { FaceTrimIndex, PointInFaceOptions, PointInFaceStats } from "./solid/PointInFace.js";
import { MassPropertiesOf } from "./solid/MassProperties.js";
export type { MassProperties } from "./solid/MassProperties.js";
import { Clearance } from "./solid/Clearance.js";
import { ProfileOffset } from "./solid/ProfileOffset.js";
export type { ClearanceResult, ClearanceWitness, ClearanceOptions } from "./solid/Clearance.js";
import { Extrusion } from "./solid/Extrusion.js";
import { ProfileSweep } from "./solid/ProfileSweep.js";
import { Lathe } from "./solid/Lathe.js";
export type { ProfileSpec, ProfilePath, ProfileSegmentSpec, ProfilePoint } from "./solid/Extrusion.js";
export type { ProfileSweepOptions, SweepEnd, SweepFold, SweepFrame } from "./solid/ProfileSweep.js";
import { ShellMesher } from "./solid/ShellMesher.js";
export type { MeshTolerance, ShellMesh } from "./solid/ShellMesher.js";
export type { BrepShell, ShellEdge, ShellFace, ShellOptions, ShellTopology } from "./solid/BrepShell.js";
import { Fillet } from "./solid/Fillet.js";
export type { FilletSide, FilletSection, FilletResult, FilletRadius, FilletShape } from "./solid/Fillet.js";
import { FilletCorner } from "./solid/FilletCorner.js";
import { BrepEdges } from "./solid/BrepEdges.js";
import { Primitives } from "./solid/primitives/Primitives.js";
export type { PrismOptions, Density } from "./solid/primitives/Primitives.js";
import { Profile } from "./solid/primitives/Profile.js";
export type { ProfileSegment, CapLoop, ProfileDensity } from "./solid/primitives/Profile.js";
import { Profiles } from "./solid/primitives/Profiles.js";
import { Polyhedra } from "./solid/primitives/Polyhedra.js";
import { Catalog } from "./solid/primitives/Catalog.js";
export type { CatalogEntry, CatalogParameter } from "./solid/primitives/Catalog.js";
import { Nodes } from "./solid/primitives/Nodes.js";
export type { LoftOptions, LoftType, NodeDensity, PipeCaps, Sweep2Options } from "./solid/primitives/Nodes.js";
export type { PolyhedronData } from "./solid/primitives/Polyhedra.js";
export type { DomainSide, SolidEdge } from "./solid/BrepEdges.js";
export type { OpenBlend, TrimPoint, ThirdEdge, CornerPatch } from "./solid/FilletCorner.js";
import { IntersectionCertificate } from "./solid/IntersectionCertificate.js";
import { Growth } from "./solid/Growth.js";
export type { GrowthZone, GrowthOptions, GrowthResult, GrownSolid } from "./solid/Growth.js";
export type { IntersectionCertificateResult, IntersectionCertificateOptions } from "./solid/IntersectionCertificate.js";
import { Implicit } from "./solid/Implicit.js";
export type { Field, Grade, LatticePattern } from "./solid/Implicit.js";
import { Makeable } from "./solid/Makeable.js";
export type { Machine, MakeableReport } from "./solid/Makeable.js";
import { MeshBVH } from "./solid/MeshBVH.js";
import { Shell } from "./solid/Shell.js";
export type { VesselMeshOptions } from "./solid/Shell.js";
import { SurfaceIntersect } from "./solid/SurfaceIntersect.js";
export type { SurfaceDomain, IntersectionCurve, SurfaceIntersectOptions, SurfaceIntersection } from "./solid/SurfaceIntersect.js";
import { SurfaceLoops } from "./solid/SurfaceLoops.js";
export type { LoopSurface, CriticalPoint, LoopOptions, LoopStart } from "./solid/SurfaceLoops.js";
import { TriMesh } from "./solid/TriMesh.js";
export type { ManifoldMeshArrays, ManifoldReport } from "./solid/TriMesh.js";
import { ApplianceRecipe } from "./recipes/Appliance.js";
export type { ApplianceParams, Appliance } from "./recipes/Appliance.js";
import { BooleanObjectsRecipe } from "./recipes/BooleanObjects.js";
export type { MugParams, Mug, PierceParams, PiercedVessel } from "./recipes/BooleanObjects.js";
import { FreeformVesselRecipe } from "./recipes/FreeformVessel.js";
export type { VesselHarmonic, FreeformVesselParams, FreeformVessel } from "./recipes/FreeformVessel.js";
import { SweptObjectsRecipe } from "./recipes/SweptObjects.js";
export type { SweptObject, KnotPipeParams, TwistedRingParams, RibbonKnotParams } from "./recipes/SweptObjects.js";
import { Inspect } from "./view/Inspect.js";
import { ViewScene, VIEW_NORMAL_LENGTH_TOL } from "./view/ViewScene.js";
export type { ViewSceneField, ViewSceneLayer, ViewSceneItem, ViewSceneRead } from "./view/ViewScene.js";
export type { LayerKind, ViewLayer, ViewItem, View, InspectOptions, BrepViewOptions } from "./view/Inspect.js";
import { Step } from "./io/Step.js";
import { Svg } from "./io/Svg.js";
import { Laser, KerfError } from "./laser/Laser.js";
import { Model, ModelError } from "./model/Model.js";
import { Canonical } from "./model/Canonical.js";
export type { Affine, CanonicalForm, CanonicalHit, CanonicalMesh, CanonicalPacked, CanonicalPlacement, CanonicalShape } from "./model/Canonical.js";
import { PreviewPlans } from "./model/PreviewPlans.js";
export type { PreviewPlan, PreviewPlanLeaf, PreviewPlanOptions } from "./model/PreviewPlans.js";
import { RayPlans } from "./model/RayPlans.js";
import { RayRoots } from "./model/RayRoots.js";
import { CanonicalRegion } from "./model/CanonicalRegion.js";
export type { RegionPiece } from "./model/CanonicalRegion.js";
import { CanonicalPolyhedron } from "./model/CanonicalPolyhedron.js";
export type { PolyhedronFace } from "./model/CanonicalPolyhedron.js";
import { CanonicalRevolution } from "./model/CanonicalRevolution.js";
export type { RayBounds, RayCrossing, RayHit, RayIsland, RayPlan, RayPlanOptions } from "./model/RayPlans.js";
export type { ModelPreview, ModelPreviewLeaf } from "./model/Model.js";
export type { ModelDocument, ModelFeature, ModelValue, ModelPoint, ModelEdgeRule, ModelResult, ModelVerdict, ModelDefect, ModelCheck, ModelWall, ModelLattice } from "./model/Model.js";
import { Expr } from "./core/Expr.js";
import { Graph, GraphError } from "./model/Graph.js";
import { Materials, MATERIAL_KIT, CUSTOM_MATERIAL } from "./model/Materials.js";
export type { MaterialEntry, MaterialValues } from "./model/Materials.js";
import { Wires } from "./model/Wires.js";
import { WireValues } from "./model/WireValues.js";
export type { WireCurve } from "./model/WireValues.js";
export type { WireSurface } from "./model/WireValues.js";
export type { WireParams } from "./model/WireValues.js";
export type { WireNurbs } from "./model/WireValues.js";
export type { WireNurbsSurface } from "./model/WireValues.js";
export type { WireFrame } from "./model/WireValues.js";
export type { WireType, CurveKind } from "./model/Wires.js";
export type { WireConversion, WireAccept } from "./model/Wires.js";
export type { WireKinds } from "./model/Wires.js";
export type { GraphPlane, GraphCurveData, GraphSurfaceData } from "./model/Graph.js";
export type { GraphCompiledValue } from "./model/Graph.js";
export type { GraphValue } from "./model/Graph.js";
export type { GraphValues } from "./model/Graph.js";
export type { GraphValuesOptions } from "./model/Graph.js";
export type { WirePreview } from "./model/Graph.js";
export type { GraphResolved } from "./model/Graph.js";
import { Scenes, SCENE_VERSION, MODEL_FRAME, NO_NORMAL } from "./scene/Scene.js";
export type { Scene, SceneLook, SceneLines, ScenePartInput, ScenePart, SceneArray } from "./scene/Scene.js";
export type { SceneBrep, SceneCurve, SceneSurface, SceneEdgeUse } from "./scene/Brep.js";
import { GLTF } from "./scene/Gltf.js";
import { Shelf } from "./scene/Shelf.js";
import { Fingerprint } from "./scene/Fingerprint.js";
export type { ShelfSpec, ShelfLayout, Box as ShelfBox } from "./scene/Shelf.js";
export type { Gltf, GltfObject, GltfAsset, GltfScene, GltfNode, GltfMesh, GltfPrimitive, GltfMaterial, GltfAccessor, GltfBufferView, GltfBuffer, GltfExtras, MeshFeatures, StructuralMetadata } from "./scene/Gltf.js";
import { Meshes } from "./engine/Meshes.js";
import { Parts } from "./engine/Parts.js";
import { FaceEdges } from "./solid/FaceEdges.js";
export type { EdgeLines, FaceEdgeLines } from "./solid/FaceEdges.js";
export type { CornerNormal, CornerUV, PackedMesh, PackOptions } from "./engine/Meshes.js";
import { Engine } from "./engine/Engine.js";
export type { EngineSend, EngineOptions } from "./engine/Engine.js";
import { EngineClient, EngineView } from "./engine/Client.js";
export type { EngineListener, ViewOptions } from "./engine/Client.js";
import { ENGINE_PROTOCOL, PROTOCOL_FIELDS } from "./engine/Protocol.js";
import { Quality } from "./engine/Quality.js";
export type { QualityTask, QualityProfile, QualityOverride, QualityOverrides } from "./engine/Quality.js";
import { Pacing } from "./engine/Pacing.js";
export type { EvaluateRequest, EngineRequest, ExportRequest, PreviewRequest, PreviewReply, PartReply, ShelfReply, FileReply, EngineFailure, EngineReply, ResultReply, RefineReply, DoneReply, RefusedReply, EngineLook, Extras, EnginePort } from "./engine/Protocol.js";
export type { GraphWire, GraphPort, GraphNodeType, GraphNode, GraphDocument, GraphResult, GraphOptions, GraphMesh, GraphPose, GraphClearance, GraphClearanceOptions } from "./model/Graph.js";
export type { StepOptions, StepTopology, StepModel } from "./io/Step.js";
export type { SvgOptions, SvgDocument, SvgPathData } from "./io/Svg.js";
import { registerSerializable } from "./core/Serialization.js";

export {
    ArrayExtensions,
    Binomial,
    BoundingBox,
    Constants,
    Plane,
    Ray,
    NurbsCurveData,
    NurbsSurfaceData,
    MeshData,
    PolylineData,
    VolumeData,
    Pair,
    Interval,
    CurveCurveIntersection,
    CurveSurfaceIntersection,
    MeshIntersectionPoint,
    PolylineMeshIntersection,
    SurfaceSurfaceIntersectionPoint,
    TriSegmentIntersection,
    CurveTriPoint,
    SurfacePoint,
    CurvePoint,
    KdTree,
    BinaryHeap,
    KdPoint,
    KdNode,
    LazyCurveBoundingBoxTree,
    LazyMeshBoundingBoxTree,
    LazyPolylineBoundingBoxTree,
    LazySurfaceBoundingBoxTree,
    Mat,
    LUDecomp,
    Mesh,
    MeshBoundingBoxTree,
    Minimizer,
    MinimizationResult,
    SerializableBase,
    Deserializer,
    SurfaceBoundingBoxTree,
    Trig,
    Degrees,
    Vec,
    Fdlibm,
    Analyze,
    KnotMultiplicity,
    Check,
    Divide,
    CurveLengthSample,
    Eval,
    Fair,
    THB,
    Fit,
    Transfinite,
    Crossings,
    CrossingError,
    EvalIntersect,
    Make,
    Modify,
    Offset,
    RotationMinimizingFrames,
    Sweep,
    Tess,
    GridDensity,
    AdaptiveRefinementOptions,
    AdaptiveRefinementNode,
    Arc,
    BezierCurve,
    Circle,
    ConicalSurface,
    CylindricalSurface,
    Ellipse,
    EllipseArc,
    ExtrudedSurface,
    Intersect,
    Line,
    NurbsCurve,
    NurbsSurface,
    RevolvedSurface,
    SphericalSurface,
    SweptSurface,
    Welder,
    BrepSolid,
    FaceMesher,
    BrepBoolean,
    RegionGraph,
    ShellBuilder,
    PointInFace,
    CELL_OUTSIDE,
    CELL_INSIDE,
    CELL_MIXED,
    MassPropertiesOf,
    Clearance,
    ProfileOffset,
    Extrusion,
    ProfileSweep,
    Lathe,
    ShellMesher,
    Fillet,
    FilletCorner,
    BrepEdges,
    Primitives,
    Profile,
    Profiles,
    Polyhedra,
    Catalog,
    Nodes,
    Implicit,
    IntersectionCertificate,
    Growth,
    Makeable,
    MeshBVH,
    Shell,
    SurfaceIntersect,
    SurfaceLoops,
    TriMesh,
    ApplianceRecipe,
    BooleanObjectsRecipe,
    FreeformVesselRecipe,
    SweptObjectsRecipe,
    Inspect,
    ViewScene,
    VIEW_NORMAL_LENGTH_TOL,
    Step,
    Svg,
    Laser,
    KerfError,
    Model,
    Canonical,
    CanonicalRegion,
    CanonicalPolyhedron,
    CanonicalRevolution,
    PreviewPlans,
    RayPlans,
    RayRoots,
    Graph,
    GraphError,
    Materials,
    MATERIAL_KIT,
    CUSTOM_MATERIAL,
    Wires,
    WireValues,
    ModelError,
    Expr,
    Scenes,
    Shelf,
    Fingerprint,
    SCENE_VERSION,
    MODEL_FRAME,
    NO_NORMAL,
    GLTF,
    Meshes,
    Parts,
    FaceEdges,
    Engine,
    EngineClient,
    EngineView,
    ENGINE_PROTOCOL,
    PROTOCOL_FIELDS,
    Quality,
    Pacing,
    registerSerializable,
};

export const core = {
    ArrayExtensions,
    Binomial,
    BoundingBox,
    Constants,
    Plane,
    Ray,
    NurbsCurveData,
    NurbsSurfaceData,
    MeshData,
    PolylineData,
    VolumeData,
    Pair,
    Interval,
    CurveCurveIntersection,
    CurveSurfaceIntersection,
    MeshIntersectionPoint,
    PolylineMeshIntersection,
    SurfaceSurfaceIntersectionPoint,
    TriSegmentIntersection,
    CurveTriPoint,
    SurfacePoint,
    CurvePoint,
    KdTree,
    BinaryHeap,
    KdPoint,
    KdNode,
    LazyCurveBoundingBoxTree,
    LazyMeshBoundingBoxTree,
    LazyPolylineBoundingBoxTree,
    LazySurfaceBoundingBoxTree,
    Mat,
    LUDecomp,
    Mesh,
    MeshBoundingBoxTree,
    Minimizer,
    MinimizationResult,
    SerializableBase,
    Deserializer,
    SurfaceBoundingBoxTree,
    Trig,
    Degrees,
    Vec,
    Fdlibm,
};
export const eval_ = {
    Analyze,
    KnotMultiplicity,
    Check,
    Divide,
    CurveLengthSample,
    Eval,
    Fair,
    THB,
    Fit,
    Transfinite,
    Crossings,
    CrossingError,
    Intersect: EvalIntersect,
    Make,
    Modify,
    Offset,
    RotationMinimizingFrames,
    Sweep,
    Tess,
    GridDensity,
    AdaptiveRefinementOptions,
    AdaptiveRefinementNode,
};
export const geom = {
    Arc,
    BezierCurve,
    Circle,
    ConicalSurface,
    CylindricalSurface,
    Ellipse,
    EllipseArc,
    ExtrudedSurface,
    Intersect,
    Line,
    NurbsCurve,
    NurbsSurface,
    RevolvedSurface,
    SphericalSurface,
    SweptSurface,
};
export const solid = {
    Welder,
    BrepSolid,
    FaceMesher,
    BrepBoolean,
    RegionGraph,
    ShellBuilder,
    PointInFace,
    MassPropertiesOf,
    Clearance,
    ProfileOffset,
    Extrusion,
    Lathe,
    ShellMesher,
    Fillet,
    FilletCorner,
    BrepEdges,
    Primitives,
    Profile,
    Profiles,
    Polyhedra,
    Catalog,
    Nodes,
    Implicit,
    IntersectionCertificate,
    Growth,
    Makeable,
    MeshBVH,
    Shell,
    SurfaceIntersect,
    SurfaceLoops,
    TriMesh,
};
export const recipes = {
    ApplianceRecipe,
    BooleanObjectsRecipe,
    FreeformVesselRecipe,
    SweptObjectsRecipe,
};
export const view = {
    Inspect,
};

export const io = {
    Step,
    Svg,
};

export const laser = {
    Laser,
    KerfError,
};

export const model = {
    Model,
    Canonical,
    CanonicalRegion,
    CanonicalPolyhedron,
    CanonicalRevolution,
    PreviewPlans,
    RayPlans,
    RayRoots,
    Graph,
    GraphError,
    ModelError,
    Expr,
};

const verb = { core, eval: eval_, geom, solid, recipes, view, io, model };
export default verb;

// register every class so that `Deserializer.deserialize` can rebuild serialized objects
for (const [nsName, members] of Object.entries(verb)) {
    for (const [name, value] of Object.entries(members)) {
        if (typeof value === "function" && /^[A-Z]/.test(name)) registerSerializable(nsName + "." + name, value);
    }
}
