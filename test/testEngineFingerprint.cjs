var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');

// The engine sends only the scenes a page lacks (#315, the owner's decision of 2026-12-12): every scene has a fingerprint,
// a request may list the fingerprints the page holds (`have`), and a reply attaches a scene only where its fingerprint
// differs. Each test drives the engine as a page does: a `page` below holds, per output, the scene of the last reply that
// named it, checks every reply against what it holds, and says how many scenes and bytes each request sent. What it holds
// is then compared, byte for byte, with what a fresh engine sends for the same document, so a stale shape fails a test.

// two outputs that share nothing: A, a box of width w with a material; B, a cylinder moved aside (as test/testEngineKept.cjs)
var DOC = function (edit) {
	var d = {
		version : 2,
		nodes : {
			w : { type : 'number', in : { value : 30 } },
			a : { type : 'primitive/box', in : { width : 'w', depth : 20, height : 10 } },
			ua : { type : 'look/material', in : { of : '@a', color : '#aa3333', roughness : 0.5, metalness : 0, clearcoat : 0, grain : 0 } },
			b : { type : 'primitive/cylinder', in : { radius : 12, height : 25 } },
			bm : { type : 'transform/move', in : { of : '@b', x : 60 } }
		},
		outputs : { A : '@ua', B : '@bm' }
	};
	if (edit) edit(d);
	return d;
};

// a scene as bytes: its glTF JSON and every buffer
var bytesOf = function (scene) {
	return Buffer.concat([Buffer.from(JSON.stringify(scene.gltf), 'utf8')].concat(scene.buffers.map(function (b) { return Buffer.from(b); })));
};

// one connection to an engine, as a page uses it: each reply is handed over as a port does (structuredClone with its
// transfer list), and the page keeps what it was sent
var page = function (engine) {
	var send = function (reply, transfer) { got.push(structuredClone(reply, { transfer : transfer })); };
	var got = [], held = {};
	var nameOf = function (r, output) { return r.kind == 'part' ? r.part : output; };
	return {
		held : held,
		have : function () { var o = {}; Object.keys(held).forEach(function (k) { o[k] = held[k].fingerprint; }); return o; },
		// a request (with the page's `have` unless `force`), and what its replies sent: the scenes by output and kind, the
		// bytes, and the replies
		ask : async function (request, opts) {
			opts = opts || {};
			got.length = 0;
			var q = Object.assign({ kind : 'evaluate', view : 'v' }, request);
			if (!opts.force) q.have = this.have();
			await engine.handle(q, send);
			var sent = [], bytes = 0, replies = got.slice();
			// (a page that dropped the replies, as the editor drops those of a request a newer one superseded)
			if (opts.ignore) return { sent : [], bytes : 0, replies : replies };
			replies.forEach(function (r) {
				if (r.kind == 'shelf') {
					var on = r.parts.map(function (p) { return p.part; });
					Object.keys(held).forEach(function (k) { if (on.indexOf(k) < 0) delete held[k]; });
					return;
				}
				if (r.kind != 'part' && r.kind != 'result' && r.kind != 'refine') return;
				if (r.kind == 'result' && !r.ok) return;
				var name = nameOf(r, request.output);
				if (r.scene != null) {
					var b = bytesOf(r.scene);
					r.fingerprint.should.equal(lib.Fingerprint.of(r.scene), name + ': the fingerprint is the scene\'s own');
					sent.push(name + (r.refine ? ' view' : ' analysis'));
					bytes += b.length;
					held[name] = { fingerprint : r.fingerprint, bytes : b, view : !!r.refine };
				} else if (r.fingerprint != null) {
					should.exist(held[name], name + ': a reply with no scene names a scene the page holds');
					r.fingerprint.should.equal(held[name].fingerprint, name + ': the scene named is the one the page holds');
					if (r.refine) held[name].view = true;
				} else delete held[name];
			});
			return { sent : sent, bytes : bytes, replies : replies };
		}
	};
};

// what a fresh engine sends for a document: the view scene of each output, as bytes
var fresh = async function (doc, output) {
	var p = page(new lib.Engine());
	await p.ask(output ? { seq : 1, doc : doc, output : output } : { seq : 1, doc : doc, shelf : true }, { force : true });
	var out = {};
	Object.keys(p.held).forEach(function (k) { out[k] = p.held[k].bytes; });
	return out;
};

