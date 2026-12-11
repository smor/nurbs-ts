var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');

// The layer check (scripts/check-layers.mjs) is a gate, so its refusals are tested like code: the real script runs on
// small source trees made in a temporary folder, and its output and exit code are read (the scene's import rule and
// the package rule of docs/packages.md, #194).
describe("Layering: the scene's import rule and the package rule", function(){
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
	});
	afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

	var write = function(file, text){
		fs.mkdirSync(path.dirname(path.join(dir, 'src', file)), { recursive : true });
		fs.writeFileSync(path.join(dir, 'src', file), text);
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

	it('passes the real tree: npm run layers', function(){
		// what `npm run layers` runs, run without npm: npm's own start-up took over 20 s under a full parallel run (a push's
		// check, 2026-12-11), for a check that takes 0.05 s
		JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.layers.should.equal('node scripts/check-layers.mjs');
		var r = child.spawnSync(process.execPath, [ 'scripts/check-layers.mjs' ], { cwd : root, encoding : 'utf8', env : env });
		r.status.should.equal(0, r.stdout + r.stderr);
		r.stdout.should.containEql('Layering: every import in src/ follows docs/packages.md.');
	});
});
