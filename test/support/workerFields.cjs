// The top-level fields of every kind of reply an editor worker entry sends, listed by running it on the fixtures (#193).
// The worker on the engine (editor/worker.ts, Engine.serve) is checked against the worker before the move from the code:
// both are bundled with esbuild, run against the built library with a stand-in `self`, and sent the same requests; the
// fields of their replies are listed by class, so a field somebody added to the worker (a change that landed on main)
// is in the list without anybody writing it down. Nothing here is a list of names to keep.
//
// Script mode:
//   node test/support/workerFields.cjs <file>
//       prints { fields, looks } as JSON for the worker source in <file> (its text is bundled with editor/ as the
//       directory its imports resolve from, so a copy of an older worker in /tmp works)
//   node test/support/workerFields.cjs --check <before.json> <file>
//       lists the worker in <file>, prints the listing, then `dropped: <class> <field>`, `missing class: <class>` and
//       `looks differ: <key>` lines; exit code 1 when it printed one, when <before.json> has fewer than 7 classes or no
//       looks digest. Otherwise it prints `kept every field: ...`.
// Needs the built library (npm run build).
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var engineHash = require('./engineHash.cjs');

var ROOT = path.join(__dirname, '..', '..');
var CLASSES = ['result ok', 'result failed', 'refine', 'part', 'part view', 'shelf', 'file'];

// a worker source (TypeScript text) as one CommonJS bundle; "../src/index.js" stays a require, `run` maps it to the library
async function bundle(source) {
	var out = await esbuild.build({ alias : PACKAGE_ALIAS, stdin : { contents : source, resolveDir : path.join(ROOT, 'editor'), sourcefile : 'worker.ts', loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error', external : ['../src/index.js'] });
	return out.outputFiles[0].text;
}

// the class of a reply, or null for one that is not listed (done), or a throw for one that fits no class
function classOf(reply) {
	if (reply.kind == 'done') return null;
	if (reply.stl !== undefined || reply.kind == 'file') return 'file';
	if (reply.part !== undefined) return reply.refine === true ? 'part view' : 'part';
	if (reply.shelf === true) return 'shelf';
	if (reply.refine === true) return 'refine';
	if (reply.ok === true) return 'result ok';
	if (reply.ok === false) return 'result failed';
	throw new Error('a reply fits no class; its fields: ' + Object.keys(reply).join(', '));
}

// the replies of a worker bundle to each request `{ doc, output?, shelf?, stl? }`, in order: `[{ request, replies }]`
async function run(lib, code, requests) {
	var posted = [], onPost = null;
	var listeners = [];
	var self = {
		postMessage : function (message) { posted.push(message); if (onPost) onPost(message); },
		addEventListener : function (type, listener) { if (type == 'message') listeners.push(listener); },
		start : function () {}
	};
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', 'self', code)(m, m.exports, req, self);
	if (typeof self.onmessage != 'function' && listeners.length == 0) throw new Error('the worker registered no message handler');
	var out = [], seq = 0;
	for (var i = 0; i < requests.length; i++) {
		var r = requests[i];
		posted.length = 0;
		seq++;
		if (typeof self.onmessage == 'function') {
			var data = r.stl != null ? { stl : r.output + '#1', doc : r.doc, output : r.output }
				: r.shelf ? { seq : seq, doc : r.doc, shelf : true } : { seq : seq, doc : r.doc, output : r.output };
			await self.onmessage({ data : data });
		} else {
			var message = r.stl != null ? { kind : 'export', id : r.output + '#1', doc : r.doc, output : r.output, format : 'stl' }
				: r.shelf ? { kind : 'evaluate', view : 'fields', seq : seq, doc : r.doc, shelf : true }
				: { kind : 'evaluate', view : 'fields', seq : seq, doc : r.doc, output : r.output };
			await new Promise(function (resolve, reject) {
				var timer = setTimeout(function () { onPost = null; reject(new Error('the worker did not finish a request in 300 s')); }, 300000);
				onPost = function (reply) {
					var finished = r.stl != null ? (reply.kind == 'file' || reply.kind == 'refused') && reply.id == message.id
						: (reply.kind == 'done' || reply.kind == 'refused') && reply.seq == seq;
					if (finished) { clearTimeout(timer); onPost = null; resolve(); }
				};
				listeners.forEach(function (l) { l({ data : message }); });
			});
		}
		posted.forEach(function (reply) { if (reply.kind == 'refused') throw new Error('the worker refused a request: ' + reply.error); });
		out.push({ request : r, replies : posted.slice() });
	}
	return out;
}

// the requests, one list for both workers: every baseline key alone, the first output of each document as an STL file,
// each shelf fixture on the shelf, and the crank with its bore's input missing (the failures) alone, on the shelf and as a file
function requests() {
	var read = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
	var out = [];
	engineHash.KEYS.forEach(function (key) {
		var at = key.indexOf('#');
		out.push({ key : key, doc : read(key.slice(0, at)), output : key.slice(at + 1) });
	});
	engineHash.FIXTURES.forEach(function (f) { out.push({ stl : true, doc : read(f.file), output : f.outputs[0] }); });
	// a document whose baseline record has looks goes on the shelf too (the editor's shelf of the ceramics), so the shelf's
	// own looks are listed, even when the document has more outputs than a shelf fixture
	var baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'engine-meshes.json'), 'utf8'));
	var withLooks = Object.keys(baseline).filter(function (k) { return baseline[k].looks != null; }).map(function (k) { return k.slice(0, k.indexOf('#')); });
	engineHash.FIXTURES.forEach(function (f) { if (f.shelf || withLooks.indexOf(f.file) >= 0) out.push({ shelf : true, doc : read(f.file) }); });
	var broken = read('test/fixtures/formats/crank.graph.json');
	broken.nodes.bore.in.of = '@nothing';
	var first = Object.keys(broken.outputs)[0];
	out.push({ doc : broken, output : first }, { shelf : true, doc : broken }, { stl : true, doc : broken, output : first });
	var wires = path.join(ROOT, 'test', 'fixtures', 'wires');
	if (fs.existsSync(wires)) fs.readdirSync(wires).filter(function (f) { return /\.graph\.json$/.test(f); }).sort().forEach(function (f) {
		var doc = read('test/fixtures/wires/' + f);
		out.push({ doc : doc, output : Object.keys(doc.outputs || {})[0] }, { shelf : true, doc : doc });
	});
	return out;
}