// the page holds, for every output, the view scene a fresh engine sends: nothing stale
var notStale = async function (p, doc, what, output) {
	var want = await fresh(doc, output);
	Object.keys(p.held).sort().should.eql(Object.keys(want).sort(), what + ': the outputs held');
	Object.keys(want).forEach(function (k) {
		p.held[k].view.should.equal(true, what + ': ' + k + ' is the view mesh');
		Buffer.compare(p.held[k].bytes, want[k]).should.equal(0, what + ': ' + k + ' is the scene a fresh engine sends, byte for byte');
	});
};

describe('fingerprints of scenes (src/scene/Fingerprint.ts, #315)', function () {

	it('is MurmurHash3 x86_128: the reference\'s published values (seed 0), and the same on unaligned bytes', function () {
		// published with the reference ports (SMHasher's MurmurHash3_x86_128; murmurhash3js, "x86.hash128")
		lib.Fingerprint.bytes(new Uint8Array(0), 0).should.equal('00000000000000000000000000000000');
		lib.Fingerprint.bytes(Buffer.from('The quick brown fox jumps over the lazy dog'), 0).should.equal('2f1583c3ecee2c675d7bf66ce5e91d2c');
		// every length of tail (0 to 15 bytes past a block), read from an offset that is not a multiple of 4
		for (var n = 0; n < 40; n++) {
			var b = new Uint8Array(n + 1);
			for (var i = 0; i < n; i++) b[i + 1] = (37 * i + n) & 255;
			lib.Fingerprint.bytes(b.subarray(1)).should.equal(lib.Fingerprint.bytes(Uint8Array.from(b.subarray(1))), 'length ' + n);
		}
	});

	it('is the same for the same bytes and different when one byte, one JSON field or the split between buffers differs', async function () {
		var r = (await lib.EngineClient.local().view('v').run({ doc : DOC(), output : 'A' })).find(function (x) { return x.kind == 'result'; });
		var s = r.scene, f = lib.Fingerprint.of(s);
		f.should.match(/^[0-9a-f]{32}$/);
		lib.Fingerprint.of({ gltf : JSON.parse(JSON.stringify(s.gltf)), buffers : s.buffers.map(function (b) { return b.slice(0); }) }).should.equal(f, 'a copy');
		var flipped = s.buffers.map(function (b) { return b.slice(0); });
		var v = new Uint8Array(flipped[0]); v[v.length >> 1] ^= 1;
		lib.Fingerprint.of({ gltf : s.gltf, buffers : flipped }).should.not.equal(f, 'one bit of a buffer');
		var g = JSON.parse(JSON.stringify(s.gltf)); g.nodes[0].name = g.nodes[0].name + 'x';
		lib.Fingerprint.of({ gltf : g, buffers : s.buffers }).should.not.equal(f, 'a name in the JSON');
		var whole = new Uint8Array(s.buffers[0]), cut = Math.floor(whole.length / 2);
		lib.Fingerprint.of({ gltf : s.gltf, buffers : [whole.slice(0, cut).buffer, whole.slice(cut).buffer] }).should.not.equal(f, 'the same bytes in two buffers');
	});
});

