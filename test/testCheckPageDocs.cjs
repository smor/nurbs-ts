var should = require('should');
var fs = require('fs');
var path = require('path');
var url = require('url');
var os = require('os');
var cp = require('child_process');

// Check pages for docs-only changes (#364): the page script reads the change against its base with the gate's own
// docs-only rule (scripts/docs-only.mjs), builds no parts and no viewer for a docs-only change, lists its files with
// the lines added and removed, and accepts a docs-only gate log for such a change only. Each test builds real pages
// with the real script, on small repositories made here.

var root = path.join(__dirname, '..');
var scripts = path.join(root, 'scripts');
var mod = function (f) { return import(url.pathToFileURL(path.join(scripts, f)).href); };
// git and the scripts run without the repository variables of a hook around the test (the pre-push hook runs the gate
// with GIT_DIR set): with them, a commit made here would land on the branch being pushed
var env = Object.fromEntries(Object.entries(process.env).filter(function (e) { return !/^GIT_/.test(e[0]); }));
var git = function (cwd) {
	var args = [ '-c', 'user.name=check-page test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false' ].concat(Array.prototype.slice.call(arguments, 1));
	return cp.execFileSync('git', args, { cwd : cwd, encoding : 'utf8', env : env }).trim();
};
var write = function (dir, file, text) {
	fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive : true });
	fs.writeFileSync(path.join(dir, file), text);
};
var FIXTURE = 'test/fixtures/wires/curve-shared.graph.json';

// a repository like this one in what the page script reads: src/, a tsconfig, package.json with its lint cap, a graph
// document and docs, committed on main, with a branch `work` for the change
var repo = function () {
	var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-docs-page-'));
	write(dir, 'src/a.ts', 'export const a = 1;\n');
	write(dir, 'tsconfig.json', '{}\n');
	write(dir, '.gitignore', 'dist\n');
	write(dir, 'package.json', JSON.stringify({ name : 'fixture', private : true, config : { maxLintWarnings : 50 } }) + '\n');
	write(dir, 'doc.graph.json', fs.readFileSync(path.join(root, FIXTURE), 'utf8'));
	write(dir, 'README.md', '# Fixture\n\nOne line.\n');
	git(dir, 'init', '-q', '-b', 'main');
	git(dir, 'add', '-A');
	git(dir, 'commit', '-q', '-m', 'base');
	git(dir, 'checkout', '-q', '-b', 'work');
	return dir;
};
var commitAll = function (dir) { git(dir, 'add', '-A'); git(dir, 'commit', '-q', '-m', 'change'); };

// the log of a docs-only `npm run gate:fast` as the pre-push hook prints it (#406's, 2026-12-13), its lint warnings
// left out, with the base, the count of files and the commit of the change it ran on
var docsLog = function (o) {
	return [
		o.scratch ? 'push-gate: testing ' + o.head.slice(0, 8) + ' for refs/heads/work in a scratch worktree (/tmp/x)' : 'push-gate: testing HEAD ' + o.head.slice(0, 8) + ', clean, for work',
		'Layering: every import in src/ and packages/ follows docs/packages.md.',
		'',
		'/Users/someone/nurbs-ts/src/core/Mat.ts',
		'  26:13  warning  The value assigned to \'j\' is not used in subsequent statements  no-useless-assignment',
		'',
		'✖ 44 problems (0 errors, 44 warnings)',
		'',
		'ratchets: no gate loosened relative to origin/main',
		'strictness: no count rose relative to origin/main (tolerance-literals 455, silent-catches 11)',
		'audit-tools: knip: 0 findings',
		'audit-tools: matches quality-baseline.json',
		'gate:fast: ' + o.files + ' files changed since main (' + o.base.slice(0, 8) + ')',
		'gate:fast: untagged tests, docs only: 0 specs: none',
		'gate:fast: @slow tests of 0 spec files: none',
		'gate:fast: untagged tests: none to run (docs only: 0 specs)',
		'wb-summary: gate:fast (untagged tests of docs only: 0 specs, @slow of none)',
		'',
	].join('\n');
};

