import type { GraphDocument } from "../src/index.js";
import { SAMPLE } from "./sample.js";
import vase from "./samples/art-nouveau-vase.graph.json";
import column from "./samples/vine-column.graph.json";
import fern from "./samples/fern-sprout.graph.json";
import tulip from "./samples/tulip-lamp.graph.json";
import italy from "./samples/ceramics/italy-by-period.graph.json";
import bracket from "./samples/wall-bracket.graph.json";
import helix from "./samples/helix-frames.graph.json";
import plate from "./samples/sketched-plate.graph.json";
import chamfered from "./samples/sketched-plate-chamfer.graph.json";
import battens from "./samples/batten-bracket.graph.json";
import supportTv from "./samples/support-tv-vivatech.graph.json";
import crank from "../test/fixtures/formats/crank.graph.json";
import flywheel from "../test/fixtures/507/A-pin-overhanging-window.graph.json";
import windows from "../test/fixtures/507/D-six-windows.graph.json";
import rimSpoke from "../test/fixtures/507/E-flush-union.graph.json";

// The graphs the editor offers to open: freeform showcases (editor/samples), and mechanisms from the test fixtures,
// the 507 project's among them. `doc` is copied before it is opened. Each opens on its finished part: a sample whose
// first output is an intermediate step (a fixture's outputs record each step for the tests) names its last node with
// `show`, which the 3D view draws (editor/geometry.ts shownNode).
export interface Sample { group : string, title : string, doc : GraphDocument }

const g = ( d : unknown ) => d as GraphDocument;
// the document opening on node `id`: the fixture file itself is left as it is, for the tests that read it
const show = ( d : unknown, id : string ) : GraphDocument => ({ ...g( d ), view : { ...g( d ).view, show : id } });
export const SAMPLES : Array<Sample> = [
    { group : "Freeform", title : "Vase, art nouveau or Greek", doc : g( vase ) },
    { group : "Freeform", title : "Vine column", doc : g( column ) },
    { group : "Freeform", title : "Fern sprout", doc : g( fern ) },
    { group : "Freeform", title : "Tulip lamp", doc : g( tulip ) },
    { group : "Freeform", title : "Helix frames: planes facing every way", doc : g( helix ) },
    { group : "Sketches", title : "Sketched plate: a constrained sketch, extruded", doc : g( plate ) },
    { group : "Sketches", title : "Sketched plate with one more segment: the other faces keep their names", doc : g( chamfered ) },
    { group : "Collections", title : "Pottery of ancient Italy, by period and form", doc : g( italy ) },
    { group : "Printable parts", title : "Wall bracket, with options (switches, a component)", doc : g( bracket ) },
    { group : "Printable parts", title : "Batten bracket (équerre de liteaux), a configurator", doc : g( battens ) },
    { group : "Printable parts", title : "TV stand Vivatech: façade and stand with its clip, exploded (sketches, every link a wire)", doc : g( supportTv ) },
    { group : "Mechanisms", title : "Box less a cone, rounded", doc : SAMPLE },
    { group : "Mechanisms", title : "Crank and connecting rod", doc : g( crank ) },
    { group : "Mechanisms", title : "507: flywheel with a pin", doc : g( flywheel ) },
    { group : "Mechanisms", title : "507: six windows", doc : show( windows, "c5" ) },
    { group : "Mechanisms", title : "507: rim and spoke", doc : g( rimSpoke ) },
];