describe('the engine sends only the scenes a page lacks (#315)', function () {
	this.timeout(budget(120000));

	it('a request without `have` gets every scene, each with its fingerprint, byte for byte what an engine that never kept anything sends', async function () {
		var p = page(new lib.Engine());
		var s = await p.ask({ seq : 1, doc : DOC(), shelf : true }, { force : true });
		s.sent.should.eql(['A analysis', 'B analysis', 'A view', 'B view']);
		var again = await p.ask({ seq : 2, doc : DOC(), shelf : true }, { force : true });
		again.sent.should.eql(['A analysis', 'B analysis', 'A view', 'B view'], 'again: the force sends everything, kept or not');
		var first = s.replies.filter(function (r) { return r.scene; }).map(function (r) { return bytesOf(r.scene); });
		var second = again.replies.filter(function (r) { return r.scene; }).map(function (r) { return bytesOf(r.scene); });
		first.forEach(function (b, i) { Buffer.compare(b, second[i]).should.equal(0, 'scene ' + i + ' kept is the scene built'); });
		var shelf = s.replies.find(function (r) { return r.kind == 'shelf'; });
		shelf.parts.map(function (x) { return x.part; }).should.eql(['A', 'B'], 'the shelf lists every output, in the document\'s order');
		shelf.parts.forEach(function (x) {
			var part = s.replies.find(function (r) { return r.kind == 'part' && r.part == x.part && !r.refine; });
			x.fingerprint.should.equal(part.fingerprint, x.part + ': the fingerprint of its part reply');
		});
		await notStale(p, DOC(), 'first request');
	});

	it('an edit that changes nothing sends no scene, only the fingerprints; one that changes one output of two sends only that one', async function () {
		var p = page(new lib.Engine());
		await p.ask({ seq : 1, doc : DOC(), shelf : true });
		var same = await p.ask({ seq : 2, doc : DOC(), shelf : true });
		same.sent.should.eql([], 'nothing changed: no scene');
		same.bytes.should.equal(0);
		same.replies.filter(function (r) { return r.kind == 'part'; }).length.should.equal(4, 'every part reply still comes, with its fingerprint');
		var one = await p.ask({ seq : 3, doc : DOC(function (d) { d.nodes.w.in.value = 34; }), shelf : true });
		one.sent.should.eql(['A analysis', 'A view'], 'k = 1 of n = 2');
		await notStale(p, DOC(function (d) { d.nodes.w.in.value = 34; }), 'after the edit');
	});

	it('each way an output can change sends exactly its scenes again: a parameter, an upstream node, its looks, its name, removing it, adding it back @slow', async function () {
		var p = page(new lib.Engine());
		var docs = [], steps = [];
		var step = async function (what, doc, want) {
			var s = await p.ask({ seq : steps.length + 1, doc : doc, shelf : true });
			steps.push(what);
			s.sent.should.eql(want, what);
			await notStale(p, doc, what);
			docs.push(doc);
			return s;
		};
		await step('first', DOC(), ['A analysis', 'B analysis', 'A view', 'B view']);
		await step('a parameter A reads', DOC(function (d) { d.nodes.w.in.value = 31; }), ['A analysis', 'A view']);
		await step('an upstream node of B', DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; }), ['B analysis', 'B view']);
		await step('A\'s looks', DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#3355aa'; }), ['A analysis', 'A view']);
		var renamed = await step('A renamed C', DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#3355aa'; d.outputs = { C : '@ua', B : '@bm' }; }), ['C analysis', 'C view']);
		renamed.replies.find(function (r) { return r.kind == 'shelf'; }).parts.map(function (x) { return x.part; }).should.eql(['C', 'B'], 'A is not listed: the page drops it');
		var removed = await step('B removed', DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#3355aa'; d.outputs = { C : '@ua' }; }), []);
		removed.replies.find(function (r) { return r.kind == 'shelf'; }).parts.map(function (x) { return x.part; }).should.eql(['C']);
		should.not.exist(p.held.B, 'the page dropped B');
		await step('B added back', DOC(function (d) { d.nodes.w.in.value = 31; d.nodes.b.in.radius = 13; d.nodes.ua.in.color = '#3355aa'; d.outputs = { C : '@ua', B : '@bm' }; }), ['B analysis', 'B view']);
	});

	it('early cutoff: a slider moved and moved back, whose first move the page never drew, rebuilds the same bytes and sends no scene', async function () {
		// the page draws w = 30; the request for w = 34 is answered, but the page drops its replies (a newer request
		// superseded it); w = 30 again finds the engine's kept scene of A built for 34, so A is built again, the same bytes
		// as the page holds: nothing is sent
		var p = page(new lib.Engine());
		await p.ask({ seq : 1, doc : DOC(), shelf : true });
		await p.ask({ seq : 2, doc : DOC(function (d) { d.nodes.w.in.value = 34; }), shelf : true }, { ignore : true });
		var built = [], real = lib.Parts.of, s;
		lib.Parts.of = function (id) { built.push(id); return real.apply(lib.Parts, arguments); };
		try { s = await p.ask({ seq : 3, doc : DOC(), shelf : true }); } finally { lib.Parts.of = real; }
		built.should.eql(['A', 'A'], 'A is built again: its kept scenes were of w = 34');
		s.sent.should.eql([], 'the same bytes as the page holds: nothing sent');
		s.bytes.should.equal(0);
		await notStale(p, DOC(), 'after moving back');
	});

	it('two pages, a reload and an engine restart never show a stale shape', async function () {
		var engine = new lib.Engine(), one = page(engine), two = page(engine);
		await one.ask({ seq : 1, doc : DOC(), shelf : true });
		(await two.ask({ seq : 1, doc : DOC(), shelf : true })).sent.length.should.equal(4, 'a second page holds nothing yet: every scene');
		var edited = DOC(function (d) { d.nodes.w.in.value = 40; });
		(await one.ask({ seq : 2, doc : edited, shelf : true })).sent.should.eql(['A analysis', 'A view']);
		(await two.ask({ seq : 2, doc : edited, shelf : true })).sent.should.eql(['A analysis', 'A view'], 'the other page learns of the edit too');
		await notStale(one, edited, 'page one'); await notStale(two, edited, 'page two');
		// a reload: a page that holds nothing
		var reload = page(engine);
		(await reload.ask({ seq : 1, doc : edited, shelf : true })).sent.length.should.equal(4, 'a reload: every scene');
		// an engine restart: the page keeps its scenes, the new engine has kept nothing. It cannot tell that the view scenes
		// the page holds go with the analysis scenes it builds, so it sends those, and then the view scenes too (the page
		// now holds the analysis ones): a first request after a restart costs what it cost before #315, never a stale shape
		var restarted = page(new lib.Engine());
		Object.keys(one.held).forEach(function (k) { restarted.held[k] = one.held[k]; });
		(await restarted.ask({ seq : 1, doc : edited, shelf : true })).sent.length.should.equal(4, 'the first request after a restart');
		(await restarted.ask({ seq : 2, doc : edited, shelf : true })).sent.should.eql([], 'the next one sends nothing');
		await notStale(restarted, edited, 'after the restart');
	});

	it('a fingerprint the page names that is not the scene now gets the scene; a malformed `have` is refused', async function () {
		var p = page(new lib.Engine());
		p.held.A = { fingerprint : '0123456789abcdef0123456789abcdef', bytes : Buffer.alloc(0), view : true };
		var s = await p.ask({ seq : 1, doc : DOC(), shelf : true });
		s.sent.should.eql(['A analysis', 'B analysis', 'A view', 'B view']);
		var refused = [];
		await new lib.Engine().handle({ kind : 'evaluate', view : 'v', seq : 1, doc : DOC(), have : { A : 3 } }, function (r) { refused.push(r); });
		refused.map(function (r) { return r.kind; }).should.eql(['refused']);
		refused[0].error.should.match(/have/);
	});

	it('one output: the result and refine replies name the scene the page holds, and send nothing when nothing changed', async function () {
		var p = page(new lib.Engine());
		var s1 = await p.ask({ seq : 1, doc : DOC(), output : 'B' });
		s1.sent.should.eql(['B analysis', 'B view']);
		var s2 = await p.ask({ seq : 2, doc : DOC(), output : 'B' });
		s2.sent.should.eql([], 'unchanged: nothing sent');
		var result = s2.replies.find(function (r) { return r.kind == 'result'; });
		result.fingerprint.should.equal(p.held.B.fingerprint, 'the result names the view scene the page draws');
		var s3 = await p.ask({ seq : 3, doc : DOC(function (d) { d.nodes.bm.in.x = 70; }), output : 'B' });
		s3.sent.should.eql(['B analysis', 'B view']);
		await notStale(p, DOC(function (d) { d.nodes.bm.in.x = 70; }), 'one output', 'B');
	});

	it('a lattice whose own values change is never named by its old view scene: the solid it fills keeps its analysis bytes, the lattice does not @slow', async function () {
		this.timeout(budget(240000));
		// a rounded box filled with a gyroid lattice (as test/testEngineKept.cjs): its view scene is the lattice's own mesh
		var LAT = function (lattice) {
			return { version : 1, parameters : { w : 1.5 }, features : {
				body : { type : 'box', min : [0, 0, 0], max : [40, 28, 20] },
				r : { type : 'round', of : 'body', rules : [{ edges : '*', radius : 4 }] },
				lat : Object.assign({ type : 'lattice', of : 'r', pattern : 'gyroid', cell : 10, wall : 'w', skin : 1.6, blend : 1, size : 0.7, open : ['body.+z'] }, lattice) },
				output : 'lat', machine : 'sla' };
		};
		var p = page(new lib.Engine());
		await p.ask({ seq : 1, doc : LAT({}), output : 'lat' });
		var before = p.held.lat.fingerprint;
		var s = await p.ask({ seq : 2, doc : LAT({ grade : { axis : 'z', to : 2.4 } }), output : 'lat' });
		var result = s.replies.find(function (r) { return r.kind == 'result'; });
		result.fingerprint.should.not.equal(before, 'the first answer does not name the lattice drawn for the old values');
		s.sent.should.containEql('lat view', 'the new lattice is sent');
		p.held.lat.fingerprint.should.not.equal(before);
		await notStale(p, LAT({ grade : { axis : 'z', to : 2.4 } }), 'the graded lattice', 'lat');
	});
});

// editor/replies.ts, bundled with esbuild against the built library (as test/testEditorScene.cjs bundles it)
var replies = function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(__dirname, '..', 'editor', 'replies.ts')], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error',
		external : ['../src/index.js'] });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, function (q) { return q == '../src/index.js' ? lib : require(q); });
	return m.exports;
};