// the listing of a worker source: `{ fields : { <class> : [sorted field names] }, looks : { <key> : digest } }`
async function list(lib, source) {
	var done = await run(lib, await bundle(source), requests());
	var fields = {}, looks = {};
	done.forEach(function (d) {
		d.replies.forEach(function (reply) {
			var cls = classOf(reply);
			if (cls == null) return;
			var set = fields[cls] || (fields[cls] = {});
			Object.keys(reply).forEach(function (k) {
				if (reply[k] === undefined) return;
				// the print file's routing key is the export's `id`, by design: the one name mapped
				set[cls == 'file' && k == 'stl' ? 'id' : k] = true;
			});
			if (cls == 'result ok' && d.request.key != null && reply.looks != null) looks[d.request.key] = engineHash.looksDigest(reply.looks);
		});
	});
	var sorted = {};
	Object.keys(fields).sort().forEach(function (c) { sorted[c] = Object.keys(fields[c]).sort(); });
	return { fields : sorted, looks : looks };
}

// the lines `--check` prints for a listing against the one before the move and the baseline; empty when nothing was lost
function compare(before, after, baseline) {
	var lines = [];
	CLASSES.forEach(function (c) {
		if (before.fields[c] == null) return;
		if (after.fields[c] == null) { lines.push('missing class: ' + c); return; }
		before.fields[c].forEach(function (f) { if (after.fields[c].indexOf(f) < 0) lines.push('dropped: ' + c + ' ' + f); });
	});
	var keys = Object.keys(before.looks).concat(Object.keys(after.looks)).filter(function (k, i, a) { return a.indexOf(k) == i; });
	keys.forEach(function (k) {
		var recorded = baseline[k] == null ? null : baseline[k].looks;
		if (before.looks[k] !== recorded || after.looks[k] !== recorded) lines.push('looks differ: ' + k);
	});
	return { lines : lines, keys : keys.length };
}

module.exports = { bundle : bundle, run : run, list : list, compare : compare, requests : requests, CLASSES : CLASSES };

if (require.main === module) (async function () {
	var lib = require('../../dist/index.js');
	var args = process.argv.slice(2), check = args[0] == '--check';
	var file = check ? args[2] : args[0];
	if (file == null || (check && args[1] == null)) throw new Error('usage: workerFields.cjs [--check <before.json>] <worker source file>');
	var listing = await list(lib, fs.readFileSync(file, 'utf8'));
	console.log(JSON.stringify(listing, null, 1));
	if (!check) return;
	var before = JSON.parse(fs.readFileSync(args[1], 'utf8'));
	var baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'engine-meshes.json'), 'utf8'));
	var result = compare(before, listing, baseline);
	result.lines.forEach(function (l) { console.log(l); });
	var count = CLASSES.filter(function (c) { return before.fields[c] != null; }).length;
	if (count < CLASSES.length) { console.log('the listing before the move has ' + count + ' of ' + CLASSES.length + ' classes'); result.lines.push('classes'); }
	if (Object.keys(before.looks).length == 0) { console.log('the listing before the move has no looks digest'); result.lines.push('looks'); }
	if (result.lines.length > 0) { process.exitCode = 1; return; }
	var total = CLASSES.reduce(function (n, c) { return n + before.fields[c].length; }, 0);
	console.log('kept every field: ' + total + ' fields in ' + CLASSES.length + ' classes; looks equal to the baseline on ' + result.keys + ' keys');
})().catch(function (e) { console.error(e && e.stack || e); process.exitCode = 1; });
