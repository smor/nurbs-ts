var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// The layer check (scripts/check-layers.mjs) is a gate, so its refusals are tested like code: the real script runs on
// small source trees made in a temporary folder, and its output and exit code are read (the scene's import rule and
// the package rule of docs/packages.md, #194).
describe("Layering: the scene's import rule, the package rule and the workspace packages", function(){
	var root = path.join(__dirname, '..');
	var script = path.join(root, 'scripts', 'check-layers.mjs');
	var pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
	// Inside a git hook the GIT_ variables point at this repository; nothing here needs git, but a script started from a
	// hook should see its own folder only.
	var env = Object.fromEntries(Object.entries(process.env).filter(function(e){ return !/^GIT_/.test(e[0]); }));
	var dir;
	beforeEach(function(){
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-layers-'));
		// the real script, where it resolves <dir>/src and <dir>/package.json, which keeps the repository's dependencies
		fs.mkdirSync(path.join(dir, 'scripts'));
		fs.copyFileSync(script, path.join(dir, 'scripts', 'check-layers.mjs'));
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies : pkg.dependencies }));
		// the script reads the sources with TypeScript's parser, which it imports from node_modules
		fs.symlinkSync(path.join(root, 'node_modules'), path.join(dir, 'node_modules'), 'dir');
		// the files outside the drawing adapter that may import three.js (#195): none, unless a case names some
		lists({}, {});
		// an empty library, for the cases that write only apps, tools and tests
		fs.mkdirSync(path.join(dir, 'src'));
	});
	afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

	var write = function(file, text){
		fs.mkdirSync(path.dirname(path.join(dir, 'src', file)), { recursive : true });
		fs.writeFileSync(path.join(dir, 'src', file), text);
	};
	var lists = function(allowed, notYetMoved){
		fs.writeFileSync(path.join(dir, 'scripts', 'three-imports.json'), JSON.stringify({ allowed : allowed, notYetMoved : notYetMoved }));
	};
	var check = function(){
		var r = child.spawnSync(process.execPath, [ path.join(dir, 'scripts', 'check-layers.mjs') ], { cwd : dir, encoding : 'utf8', env : env });
		return { status : r.status, out : r.stdout + r.stderr };
	};
	var refused = function(files, mention){
		Object.keys(files).forEach(function(f){ write(f, files[f]); });
		var r = check();
		r.status.should.equal(1, r.out);
		mention.forEach(function(m){ r.out.should.containEql(m); });
		r.out.should.match(/\d+ layering violation\(s\)/);
	};

	it('passes a clean tree: the scene imports core/Fdlibm, the engine and the view import the scene', function(){
		write('core/Fdlibm.ts', 'export const Fdlibm = {};\n');
		write('scene/Scene.ts', 'import { Fdlibm } from "../core/Fdlibm.js";\nimport { Gltf } from "./Gltf.js";\nexport const s = [Fdlibm, Gltf];\n');
		write('scene/Gltf.ts', 'export const Gltf = 1;\n');
		write('engine/Parts.ts', 'import { Scenes } from "../scene/Scene.js";\nexport const p = Scenes;\n');
		write('view/ViewScene.ts', 'import { Scenes } from "../scene/Scene.js";\nexport const v = Scenes;\n');
		write('eval/Cdt.ts', 'import monotone from "cdt2d/lib/monotone.js";\nimport inSphere from "robust-in-sphere";\nexport const c = [monotone, inSphere];\n');
		var r = check();
		r.status.should.equal(0, r.out);
		r.out.should.containEql('Layering:');
	});

	it('refuses a framework imported by a scene file, naming the file and the package', function(){
		refused({ 'scene/Scene.ts' : 'import * as THREE from "three";\nexport const s = THREE;\n' }, [ 'scene/Scene.ts:1', '"three"' ]);
	});

	it('refuses a scene file that imports a view file', function(){
		refused({ 'view/Inspect.ts' : 'export const i = 1;\n', 'scene/Scene.ts' : 'import { i } from "../view/Inspect.js";\nexport const s = i;\n' },
			[ 'scene/Scene.ts:1', 'view/Inspect.ts' ]);
	});

	it('refuses a scene file that imports a library file other than core/Fdlibm', function(){
		refused({ 'core/Vec.ts' : 'export const v = 1;\n', 'scene/Scene.ts' : 'import { v } from "../core/Vec.js";\nexport const s = v;\n' },
			[ 'scene/Scene.ts:1', 'core/Vec.ts', 'core/Fdlibm.ts' ]);
	});

	it('refuses a bare side-effect import of a framework in a view file', function(){
		refused({ 'view/Panel.ts' : '// a panel\nimport "react";\nexport const p = 1;\n' }, [ 'view/Panel.ts:2', '"react"', 'not a runtime dependency' ]);
	});

	it('refuses a dynamic import of a scoped framework in an engine file, naming the scoped package whole', function(){
		refused({ 'engine/Flow.ts' : 'export const f = () => import( "@xyflow/react/dist/style.css" );\n' }, [ 'engine/Flow.ts:1', '"@xyflow/react"' ]);
	});

	it('refuses a package imported by a scene file even when it is a runtime dependency', function(){
		refused({ 'scene/Scene.ts' : 'import createTriangulation from "cdt2d/lib/triangulation.js";\nexport const s = createTriangulation;\n' },
			[ 'scene/Scene.ts:1', '"cdt2d"', 'the scene imports no package' ]);
	});

	it('refuses a require call of a framework, and an export from one', function(){
		write('solid/A.ts', 'const t = require( "three" );\nexport const a = t;\n');
		write('solid/B.ts', 'export * from "react-dom";\n');
		var r = check();
		r.status.should.equal(1, r.out);
		r.out.should.containEql('solid/A.ts:1').and.containEql('"three"');
		r.out.should.containEql('solid/B.ts:1').and.containEql('"react-dom"');
		r.out.should.containEql('2 layering violation(s)');
	});

	it('refuses a framework imported by the entry point', function(){
		refused({ 'index.ts' : 'export * from "three";\n' }, [ 'index.ts:1', '"three"' ]);
	});

	it('still refuses an engine file that imports a view file', function(){
		refused({ 'view/Inspect.ts' : 'export const i = 1;\n', 'engine/Engine.ts' : 'import { i } from "../view/Inspect.js";\nexport const e = i;\n' },
			[ 'engine/Engine.ts:1', '"engine" may not depend on "view"' ]);
	});

	it('does not take a specifier named in a comment or a string for an import', function(){
		write('scene/Scene.ts', '// import "three";\n/* import( "react" ) and require( "react" ) */\nexport const s = "import \\"three\\" from \\"three\\"";\nexport const url = "https://example.com/x"; // import "react"\n');
		var r = check();
		r.status.should.equal(0, r.out);
	});

	// The sources are read by TypeScript's parser, which knows regex literals, template strings and comments: a regex literal
	// that looks like the start of a comment hides nothing, and a specifier inside a string is no import (CodeRabbit on #295).
	it('refuses a view import that follows a regex literal that looks like a block comment', function(){
		refused({ 'view/Inspect.ts' : 'export const i = 1;\n',
			'scene/A.ts' : 'const r = /a\\/*/;\nimport { X } from "../view/Inspect.js";\n/** doc */\nexport const a = [r, X];\n' },
			[ 'scene/A.ts:2', 'view/Inspect.ts', '"scene" may not depend on "view"' ]);
	});

	it('refuses a package import that follows a regex literal holding a backtick or a quote', function(){
		refused({
			'scene/B.ts' : 'const r = /`/;\nimport * as THREE from "three";\nexport const b = [r, THREE];\n',
			'solid/C.ts' : 'const q = /"/;\nconst d = /\\/*/;\nimport * as R from "react";\nexport const c = [q, d, R];\n' },
			[ 'scene/B.ts:2', 'solid/C.ts:3', '"three"', '"react"' ]);
	});

	it('refuses a side-effect import of a package that follows a regex literal that looks like a block comment', function(){
		refused({ 'scene/A.ts' : 'const r = /a\\/*/;\nimport "three";\n/** doc */\nexport const a = r;\n' },
			[ 'scene/A.ts:2', '"three"', 'the scene imports no package' ]);
	});

	it('refuses a side-effect import that follows another statement on the same line', function(){
		refused({ 'scene/A.ts' : 'export const n = 1; import "three";\n' }, [ 'scene/A.ts:1', '"three"', 'the scene imports no package' ]);
	});

	it('takes a require call inside a string for no import, and still finds one inside a template interpolation', function(){
		write('scene/A.ts', 'export const text = \'require("three")\';\n');
		var r = check();
		r.status.should.equal(0, r.out);
		write('scene/B.ts', 'export const t = `${ require( "three" ) }`;\n');
		refused({}, [ 'scene/B.ts:1', '"three"', '1 layering violation(s)' ]);
	});

	// The workspace packages (#319): constraints imports nothing, sketch only constraints by name and the kernel's core
	// and eval through its build, and only src/model may import the sketch.
	var writeAt = function(file, text){
		fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive : true });
		fs.writeFileSync(path.join(dir, file), text);
	};

	it('passes the packages\' allowed imports: constraints by name and core and eval through dist/ in the sketch, the sketch by name in the model', function(){
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies : Object.assign({ '@nurbs-ts/sketch' : '0.0.0' }, pkg.dependencies) }));
		writeAt('packages/constraints/src/index.ts', 'import { solve } from "./solve.js";\nexport const c = solve;\n');
		writeAt('packages/constraints/src/solve.ts', 'export const solve = 1;\n');
		writeAt('packages/sketch/src/index.ts', 'import { PACKAGE_NAME } from "@nurbs-ts/constraints";\nimport { Vec } from "../../../dist/core/Vec.js";\nimport type { Eval } from "../../../dist/eval/Eval.js";\nexport const s = [PACKAGE_NAME, Vec];\nexport type E = Eval;\n');
		write('model/Sketch.ts', 'import { PACKAGE_NAME } from "@nurbs-ts/sketch";\nexport const m = PACKAGE_NAME;\n');
		var r = check();
		r.status.should.equal(0, r.out);
		r.out.should.containEql('every import in src/ and packages/');
	});

	it('refuses the committed fixture, naming each broken rule with its file and line (test/fixtures/layers/forbidden)', function(){
		var from = path.join(__dirname, 'fixtures', 'layers', 'forbidden');
		fs.cpSync(path.join(from, 'src'), path.join(dir, 'src'), { recursive : true });
		fs.cpSync(path.join(from, 'packages'), path.join(dir, 'packages'), { recursive : true });
		// the model's import of the sketch is allowed when the sketch is a runtime dependency
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies : Object.assign({ '@nurbs-ts/sketch' : '0.0.0' }, pkg.dependencies) }));
		var r = check();
		r.status.should.equal(1, r.out);
		r.out.should.containEql('geom/Uses.ts:1 imports the workspace package "@nurbs-ts/sketch": the folders of src/ that may import it: model');
		r.out.should.containEql('model/Reach.ts:1 imports packages/sketch/src/index.js: a file of src/ imports nothing outside src/ by path');
		r.out.should.containEql('packages/constraints/src/index.ts:2 imports dist/core/Vec.js: the folders of the library @nurbs-ts/constraints may import: none');
		r.out.should.containEql('packages/sketch/src/index.ts:1 imports dist/solid/Brep.js: the folders of the library @nurbs-ts/sketch may import: src/core, src/eval');
		r.out.should.containEql('packages/sketch/src/index.ts:2 imports src/core/Vec.js: a package reads the library from its build, ../../../dist/core/');
		r.out.should.containEql('packages/sketch/src/index.ts:3 imports the package "three": the packages @nurbs-ts/sketch may import: @nurbs-ts/constraints');
		r.out.should.containEql('packages/joints: a workspace package with no rules in scripts/check-layers.mjs');
		// nothing else: the model's import of the sketch, the sketch's import of constraints and of dist/eval pass
		r.out.should.not.containEql('Sketched.ts');
		r.out.should.not.containEql('index.ts:4');
		r.out.should.not.containEql('index.ts:5');
		r.out.should.containEql('7 layering violation(s)');
	});

	it('refuses a workspace package imported by a library file even when it is a runtime dependency, unless the folder is listed', function(){
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies : Object.assign({ '@nurbs-ts/constraints' : '0.0.0' }, pkg.dependencies) }));
		refused({ 'model/Solve.ts' : 'export const s = () => import( "@nurbs-ts/constraints" );\n' },
			[ 'model/Solve.ts:1', '"@nurbs-ts/constraints"', 'the folders of src/ that may import it: none', '1 layering violation(s)' ]);
	});

	// Since #323 the packages are bundled into the library and published under its name (nurbs-ts/sketch): the model imports
	// the sketch through that self-reference, which is no dependency; other folders, and unexported names, are refused.
	it('passes the model\'s self-reference to the bundled sketch, and refuses it elsewhere or for a name the library does not export', function(){
		fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name : 'nurbs-ts', exports : { '.' : './dist/index.js', './sketch' : './dist/sketch/index.js' }, dependencies : pkg.dependencies }));
		write('model/Sketch.ts', 'import type { SketchDocument } from "nurbs-ts/sketch";\nexport type D = SketchDocument;\n');
		var r = check();
		r.status.should.equal(0, r.out);
		refused({ 'geom/Uses.ts' : 'import { solveSketch } from "nurbs-ts/sketch";\nexport const u = solveSketch;\n',
			'model/Other.ts' : 'export const o = () => import( "nurbs-ts/constraints" );\n' },
			[ 'geom/Uses.ts:1 imports the workspace package "@nurbs-ts/sketch" (as "nurbs-ts/sketch"): the folders of src/ that may import it: model',
				'model/Other.ts:1 imports "nurbs-ts/constraints": the library names itself only to import a bundled workspace package (nurbs-ts/sketch',
				'2 layering violation(s)' ]);
	});

	it('refuses the entry point when it reaches into packages/ by path', function(){
		refused({ 'index.ts' : 'export * from "./core/Vec.js";\nexport * from "../packages/sketch/src/index.js";\n', 'core/Vec.ts' : 'export const v = 1;\n' },
			[ 'index.ts:2', 'packages/sketch/src/index.js', 'imports nothing outside src/ by path', '1 layering violation(s)' ]);
	});

	it('finds an import written through a link to the repository under the repository (macOS: /var is a link to /private/var)', function(){
		var link = dir + '-link';
		fs.symlinkSync(dir, link, 'dir');
		try {
			writeAt('packages/sketch/src/index.ts', 'export const s = 1;\n');
			writeAt('packages/sketch/src/Abs.ts', '/// <reference path="' + path.join(link, 'src', 'model', 'Model.ts').split(path.sep).join('/') + '" />\nexport const a = 1;\n');
			refused({ 'model/Model.ts' : 'export const m = 1;\n' }, [ 'packages/sketch/src/Abs.ts:1 imports src/model/Model.ts', '1 layering violation(s)' ]);
		} finally { fs.unlinkSync(link); }
	});

	it('refuses a subpath of a workspace package, and reads a triple-slash reference as an import', function(){
		writeAt('packages/constraints/src/index.ts', 'export const c = 1;\n');
		writeAt('packages/sketch/src/index.ts', 'import { c } from "@nurbs-ts/constraints/dist/index.js";\nexport const s = c;\n');
		writeAt('packages/sketch/src/Ref.ts', '/// <reference path="../../../src/model/Model.ts" />\nexport const r = 1;\n');
		writeAt('packages/sketch/src/Abs.ts', '/// <reference path="' + path.join(dir, 'src', 'model', 'Model.ts').split(path.sep).join('/') + '" />\nexport const a = 1;\n');
		refused({ 'model/Model.ts' : 'export const m = 1;\n' },
			[ 'packages/sketch/src/index.ts:1', '"@nurbs-ts/constraints/dist/index.js": a workspace package is imported by its bare name',
				'packages/sketch/src/Ref.ts:1 imports src/model/Model.ts', 'packages/sketch/src/Abs.ts:1 imports src/model/Model.ts', '3 layering violation(s)' ]);
	});

	it('reads .mts, .cts and .tsx files of a package as it reads .ts files (CodeRabbit on #336)', function(){
		writeAt('packages/sketch/src/Bad.mts', 'import * as THREE from "three";\nexport const bad = THREE;\n');
		writeAt('packages/sketch/src/Bad2.cts', 'export const r = require( "react" );\n');
		writeAt('packages/constraints/src/View.tsx', 'import { v } from "../../../dist/core/Vec.js";\nexport const x = v;\n');
		// an import inside JSX is read only when the file is parsed as TSX
		writeAt('packages/sketch/src/El.tsx', 'export const el = <p>{import( "three" )}</p>;\n');
		refused({ 'core/Vec.ts' : 'export const v = 1;\n' },
			[ 'packages/sketch/src/Bad.mts:1', '"three"', 'packages/sketch/src/Bad2.cts:1', '"react"', 'packages/constraints/src/View.tsx:1', 'packages/sketch/src/El.tsx:1', '4 layering violation(s)' ]);
	});

	it('refuses a package that reaches another package by path', function(){
		writeAt('packages/constraints/src/index.ts', 'export const c = 1;\n');
		writeAt('packages/sketch/src/index.ts', 'import { c } from "../../constraints/src/index.js";\nexport const s = c;\n');
		refused({ 'core/Vec.ts' : 'export const v = 1;\n' }, [ 'packages/sketch/src/index.ts:1', 'packages/constraints/src/index.js', 'another package by its name', '1 layering violation(s)' ]);
	});

	// The third walk (#195): only the drawing adapter, packages/draw-three, imports three.js. The apps, the tools, the tests
	// and every package's tests are read, and a file outside the adapter needs its name in scripts/three-imports.json.
	var threeRefused = function(files, mention){
		Object.keys(files).forEach(function(f){ writeAt(f, files[f]); });
		var r = check();
		r.status.should.equal(1, r.out);
		mention.forEach(function(m){ r.out.should.containEql(m); });
		r.out.should.containEql('only the drawing adapter, packages/draw-three, imports three.js');
		r.out.should.containEql('1 layering violation(s)');
	};

	it('refuses a viewer file that imports three.js, naming its line', function(){
		threeRefused({ 'viewer/main.ts' : '// the viewer\nimport * as THREE from "three";\nexport const v = THREE;\n' }, [ 'viewer/main.ts:2 imports three.js ("three")', 'scripts/three-imports.json' ]);
	});

	it('refuses an editor file that imports a three.js sub-path', function(){
		threeRefused({ 'editor/lines.ts' : 'import { Line2 } from "three/examples/jsm/lines/Line2.js";\nexport const l = Line2;\n' }, [ 'editor/lines.ts:1', '"three/examples/jsm/lines/Line2.js"' ]);
	});

	it('refuses a dynamic import of three.js in a test helper written in .cjs', function(){
		threeRefused({ 'test/support/helper.cjs' : 'async function f(){\n\tvar THREE = await import(\'three\');\n\treturn THREE;\n}\nmodule.exports = f;\n' }, [ 'test/support/helper.cjs:2' ]);
	});

	it('refuses a require call of three.js in a .js file of the playground', function(){
		threeRefused({ 'playground/old.js' : 'const THREE = require("three");\nmodule.exports = THREE;\n' }, [ 'playground/old.js:1' ]);
	});

	it('refuses a .jsx file of the editor that imports three.js beside its JSX', function(){
		threeRefused({ 'editor/View.jsx' : 'import * as THREE from "three";\nexport const View = () => <p>{String(THREE.REVISION)}</p>;\n' }, [ 'editor/View.jsx:1' ]);
	});

	it('refuses a script in .mjs that re-exports from a three.js sub-path', function(){
		threeRefused({ 'scripts/tool.mjs' : 'export { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";\n' }, [ 'scripts/tool.mjs:1', 'OrbitControls.js' ]);
	});

	it('refuses three.js in a package\'s tests', function(){
		writeAt('packages/sketch/src/index.ts', 'export const s = 1;\n');
		threeRefused({ 'packages/sketch/test/testSketch.cjs' : 'const THREE = require("three");\nmodule.exports = THREE;\n' }, [ 'packages/sketch/test/testSketch.cjs:1' ]);
	});

	// The adapter's row in the package table (03-03 of #195): three.js by any of its paths in every file under
	// packages/draw-three/, nothing else; and no folder of src/ may import the adapter.
	it('passes three.js in every file under packages/draw-three/, its sources and its tests', function(){
		writeAt('packages/draw-three/src/Draw.ts', 'import * as THREE from "three";\nimport { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";\nexport const d = [ THREE, OrbitControls ];\n');
		writeAt('packages/draw-three/test/testDraw.cjs', 'const THREE = require("three");\nmodule.exports = THREE;\n');
		var r = check();
		r.status.should.equal(0, r.out);
		r.out.should.not.containEql('imports three.js');
	});

	it('refuses the drawing adapter a workspace package, and the library the drawing adapter', function(){
		writeAt('packages/sketch/src/index.ts', 'export const s = 1;\n');
		writeAt('packages/draw-three/src/Draw.ts', 'import { s } from "@nurbs-ts/sketch";\nexport const d = s;\n');
		writeAt('src/view/Shown.ts', 'import { createDrawing } from "@nurbs-ts/draw-three";\nexport const c = createDrawing;\n');
		var r = check();
		r.status.should.not.equal(0);
		r.out.should.containEql('packages/draw-three/src/Draw.ts:1 imports the package "@nurbs-ts/sketch"');
		r.out.should.containEql('view/Shown.ts:1 imports the workspace package "@nurbs-ts/draw-three": the folders of src/ that may import it: none');
		r.out.should.containEql('3 layering violation(s)');
	});

	it('does not take three.js named in a string or a comment for an import', function(){
		writeAt('playground/main.ts', '// import * as THREE from "three";\nexport const text = \'export * as THREE from "three";\';\n');
		writeAt('test/testBundle.cjs', 'var stdin = { contents : \'export * from "./previews.ts"; export * as THREE from "three";\' };\nmodule.exports = stdin;\n');
		var r = check();
		r.status.should.equal(0, r.out);
		r.out.should.containEql('three.js: imported only by the drawing adapter and the 0 files named in scripts/three-imports.json (0 not yet moved).');
	});

	it('passes a file named under allowed, and one named under notYetMoved, and counts them', function(){
		writeAt('scripts/check-page/scene-viewer.mjs', 'import { Scene } from "three";\nexport const s = Scene;\n');
		writeAt('viewer/main.ts', 'import * as THREE from "three";\nexport const v = THREE;\n');
		lists({ 'scripts/check-page/scene-viewer.mjs' : 'The owner\'s named exception.' }, { 'viewer/main.ts' : '03-04' });
		var r = check();
		r.status.should.equal(0, r.out);
		r.out.should.containEql('three.js: imported only by the drawing adapter and the 2 files named in scripts/three-imports.json (1 not yet moved).');
	});

	it('refuses a listed file that is missing, and one that no longer imports three.js, by name', function(){
		writeAt('viewer/main.ts', 'export const v = 1;\n');
		lists({ 'test/support/gone.cjs' : 'A reason.' }, { 'viewer/main.ts' : '03-04' });
		var r = check();
		r.status.should.equal(1, r.out);
		r.out.should.containEql('test/support/gone.cjs: named in scripts/three-imports.json but missing');
		r.out.should.containEql('viewer/main.ts: named in scripts/three-imports.json but imports no three.js any more: take it off the list');
		r.out.should.containEql('2 layering violation(s)');
	});

	it('refuses a tree with no scripts/three-imports.json', function(){
		fs.rmSync(path.join(dir, 'scripts', 'three-imports.json'));
		var r = check();
		r.status.should.equal(1, r.out);
		r.out.should.containEql('scripts/three-imports.json: missing or not JSON');
		r.out.should.containEql('1 layering violation(s)');
	});

	it('does not read the layer check\'s own fixtures, installed files or built files', function(){
		writeAt('test/fixtures/layers/forbidden/viewer/main.ts', 'import "three";\n');
		writeAt('editor/dist/main.js', 'import "three";\n');
		writeAt('playground/node_modules/x/index.js', 'import "three";\n');
		var r = check();
		r.status.should.equal(0, r.out);
	});

	// The overlay layer (#650): the editor's HTML over the 3D view reads the view adapters through their types alone.
	it('passes the overlay layer\'s allowed imports: its own files, react, and the drawing package\'s types', function(){
		writeAt('editor/overlay/labels.ts', '/// <reference path="./more.ts" />\nimport type { ViewAdapter } from "@nurbs-ts/draw-three";\nimport { type DrawVec, type ViewPoint } from "@nurbs-ts/draw-three";\nimport { more } from "./more.js";\nexport type A = ViewAdapter | DrawVec | ViewPoint;\nexport const m = more;\n');
		writeAt('editor/overlay/more.ts', 'export type { ViewCapabilities } from "@nurbs-ts/draw-three";\nexport const more = 1;\n');
		writeAt('editor/overlay/Menu.tsx', 'import { useState } from "react";\nexport const M = () => { const [a] = useState( 0 ); return <p>{a}</p>; };\n');
		var r = check();
		r.status.should.equal(0, r.out);
		r.out.should.containEql('Overlay: the 3 files of editor/overlay/ read the view adapters through their types alone.');
	});

	it('refuses, in the overlay layer, a value of the drawing package, three.js, another package and another editor file, each by file and line', function(){
		writeAt('editor/overlay/bad.ts', 'import type { ViewAdapter } from "@nurbs-ts/draw-three";\nimport { meshAdapter } from "@nurbs-ts/draw-three";\nimport { type Drawing, createDrawing } from "@nurbs-ts/draw-three";\n' +
			'import "@nurbs-ts/draw-three";\nimport { Vector3 } from "three";\nimport { ReactFlow } from "@xyflow/react";\nimport { FOV } from "../fit.js";\nexport { meshAdapter as m } from "@nurbs-ts/draw-three";\n' +
			'export const x = [meshAdapter, createDrawing, Vector3, ReactFlow, FOV];\nexport type T = ViewAdapter | Drawing;\n');
		var r = check();
		r.status.should.equal(1, r.out);
		r.out.should.containEql('editor/overlay/bad.ts:2 imports a value of "@nurbs-ts/draw-three": the overlay layer reads the view adapters through their types alone');
		r.out.should.containEql('editor/overlay/bad.ts:3 imports a value of "@nurbs-ts/draw-three"');
		r.out.should.containEql('editor/overlay/bad.ts:4 imports a value of "@nurbs-ts/draw-three"');
		r.out.should.containEql('editor/overlay/bad.ts:5 imports the package "three": the overlay layer may import react and the types of @nurbs-ts/draw-three');
		r.out.should.containEql('editor/overlay/bad.ts:5 imports three.js ("three")');
		r.out.should.containEql('editor/overlay/bad.ts:6 imports the package "@xyflow/react"');
		r.out.should.containEql('editor/overlay/bad.ts:7 imports editor/fit.js: the overlay layer imports only its own files by path');
		r.out.should.containEql('editor/overlay/bad.ts:8 imports a value of "@nurbs-ts/draw-three"');
		// the type import on line 1 passes
		r.out.should.not.containEql('bad.ts:1 ');
		r.out.should.containEql('8 layering violation(s)');
	});

	it('refuses, in the overlay layer, a triple-slash reference that reaches outside it, relative or absolute (CodeRabbit on #653)', function(){
		writeAt('editor/fit.ts', 'export const FOV = 1;\n');
		writeAt('editor/overlay/ok.ts', 'export const ok = 1;\n');
		writeAt('editor/overlay/ref.ts', '/// <reference path="./ok.ts" />\n/// <reference path="../fit.ts" />\n/// <reference path="' + path.join(dir, 'editor', 'fit.ts').split(path.sep).join('/') + '" />\nexport const r = 1;\n');
		var r = check();
		r.status.should.equal(1, r.out);
		r.out.should.containEql('editor/overlay/ref.ts:2 imports editor/fit.ts: the overlay layer imports only its own files by path');
		r.out.should.containEql('editor/overlay/ref.ts:3 imports editor/fit.ts: the overlay layer imports only its own files by path');
		// the reference to its own folder on line 1 passes
		r.out.should.not.containEql('ref.ts:1 ');
		r.out.should.containEql('2 layering violation(s)');
	});

	it('passes the real tree: npm run layers', function(){
		// what `npm run layers` runs, run without npm: npm's own start-up took over 20 s under a full parallel run (a push's
		// check, 2026-12-11), for a check that takes 0.05 s
		JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.layers.should.equal('node scripts/check-layers.mjs');
		var r = child.spawnSync(process.execPath, [ 'scripts/check-layers.mjs' ], { cwd : root, encoding : 'utf8', env : env });
		r.status.should.equal(0, r.stdout + r.stderr);
		r.stdout.should.containEql('Layering: every import in src/ and packages/ follows docs/packages.md.');
		r.stdout.should.containEql('three.js: imported only by the drawing adapter and the 2 files named in scripts/three-imports.json (0 not yet moved).');
		r.stdout.should.containEql('Overlay: the 3 files of editor/overlay/ read the view adapters through their types alone.');
	});
});