describe('the editor keeps what it drew of a scene the engine did not send again (editor/replies.ts, #315)', function () {
	this.timeout(budget(60000));
	var R;
	before(function () { R = replies(); });
	var SHELF = { version : 2, nodes : {
		b : { type : 'primitive/box', in : { width : 30, depth : 20, height : 10 } },
		c : { type : 'primitive/cylinder', in : { radius : 8, height : 25 } } }, outputs : { box : '@b', can : '@c' } };
	// the editor's own path: each part reply read (main.tsx withPart) and taken as it arrives (arrived), the request listing
	// what it holds (haveOf); returns the parts held and the replies
	var editorShelf = function () {
		var view = lib.EngineClient.local().view('v'), held = new Map(), seq = 0;
		return { held : held, run : async function (doc) {
			var replies = await view.run({ seq : ++seq, doc : doc, shelf : true, have : R.haveOf(held.values()) });
			replies.forEach(function (x) {
				if (x.kind != 'part') return;
				var p = x.scene ? Object.assign({}, x, { scenePart : lib.Scenes.parts(x.scene)[0] }) : x;
				held.set(x.part, R.arrived(held.get(x.part), p));
			});
			return replies;
		} };
	};

	it('a part that names the scene drawn keeps its very scene part, so the shelf draws nothing again', async function () {
		var e = editorShelf();
		await e.run(SHELF);
		var drawn = new Map(e.held);
		drawn.get('box').refine.should.equal(true, 'the view mesh is drawn');
		var replies = await e.run(SHELF);
		replies.filter(function (x) { return x.scene; }).length.should.equal(0, 'no scene sent');
		['box', 'can'].forEach(function (k) {
			e.held.get(k).scenePart.should.equal(drawn.get(k).scenePart, k + ': the same scene part object');
			e.held.get(k).scene.should.equal(drawn.get(k).scene, k + ': the same scene (its box is read from it once)');
			e.held.get(k).refine.should.equal(true, k + ': still the view mesh');
		});
		R.shelfChanges(drawn, e.held).should.eql({ draw : [], drop : [] }, 'nothing created, uploaded or disposed again');
		var edited = JSON.parse(JSON.stringify(SHELF)); edited.nodes.c.in.radius = 9;
		await e.run(edited);
		R.shelfChanges(drawn, e.held).should.eql({ draw : ['can'], drop : [] }, 'only the edited piece is drawn again');
	});

	it('a reply that names a scene the page does not hold is a scene error, never an older piece shown', function () {
		var m = R.kept({ fingerprint : 'a'.repeat(32), scenePart : {}, scene : {} }, { fingerprint : 'b'.repeat(32), seq : 2, part : 'x', verdict : 'buildable' });
		should.not.exist(m.scenePart);
		m.sceneError.should.match(/does not hold/);
		R.haveOf([{ fingerprint : 'f', scenePart : { id : 'x' } }, { fingerprint : 'g' }, null]).should.eql({ x : 'f' }, 'only drawn scenes are listed');
	});
});