// runs the page script in `dir`; returns its exit status, stderr and, when it wrote one, the page and its data
var pageIn = function (dir, args, log) {
	var out = path.join(dir, '..', path.basename(dir) + '-page.html'), texts = path.join(dir, '..', path.basename(dir) + '-texts.json');
	fs.writeFileSync(texts, JSON.stringify({ title : 'Docs page test', verdict : 'pass', gate : 'gate:full was not run.' }));
	var argv = [ path.join(scripts, 'check-page', 'build.mjs'), '--root', dir, '--onto', 'main', '--texts', texts, '--out', out ];
	if (log !== undefined) { fs.writeFileSync(out + '.log', log); argv.push('--gate-log', out + '.log'); }
	try { fs.unlinkSync(out); } catch { /* none yet */ }
	var r = cp.spawnSync(process.execPath, argv.concat(args), { cwd : root, encoding : 'utf8', env : env });
	var html = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null, data = null;
	if (html !== null) {
		var open = '<script type="application/json" id="data">', start = html.indexOf(open) + open.length;
		data = JSON.parse(html.slice(start, html.indexOf('</script>', start))).data;
	}
	return { status : r.status, stderr : r.stderr, html : html, data : data, file : out };
};
var clean = function (dir) {
	fs.rmSync(dir, { recursive : true, force : true });
	[ '-page.html', '-page.html.log', '-texts.json' ].forEach(function (s) { fs.rmSync(path.join(dir, '..', path.basename(dir) + s), { force : true }); });
};

