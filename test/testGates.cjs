var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), child = require('child_process');
var budget = require('./support/budget.cjs');

// The two test levels (test/README.md, "Two levels") are chosen by scripts, so the choice is tested like code: on
// small repositories and reports made here, through the scripts' real output and exit codes.
describe("Gates: the two test levels", function(){
	var scripts = path.join(__dirname, '..', 'scripts');
	// Inside a git hook (the pre-push hook runs this suite) git sets GIT_DIR and friends, and in a linked worktree
	// GIT_DIR is absolute: a `git init` or `git commit` in a temporary folder would then write to this repository.
	// Every git and script started here gets an environment without them, so it only ever sees its own folder.
	var env = Object.fromEntries(Object.entries(process.env).filter(function(e){ return !/^GIT_/.test(e[0]); }));
	var node = function(cwd, script, args){
		return child.spawnSync(process.execPath, [ path.join(scripts, script) ].concat(args), { cwd : cwd, encoding : 'utf8', env : env });
	};
	var tmp = function(){ return fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-gates-')); };
	var git = function(cwd){
		var args = Array.prototype.slice.call(arguments, 1);
		return child.execFileSync('git', [ '-c', 'user.name=t', '-c', 'user.email=t@example.com' ].concat(args), { cwd : cwd, encoding : 'utf8', env : env });
	};
	var write = function(dir, file, text){
		fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive : true });
		fs.writeFileSync(path.join(dir, file), text);
	};

	describe('gate-fast picks the @slow tests a change can reach', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'src/solid/Fillet.ts', 'export const a = 1;\n');
			write(dir, 'src/core/Vec.ts', 'export const v = 1;\n');
			write(dir, 'test/testFillet.cjs', "it('rounds a box @slow'); // uses Fillet\n");
			write(dir, 'test/testFilletCorner.cjs', "it('a corner @slow'); // uses FilletCorner, not the other\n");
			write(dir, 'test/testQuick.cjs', "it('adds vectors'); // uses Fillet, but none of its tests is tagged\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var picked = function(){
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main', '--list' ]);
			r.status.should.equal(0, r.stderr);
			var m = /spec files: (.*)$/m.exec(r.stdout);
			return m[1] === 'none' ? [] : m[1].split(' ');
		};

		it('a source file brings the specs that name it as a whole word, and only those with @slow tests', function(){
			write(dir, 'src/solid/Fillet.ts', 'export const a = 2;\n');
			picked().should.eql([ 'testFillet.cjs' ]);
		});

		it('an uncommitted new spec, and a committed change to another, both count', function(){
			write(dir, 'test/testNew.cjs', "it('a new slow one @slow');\n");
			write(dir, 'test/testFilletCorner.cjs', "it('a corner, changed @slow');\n");
			git(dir, 'add', 'test/testFilletCorner.cjs');
			git(dir, 'commit', '-q', '-m', 'change');
			picked().should.eql([ 'testFilletCorner.cjs', 'testNew.cjs' ]);
		});

		it('a source file no spec names brings none', function(){
			write(dir, 'src/core/Vec.ts', 'export const v = 2;\n');
			picked().should.eql([]);
		});

		// the workspace packages (#319): their specs are the gate's too, and a package's file is looked for only in the
		// package's own specs and in those that name the package
		it('a package\'s file brings its own @slow specs and those that name the package, not a library spec that only shares the word', function(){
			write(dir, 'packages/sketch/src/index.ts', 'export const s = 1;\n');
			write(dir, 'packages/sketch/test/testSketch.cjs', "it('solves a big one @slow'); // index\n");
			write(dir, 'test/testIndex.cjs', "it('loads the index @slow');\n");
			write(dir, 'test/testUsesSketch.cjs', "it('a model with a sketch @slow'); // require('@nurbs-ts/sketch'), its index\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'packages');
			git(dir, 'checkout', '-q', '-b', 'more');
			write(dir, 'packages/sketch/src/index.ts', 'export const s = 2;\n');
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'more', '--list' ]);
			r.status.should.equal(0, r.stderr);
			/spec files: (.*)$/m.exec(r.stdout)[1].split(' ').should.eql([ 'testSketch.cjs', 'testUsesSketch.cjs' ]);
		});
	});

	// #195: a spec that draws names the paths that reach its drawing, and a change under one of them brings its @slow tests
	describe('gate-fast runs a drawing spec\'s @slow tests when a path it draws from changes', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'viewer/main.ts', 'export const v = 1;\n');
			write(dir, 'editor/main.tsx', 'export const e = 1;\n');
			write(dir, 'scripts/check-page/png.mjs', 'export const p = 1;\n');
			write(dir, 'docs/viewer.md', '# The viewer\n');
			write(dir, 'test/testViewerPictures.cjs', "// gate:fast draws: viewer/ scripts/check-page/\nit('pictures every example @slow');\n");
			write(dir, 'test/testTwoLines.cjs', "// gate:fast draws: editor/\n// gate:fast draws: playground/main.ts\nit('pictures the editor @slow');\n");
			write(dir, 'test/testNoLine.cjs', "it('draws the viewer, says so only in words @slow');\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var slowOf = function(){
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main', '--list' ]);
			r.status.should.equal(0, r.stderr);
			r.stdout.split('\n').filter(Boolean).length.should.equal(5, r.stdout);
			var m = /@slow tests of \d+ spec files: (.*)$/m.exec(r.stdout);
			return m[1] === 'none' ? [] : m[1].split(' ');
		};

		it('an app file under a named prefix brings the spec, and a spec without the line is unchanged', function(){
			write(dir, 'viewer/main.ts', 'export const v = 2;\n');
			slowOf().should.eql([ 'testViewerPictures.cjs' ]);
		});

		it('either of two prefixes on one line counts: a check page tool brings the spec', function(){
			write(dir, 'scripts/check-page/png.mjs', 'export const p = 2;\n');
			slowOf().should.eql([ 'testViewerPictures.cjs' ]);
		});

		it('two lines in one spec both count, a file prefix included', function(){
			write(dir, 'playground/main.ts', 'export const g = 1;\n');
			slowOf().should.eql([ 'testTwoLines.cjs' ]);
			write(dir, 'editor/main.tsx', 'export const e = 2;\n');
			slowOf().should.eql([ 'testTwoLines.cjs' ]);
		});

		it('a deleted drawing file counts too', function(){
			fs.rmSync(path.join(dir, 'viewer', 'main.ts'));
			slowOf().should.eql([ 'testViewerPictures.cjs' ]);
		});

		it('a Markdown file under docs/ brings no drawing spec', function(){
			write(dir, 'docs/viewer.md', '# The viewer, changed\n');
			slowOf().should.eql([]);
		});
	});

	// #604: the editor is built by esbuild, which does not check types, so gate:fast runs `npm run typecheck:editor`
	// (tsc -p editor) when a file under editor/ changes, and only then; here the script is a stand-in whose exit code
	// is chosen, so the test reads what the gate does with it, not TypeScript
	describe('gate-fast runs the editor\'s type check when a file under editor/ changes', function(){
		var dir;
		var scripts = function(code){
			write(dir, 'package.json', JSON.stringify({ name : 't', scripts : { 'typecheck:editor' : 'node -e "console.log(\'types checked\'); process.exit(' + code + ')"' } }) + '\n');
		};
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			scripts(0);
			write(dir, '.mocharc.cjs', 'module.exports = { timeout : 20000, require : [] };\n');
			write(dir, 'editor/main.tsx', 'export const e = 1;\n');
			write(dir, 'editor/notes.md', '# notes\n');
			write(dir, 'viewer/main.ts', 'export const v = 1;\n');
			write(dir, 'docs/x.md', '# x\n');
			write(dir, 'test/testVec.cjs', "it('adds vectors');\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var choice = function(){
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main', '--list' ]);
			r.status.should.equal(0, r.stderr);
			var m = /^gate:fast: editor type check: (yes|no) \((.*)\)$/m.exec(r.stdout);
			should.exist(m, r.stdout);
			r.stdout.should.not.containEql('types checked');
			return m[1] + ' (' + m[2] + ')';
		};

		it('a changed, a new or a deleted file under editor/ brings it; it is counted', function(){
			write(dir, 'editor/main.tsx', 'export const e = 2;\n');
			choice().should.equal('yes (1 file under editor/)');
			write(dir, 'editor/controls/New.tsx', 'export const n = 1;\n');
			choice().should.equal('yes (2 files under editor/)');
			git(dir, 'checkout', '-q', '--', 'editor/main.tsx');
			fs.rmSync(path.join(dir, 'editor', 'controls'), { recursive : true });
			fs.rmSync(path.join(dir, 'editor', 'main.tsx'));
			choice().should.equal('yes (1 file under editor/)');
		});

		it('a change elsewhere does not: another app, a doc, a spec, a file whose name only starts like it', function(){
			choice().should.equal('no (nothing under editor/ changed)');
			write(dir, 'viewer/main.ts', 'export const v = 2;\n');
			write(dir, 'docs/x.md', '# x, changed\n');
			write(dir, 'test/testVec.cjs', "it('adds vectors, changed');\n");
			write(dir, 'editors.md', '# not the editor\n');
			choice().should.equal('no (nothing under editor/ changed)');
		});

		it('runs the check, fails the gate when it fails and passes when it passes, and names it in the wb-summary line', function(){
			// a Markdown file under editor/: no spec to run, so the gate's verdict is the check's alone
			write(dir, 'editor/notes.md', '# notes, changed\n');
			git(dir, 'commit', '-q', '-am', 'notes');
			scripts(2);
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.stdout.should.containEql('types checked');
			r.stdout.should.match(/^gate:fast: editor type check FAILED in \d+ s$/m);
			r.status.should.equal(1, r.stdout + r.stderr);
			scripts(0);
			r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.stdout.should.match(/^gate:fast: editor type check passed in \d+ s$/m);
			r.stdout.should.match(/^wb-summary: gate:fast \(.*, editor types\)$/m);
			r.status.should.equal(0, r.stdout + r.stderr);
		});
	});

	// #337: the untagged specs are chosen by the case of each changed file; anything not known runs every spec
	describe('gate-fast picks the untagged specs by what changed', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', '{ "name" : "t", "workspaces" : [ "packages/*" ] }\n');
			write(dir, '.mocharc.cjs', 'module.exports = { timeout : 20000, require : [] };\n');
			write(dir, '.gitignore', 'node_modules\n');
			write(dir, 'src/core/Vec.ts', 'export const v = 1;\n');
			write(dir, 'docs/x.md', '# x\n');
			write(dir, 'docs/scene.md', '# scene\n');
			write(dir, 'test/testScene.cjs', "fs.readFileSync(path.join(ROOT, 'docs/scene.md'));\n");
			write(dir, 'test/testMentions.cjs', "// follows the rule of docs/x.md and docs/scene.md, named in a comment only\n");
			write(dir, 'test/testQuotes.cjs', "// see 'docs/quoted.md': quoted, even in a comment\n");
			write(dir, 'test/testVec.cjs', "it('adds vectors');\n");
			write(dir, 'test/testUsesSketch.cjs', "it('a model with a sketch'); // require('@nurbs-ts/sketch')\n");
			write(dir, 'packages/constraints/package.json', '{ "name" : "@nurbs-ts/constraints" }\n');
			write(dir, 'packages/constraints/src/index.ts', 'export const c = 1;\n');
			write(dir, 'packages/constraints/test/testConstraints.cjs', "it('solves');\n");
			write(dir, 'packages/sketch/package.json', '{ "name" : "@nurbs-ts/sketch", "dependencies" : { "@nurbs-ts/constraints" : "0.0.0" } }\n');
			write(dir, 'packages/sketch/src/index.ts', 'export const s = 1;\n');
			write(dir, 'packages/sketch/test/testSketch.cjs', "it('draws');\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var ALL = [ 'testMentions.cjs', 'testQuotes.cjs', 'testScene.cjs', 'testUsesSketch.cjs', 'testVec.cjs', 'testConstraints.cjs', 'testSketch.cjs' ];
		// the case line and the specs it names (every spec when the case is "everything", which lists none)
		var picked = function(){
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main', '--list' ]);
			r.status.should.equal(0, r.stderr);
			var m = /^gate:fast: untagged tests, (.+?): (\d+) specs?(?:: (.*))?$/m.exec(r.stdout);
			should.exist(m, r.stdout);
			var files = m[1].indexOf('everything') === 0 ? ALL : m[3] === 'none' ? [] : m[3].split(' ');
			files.length.should.equal(Number(m[2]));
			return { kind : m[1], specs : files };
		};

		it('a change to docs/x.md picks no spec, and says "docs only"', function(){
			write(dir, 'docs/x.md', '# x, changed\n');
			write(dir, 'docs/picture.png', 'not really a png');
			picked().should.eql({ kind : 'docs only', specs : [] });
		});

		// the search reads text, not code: a quoted path in a comment is taken, the safe way to err
		it('a quoted path in a comment picks its spec: one spec too many, never one too few', function(){
			write(dir, 'docs/quoted.md', '# new\n');
			picked().should.eql({ kind : 'docs only', specs : [ 'testQuotes.cjs' ] });
		});

		it('a change to docs/scene.md picks the spec that reads its path, not one that names it in a comment', function(){
			write(dir, 'docs/scene.md', '# scene, changed\n');
			picked().should.eql({ kind : 'docs only', specs : [ 'testScene.cjs' ] });
		});

		it('a change in packages/sketch/src picks the sketch\'s specs and the library spec that names @nurbs-ts/sketch', function(){
			write(dir, 'packages/sketch/src/index.ts', 'export const s = 2;\n');
			picked().should.eql({ kind : 'package sketch', specs : [ 'testUsesSketch.cjs', 'testSketch.cjs' ] });
		});

		it('a change in packages/constraints also picks the sketch, which depends on it', function(){
			write(dir, 'packages/constraints/src/index.ts', 'export const c = 2;\n');
			picked().should.eql({ kind : 'package constraints', specs : [ 'testUsesSketch.cjs', 'testConstraints.cjs', 'testSketch.cjs' ] });
		});

		it('a change to a spec picks that spec only; with a doc beside it, still that spec, and both are named', function(){
			write(dir, 'test/testVec.cjs', "it('adds vectors, changed');\n");
			picked().should.eql({ kind : 'spec only', specs : [ 'testVec.cjs' ] });
			write(dir, 'docs/x.md', '# x, changed\n');
			picked().should.eql({ kind : 'spec, docs', specs : [ 'testVec.cjs' ] });
		});

		it('a package that imports another without listing it in its manifest, even by a template literal, still counts as its dependent', function(){
			write(dir, 'packages/sketch/package.json', '{ "name" : "@nurbs-ts/sketch" }\n');
			write(dir, 'packages/sketch/src/index.ts', 'export const s = require(`@nurbs-ts/constraints`).c;\n');
			git(dir, 'commit', '-q', '-am', 'the manifest forgets constraints');
			git(dir, 'branch', '-f', 'main');
			write(dir, 'packages/constraints/src/index.ts', 'export const c = 2;\n');
			picked().should.eql({ kind : 'package constraints', specs : [ 'testUsesSketch.cjs', 'testConstraints.cjs', 'testSketch.cjs' ] });
		});

		// a library spec reaches what src/ imports through dist/, without naming the package
		it('a package the library\'s src/ imports, or one it uses, picks every spec', function(){
			write(dir, 'src/model/Sketch.ts', 'import { s } from "@nurbs-ts/sketch";\nexport const m = s;\n');
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'the library uses the sketch');
			git(dir, 'branch', '-f', 'main');
			write(dir, 'packages/sketch/src/index.ts', 'export const s = 2;\n');
			picked().should.eql({ kind : 'everything (packages/sketch/src/index.ts: src/ imports @nurbs-ts/sketch)', specs : ALL });
			git(dir, 'checkout', '-q', '--', '.');
			write(dir, 'packages/constraints/src/index.ts', 'export const c = 2;\n');
			picked().kind.should.equal('everything (packages/constraints/src/index.ts: src/ imports @nurbs-ts/sketch)');
		});

		// src/core/Vec.ts left this list with #567: a library module now picks the specs that reach it (tested below)
		[ 'src/index.ts', 'package.json', 'scripts/new-thing.mjs', 'test/support/hooks.cjs', 'tsconfig.json', 'odd.file' ].forEach(function(f){
			it('a change to ' + f + ' picks every spec', function(){
				write(dir, f, '// changed\n');
				picked().should.eql({ kind : 'everything (' + f + ')', specs : ALL });
			});
		});

		it('a deleted source file beside a doc change still picks every spec', function(){
			fs.rmSync(path.join(dir, 'src/core/Vec.ts'));
			write(dir, 'docs/x.md', '# x, changed\n');
			picked().should.eql({ kind : 'everything (src/core/Vec.ts)', specs : ALL });
		});

		// the run itself, and the line workbench reads into the Tested-Affected trailer
		it('a docs-only change runs no test, passes, and says so in its wb-summary line', function(){
			write(dir, 'docs/x.md', '# x, changed\n');
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.status.should.equal(0, r.stdout + r.stderr);
			r.stdout.should.match(/^gate:fast: untagged tests: none to run \(docs only: 0 specs\)$/m);
			r.stdout.should.match(/^wb-summary: gate:fast \(untagged tests of docs only: 0 specs, @slow of none\)$/m);
		});

		it('a spec-only change runs that spec\'s tests and no other, and a failing one fails the gate', function(){
			fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(dir, 'node_modules'));

			write(dir, 'test/testVec.cjs', "it('adds vectors in the spec that changed', function(){});\n");
			write(dir, 'test/testScene.cjs', "it('must not run', function(){ throw new Error('ran a spec the change cannot reach'); });\n");
			git(dir, 'add', 'test/testScene.cjs');
			git(dir, 'commit', '-q', '-m', 'a failing spec on the base');
			git(dir, 'branch', '-f', 'main');
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.status.should.equal(0, r.stdout + r.stderr);
			r.stdout.should.match(/1 passing/);
			r.stdout.should.not.match(/must not run/);
			r.stdout.should.match(/^wb-summary: gate:fast \(untagged tests of spec only: 1 spec, @slow of none\)$/m);
			write(dir, 'test/testVec.cjs', "it('fails', function(){ throw new Error('red'); });\n");
			node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]).status.should.equal(1);
		});

		it('no change at all picks every spec', function(){
			picked().should.eql({ kind : 'everything (no change)', specs : ALL });
		});
	});

	// #567: a library module picks the specs that reach it through src/'s import graph and the names they use, and an
	// editor file the specs whose esbuild bundles include it; a spec whose reach cannot be decided always runs
	describe('gate-fast picks the specs that reach a changed module of src/ or editor/', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', '{ "name" : "t" }\n');
			write(dir, '.mocharc.cjs', 'module.exports = { timeout : 20000, require : [] };\n');
			// Leaf <- Mid <- index; Other <- index, re-exported under another name and as a namespace key
			write(dir, 'src/core/Leaf.ts', 'export function leafThing() { return 1; }\n');
			write(dir, 'src/geom/Mid.ts', 'import { leafThing } from "../core/Leaf.js";\nexport class MidCurve { n = leafThing(); }\n');
			write(dir, 'src/geom/Other.ts', 'export class OtherCurve {}\n');
			write(dir, 'src/index.ts', 'import { MidCurve } from "./geom/Mid.js";\nimport { OtherCurve } from "./geom/Other.js";\n' +
				'export { MidCurve, OtherCurve as RenamedCurve };\nexport const geom = { MidCurve, Other : OtherCurve };\n');
			write(dir, 'test/support/mid.cjs', "var lib = require('../../dist/index.js');\nmodule.exports = function(){ return new lib.MidCurve(); };\n");
			write(dir, 'test/support/takes.cjs', 'module.exports = function(lib){ return lib; };\n');
			write(dir, 'test/testUsesMid.cjs', "var lib = require('../dist/index.js');\nit('mid', function(){ new lib.geom.MidCurve(); });\n");
			write(dir, 'test/testUsesOther.cjs', "var lib = require('../dist/index.js');\nit('other', function(){ new lib.RenamedCurve(); lib.geom.Other; });\n");
			write(dir, 'test/testDirect.cjs', "var leaf = require('../dist/core/Leaf.js');\nit('leaf', function(){ leaf.leafThing(); });\n");
			write(dir, 'test/testDynamic.cjs', "var lib = require('../dist/index.js');\nit('dynamic', function(){ lib['Mid' + 'Curve']; });\n");
			write(dir, 'test/testPasses.cjs', "var lib = require('../dist/index.js');\nvar takes = require('./support/takes.cjs');\nit('passes', function(){ takes(lib); });\n");
			write(dir, 'test/testScripts.cjs', "var cp = require('child_process');\nit('runs a script', function(){ cp; });\n");
			write(dir, 'test/testHelper.cjs', "var mid = require('./support/mid.cjs');\nit('helper', function(){ mid(); });\n");
			write(dir, 'test/testPlain.cjs', "it('adds numbers', function(){});\n");
			// editor: main.tsx bundles values.ts; alone.ts is bundled alone; dev.mjs is in no bundle
			write(dir, 'editor/values.ts', 'export const v = 1;\n');
			write(dir, 'editor/main.tsx', 'import { v } from "./values";\nexport const m = v + 1;\n');
			write(dir, 'editor/alone.ts', 'export const a = 1;\n');
			write(dir, 'editor/dev.mjs', 'export const d = 1;\n');
			write(dir, 'test/testEdAlone.cjs', "var entry = 'editor/alone.ts';\nit('alone', function(){});\n");
			write(dir, 'test/testEdMain.cjs', "var path = require('path');\nvar entry = path.join(__dirname, '..', 'editor', 'main.tsx');\nit('main', function(){});\n");
			write(dir, 'test/testEdApp.cjs', "var app = { app : 'editor' };\nit('the app', function(){});\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		// the case line, its specs, and the changed file named under it beside each spec
		var listed = function(cwd, onto){
			var r = node(cwd, 'gate-fast.mjs', [ '--onto', onto, '--list' ]);
			r.status.should.equal(0, r.stderr);
			var m = /^gate:fast: untagged tests, (.+?): (\d+) specs?(?:: (.*))?$/m.exec(r.stdout);
			should.exist(m, r.stdout);
			var by = {};
			r.stdout.replace(/^gate:fast: {3}(\S+) <- (\S+)$/mg, function(_, s, f){ by[s] = f; });
			var specs = m[3] === undefined || m[3] === 'none' ? [] : m[3].split(' ');
			if (m[1].indexOf('everything') !== 0) specs.length.should.equal(Number(m[2]));
			return { kind : m[1], count : Number(m[2]), specs : specs.slice().sort(), by : by };
		};
		var picked = function(){ return listed(dir, 'main'); };
		// A fresh checkout writes its files and its index within the same second, so git takes every entry as "racily
		// clean" (its stat may hide a change made in that second) and the first `git diff` reads and hashes every file of
		// the tree to be sure. The files were just written from these very objects and nothing touched them since: dating
		// the index two seconds later says so, and git then trusts the stat it recorded (a changed file still differs from
		// it in size and time). That first read of every new file cost 3 to 23 s of the test, mostly waiting, not computing,
		// and most on a loaded machine (#668).
		var dateIndex = function(repo){
			var later = Date.now() / 1000 + 2;
			fs.utimesSync(path.join(repo, '.git', 'index'), later, later);
		};
		var change = function(f){ fs.appendFileSync(path.join(dir, f), '// changed\n'); };

		it('a leaf module picks the specs that use it or a module importing it, by name, by dist/ path or through a helper, and those it cannot decide', function(){
			change('src/core/Leaf.ts');
			var p = picked();
			p.kind.should.equal('src');
			p.specs.should.eql([ 'testDirect.cjs', 'testDynamic.cjs', 'testHelper.cjs', 'testPasses.cjs', 'testScripts.cjs', 'testUsesMid.cjs' ]);
			Object.keys(p.by).sort().should.eql(p.specs);
			p.specs.forEach(function(s){ p.by[s].should.equal('src/core/Leaf.ts'); });
		});

		it('a module re-exported under another name and as a namespace key picks the spec that writes those names, not one that uses its neighbour', function(){
			change('src/geom/Other.ts');
			picked().specs.should.eql([ 'testDynamic.cjs', 'testPasses.cjs', 'testScripts.cjs', 'testUsesOther.cjs' ]);
		});

		it('a dynamic access, the library passed along, or a script run makes a spec run for any module', function(){
			change('src/geom/Mid.ts');
			picked().specs.should.eql([ 'testDynamic.cjs', 'testHelper.cjs', 'testPasses.cjs', 'testScripts.cjs', 'testUsesMid.cjs' ]);
		});

		it('the library loaded other than by `var lib = require(…)` makes a spec run for any module: indexed at once, assigned later, imported', function(){
			write(dir, 'test/testIndexed.cjs', "it('indexed', function(){ require('../dist/index.js')['Mid' + 'Curve']; });\n");
			write(dir, 'test/testLater.cjs', "var lib;\nbefore(function(){ lib = require('../dist/index.js'); });\nit('later', function(){ lib['Mid' + 'Curve']; });\n");
			write(dir, 'test/testImported.cjs', "it('imported', async function(){ const lib = await import('../dist/index.js'); lib.geom; });\n");
			write(dir, 'test/testDefault.cjs', "var verb = require('../dist/index.js').default;\nit('default', function(){ verb.geom.Other; });\n");
			// on the base, so that only the module changes
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'more specs');
			git(dir, 'branch', '-f', 'main');
			change('src/core/Leaf.ts');
			var p = picked();
			p.kind.should.equal('src');
			var specs = p.specs;
			[ 'testIndexed.cjs', 'testLater.cjs', 'testImported.cjs' ].forEach(function(s){ specs.should.containEql(s); });
			// `.default` is read like the library object: it names only Other, which does not import Leaf
			specs.should.not.containEql('testDefault.cjs');
		});

		it('a module that src/ reaches only through a workspace package picks the specs that use the importing module', function(){
			write(dir, 'packages/kit/package.json', '{ "name" : "@nurbs-ts/kit" }\n');
			write(dir, 'packages/kit/src/index.ts', 'import { far } from "../../../dist/core/Far.js";\nexport const kit = far;\n');
			write(dir, 'src/core/Far.ts', 'export const far = 1;\n');
			write(dir, 'src/model/UsesKit.ts', 'import { kit } from "nurbs-ts/kit";\nexport class KitModel { k = kit; }\n');
			write(dir, 'test/testKitModel.cjs', "var lib = require('../dist/index.js');\nit('kit', function(){ lib.KitModel; });\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'a package between');
			git(dir, 'branch', '-f', 'main');
			change('src/core/Far.ts');
			var p = picked();
			p.kind.should.equal('src');
			p.specs.should.containEql('testKitModel.cjs');
			p.specs.should.not.containEql('testUsesMid.cjs');
		});

		it('src/index.ts and a deleted module still pick every spec', function(){
			change('src/index.ts');
			picked().kind.should.equal('everything (src/index.ts)');
			git(dir, 'checkout', '-q', '--', '.');
			fs.rmSync(path.join(dir, 'src/core/Leaf.ts'));
			picked().kind.should.equal('everything (src/core/Leaf.ts)');
		});

		it('an editor file picks the specs whose bundles include it and those that name the editor otherwise; one in no bundle picks every spec', function(){
			change('editor/values.ts');
			var p = picked();
			p.kind.should.equal('editor');
			p.specs.should.eql([ 'testEdApp.cjs', 'testEdMain.cjs', 'testScripts.cjs' ]);
			p.by['testEdMain.cjs'].should.equal('editor/values.ts');
			git(dir, 'checkout', '-q', '--', '.');
			change('editor/alone.ts');
			picked().specs.should.eql([ 'testEdAlone.cjs', 'testEdApp.cjs', 'testScripts.cjs' ]);
			git(dir, 'checkout', '-q', '--', '.');
			change('editor/dev.mjs');
			picked().kind.should.equal('everything (editor/dev.mjs)');
		});

		// the same rules on this repository's own sources, specs and editor bundles, in a clone of the committed tree.
		// One clone, five selections, each a node process that reads the import graph or bundles the editor. Its time went
		// to waiting, not computing (#668): on a machine whose virus scanner checks each file as it is opened, git read
		// every file of the fresh clone (dateIndex, above) and each selection opened its 300 files one after another, each
		// open 100 to 250 ms under load. With the index dated and gate-fast reading its files 16 at a time, once each, it
		// takes 4.3 to 5.0 s on a quiet machine (6.6 to 8.3 s before), and its steps 4 to 28 s beside nine mocha workers on
		// the heavy specs (57 s once, while two other gates ran too), where they took 29 to 371 s. Its title ends with the
		// @slow tag (its old wording, "pick all @slow", carried the tag only by chance), and it has its own budget, over twice
		// the loaded time, scaled under coverage.
		it('on this repository: a leaf module and editor/values.ts pick fewer specs than all, each named with its file; src/index.ts and editor/dev.mjs pick everything @slow', function(){
			this.timeout(budget(60000));
			var root = path.join(__dirname, '..');
			var clone = path.join(dir, 'clone');
			child.execFileSync('git', [ 'clone', '-q', '--shared', root, clone ], { env : env });
			dateIndex(clone);
			fs.symlinkSync(path.join(root, 'node_modules'), path.join(clone, 'node_modules'));
			var all = listed(clone, 'HEAD').count; // no change at all: every spec
			var list = function(f){
				fs.appendFileSync(path.join(clone, f), '// changed\n');
				var p = listed(clone, 'HEAD');
				child.execFileSync('git', [ 'checkout', '-q', '--', '.' ], { cwd : clone, env : env });
				return p;
			};
			var leaf = list('src/geom/EllipseArc.ts');
			leaf.kind.should.equal('src');
			leaf.count.should.be.below(all);
			leaf.specs.should.containEql('testGeom.cjs');
			leaf.specs.should.not.containEql('testFillet.cjs');
			Object.keys(leaf.by).length.should.equal(leaf.count);
			Object.keys(leaf.by).forEach(function(s){ leaf.by[s].should.equal('src/geom/EllipseArc.ts'); });
			list('src/index.ts').kind.should.equal('everything (src/index.ts)');
			var values = list('editor/values.ts');
			values.kind.should.equal('editor');
			values.count.should.be.below(all);
			values.specs.should.containEql('testEditorValues.cjs');
			values.specs.should.not.containEql('testFillet.cjs');
			list('editor/dev.mjs').kind.should.equal('everything (editor/dev.mjs)');
		});
	});

	// #659: once the editor's type check or the untagged tests are red, the gate's verdict is known, so the @slow run is
	// not started; with every earlier step green it runs as before
	describe('gate-fast does not start the @slow tests after a red step', function(){
		var dir;
		var SKIPPED = /^gate:fast: @slow tests not run: an earlier step failed$/m;
		// the editor's type check fails while an ignored file says so: package.json stays unchanged, so the change is
		// "spec only" (plus a doc under editor/) and no other spec runs
		// one spec with an untagged test (green or red) and an @slow test that prints a mark when it runs
		var spec = function(untaggedThrows){
			write(dir, 'test/testVec.cjs',
				"it('adds vectors', function(){ " + (untaggedThrows ? "throw new Error('red untagged');" : '') + " });\n" +
				"it('adds many vectors @slow', function(){ console.log('SLOW TEST RAN'); });\n");
		};
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', JSON.stringify({ name : 't', scripts : { 'typecheck:editor' : 'node -e "process.exit(require(\'fs\').existsSync(\'types-red\') ? 2 : 0)"' } }) + '\n');
			write(dir, '.mocharc.cjs', 'module.exports = { timeout : 20000, require : [] };\n');
			write(dir, '.gitignore', 'node_modules\ntypes-red\n');
			write(dir, 'editor/notes.md', '# notes\n');
			write(dir, 'test/testVec.cjs', "it('adds vectors');\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
			fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(dir, 'node_modules'));
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		it('a red untagged test fails the gate, says the @slow tests were not run, and runs none of them', function(){
			spec(true);
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.status.should.equal(1, r.stdout + r.stderr);
			r.stdout.should.match(/^gate:fast: @slow tests of 1 spec files: testVec\.cjs$/m);
			r.stdout.should.match(/red untagged/);
			r.stdout.should.match(/^gate:fast: untagged tests \(spec only: 1 spec\) FAILED in \d+ s$/m);
			r.stdout.should.match(SKIPPED);
			r.stdout.should.not.containEql('SLOW TEST RAN');
			r.stdout.should.not.match(/@slow tests of the touched spec files (passed|FAILED)/);
			r.stdout.should.match(/^wb-summary: gate:fast \(untagged tests of spec only: 1 spec, @slow of testVec not run, an earlier step failed\)$/m);
		});

		it('a red editor type check does the same', function(){
			spec(false);
			write(dir, 'editor/notes.md', '# notes, changed\n');
			write(dir, 'types-red', '');
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.status.should.equal(1, r.stdout + r.stderr);
			r.stdout.should.match(/^gate:fast: editor type check FAILED in \d+ s$/m);
			r.stdout.should.match(/^gate:fast: untagged tests \(spec, docs: 1 spec\) passed in \d+ s$/m);
			r.stdout.should.match(SKIPPED);
			r.stdout.should.not.containEql('SLOW TEST RAN');
			r.stdout.should.match(/^wb-summary: gate:fast \(.*@slow of testVec not run, an earlier step failed, editor types\)$/m);
		});

		it('with every earlier step green, the @slow test runs and the gate passes', function(){
			spec(false);
			var r = node(dir, 'gate-fast.mjs', [ '--onto', 'main' ]);
			r.status.should.equal(0, r.stdout + r.stderr);
			r.stdout.should.containEql('SLOW TEST RAN');
			r.stdout.should.match(/^gate:fast: @slow tests of the touched spec files passed in \d+ s$/m);
			r.stdout.should.not.match(SKIPPED);
			r.stdout.should.match(/^wb-summary: gate:fast \(untagged tests of spec only: 1 spec, @slow of testVec\)$/m);
		});
	});

	// #668: gate-fast reads the files it surely needs first, many at a time, on a larger thread pool, and then each file
	// once. The choice is the same (every test above); these hold the two edges of that reading
	describe('gate-fast reads its files ahead without changing what it runs', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', '{ "name" : "t" }\n');
			write(dir, '.mocharc.cjs', 'module.exports = { timeout : 20000, require : [] };\n');
			write(dir, '.gitignore', 'node_modules\n');
			write(dir, 'test/testEnv.cjs', "it('reads its environment');\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
			fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(dir, 'node_modules'));
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });
		var without = Object.fromEntries(Object.entries(env).filter(function(e){ return e[0] !== 'UV_THREADPOOL_SIZE'; }));

		it('the tests it runs get the environment it was given: the thread pool size it sets for its reads is taken back', function(){
			write(dir, 'test/testEnv.cjs', "it('reads its environment', function(){ console.log('POOL=' + process.env.UV_THREADPOOL_SIZE); });\n");
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main' ], { cwd : dir, encoding : 'utf8', env : without });
			r.status.should.equal(0, r.stdout + r.stderr);
			r.stdout.should.match(/^gate:fast: untagged tests, spec only: 1 spec: testEnv\.cjs$/m);
			r.stdout.should.containEql('POOL=undefined');
		});

		it('a spec it cannot read stops the choice with the error, as reading it alone did', function(){
			fs.mkdirSync(path.join(dir, 'test', 'testFolder.cjs'));
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main', '--list' ], { cwd : dir, encoding : 'utf8', env : without });
			r.status.should.not.equal(0, r.stdout);
			r.stderr.should.containEql('EISDIR');
			r.stdout.should.not.match(/^gate:fast: untagged tests/m);
		});
	});

	// #658: mocha's default (cores less one) counts a Mac's efficiency cores, and every worker's esbuild took every core.
	// The count the gate prints is compared with what the machine itself says, and GOMAXPROCS is read inside a worker.
	describe('gate-fast runs the performance cores as workers, with esbuild on 2 threads', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', '{ "name" : "t" }\n');
			write(dir, '.mocharc.cjs', 'module.exports = { timeout : 20000, require : [] };\n');
			write(dir, '.gitignore', 'node_modules\nseen-*\n');
			write(dir, 'test/testA.cjs', "it('a');\n");
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		// what this machine says, asked here and not through the gate's module: a Mac's performance cores, else the
		// logical cores less one
		var expected = function(){
			if (process.platform === 'darwin') {
				var r = child.spawnSync('/usr/sbin/sysctl', [ '-n', 'hw.perflevel0.physicalcpu' ], { encoding : 'utf8' });
				var n = Number(String(r.stdout).trim());
				if (r.status === 0 && n > 0) return n;
			}
			return Math.max(1, os.availableParallelism() - 1);
		};
		var printed = function(extra){
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main', '--list' ], { cwd : dir, encoding : 'utf8', env : Object.assign({}, env, extra) });
			r.status.should.equal(0, r.stderr);
			// the gate's first line
			var m = /^gate:fast: (\d+) workers? \((.*)\), esbuild (\d+) threads in each$/.exec(r.stdout.split('\n')[0]);
			should.exist(m, r.stdout);
			return { count : Number(m[1]), why : m[2], threads : Number(m[3]) };
		};

		it('prints, first, the worker count the machine gives', function(){
			var p = printed({ GATE_WORKERS : '' });
			p.count.should.equal(expected(), p.why);
			p.threads.should.equal(2);
		});

		it('GATE_WORKERS sets the count by hand, and a count that is no whole number above 0 is refused', function(){
			printed({ GATE_WORKERS : '6' }).should.eql({ count : 6, why : 'GATE_WORKERS', threads : 2 });
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main', '--list' ], { cwd : dir, encoding : 'utf8', env : Object.assign({}, env, { GATE_WORKERS : '0' }) });
			r.status.should.not.equal(0);
			r.stderr.should.match(/GATE_WORKERS must be a whole number of 1 or more, not "0"/);
		});

		// a plain `mocha` (npm test, the coverage run) reads .mocharc.cjs: its workers get the same count and GOMAXPROCS,
		// and a process that only reads the file (the gates do, for its timeout) keeps its own environment
		it('.mocharc.cjs gives a mocha run the same count and GOMAXPROCS=2, and leaves other processes alone', function(){
			var rc = path.join(__dirname, '..', '.mocharc.cjs');
			var probe = "const c = require(" + JSON.stringify(rc) + "); console.log(JSON.stringify({ jobs : c.jobs, gomaxprocs : process.env.GOMAXPROCS === undefined ? null : process.env.GOMAXPROCS }));";
			var e = Object.assign({}, env);
			delete e.GOMAXPROCS; delete e.GATE_WORKERS;
			var asMocha = path.join(dir, 'mocha');
			write(dir, 'mocha', probe + '\n');
			var other = child.spawnSync(process.execPath, [ '-e', probe ], { encoding : 'utf8', env : e });
			var inMocha = child.spawnSync(process.execPath, [ asMocha ], { encoding : 'utf8', env : e });
			JSON.parse(other.stdout).should.eql({ jobs : expected(), gomaxprocs : null });
			JSON.parse(inMocha.stdout).should.eql({ jobs : expected(), gomaxprocs : '2' });
		});

		it('a test inside a parallel worker reads GOMAXPROCS=2', function(){
			fs.symlinkSync(path.join(__dirname, '..', 'node_modules'), path.join(dir, 'node_modules'));
			// two spec files, so that mocha runs them in workers; each writes what its process sees
			[ 'B', 'C' ].forEach(function(n){
				write(dir, 'test/test' + n + '.cjs', "const fs = require('fs');\nit('sees its environment', function(){ fs.writeFileSync('seen-" + n + ".json', " +
					"JSON.stringify({ gomaxprocs : process.env.GOMAXPROCS === undefined ? null : process.env.GOMAXPROCS, worker : typeof process.send === 'function', pid : process.pid })); });\n");
			});
			var e = Object.assign({}, env, { GATE_WORKERS : '2' });
			delete e.GOMAXPROCS;
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main' ], { cwd : dir, encoding : 'utf8', env : e });
			r.status.should.equal(0, r.stdout + r.stderr);
			[ 'B', 'C' ].forEach(function(n){
				var seen = JSON.parse(fs.readFileSync(path.join(dir, 'seen-' + n + '.json'), 'utf8'));
				seen.worker.should.equal(true, 'test' + n + ' ran in mocha\'s own process, not a worker');
				seen.gomaxprocs.should.equal('2');
			});
		});
	});

	describe('check-slow keeps the untagged tests fast', function(){
		var dir;
		beforeEach(function(){ dir = tmp(); });
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var check = function(tests){
			var file = path.join(dir, 'report.json');
			fs.writeFileSync(file, JSON.stringify({ passes : tests, failures : [] }));
			return node(dir, 'check-slow.mjs', [ file ]);
		};
		var t = function(title, ms){ return { fullTitle : title, file : '/x/testA.cjs', duration : ms }; };

		it('fails on an untagged test of 5 s or more, and names it', function(){
			var r = check([ t('quick', 50), t('a long one', 5000), t('tagged @slow', 60000) ]);
			r.status.should.equal(1);
			r.stderr.should.match(/a long one \(5\.0 s\)/);
		});

		it('lists an untagged test between 3 and 5 s without failing, and a tagged test under 0.3 s', function(){
			var r = check([ t('near the line', 4999), t('fast now @slow', 299), t('slow @slow', 300) ]);
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/near the line, tag it @slow if it stays there: testA\.cjs: near the line/);
			r.stdout.should.match(/fast now: testA\.cjs: fast now @slow/);
			r.stdout.should.not.match(/fast now: testA\.cjs: slow @slow/);
			r.stdout.should.match(/3 tests, 2 tagged @slow, 1 untagged at 3 to 5 s, 0 at 5 s or more/);
		});
	});

	// #657: recent nights were red, and gate-full skipped check-slow after a red run, so slow untagged tests went unseen.
	// The night script runs here in a folder of its own, with a stand-in mocha that writes the report it is given and
	// fails, and a stand-in npm that passes every other step: the verdict read is check-slow's own, in the script's output.
	describe('gate-full judges the night report even when a test failed', function(){
		var dir, bin;
		beforeEach(function(){
			dir = tmp();
			bin = path.join(dir, 'bin');
			write(dir, '.mocharc.cjs', "module.exports = { timeout : 1000, require : [] };\n");
			write(dir, 'test/support/budget.cjs', "module.exports = { COVERAGE_SLOWDOWN : 1 };\n");
			write(dir, 'test/testA.cjs', "it('a');\n");
			write(dir, 'scripts/check-slow.mjs', fs.readFileSync(path.join(scripts, 'check-slow.mjs'), 'utf8'));
			write(dir, 'bin/npm', '#!/bin/sh\nexit 0\n');
			fs.chmodSync(path.join(bin, 'npm'), 0o755);
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		// the stand-in mocha: writes `report` (when given) to the path after `output=`, then fails
		var mocha = function(report){
			write(dir, 'node_modules/.bin/mocha', [ '#!/usr/bin/env node',
				"const fs = require('fs');",
				"const o = process.argv.find(a => a.startsWith('output='));",
				report == null ? '' : 'if (o) fs.writeFileSync(o.slice(7), ' + JSON.stringify(JSON.stringify(report)) + ');',
				'process.exit(1);', '' ].join('\n'));
			fs.chmodSync(path.join(dir, 'node_modules/.bin/mocha'), 0o755);
		};
		var night = function(){
			var e = Object.assign({}, env, { PATH : bin + path.delimiter + env.PATH });
			return child.spawnSync(process.execPath, [ path.join(scripts, 'gate-full.mjs'), '--report', path.join(dir, 'out/report.json') ], { cwd : dir, encoding : 'utf8', env : e });
		};
		var t = function(title, ms){ return { fullTitle : title, file : path.join(dir, 'test/testA.cjs'), duration : ms }; };

		it('a red run with a report runs check-slow, which fails on the untagged 6 s test', function(){
			mocha({ passes : [ t('an untagged long one', 6000) ], failures : [ t('a failing one', 10) ] });
			var r = night();
			r.status.should.equal(1);
			r.stderr.should.match(/check-slow: takes 5 s or more, tag it @slow: testA\.cjs: an untagged long one \(6\.0 s\)/);
			r.stdout.should.match(/gate:full: check-slow FAILED/);
			r.stdout.should.match(/gate:full: FAILED: every test, check-slow;/);
			r.stdout.should.not.match(/not run:/);
			// #658: the night prints its worker count first, the same one gate-fast uses
			r.stdout.split('\n')[0].should.match(/^gate:full: \d+ workers? \(.*\), esbuild 2 threads in each$/);
		});

		it('a run that wrote no report leaves check-slow not run, and never judges an old report', function(){
			write(dir, 'out/report.json', JSON.stringify({ passes : [ t('last night', 6000) ], failures : [] }));
			mocha(null);
			var r = night();
			r.status.should.equal(1);
			r.stdout.should.match(/gate:full: FAILED: every test \(not run: check-slow\)/);
			(r.stdout + r.stderr).should.not.match(/last night/);
		});
	});

	// #297: the signs of hidden failures are counted from the parsed sources, and a change may not add one
	describe('audit-strictness counts tolerances written in place and silent catches', function(){
		var dir;
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'src/core/Constants.ts', 'export class Constants { static TOLERANCE = 1e-6; static EPSILON = 1e-3; }\n');
			write(dir, 'src/solid/A.ts', [
				'// 1e-9 in a comment is not a number',
				'const s = "1e-9";',
				'export function f(x : number) : number | null {',
				'    if (x < 1e-9 || x < 0.0005 || x < 1e-3) return null;', // three tolerances, one return null
				'    if (x < 0.01 || x < 1e-2 || x > 1e3) return 2;',      // not tolerances
				'    try { g(); } catch (e) { return null; }',            // silent, a second return null
				'    try { g(); } catch { }',                              // silent
				'    try { g(); } catch (e) { report(e); }',               // reports
				'    try { g(); } catch (e) { throw new Error("x"); }',   // rethrows
				'    try { g(); } catch ({ message }) { report(message); }',// reads the error
				'    return Fillet.clampTo(x);',
				'}', '' ].join('\n'));
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var audit = function(args){ return node(dir, 'audit-strictness.mjs', [ '--base', 'main' ].concat(args)); };
		var signs = function(){
			var r = audit([ '--json' ]);
			r.status.should.equal(0, r.stderr);
			return JSON.parse(r.stdout).signs;
		};

		it('counts the literals 0 < v <= 1e-3 outside Constants.ts, and the catches that drop their error', function(){
			var s = signs();
			s['tolerance-literals'].should.containEql({ ratchet : true, now : 3, base : 3, files : { 'src/solid/A.ts' : 3 } });
			s['silent-catches'].should.containEql({ ratchet : true, now : 2, base : 2 });
			s['return-null'].should.containEql({ ratchet : false, now : 2 });
			s['clamp-calls'].should.containEql({ ratchet : false, now : 1 });
		});

		it('--check fails when a ratcheted count rose against the base, naming the sign and both counts', function(){
			write(dir, 'src/solid/B.ts', 'export const tiny = 1e-12;\nexport function h(){ try { g(); } catch (_e) { return 0; } }\n');
			var r = audit([ '--check' ]);
			r.status.should.equal(1);
			r.stderr.should.match(/tolerance literals \(0 < v ≤ 1e-3\): 3 on main, 4 now/);
			r.stderr.should.match(/silent catches: 2 on main, 3 now/);
		});

		it('--check passes when the counts stay or fall, and a reported-only count may rise', function(){
			write(dir, 'src/solid/A.ts', 'export function f(){ return null; }\nexport function k(){ return null; }\nexport function m(){ return null; }\n');
			var r = audit([ '--check' ]);
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/tolerance-literals 0, silent-catches 0/);
		});

		it('a throw in a nested function, a property name or a rebound name does not make a catch speak', function(){
			write(dir, 'src/solid/C.ts', [
				'export function a(){ try { g(); } catch (e) { const f = () => { throw new Error("later"); }; return f; } }',
				'export function b(o : any){ try { g(); } catch (e) { o.e = 1; return { e : 2 }; } }',
				'export function c(){ try { g(); } catch (e) { return [ 1 ].map(e => e); } }',
				'export function d(){ try { g(); } catch (e) { return [ 1 ].map(x => x + String(e)); } }', // reads e: speaks
				'' ].join('\n'));
			signs()['silent-catches'].now.should.equal(2 + 3);
		});

		it('a tolerance named in Constants.ts does not count', function(){
			write(dir, 'src/core/Constants.ts', 'export class Constants { static TOLERANCE = 1e-6; static EPSILON = 1e-3; static ANGLE = 1e-12; }\n');
			audit([ '--check' ]).status.should.equal(0);
		});
	});

	// #299: what the standard tools find is held to a committed baseline, and the baseline only falls
	describe('audit-tools holds the tools to their baseline, and check-ratchets holds the baseline', function(){
		var dir;
		this.timeout(120000);
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', JSON.stringify({ name : 't', private : true, type : 'module', config : { maxLintWarnings : 0 }, scripts : { 'audit:tools' : 'node scripts/audit-tools.mjs', 'gate:fast' : 'npm run audit:tools && npm run build', check : 'npm run audit:tools' } }));
			write(dir, 'tsconfig.json', JSON.stringify({ compilerOptions : { strict : true, strictPropertyInitialization : false, noEmit : true, module : 'NodeNext', moduleResolution : 'NodeNext', target : 'ES2020' }, include : [ 'src' ] }));
			write(dir, 'knip.json', JSON.stringify({ entry : [ 'src/index.ts' ], project : [ 'src/**/*.ts' ] }));
			write(dir, '.dependency-cruiser.cjs', fs.readFileSync(path.join(scripts, '..', '.dependency-cruiser.cjs'), 'utf8'));
			write(dir, 'src/index.ts', 'import { b } from "./b.js";\nimport { C } from "./c.js";\nconst o : { p? : number } = { p : undefined };\nexport const a = (x : number[]) : number => x[0] + b + new C().n + (o.p ?? 0);\n');
			write(dir, 'src/b.ts', 'export const b = 1;\n');
			write(dir, 'src/c.ts', 'export class C { n : number; }\n');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		var audit = function(args){ return node(dir, 'audit-tools.mjs', args || []); };
		var baseline = function(){ return JSON.parse(fs.readFileSync(path.join(dir, 'quality-baseline.json'), 'utf8')); };
		var commit = function(){ git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'x'); };

		it('--update records each flag\'s errors per file and the cycles, and the same tree then matches @slow', function(){
			var r = audit([ '--update' ]);
			r.status.should.equal(0, r.stderr);
			baseline().should.eql({ tsc : { noUncheckedIndexedAccess : { 'src/index.ts' : 1 }, exactOptionalPropertyTypes : { 'src/index.ts' : 1 }, strictPropertyInitialization : { 'src/c.ts' : 1 } }, cycles : 0 });
			r = audit();
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/matches quality-baseline\.json/);
		});

		it('fails above the baseline (an error, a cycle), below it (asking for --update), and on any knip finding @slow', function(){
			audit([ '--update' ]).status.should.equal(0);
			write(dir, 'src/b.ts', 'import { a } from "./index.js";\nexport const b = 1;\nexport const f = (y : number[]) : number => y[1] + a([ 1 ]);\n');
			var r = audit();
			r.status.should.equal(1);
			r.stderr.should.match(/noUncheckedIndexedAccess: src\/b\.ts has 1 errors, the baseline 0/);
			r.stderr.should.match(/import cycles: [1-9]\d*, the baseline 0/);
			r.stderr.should.match(/knip: exports src\/b\.ts f/);
			write(dir, 'src/b.ts', 'export const b = 1;\n');
			write(dir, 'src/c.ts', 'export class C { n = 0; }\n');
			r = audit();
			r.status.should.equal(1);
			r.stderr.should.match(/strictPropertyInitialization: src\/c\.ts has 0 errors, the baseline 1/);
			r.stderr.should.match(/strictPropertyInitialization: no error left: turn it on in tsconfig\.json/);
			r.stderr.should.match(/--update/);
		});

		it('check-ratchets fails when the baseline or the lint suppressions hold more than on the base, or the gates drop audit:tools', function(){
			write(dir, 'quality-baseline.json', JSON.stringify({ tsc : { noUncheckedIndexedAccess : { 'src/index.ts' : 1 } }, cycles : 0 }));
			write(dir, 'eslint-suppressions.json', JSON.stringify({ 'src/index.ts' : { 'no-x' : { count : 2 } } }));
			commit();
			git(dir, 'checkout', '-q', '-b', 'work');
			var check = function(){ return node(dir, 'check-ratchets.mjs', [ 'main' ]); };
			check().status.should.equal(0);
			write(dir, 'quality-baseline.json', JSON.stringify({ tsc : { noUncheckedIndexedAccess : { 'src/index.ts' : 2 } }, cycles : 1 }));
			write(dir, 'eslint-suppressions.json', JSON.stringify({ 'src/index.ts' : { 'no-x' : { count : 3 } }, 'src/b.ts' : { 'no-y' : { count : 1 } } }));
			write(dir, 'package.json', JSON.stringify({ name : 't', private : true, config : { maxLintWarnings : 0 }, scripts : { 'audit:tools' : 'true', 'gate:fast' : 'npm run audit:tools && npm run build || true', check : 'npm run audit:tools' } }));
			var r = check();
			r.status.should.equal(1);
			r.stderr.should.match(/noUncheckedIndexedAccess errors in src\/index\.ts went up: 1 → 2/);
			r.stderr.should.match(/import cycles went up: 0 → 1/);
			r.stderr.should.match(/src\/index\.ts: no-x: 2 → 3/);
			r.stderr.should.match(/src\/b\.ts: no-y: 0 → 1/);
			r.stderr.should.match(/audit:tools was taken out of the gate:fast script/);
			r.stderr.should.match(/the audit:tools script no longer runs scripts\/audit-tools\.mjs as it did: "true"/);
			r.stderr.should.not.match(/out of the check script/);
		});

		it('check-ratchets holds the functions that decide with a mesh to a list that only shrinks, empty included (#570) @slow', function(){
			var check = function(){ return node(dir, 'check-ratchets.mjs', [ 'main' ]); };
			var listed = 'scripts/mesh-decisions/src/solid/A.ts/';
			// a base without the folder compares nothing: the first pull request adds it
			commit();
			git(dir, 'checkout', '-q', '-b', 'work');
			write(dir, 'scripts/mesh-decisions/README.md', 'list\n');
			write(dir, listed + 'A.inside.txt', 'decides inside on the mesh; exactly: point-in-solid\n');
			check().status.should.equal(0);
			commit();
			git(dir, 'checkout', '-q', 'main');
			git(dir, 'merge', '-q', 'work');
			git(dir, 'checkout', '-q', 'work');
			// removing an entry passes; adding one is refused, by name
			fs.rmSync(path.join(dir, listed + 'A.inside.txt'));
			check().status.should.equal(0);
			write(dir, listed + 'A.overlap.txt', 'decides overlap on the mesh; exactly: intersect the faces\n');
			var r = check();
			r.status.should.equal(1);
			r.stderr.should.match(/scripts\/mesh-decisions\/src\/solid\/A\.ts\/A\.overlap\.txt was added to the functions that decide with a mesh: the list may only shrink/);
			// once the base's list is empty (its README alone), adding a file is still refused
			fs.rmSync(path.join(dir, listed + 'A.overlap.txt'));
			commit();
			git(dir, 'checkout', '-q', 'main');
			git(dir, 'merge', '-q', 'work');
			git(dir, 'checkout', '-q', 'work');
			check().status.should.equal(0);
			write(dir, listed + 'A.inside.txt', 'decides inside on the mesh; exactly: point-in-solid\n');
			r = check();
			r.status.should.equal(1);
			r.stderr.should.match(/A\.inside\.txt was added to the functions that decide with a mesh/);
		});

		it('check-ratchets accepts a gate that runs audit:tools quietly with --silent or -s', function(){
			commit();
			git(dir, 'checkout', '-q', '-b', 'work');
			write(dir, 'package.json', JSON.stringify({ name : 't', private : true, config : { maxLintWarnings : 0 }, scripts : { 'audit:tools' : 'node scripts/audit-tools.mjs', 'gate:fast' : 'npm run --silent audit:tools && npm run build', check : 'npm run -s audit:tools' } }));
			var r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(0, r.stderr);
			write(dir, 'package.json', JSON.stringify({ name : 't', private : true, config : { maxLintWarnings : 0 }, scripts : { 'audit:tools' : 'node scripts/audit-tools.mjs', 'gate:fast' : 'npm run --silent audit:tools:skip && npm run build', check : 'npm run -s audit:tools' } }));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.match(/audit:tools was taken out of the gate:fast script/);
		});

		it('check-ratchets refuses a gate in which a step before audit:tools can end the shell, plain or quiet @slow', function(){
			commit();
			git(dir, 'checkout', '-q', '-b', 'work');
			var pkg = function(gate, check){ return JSON.stringify({ name : 't', private : true, config : { maxLintWarnings : 0 }, scripts : { 'audit:tools' : 'node scripts/audit-tools.mjs', 'gate:fast' : gate, check : check } }); };
			// [ gate:fast, check, the script that must be named ]
			[ [ 'npm run ratchets && exit 0 && npm run audit:tools', 'npm run audit:tools', 'gate:fast' ],
			  [ 'exec npm run build && npm run --silent audit:tools', 'npm run audit:tools', 'gate:fast' ],
			  [ 'npm run audit:tools', 'return 0 && npm run -s audit:tools', 'check' ],
			  // a line break is a `;` to the shell: before the audit it ends the shell, after it it hides the audit's failure
			  [ 'npm run x\nexit 0 && npm run audit:tools', 'npm run audit:tools', 'gate:fast' ],
			  [ 'npm run audit:tools && npm run build\r\ntrue', 'npm run audit:tools', 'gate:fast' ],
			  // a `#` makes the shell read the rest of the line as a comment, the audit included
			  [ 'npm --version # && npm run -s audit:tools', 'npm run audit:tools', 'gate:fast' ],
			  [ 'npm run audit:tools', 'npm run build #&& npm run audit:tools', 'check' ],
			  // a quote or a command substitution puts the audit inside another step's argument, where the shell never runs it
			  [ 'node -e 0 " && npm run audit:tools && "', 'npm run audit:tools', 'gate:fast' ],
			  [ "node -e 0 ' && npm run -s audit:tools && '", 'npm run audit:tools', 'gate:fast' ],
			  [ "npm run x $(echo ' && npm run audit:tools && ')", 'npm run audit:tools', 'gate:fast' ] ].forEach(function(c){
				write(dir, 'package.json', pkg(c[0], c[1]));
				var r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
				r.status.should.equal(1, c.join(' | '));
				r.stderr.should.match(new RegExp('audit:tools was taken out of the ' + c[2] + ' script'));
			});
			write(dir, 'package.json', pkg('npm run ratchets && node scripts/x.mjs && npm run -s audit:tools', 'npx tsc && npm run audit:tools'));
			var ok = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			ok.status.should.equal(0, ok.stderr);
		});

		it('check-ratchets still holds the audit of a base gate of any shape: a line break, a redirection, a variable, a subshell, a comment @slow', function(){
			var pkg = function(gate){ return JSON.stringify({ name : 't', private : true, config : { maxLintWarnings : 0 }, scripts : { 'audit:tools' : 'node scripts/audit-tools.mjs', 'gate:fast' : gate, check : 'npm run audit:tools' } }); };
			var r;
			[ 'npm run build && npm run audit:tools\n', 'npm run audit:tools 2>&1', 'npm run audit:tools > log.txt', 'CI=1 npm run audit:tools',
			  'npm  run audit:tools', '(npm run audit:tools)', 'npm run audit:tools # x', 'npm run x; npm run --silent audit:tools' ].forEach(function(base, i){
				if (i) git(dir, 'checkout', '-q', '-f', 'main');
				write(dir, 'package.json', pkg(base));
				commit();
				git(dir, 'checkout', '-q', '-B', 'work' + i);
				write(dir, 'package.json', pkg('npm run build'));
				r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
				r.status.should.equal(1, base);
				r.stderr.should.match(/audit:tools was taken out of the gate:fast script/);
				r.stderr.should.not.match(/out of the check script/);
				write(dir, 'package.json', pkg('npm run build && npm run audit:tools'));
				r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
				r.status.should.equal(0, base + ': ' + r.stderr);
			});
			// a base gate that only names a script of a longer name does not hold the audit
			git(dir, 'checkout', '-q', '-f', 'main');
			write(dir, 'package.json', pkg('npm run audit:tools:skip'));
			commit();
			git(dir, 'checkout', '-q', '-B', 'work-skip');
			write(dir, 'package.json', pkg('npm run build'));
			node(dir, 'check-ratchets.mjs', [ 'main' ]).stderr.should.not.match(/out of the gate:fast script/);
		});

		it('audit-tools refuses to count when tsc fails before reaching the files, instead of recording zeros @slow', function(){
			var ts = JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'));
			ts.compilerOptions.types = [ 'no-such-type-package' ];
			write(dir, 'tsconfig.json', JSON.stringify(ts));
			var r = audit([ '--update' ]);
			r.status.should.not.equal(0);
			r.stderr.should.match(/tsc --noUncheckedIndexedAccess failed before counting: error TS2688/);
			fs.existsSync(path.join(dir, 'quality-baseline.json')).should.be.false();
		});

		it('check-ratchets keeps a workspace package\'s strict flags on, its own and those it inherits from the library @slow', function(){
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ extends : '../../tsconfig.json', compilerOptions : { noUncheckedIndexedAccess : true, exactOptionalPropertyTypes : true, strict : true } }));
			commit();
			git(dir, 'checkout', '-q', '-b', 'work');
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ extends : '../../tsconfig.json', compilerOptions : { noUncheckedIndexedAccess : false } }));
			var r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('compiler flag noUncheckedIndexedAccess was turned off in packages/sketch/tsconfig.json');
			r.stderr.should.containEql('compiler flag exactOptionalPropertyTypes was turned off in packages/sketch/tsconfig.json');
			// strict is on in the library's tsconfig.json, which the package extends
			r.stderr.should.not.containEql('flag strict was');
			// a flag the package inherits is held too: turned off in the package, or lost with the extends
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ extends : '../../tsconfig.json', compilerOptions : { noUncheckedIndexedAccess : true, exactOptionalPropertyTypes : true, strict : false } }));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('compiler flag strict was turned off in packages/sketch/tsconfig.json');
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ compilerOptions : { noUncheckedIndexedAccess : true, exactOptionalPropertyTypes : true } }));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('packages/sketch/tsconfig.json no longer extends the library\'s tsconfig.json');
			r.stderr.should.containEql('compiler flag strict was turned off in packages/sketch/tsconfig.json');
			// a check that the inherited `strict` turns on, turned off by name
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ extends : '../../tsconfig.json', compilerOptions : { noUncheckedIndexedAccess : true, exactOptionalPropertyTypes : true, strictNullChecks : false } }));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('compiler flag strictNullChecks was turned off in packages/sketch/tsconfig.json');
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ extends : '../../tsconfig.json', compilerOptions : { noUncheckedIndexedAccess : true, exactOptionalPropertyTypes : true, alwaysStrict : false } }));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('compiler flag alwaysStrict was turned off in packages/sketch/tsconfig.json');
			// a check set to null is unset for TypeScript, so `strict` still turns it on, and turning it off later is refused;
			// a comment after a value and a trailing comma parse as TypeScript parses them (CodeRabbit on #336)
			write(dir, 'packages/sketch/tsconfig.json', '{ "extends" : "../../tsconfig.json", "compilerOptions" : { "noUncheckedIndexedAccess" : true, // keep\n "exactOptionalPropertyTypes" : true, "strictNullChecks" : null, }, }');
			commit();
			git(dir, 'checkout', '-q', '-b', 'nulls');
			r = node(dir, 'check-ratchets.mjs', [ 'work' ]);
			r.status.should.equal(0, r.stderr);
			write(dir, 'packages/sketch/tsconfig.json', '{ "extends" : "../../tsconfig.json", "compilerOptions" : { "noUncheckedIndexedAccess" : true, // keep\n "exactOptionalPropertyTypes" : true, "strictNullChecks" : false, }, }');
			r = node(dir, 'check-ratchets.mjs', [ 'work' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('compiler flag strictNullChecks was turned off in packages/sketch/tsconfig.json');
			git(dir, 'checkout', '-q', '-f', 'work');
			// the same flags, inherited or set, pass
			write(dir, 'packages/sketch/tsconfig.json', JSON.stringify({ extends : '../../tsconfig.json', compilerOptions : { noUncheckedIndexedAccess : true, exactOptionalPropertyTypes : true } }));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(0, r.stderr);
			fs.rmSync(path.join(dir, 'packages'), { recursive : true });
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.containEql('packages/sketch/tsconfig.json was removed');
		});

		it('check-ratchets lets a flag leave the baseline only when tsconfig.json turns it on', function(){
			write(dir, 'quality-baseline.json', JSON.stringify({ tsc : { noUncheckedIndexedAccess : { 'src/index.ts' : 1 }, exactOptionalPropertyTypes : { 'src/index.ts' : 1 } }, cycles : 0 }));
			commit();
			git(dir, 'checkout', '-q', '-b', 'work');
			write(dir, 'quality-baseline.json', JSON.stringify({ tsc : {}, cycles : 0 }));
			var r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.status.should.equal(1);
			r.stderr.should.match(/noUncheckedIndexedAccess was dropped while tsconfig\.json leaves it off/);
			r.stderr.should.match(/exactOptionalPropertyTypes was dropped/);
			var ts = JSON.parse(fs.readFileSync(path.join(dir, 'tsconfig.json'), 'utf8'));
			ts.compilerOptions.noUncheckedIndexedAccess = true;
			write(dir, 'tsconfig.json', JSON.stringify(ts));
			r = node(dir, 'check-ratchets.mjs', [ 'main' ]);
			r.stderr.should.not.match(/noUncheckedIndexedAccess was dropped/);
			r.stderr.should.match(/exactOptionalPropertyTypes was dropped/);
		});
	});

	// #195: the files outside the drawing adapter that may import three.js only get fewer: an app not yet moved is never
	// added back, and a file allowed for good needs its reason in docs/packages.md
	describe('check-ratchets holds the three.js list: the apps not yet moved only shrink', function(){
		var dir;
		this.timeout(60000);
		var list = function(allowed, notYetMoved){ write(dir, 'scripts/three-imports.json', JSON.stringify({ allowed : allowed, notYetMoved : notYetMoved })); };
		var check = function(){ return node(dir, 'check-ratchets.mjs', [ 'main' ]); };
		beforeEach(function(){
			dir = tmp();
			git(dir, 'init', '-q', '-b', 'main');
			write(dir, 'package.json', JSON.stringify({ name : 't', private : true, config : { maxLintWarnings : 0 } }));
			write(dir, 'tsconfig.json', JSON.stringify({ compilerOptions : { strict : true } }));
			write(dir, 'docs/packages.md', 'The viewer of the check page, `scripts/check-page/scene-viewer.mjs`, may import three.js.\n');
			list({ 'scripts/check-page/scene-viewer.mjs' : 'A reason.' }, { 'editor/main.tsx' : '03-03', 'viewer/main.ts' : '03-04' });
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'checkout', '-q', '-b', 'work');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); });

		it('refuses a file added to the apps not yet moved, naming it', function(){
			list({ 'scripts/check-page/scene-viewer.mjs' : 'A reason.' }, { 'editor/main.tsx' : '03-03', 'viewer/main.ts' : '03-04', 'editor/extra.ts' : '03-03' });
			var r = check();
			r.status.should.equal(1, r.stdout);
			r.stderr.should.containEql('editor/extra.ts was added to the apps not yet moved to the drawing adapter (scripts/three-imports.json): the list may only shrink');
		});

		it('passes a file taken off the apps not yet moved', function(){
			list({ 'scripts/check-page/scene-viewer.mjs' : 'A reason.' }, { 'viewer/main.ts' : '03-04' });
			var r = check();
			r.status.should.equal(0, r.stderr);
			r.stdout.should.containEql('no gate loosened');
		});

		it('refuses a newly allowed file that docs/packages.md does not name, and passes it once the page names it', function(){
			list({ 'scripts/check-page/scene-viewer.mjs' : 'A reason.', 'test/support/oracle.cjs' : 'A test oracle.' }, { 'editor/main.tsx' : '03-03', 'viewer/main.ts' : '03-04' });
			var r = check();
			r.status.should.equal(1, r.stdout);
			r.stderr.should.containEql('test/support/oracle.cjs was allowed to import three.js with no note in docs/packages.md');
			// a mention that is not the path in backticks, or a longer path that contains it, is no note
			write(dir, 'docs/packages.md', '`scripts/check-page/scene-viewer.mjs` may; test/support/oracle.cjs is a test oracle; `test/support/oracle.cjs.bak` is old.\n');
			check().status.should.equal(1);
			write(dir, 'docs/packages.md', '`scripts/check-page/scene-viewer.mjs`, and `test/support/oracle.cjs`, a test oracle, may import three.js.\n');
			r = check();
			r.status.should.equal(0, r.stderr);
		});

		it('refuses the list removed', function(){
			fs.rmSync(path.join(dir, 'scripts', 'three-imports.json'));
			var r = check();
			r.status.should.equal(1, r.stdout);
			r.stderr.should.containEql('the list of files that may import three.js (scripts/three-imports.json) was removed');
		});

		it('compares nothing when the base has no list (the pull request that adds it)', function(){
			git(dir, 'checkout', '-q', 'main');
			git(dir, 'rm', '-q', 'scripts/three-imports.json');
			git(dir, 'commit', '-q', '-m', 'no list');
			git(dir, 'checkout', '-q', '-b', 'adds');
			list({ 'scripts/check-page/scene-viewer.mjs' : 'A reason.' }, { 'editor/main.tsx' : '03-03', 'playground/main.ts' : '03-04' });
			var r = check();
			r.status.should.equal(0, r.stderr);
		});
	});

	// The pre-push gate (#340): gate:fast tests the checked-out folder, so the hook runs it only when that folder is
	// what the push sends. Real pushes to a bare remote, through a hook that pipes git's lines to push-gate.mjs with a
	// stand-in gate that prints the tree it saw.
	describe('push-gate runs gate:fast on each commit the push sends', function(){
		var dir, remote;
		var ZERO = '0000000000000000000000000000000000000000';
		beforeEach(function(){
			dir = tmp();
			remote = tmp();
			git(remote, 'init', '-q', '--bare');
			git(dir, 'init', '-q', '-b', 'main');
			// no background housekeeping in either repository: git 2.55 starts a detached auto-pack after a push (in the
			// remote) and after a commit (in the checkout), which can still be writing objects/info/packs when afterEach
			// removes the folder (ENOTEMPTY)
			[ remote, dir ].forEach(function(r){ git(r, 'config', 'gc.auto', '0'); git(r, 'config', 'maintenance.auto', 'false'); });
			git(remote, 'config', 'receive.autogc', 'false');
			write(dir, 'src/core/Vec.ts', 'export const v = 1;\n');
			write(dir, 'docs/x.md', 'a doc\n');
			write(dir, '.gitignore', 'dist/\n');
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'base');
			git(dir, 'remote', 'add', 'origin', remote);
			// the hook as .githooks/pre-push calls it, the gate replaced by one that prints the tree it tested
			var gate = "process.stdout.write('GATE RAN on ' + require('child_process').execFileSync('git', [ 'rev-parse', 'HEAD^{tree}' ], { encoding : 'utf8' }))";
			write(dir, 'hooks/pre-push', '#!/bin/sh\nexec ' + JSON.stringify(process.execPath) + ' ' + JSON.stringify(path.join(scripts, 'push-gate.mjs')) +
				' --run ' + JSON.stringify(process.execPath) + " -e '" + gate.replace(/'/g, "'\\''") + "'\n");
			fs.chmodSync(path.join(dir, 'hooks/pre-push'), 0o755);
			git(dir, 'config', 'core.hooksPath', 'hooks');
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'the hook');
			git(dir, 'checkout', '-q', '-b', 'docs');
		});
		afterEach(function(){ fs.rmSync(dir, { recursive : true, force : true }); fs.rmSync(remote, { recursive : true, force : true }); });

		var push = function(){
			var args = [ '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'push', '-q', 'origin' ].concat(Array.prototype.slice.call(arguments));
			return child.spawnSync('git', args, { cwd : dir, encoding : 'utf8', env : env });
		};
		var onRemote = function(ref){ return child.spawnSync('git', [ 'rev-parse', '--verify', '-q', ref ], { cwd : remote, encoding : 'utf8', env : env }).stdout.trim(); };

		it('a push of a clean HEAD runs the gate on the tree it sends, and a failing gate stops the push', function(){
			write(dir, 'docs/x.md', 'a doc, changed\n');
			git(dir, 'commit', '-q', '-am', 'docs');
			var r = push('HEAD:docs');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'HEAD^{tree}').trim());
			onRemote('docs').should.equal(git(dir, 'rev-parse', 'HEAD').trim());
			// the gate's own exit code decides the push
			var head = git(dir, 'rev-parse', 'HEAD').trim();
			var red = child.spawnSync(process.execPath, [ path.join(scripts, 'push-gate.mjs'), '--run', process.execPath, '-e', 'process.exit(3)' ],
				{ cwd : dir, input : 'refs/heads/docs ' + head + ' refs/heads/docs ' + ZERO + '\n', encoding : 'utf8', env : env });
			red.status.should.equal(1);
			red.stderr.should.containEql('push refused: gate:fast failed');
		});

		it('a push of another ref, from a docs-only checkout, runs the gate on that ref\'s own tree in a scratch worktree', function(){
			git(dir, 'checkout', '-q', '-b', 'source', 'main');
			write(dir, 'src/core/Vec.ts', 'export const v = 2;\n');
			git(dir, 'commit', '-q', '-am', 'source');
			git(dir, 'checkout', '-q', 'docs');
			write(dir, 'scratch.txt', 'an untracked file in the checkout: the scratch worktree does not see it\n');
			var r = push('source:source');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/testing [0-9a-f]{8} for source in a scratch worktree/);
			r.stdout.should.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'source^{tree}').trim());
			r.stdout.should.not.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'HEAD^{tree}').trim());
			onRemote('source').should.equal(git(dir, 'rev-parse', 'source').trim());
			// the scratch worktree is gone, and the checkout is as it was
			git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length.should.equal(1);
			git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').trim().should.equal('docs');
		});

		it('a red gate in the scratch worktree refuses the push and still removes the worktree', function(){
			git(dir, 'checkout', '-q', '-b', 'source', 'main');
			write(dir, 'RED', 'this tree fails its gate\n');
			git(dir, 'add', 'RED');
			git(dir, 'commit', '-q', '-m', 'red');
			git(dir, 'checkout', '-q', 'docs');
			var head = git(dir, 'rev-parse', 'source').trim();
			var red = child.spawnSync(process.execPath, [ path.join(scripts, 'push-gate.mjs'), '--run', process.execPath, '-e', "process.exit(require('fs').existsSync('RED') ? 1 : 0)" ],
				{ cwd : dir, input : 'refs/heads/source ' + head + ' refs/heads/source ' + ZERO + '\n', encoding : 'utf8', env : env });
			red.status.should.equal(1);
			red.stderr.should.match(/push refused: gate:fast failed on [0-9a-f]{8} \(for source\)/);
			git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length.should.equal(1);
		});

		it('Ctrl-C during a scratch-worktree gate refuses the push and still removes the worktree', function(){
			git(dir, 'checkout', '-q', '-b', 'source', 'main');
			write(dir, 'src/core/Vec.ts', 'export const v = 7;\n');
			git(dir, 'commit', '-q', '-am', 'source');
			git(dir, 'checkout', '-q', 'docs');
			var tip = git(dir, 'rev-parse', 'source').trim();
			// the stand-in gate signals its parent as a terminal's Ctrl-C would, then finishes green
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'push-gate.mjs'), '--run', process.execPath, '-e', "process.kill(process.ppid, 'SIGINT'); setTimeout(function(){}, 200)" ],
				{ cwd : dir, input : 'refs/heads/source ' + tip + ' refs/heads/source ' + ZERO + '\n', encoding : 'utf8', env : env });
			r.status.should.equal(130, r.stderr);
			r.stderr.should.containEql('push refused: interrupted (SIGINT); the scratch worktree was removed');
			git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length.should.equal(1);
		});

		it('a SIGTERM sent to the script alone stops the running gate at once, and the worktree is removed', function(){
			git(dir, 'checkout', '-q', '-b', 'source', 'main');
			write(dir, 'src/core/Vec.ts', 'export const v = 8;\n');
			git(dir, 'commit', '-q', '-am', 'source');
			git(dir, 'checkout', '-q', 'docs');
			var tip = git(dir, 'rev-parse', 'source').trim();
			var p = child.spawn(process.execPath, [ path.join(scripts, 'push-gate.mjs'), '--run', process.execPath, '-e', "console.log('GATE STARTED'); setTimeout(function(){}, 20000)" ],
				{ cwd : dir, env : env });
			var out = '', err = '', t0;
			p.stdin.end('refs/heads/source ' + tip + ' refs/heads/source ' + ZERO + '\n');
			p.stdout.on('data', function(d){ out += d; if (t0 === undefined && out.indexOf('GATE STARTED') >= 0) { t0 = Date.now(); p.kill('SIGTERM'); } });
			p.stderr.on('data', function(d){ err += d; });
			return new Promise(function(resolve){ p.on('close', function(code){ resolve(code); }); }).then(function(code){
				code.should.equal(130, err);
				(Date.now() - t0).should.be.below(5000);   // the gate would have run 20 s
				err.should.containEql('interrupted (SIGTERM)');
				git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length.should.equal(1);
			});
		});

		it('a signal stops the gate\'s own subprocesses too before the worktree goes, as a nested npm run would leave them @slow', function(){
			git(dir, 'checkout', '-q', '-b', 'source', 'main');
			write(dir, 'src/core/Vec.ts', 'export const v = 9;\n');
			git(dir, 'commit', '-q', '-am', 'source');
			git(dir, 'checkout', '-q', 'docs');
			var tip = git(dir, 'rev-parse', 'source').trim();
			var marker = path.join(tmp(), 'worker-finished');
			// the gate starts a worker that would write the marker after 1.5 s, then the gate itself waits
			var worker = "setTimeout(function(){ require('fs').writeFileSync(" + JSON.stringify(marker) + ", 'x'); }, 1500)";
			var gate = "require('child_process').spawn(process.execPath, [ '-e', " + JSON.stringify(worker) + " ], { stdio : 'ignore' }); console.log('GATE STARTED'); setTimeout(function(){}, 20000)";
			var p = child.spawn(process.execPath, [ path.join(scripts, 'push-gate.mjs'), '--run', process.execPath, '-e', gate ], { cwd : dir, env : env });
			var out = '', err = '';
			p.stdin.end('refs/heads/source ' + tip + ' refs/heads/source ' + ZERO + '\n');
			p.stdout.on('data', function(d){ out += d; if (out.indexOf('GATE STARTED') >= 0 && !p.signalled) { p.signalled = true; setTimeout(function(){ p.kill('SIGTERM'); }, 100); } });
			p.stderr.on('data', function(d){ err += d; });
			return new Promise(function(resolve){ p.on('close', function(code){ setTimeout(function(){ resolve(code); }, 2500); }); }).then(function(code){
				code.should.equal(130, err);
				fs.existsSync(marker).should.equal(false, 'the worker outlived the push and finished');
				git(dir, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length.should.equal(1);
				fs.rmSync(path.dirname(marker), { recursive : true, force : true });
			});
		});

		it('a push with uncommitted source edits, or an untracked file, beside a doc-only HEAD is refused and names them', function(){
			write(dir, 'docs/x.md', 'a doc, changed\n');
			git(dir, 'commit', '-q', '-am', 'docs');
			write(dir, 'src/core/Vec.ts', 'export const v = 3;\n');
			write(dir, 'src/core/New.ts', 'export const n = 1;\n');
			var r = push('HEAD:docs');
			r.status.should.not.equal(0);
			r.stdout.should.not.containEql('GATE RAN');
			r.stderr.should.containEql('the working tree has 2 changes beside HEAD');
			r.stderr.should.containEql('M src/core/Vec.ts');
			r.stderr.should.containEql('?? src/core/New.ts');
			onRemote('docs').should.equal('');
			// an ignored file does not count: the same push passes once the edits are set aside
			write(dir, 'dist/index.js', 'built\n');
			git(dir, 'stash', '-q', '-u');
			push('HEAD:docs').status.should.equal(0);
		});

		it('a delete is not tested, and a push that only deletes runs no gate', function(){
			push('HEAD:old').status.should.equal(0);
			write(dir, 'src/core/Vec.ts', 'export const v = 4;\n');   // a dirty tree would refuse a push that sends a tree
			var r = push(':old');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.not.containEql('GATE RAN');
			onRemote('old').should.equal('');
			// the lines git gives the hook: a delete beside a sent HEAD still tests the HEAD
			var head = git(dir, 'rev-parse', 'HEAD').trim();
			git(dir, 'checkout', '-q', '--', '.');
			var lines = '(delete) ' + ZERO + ' refs/heads/gone ' + head + '\nrefs/heads/docs ' + head + ' refs/heads/docs ' + ZERO + '\n';
			var both = child.spawnSync(process.execPath, [ path.join(scripts, 'push-gate.mjs'), '--run', process.execPath, '-e', "console.log('GATE RAN')" ],
				{ cwd : dir, input : lines, encoding : 'utf8', env : env });
			both.status.should.equal(0, both.stderr);
			both.stdout.should.containEql('GATE RAN');
		});

		it('an annotated tag counts by the commit it names: on HEAD it is tested in place, elsewhere in a scratch worktree', function(){
			git(dir, 'tag', '-a', 'v1', '-m', 'v1');
			var r = push('v1');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.containEql('testing HEAD');
			r.stdout.should.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'HEAD^{tree}').trim());
			git(dir, 'tag', '-a', 'v0', '-m', 'v0', 'main~1');
			r = push('v0');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/for refs\/tags\/v0 in a scratch worktree/);
			r.stdout.should.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'main~1^{tree}').trim());
		});

		it('a commit whose Tested-Tree trailer names its own tree passes without a second run; a stale trailer is tested', function(){
			git(dir, 'checkout', '-q', '-b', 'landing', 'main');
			write(dir, 'src/core/Vec.ts', 'export const v = 6;\n');
			git(dir, 'add', '-A');
			var tree = git(dir, 'write-tree').trim();
			git(dir, 'commit', '-q', '-m', 'tested by wb commit\n\nTested-Tree: ' + tree);
			git(dir, 'checkout', '-q', 'docs');
			var r = push('landing:landing');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.containEql('passed its gate on this very tree (its Tested-Tree trailer), not run again');
			r.stdout.should.not.containEql('GATE RAN');
			// picked onto another base, as wb land does after main moved: the trailer names the old tree, so it is tested
			write(dir, 'docs/x.md', 'main moved\n');
			git(dir, 'commit', '-q', '-am', 'main moved');
			git(dir, 'checkout', '-q', '-b', 'picked', 'docs');
			git(dir, 'cherry-pick', 'landing');
			git(dir, 'checkout', '-q', 'docs');
			r = push('picked:picked');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.match(/for picked in a scratch worktree/);
			r.stdout.should.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'picked^{tree}').trim());
		});

		it('a HEAD whose Tested-Tree trailer names its own tree is not gated again, even beside local edits; a stale one is gated in place', function(){
			write(dir, 'src/core/Vec.ts', 'export const v = 10;\n');
			git(dir, 'add', '-A');
			var tree = git(dir, 'write-tree').trim();
			git(dir, 'commit', '-q', '-m', 'tested by wb commit\n\nTested-Tree: ' + tree);
			var r = push('HEAD:docs');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.containEql('passed its gate on this very tree (its Tested-Tree trailer), not run again');
			r.stdout.should.not.containEql('GATE RAN');
			onRemote('docs').should.equal(git(dir, 'rev-parse', 'HEAD').trim());
			// nothing runs in place, so an edit or an untracked file beside HEAD neither refuses the push nor is sent
			write(dir, 'src/core/Vec.ts', 'export const v = 11;\n');
			write(dir, 'src/core/New.ts', 'export const n = 1;\n');
			r = push('HEAD:again');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.not.containEql('GATE RAN');
			git(remote, 'rev-parse', 'again^{tree}').trim().should.equal(tree);
			git(dir, 'checkout', '-q', '--', '.');
			fs.rmSync(path.join(dir, 'src/core/New.ts'));
			// amended after its test, the trailer names the old tree: HEAD is gated in place on the tree it sends
			write(dir, 'src/core/Vec.ts', 'export const v = 12;\n');
			git(dir, 'commit', '-q', '-a', '--amend', '--no-edit');
			// with a stale trailer, an edit beside HEAD refuses the push, as for a HEAD with none
			write(dir, 'src/core/Vec.ts', 'export const v = 13;\n');
			r = push('HEAD:amended');
			r.status.should.not.equal(0);
			r.stdout.should.not.containEql('GATE RAN');
			r.stderr.should.containEql('M src/core/Vec.ts');
			git(dir, 'checkout', '-q', '--', '.');
			r = push('HEAD:amended');
			r.status.should.equal(0, r.stderr);
			r.stdout.should.containEql('testing HEAD');
			r.stdout.should.containEql('GATE RAN on ' + git(dir, 'rev-parse', 'HEAD^{tree}').trim());
		});

		it('the script takes no argument but --run: anything else, even one the hook never passes, stops it', function(){
			var head = git(dir, 'rev-parse', 'HEAD').trim();
			var r = child.spawnSync(process.execPath, [ path.join(scripts, 'push-gate.mjs'), 'origin', '--run', process.execPath, '-e', "console.log('FORGED GATE')" ],
				{ cwd : dir, input : 'refs/heads/docs ' + head + ' refs/heads/docs ' + ZERO + '\n', encoding : 'utf8', env : env });
			r.status.should.equal(2);
			r.stdout.should.not.containEql('FORGED GATE');
			r.stderr.should.containEql('unexpected argument');
		});

		it('the repository\'s own pre-push hook runs the shared check, then gate:fast only on a clean HEAD', function(){
			var root = path.join(__dirname, '..');
			[ '.githooks/pre-push', '.githooks/smor/pre-push', 'scripts/push-gate.mjs' ].forEach(function(f){
				write(dir, f, fs.readFileSync(path.join(root, f), 'utf8'));
				fs.chmodSync(path.join(dir, f), 0o755);
			});
			var bin = tmp();
			write(bin, 'npm', '#!/bin/sh\necho "NPM RAN $*"\n');
			fs.chmodSync(path.join(bin, 'npm'), 0o755);
			git(dir, 'config', 'core.hooksPath', '.githooks');
			git(dir, 'add', '-A');
			git(dir, 'commit', '-q', '-m', 'the real hooks');
			var withNpm = Object.assign({}, env, { PATH : bin + path.delimiter + env.PATH });
			var real = function(){
				return child.spawnSync('git', [ 'push', '-q', 'origin' ].concat(Array.prototype.slice.call(arguments)), { cwd : dir, encoding : 'utf8', env : withNpm });
			};
			try {
				var r = real('HEAD:docs');
				r.status.should.equal(0, r.stderr);
				r.stdout.should.containEql('NPM RAN run --silent gate:fast');
				r = real('HEAD:main');
				r.status.should.not.equal(0);
				r.stderr.should.containEql('Main only moves by a merged pull request');
				r.stdout.should.not.containEql('NPM RAN');
				write(dir, 'src/core/Vec.ts', 'export const v = 5;\n');
				git(dir, 'commit', '-q', '--allow-empty', '-m', 'one more');
				r = real('HEAD:docs');
				r.status.should.not.equal(0);
				r.stderr.should.containEql('the working tree has 1 change beside HEAD');
				r.stdout.should.not.containEql('NPM RAN');
			} finally { fs.rmSync(bin, { recursive : true, force : true }); }
		});
	});
});