describe('check pages for docs-only changes (#364)', function () {
	var C, R;

	before(async function () {
		C = await mod('check-page/change.mjs');
		R = await mod('docs-only.mjs');
	});

	it('uses the docs-only rule of the gate, from one module: gate-fast.mjs and the page script import it and neither defines its own', function () {
		var gate = fs.readFileSync(path.join(scripts, 'gate-fast.mjs'), 'utf8');
		var change = fs.readFileSync(path.join(scripts, 'check-page', 'change.mjs'), 'utf8');
		gate.should.match(/^import \{ isDoc \} from '\.\/docs-only\.mjs';$/m);
		change.should.match(/^import \{ docsOnly, isDoc \} from '\.\.\/docs-only\.mjs';$/m);
		[ gate, change ].forEach(function (s) { s.should.not.match(/\bconst (isDoc|IMAGE|inSrc)\b|\.\(md\|markdown\)/); });
	});

	it('calls a change docs only exactly when gate-fast.mjs runs it as "docs only", on the same repositories @slow', function () {
		this.timeout(60000);
		var cases = [
			[ [ 'README.md' ], true ], [ [ 'docs/notes.txt' ], true ], [ [ 'docs/tool.ts' ], true ], [ [ 'art/plan.png' ], true ],
			[ [ 'notes.MARKDOWN', 'docs/guide.md' ], true ], [ [ 'src/plan.png' ], false ], [ [ 'src/a.ts' ], false ],
			[ [ 'README.md', 'src/a.ts' ], false ], [ [ 'scripts/tool.mjs' ], false ], [ [ 'package.json' ], false ],
		];
		// a deleted or renamed file counts by both names, as in the gate
		var moves = [
			[ function (dir) { fs.unlinkSync(path.join(dir, 'README.md')); }, [ 'README.md' ], true ],
			[ function (dir) { fs.unlinkSync(path.join(dir, 'src/a.ts')); }, [ 'src/a.ts' ], false ],
			[ function (dir) { fs.mkdirSync(path.join(dir, 'docs')); git(dir, 'mv', 'src/a.ts', 'docs/a.ts'); }, [ 'docs/a.ts', 'src/a.ts' ], false ],
			[ function (dir) { fs.mkdirSync(path.join(dir, 'docs')); git(dir, 'mv', 'README.md', 'docs/README.md'); }, [ 'README.md', 'docs/README.md' ], true ],
		];
		moves.forEach(function (m) {
			var dir = repo();
			try {
				m[0](dir);
				commitAll(dir);
				var r = cp.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main', '--list' ], { cwd : dir, encoding : 'utf8', env : env });
				r.status.should.equal(0, r.stderr);
				/^gate:fast: untagged tests, docs only: /m.test(r.stdout).should.equal(m[2], m[1].join(' ') + ': ' + r.stdout);
				var ch = C.changeOf(dir, 'main');
				ch.docsOnly.should.equal(m[2], m[1].join(' '));
				ch.files.map(function (f) { return f.file; }).sort().should.eql(m[1]);
			} finally { clean(dir); }
		});
		// no change at all: the gate runs everything, and the page is not docs only
		var empty = repo();
		try {
			var r0 = cp.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main', '--list' ], { cwd : empty, encoding : 'utf8', env : env });
			r0.stdout.should.match(/untagged tests, everything \(no change\)/);
			C.changeOf(empty, 'main').docsOnly.should.be.false();
		} finally { clean(empty); }
		cases.forEach(function (c) {
			var dir = repo();
			try {
				c[0].forEach(function (f) { write(dir, f, 'changed ' + f + '\n'); });
				commitAll(dir);
				var r = cp.spawnSync(process.execPath, [ path.join(scripts, 'gate-fast.mjs'), '--onto', 'main', '--list' ], { cwd : dir, encoding : 'utf8', env : env });
				r.status.should.equal(0, r.stderr);
				var gateSays = /^gate:fast: untagged tests, docs only: /m.test(r.stdout);
				var ch = C.changeOf(dir, 'main');
				gateSays.should.equal(c[1], c[0].join(' ') + ': ' + r.stdout);
				ch.docsOnly.should.equal(c[1], c[0].join(' '));
				ch.files.map(function (f) { return f.file; }).sort().should.eql(c[0].slice().sort());
				R.docsOnly(c[0]).should.equal(c[1]);
			} finally { clean(dir); }
		});
		// no change at all is not docs only: the gate runs everything for it
		R.docsOnly([]).should.be.false();
	});

	it('builds, for a Markdown-only change, a page with no parts and no viewer that lists each file with its lines added and removed', function () {
		this.timeout(60000);
		var dir = repo();
		try {
			write(dir, 'README.md', '# Fixture\n\nTwo lines.\nThree.\n');
			write(dir, 'docs/guide.md', 'a\nb\nc\n');
			commitAll(dir);
			var base = git(dir, 'merge-base', 'HEAD', 'main');
			// the documents and --before are named as for a code change: the page builds none of them
			var r = pageIn(dir, [ '--before', dir, 'doc.graph.json' ]);
			r.status.should.equal(0, r.stderr);
			r.stderr.should.match(/docs only: no parts are built, so these are not used \(give --parts to build them\): --before .* doc\.graph\.json/);
			r.data.docs.should.eql([]);
			should(r.data.before).be.null();
			r.data.change.should.eql({ onto : 'main', base : { sha : base, short : base.slice(0, 8) }, parts : false, files : [
				{ file : 'README.md', added : 2, removed : 1 }, { file : 'docs/guide.md', added : 3, removed : 0 } ] });
			// no viewer: neither three.js nor the viewer's canvas and title, and the change band is there
			r.html.should.not.match(/three\.min\.js|<canvas|Turn the parts/);
			r.html.should.containEql('id="change-band"');
			r.html.should.not.match(/<!--\/?(change|parts)-->/);
		} finally { clean(dir); }
	});

	it('keeps the parts band for a change to a .ts file, and on a docs-only change when --parts asks for it @slow', function () {
		this.timeout(60000);
		var dir = repo();
		try {
			// the library this checkout built, measured as the page script measures any build; sources older than it
			fs.symlinkSync(path.join(root, 'dist'), path.join(dir, 'dist'), 'dir');
			write(dir, 'src/a.ts', 'export const a = 2;\n');
			commitAll(dir);
			[ 'src/a.ts', 'tsconfig.json' ].forEach(function (f) { fs.utimesSync(path.join(dir, f), 1e9, 1e9); });
			var r = pageIn(dir, [ 'doc.graph.json' ]);
			r.status.should.equal(0, r.stderr);
			should(r.data.change).be.undefined();
			r.data.docs[0].outputs.length.should.be.above(0);
			r.data.docs[0].outputs.forEach(function (o) { o.after.closed.should.be.true(o.out); });
			r.html.should.match(/three\.min\.js/);
			r.html.should.containEql('Turn the parts');
			r.html.should.not.containEql('id="change-band"');
			// a docs-only change with --parts: the parts as above, and the list of files beside them
			git(dir, 'checkout', '-q', '-b', 'docs', 'main');
			write(dir, 'README.md', 'changed\n');
			commitAll(dir);
			[ 'src/a.ts', 'tsconfig.json' ].forEach(function (f) { fs.utimesSync(path.join(dir, f), 1e9, 1e9); });
			r = pageIn(dir, [ '--parts', 'doc.graph.json' ]);
			r.status.should.equal(0, r.stderr);
			r.data.change.parts.should.be.true();
			r.data.docs[0].outputs.length.should.be.above(0);
			r.html.should.match(/three\.min\.js/);
			r.html.should.containEql('id="change-band"');
		} finally { clean(dir); }
	});

	it('shows a docs-only gate log as "layers, lint (44 warnings, cap 50), ratchets, audit and build passed; 0 specs, docs only"', function () {
		this.timeout(60000);
		var dir = repo();
		try {
			write(dir, 'README.md', 'changed\n');
			commitAll(dir);
			var log = docsLog({ head : git(dir, 'rev-parse', 'HEAD'), base : git(dir, 'merge-base', 'HEAD', 'main'), files : 1 });
			var r = pageIn(dir, [], log);
			r.status.should.equal(0, r.stderr);
			should(r.data.gate).be.null();
			r.data.change.gate.should.eql({ docsOnly : true, warnings : 44, cap : 50, summary : 'layers, lint (44 warnings, cap 50), ratchets, audit and build passed; 0 specs, docs only', log : path.basename(r.file) + '.log' });
		} finally { clean(dir); }
	});

	it('refuses a gate log with neither test counts nor the docs-only line, and a docs-only log of another change, a code change or a cut-short run @slow', function () {
		this.timeout(60000);
		var dir = repo();
		try {
			write(dir, 'README.md', 'changed\n');
			commitAll(dir);
			var head = git(dir, 'rev-parse', 'HEAD'), base = git(dir, 'merge-base', 'HEAD', 'main');
			var refused = function (log, re) {
				var r = pageIn(dir, [], log);
				r.status.should.equal(1, log);
				should(r.html).be.null();
				r.stderr.should.match(re);
			};
			refused('Layering: every import follows docs/packages.md.\nno tests here\n', /no "N passing" line, and it is not a docs-only run/);
			refused(docsLog({ head : head, base : base, files : 1 }).replace(/^Layering.*\n/m, ''), /lacks the line of layers/);
			refused(docsLog({ head : head, base : base, files : 1 }).replace(/^wb-summary.*\n/m, ''), /lacks the line of its summary/);
			refused(docsLog({ head : head, base : base, files : 1 }).replace('(0 errors, 44', '(2 errors, 44'), /records 2 lint errors/);
			refused(docsLog({ head : head, base : base, files : 1 }) + docsLog({ head : head, base : base, files : 1 }), /holds 2 gate runs, not one/);
			refused(docsLog({ head : head, base : head, files : 1 }), /ran against the base/);
			refused(docsLog({ head : head, base : base, files : 3 }), /counts 3 files changed, the page 1/);
			refused(docsLog({ head : base, base : base, files : 1 }), /the gate log tested/);
			refused(docsLog({ head : base, base : base, files : 1, scratch : true }), /the gate log tested/);
			// a code change: the docs-only log is refused even when its base and count match
			write(dir, 'src/a.ts', 'export const a = 3;\n');
			commitAll(dir);
			fs.symlinkSync(path.join(root, 'dist'), path.join(dir, 'dist'), 'dir');
			[ 'src/a.ts', 'tsconfig.json' ].forEach(function (f) { fs.utimesSync(path.join(dir, f), 1e9, 1e9); });
			var r = pageIn(dir, [ 'doc.graph.json' ], docsLog({ head : git(dir, 'rev-parse', 'HEAD'), base : base, files : 2 }));
			r.status.should.equal(1);
			r.stderr.should.match(/the gate log is a docs-only run, but the change is not docs only \(src\/a\.ts\)/);
			// a log with test counts is read as before, on a code change
			r = pageIn(dir, [ 'doc.graph.json' ], '  12 passing (3s)\n  1 pending\n');
			r.status.should.equal(0, r.stderr);
			r.data.gate.should.eql({ passing : 12, failing : 0, pending : 1, runs : 1, log : path.basename(r.file) + '.log' });
		} finally { clean(dir); }
	});

	it('builds the page as before when the default base is missing or --data is given, and refuses an --onto that git cannot find', function () {
		this.timeout(60000);
		var dir = repo();
		try {
			write(dir, 'README.md', 'changed\n');
			commitAll(dir);
			// data measured at HEAD, as data.mjs writes it: one part
			var data = { commit : { sha : git(dir, 'rev-parse', 'HEAD'), short : git(dir, 'rev-parse', '--short', 'HEAD'), branch : 'work', date : '2026-12-14T00:00:00+01:00' }, before : null, sameCommit : false, gate : null,
				docs : [ { file : 'doc.graph.json', name : 'doc', outputs : [ { out : 'tube', changed : [], after : { volume : 1, closed : true, genus : 0, faces : [ 'a' ], verdict : null } } ] } ] };
			var dataFile = path.join(dir, '..', path.basename(dir) + '-data.json');
			fs.writeFileSync(dataFile, JSON.stringify(data));
			// a docs-only checkout with an untracked doc: --data still builds the data's own page, parts and all
			write(dir, 'notes.md', 'untracked\n');
			var argv = function (extra) { return [ path.join(scripts, 'check-page', 'build.mjs'), '--root', dir, '--texts', dataFile, '--out', dataFile + '.html' ].concat(extra); };
			var r = cp.spawnSync(process.execPath, argv([ '--data', dataFile ]), { cwd : root, encoding : 'utf8', env : env });
			r.status.should.equal(0, r.stderr);
			var html = fs.readFileSync(dataFile + '.html', 'utf8');
			html.should.match(/three\.min\.js/);
			html.should.not.containEql('id="change-band"');
			fs.unlinkSync(path.join(dir, 'notes.md'));
			// no origin/main and no --onto: the page as before (here the data's); --onto naming no ref: refused
			r = cp.spawnSync(process.execPath, argv([ 'doc.graph.json' ]), { cwd : root, encoding : 'utf8', env : env });
			r.stderr.should.not.match(/merge base/);
			r.stderr.should.not.match(/docs only/);
			r = cp.spawnSync(process.execPath, argv([ '--onto', 'nowhere', 'doc.graph.json' ]), { cwd : root, encoding : 'utf8', env : env });
			r.status.should.equal(1);
			r.stderr.should.match(/^refused: no merge base between HEAD and nowhere/m);
			[ '-data.json', '-data.json.html' ].forEach(function (x) { fs.rmSync(path.join(dir, '..', path.basename(dir) + x), { force : true }); });
		} finally { clean(dir); }
	});

	it('refuses a docs-only page on a tree with uncommitted changes', function () {
		var dir = repo();
		try {
			write(dir, 'README.md', 'changed\n');
			commitAll(dir);
			write(dir, 'docs/draft.md', 'not committed\n');
			var r = pageIn(dir, []);
			r.status.should.equal(1);
			r.stderr.should.match(/^refused: the tree has uncommitted changes \(1\)/m);
		} finally { clean(dir); }
	});

	it('draws, in Chrome with no network, the files, the gate\'s result and no viewer, with no error @slow', async function () {
		this.timeout(120000);
		var Drive = await mod('check-page/configurator-drive.mjs');
		var dir = repo(), p = null;
		try {
			write(dir, 'README.md', '# Fixture\n\nTwo lines.\nThree.\n');
			commitAll(dir);
			var r = pageIn(dir, [], docsLog({ head : git(dir, 'rev-parse', 'HEAD'), base : git(dir, 'merge-base', 'HEAD', 'main'), files : 1 }));
			r.status.should.equal(0, r.stderr);
			p = await Drive.openPage(r.file);
			var seen = null;
			for (var i = 0; i < 100 && !seen; i++) {
				seen = await p.value('document.querySelectorAll("#change-files tbody tr").length > 0 && ({ rows : [ ...document.querySelectorAll("#change-files tbody tr") ].map(function (t) { return [ ...t.cells ].map(function (c) { return c.textContent; }); }), figs : [ ...document.querySelectorAll("#figs .fig1") ].map(function (f) { return [ f.querySelector("b").textContent, f.querySelector("span").textContent ]; }), gate : document.getElementById("gate").textContent, none : document.getElementById("change-none").textContent, viewer : document.getElementById("viewer-band").hidden, parts : document.getElementById("parts-band").hidden, canvases : document.querySelectorAll("canvas").length, three : !!window.THREE })').catch(function () { return null; });
				if (!seen) await new Promise(function (res) { setTimeout(res, 50); });
			}
			should(seen).be.ok();
			p.logs.should.eql([]);
			seen.rows.should.eql([ [ 'README.md', '2', '1' ] ]);
			seen.none.should.equal('No code, test, tool or app changed: every file is docs.');
			seen.figs.should.eql([ [ '1', 'file changed, all docs' ], [ '0 specs', 'docs only: layers, lint (44 warnings, cap 50), ratchets, audit and build passed' ] ]);
			seen.gate.should.startWith('The gate log ' + path.basename(r.file) + '.log: layers, lint (44 warnings, cap 50), ratchets, audit and build passed; 0 specs, docs only.');
			seen.viewer.should.be.true();
			seen.parts.should.be.true();
			seen.canvases.should.equal(0);
			seen.three.should.be.false();
			// the page asked for no three.js: the only request it made is the font's
			p.blocked.filter(function (u) { return !/fonts\.googleapis\.com/.test(u); }).should.eql([]);
		} finally {
			if (p) await p.close();
			clean(dir);
		}
	});
});
