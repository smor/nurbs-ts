// gate:fast draws: editor/ viewer/ playground/ packages/draw-three/ scripts/check-page/ test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var child = require('child_process');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');

// The editor's real build draws as main's editor drew (#195, D-13): the editor is built from this tree (editor/build.mjs,
// into a temporary folder), opened on the wall bracket and pictured as the check page pictures it
// (scripts/check-page/screens.mjs `shoot`: a 1024 by 768 window, the 3D view alone); the frozen copy of main's drawing
// (packages/draw-three/test/legacy/main.ts) draws the same output at the size of the editor's canvas, on the white the editor's view shows
// behind its drawing. The pair must pass the owner's pixel rule (a), its differing count printed against the target of 0. The check
// page compares every sample with main's real build; this spec keeps one of them in the gate.
var ROOT = path.join(__dirname, '..');
var BRACKET = 'wall-bracket-with-options-switches-a-component';
var PAGE = '#ffffff';

// a pixel is the part's when its channels spread over CLASS_SPREAD levels (the solid is tinted blue; the page, the grid and
// the ink lines are neutral grey), else an ink line under CLASS_DARK, else the page
var CLASS_SPREAD = 6, CLASS_DARK = 128;
// the names of a drawn part's curved faces: those whose vertex normals are not all one (a flat face's are, to 1e-6)
var FLAT_NORMALS = 1e-6;
var curvedFaces = function (spec) {
	var first = {}, curved = {}, P = spec.part;
	for (var v = 0; v < P.face.length; v++) {
		var f = P.face[v], n = [ P.normal[3 * v], P.normal[3 * v + 1], P.normal[3 * v + 2] ];
		if (first[f] == null) { first[f] = n; continue; }
		if (Math.abs(n[0] - first[f][0]) > FLAT_NORMALS || Math.abs(n[1] - first[f][1]) > FLAT_NORMALS || Math.abs(n[2] - first[f][2]) > FLAT_NORMALS) curved[f] = true;
	}
	return Object.keys(curved).map(function (f) { return P.names[+f]; });
};

describe('the editor draws as main\'s editor drew (#195)', function () {
	this.timeout(budget(600000));
	var dir, png, screens;

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		screens = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'screens.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-apps-draw-'));
		child.execFileSync(process.execPath, [ path.join(ROOT, 'editor', 'build.mjs') ], { env : Object.assign({}, process.env, { EDITOR_OUT : path.join(dir, 'editor.html') }), stdio : 'pipe' });
	});
	after(function () { if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	it('draws the wall bracket within rule (a) of the frozen copy of main\'s drawing @slow', async function () {
		var shot = (await screens.shotsOf('editor', ROOT)).find(function (s) { return s.id == BRACKET; });
		should.exist(shot, 'the editor\'s samples have the wall bracket');
		// the same link, on this tree's build
		shot.url = url.pathToFileURL(path.join(dir, 'editor.html')).href + shot.url.slice(shot.url.indexOf('#'));
		var where = await chrome.chromePath();
		var app = await screens.shoot('editor', shot, { chrome : where });
		(app.notes || []).filter(function (n) { return !/ResizeObserver/.test(n); }).should.eql([]);
		var W = app.width, H = app.height;
		// the canvas inside the view, which can be a pixel shorter than the view (its last row is then the border below it):
		// the pictures compared are the canvas's
		var size = /<canvas[^>]* width="(\d+)" height="(\d+)"/.exec(app.markup);
		should.exist(size, 'the 3D view holds a canvas');
		var CW = +size[1], CH = +size[2];
		CW.should.equal(W); CH.should.be.within(H - 1, H);
		(W * H).should.be.above(100 * 100, 'the 3D view has a size');

		var spec = await pages.specOf('test/fixtures/samples/wall-bracket.graph.json');
		var legacy = pages.bundle('legacy/main.ts', dir, 'legacy', { width : CW, height : CH, background : PAGE });
		var browser = await chrome.chrome();
		try {
			var p = await chrome.page(browser, legacy);
			await p.send('Emulation.setDeviceMetricsOverride', { width : CW, height : CH, deviceScaleFactor : 1, mobile : false });
			await p.value('window.view.draw(' + JSON.stringify(spec) + ')');
			var r = await p.send('Page.captureScreenshot', { format : 'png', clip : { x : 0, y : 0, width : CW, height : CH, scale : 1 } });
			var frozen = png.decode(Buffer.from(r.data, 'base64'));
			var whole = png.decode(app.png), editor = { width : CW, height : CH, rgba : Uint8Array.from(whole.rgba.subarray(0, 4 * CW * CH)) };
			// Since #256 the editor shades its solid from the exact surfaces, which main's drawing did not: on a curved face
			// (the screw holes) the two differ on purpose, and testDrawExact.cjs holds the exact shading to the kernel. Those
			// pixels are found by drawing main's picture again with the curved faces painted (a look on their names), and left out
			// of the rule here (taken as main's), with a margin of one pixel for their antialiased outline; every other pixel
			// (the flat faces, the grid, the outline, the camera, the lights) must still pass rule (a)
			var curved = curvedFaces(spec);
			curved.length.should.equal(2, 'the bracket\'s two screw holes are its curved faces: ' + curved.join(', '));
			var painted = JSON.parse(JSON.stringify(spec));
			painted.looks = (painted.looks || []).concat([ { id : 'curved', kind : 'material', values : { color : '#ff00ff', roughness : 1, metalness : 0 }, faces : curved } ]);
			await p.value('window.view.draw(' + JSON.stringify(painted) + ')');
			var rp = await p.send('Page.captureScreenshot', { format : 'png', clip : { x : 0, y : 0, width : CW, height : CH, scale : 1 } });
			var paint = png.decode(Buffer.from(rp.data, 'base64')), masked = 0, on = new Uint8Array(CW * CH);
			for (var k = 0; k < CW * CH; k++) if (paint.rgba[4 * k] != frozen.rgba[4 * k] || paint.rgba[4 * k + 1] != frozen.rgba[4 * k + 1] || paint.rgba[4 * k + 2] != frozen.rgba[4 * k + 2]) on[k] = 1;
			// what each pixel shows, read from the real pictures before any is left out: the part (tinted), an ink line or the
			// page (neutral, dark or light). Inside the curved faces the editor must show what main showed (only the shade of
			// the part changes there), so a hole drawn at another place or size, or a line lost, still fails
			var classOf = function (P, k) { var r = P[4 * k], g = P[4 * k + 1], b = P[4 * k + 2], hi = Math.max(r, g, b), lo = Math.min(r, g, b);
				return hi - lo > CLASS_SPREAD ? 'part' : hi < CLASS_DARK ? 'line' : 'page'; };
			// (the pixels left out: the curved faces and a margin of one pixel round them, each checked before it is left out)
			var left = new Uint8Array(CW * CH), coverage = 0;
			for (var y = 0; y < CH; y++) for (var x = 0; x < CW; x++) {
				var near = false;
				for (var dy = -1; dy <= 1 && !near; dy++) for (var dx = -1; dx <= 1 && !near; dx++) { var X = x + dx, Y = y + dy; near = X >= 0 && Y >= 0 && X < CW && Y < CH && on[Y * CW + X] === 1; }
				if (near) { left[y * CW + x] = 1; if (classOf(editor.rgba, y * CW + x) != classOf(frozen.rgba, y * CW + x)) coverage++; }
			}
			coverage.should.equal(0, 'pixels of the curved faces (or one pixel round them) that show the part, a line or the page where main showed another');
			for (var t = 0; t < CW * CH; t++) {
				if (left[t] !== 1) continue;
				var q = 4 * t;
				for (var c = 0; c < 4; c++) editor.rgba[q + c] = frozen.rgba[q + c];
				masked++;
			}
			masked.should.be.below(0.02 * CW * CH, 'the curved faces cover a small part of the view');
			console.log('      the editor\'s bracket: ' + masked + ' pixels of its curved faces (exact shading, #256) left out');
			var rule = png.compareRule(frozen, editor);
			if (process.env.DRAW_SPEC_OUT) {
				fs.mkdirSync(process.env.DRAW_SPEC_OUT, { recursive : true });
				fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, 'editor-bracket.legacy.png'), png.encode(frozen));
				fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, 'editor-bracket.editor.png'), png.encode(editor));
				fs.writeFileSync(path.join(process.env.DRAW_SPEC_OUT, 'editor-bracket.diff.png'), png.encode(rule.image));
			}
			console.log('      the editor\'s bracket: ' + rule.differing + ' differing pixels (target 0), rule (a) ' + (rule.pass ? 'passes' : 'fails: ' + rule.failing + ' failing'));
			rule.pass.should.be.true();
			await p.close();
		} finally { await chrome.close(browser); }
	});
});

// The viewer's real build draws and picks as main's viewer did (#195, D-13): this tree's viewer beside the same viewer
// built with the frozen copy of main's viewer/main.ts (packages/draw-three/test/legacy/viewer.main.ts.txt, byte for byte
// main's at 1247db4; packages/draw-three/test/support/apps.cjs builds both). Each is opened as the check page opens it
// (screens.mjs `openApp`), then put through the same steps: shadings, stripes, fields, picks. After each step the 3D view
// is pictured once it stops changing, and the two pictures must pass rule (a), their differing count printed against the
// target 0. The picks click a 40-pixel grid over the view and read the card that names the picked face.
var apps = require('../packages/draw-three/test/support/apps.cjs');

// the steps, as expressions run in the page; each returns what the page shows that is not a picture (the picked card)
var set = function (id, value) {
	return '(() => { const e = document.getElementById(' + JSON.stringify(id) + '); e.value = ' + JSON.stringify(value) + '; e.dispatchEvent(new Event(' + JSON.stringify(id == 'stripes' ? 'input' : 'change') + ')); return e.value; })()';
};
// a click as the browser's input makes it (DevTools Input events: OrbitControls captures the pointer, which a script's
// synthetic event cannot give), then the name on the picked card ("" when the card is hidden)
var NAME = 'document.getElementById("picked").style.display == "block" ? document.getElementById("pickedName").textContent : ""';
async function click(o, x, y) {
	await o.send('Input.dispatchMouseEvent', { type : 'mousePressed', x : x, y : y, button : 'left', buttons : 1, clickCount : 1 });
	await o.send('Input.dispatchMouseEvent', { type : 'mouseReleased', x : x, y : y, button : 'left', buttons : 0, clickCount : 1 });
	return o.value(NAME);
}
var clickAt = function (fx, fy) {
	return async function (o, box) { return click(o, box.x + box.width * fx, box.y + box.height * fy); };
};
async function grid(o, box) {
	var out = [];
	// every 40 pixels: a click takes about a third of a second in the 4-core cloud (a 16-pixel grid, 1849 clicks, took
	// 11 minutes there, and named the same faces as main's at every one)
	for (var y = box.y + 20; y < box.y + box.height; y += 40) for (var x = box.x + 20; x < box.x + box.width; x += 40) out.push(await click(o, x, y));
	return out;
}

var VIEWER_CASES = [
	{ example : 'boss2', steps : [ [ 'studio', null ], [ 'zebra', set('shading', 'zebra') ], [ 'horizontal, 20 stripes', set('across', 'horizontal') + ',' + set('stripes', '20') ], [ 'isophotes', set('shading', 'isophotes') ], [ 'studio again', set('shading', 'studio') ] ] },
	{ example : 'saddle', steps : [ [ 'first colour', null ], [ 'plain', set('colour', '') ] ] },
	{ example : 'baseMesh', steps : [ [ 'thickness', null ], [ 'plain', set('colour', '') ] ] },
	{ example : 'mug', steps : [ [ 'by face', null ], [ 'a face picked, its net drawn', clickAt(0.5, 0.5) ], [ 'the grid of picks', grid ], [ 'plain', set('colour', '') ] ] },
];

describe('the viewer draws and picks as main\'s viewer did (#195)', function () {
	this.timeout(budget(600000));
	var dir, png, screens, where;

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		screens = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'screens.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-viewer-draw-'));
		apps.build('viewer', dir, false); apps.build('viewer', dir, true);
		where = await chrome.chromePath();
	});
	after(function () { if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	// opens one build on an example, runs the steps, and returns per step its picture and what the page answered
	async function run(build, kase) {
		var shot = (await screens.shotsOf('viewer', ROOT)).find(function (s) { return s.id == kase.example; });
		should.exist(shot, 'the viewer has the example ' + kase.example);
		shot.url = url.pathToFileURL(path.join(dir, build)).href;
		var o = await screens.openApp('viewer', shot, { chrome : where });
		try {
			var frames = 'new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))';
			var box = await o.value('(() => { const r = document.querySelector("#stage").getBoundingClientRect(); return { x : r.x, y : r.y, width : r.width, height : r.height }; })()');
			var clip = { x : Math.round(box.x), y : Math.round(box.y), width : Math.round(box.width), height : Math.round(box.height), scale : 1 };
			await o.value(screens.hideOverlaps('#stage'));
			var out = [];
			for (var i = 0; i < kase.steps.length; i++) {
				var step = kase.steps[i][1];
				var said = step == null ? null : typeof step == 'function' ? await step(o, box) : await o.value(step);
				await o.value(frames);
				var previous = null, picture = null;
				for (var k = 0; k < 40 && picture == null; k++) {
					var data = Buffer.from((await o.send('Page.captureScreenshot', { format : 'png', clip : clip, captureBeyondViewport : false })).data, 'base64');
					if (previous != null && previous.equals(data)) picture = data;
					previous = data;
					await o.value(frames);
				}
				should.exist(picture, kase.example + ', ' + kase.steps[i][0] + ': the picture keeps changing');
				out.push({ said : said, picture : picture });
			}
			// what the page logged (main's viewer warns that dashed lines over indexed segments get no dashes: both must log the same)
			out.logs = o.logs.filter(function (l) { return !/ResizeObserver/.test(l); });
			return out;
		} finally { await o.b.close(); }
	}

	VIEWER_CASES.forEach(function (kase) {
		it('draws "' + kase.example + '" through every step within rule (a) of main\'s viewer @slow', async function () {
			var before = await run('viewer-legacy.html', kase), now = await run('viewer.html', kase);
			for (var i = 0; i < kase.steps.length; i++) {
				var a = png.decode(before[i].picture), b = png.decode(now[i].picture);
				var rule = png.compareRule(a, b);
				if (process.env.DRAW_SPEC_OUT) {
					fs.mkdirSync(process.env.DRAW_SPEC_OUT, { recursive : true });
					var stem = path.join(process.env.DRAW_SPEC_OUT, 'viewer-' + kase.example + '-' + i);
					fs.writeFileSync(stem + '.legacy.png', before[i].picture); fs.writeFileSync(stem + '.viewer.png', now[i].picture);
					fs.writeFileSync(stem + '.diff.png', png.encode(rule.image));
				}
				console.log('      ' + kase.example + ', ' + kase.steps[i][0] + ': ' + rule.differing + ' differing pixels (target 0), rule (a) ' + (rule.pass ? 'passes' : 'fails: ' + rule.failing + ' failing'));
				rule.pass.should.be.true(kase.example + ', ' + kase.steps[i][0]);
				should.deepEqual(now[i].said, before[i].said, kase.example + ', ' + kase.steps[i][0] + ': the page answered the same');
			}
			should.deepEqual(now.logs, before.logs, kase.example + ': the page logged as main\'s');
			now.logs.filter(function (l) { return /exception|error/.test(l); }).should.eql([]);
			var picks = now.map(function (s) { return s.said; }).filter(Array.isArray);
			picks.forEach(function (p) {
				var named = p.filter(function (x) { return x != ''; });
				console.log('      ' + kase.example + ': ' + p.length + ' picks, ' + named.length + ' named a face, ' + new Set(named).size + ' different faces, all as main\'s');
				new Set(named).size.should.be.above(2, 'the grid picks more than two faces');
			});
		});
	});
});

// The playground's real build draws as main's playground did (#195, D-13): this tree's playground beside the same
// playground built with the frozen copy of main's playground/main.ts (packages/draw-three/test/legacy/
// playground.main.ts.txt, byte for byte main's at 1247db4), each shot as the check page shoots it (screens.mjs `shoot`),
// on a sample in the free mode and one made for a machine (the floor and the sun's shadow follow the model). The pairs must
// pass rule (a), their differing count printed against the target 0. The check page compares every sample with main's
// real build.
var PLAYGROUND_CASES = [ 'vessel', 'pierced', 'vessel-fdm' ];

describe('the playground draws as main\'s playground did (#195)', function () {
	this.timeout(budget(600000));
	var dir, png, screens, where;

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		screens = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'screens.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-playground-draw-'));
		apps.build('playground', dir, false); apps.build('playground', dir, true);
		where = await chrome.chromePath();
	});
	after(function () { if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	PLAYGROUND_CASES.forEach(function (id) {
		it('draws "' + id + '" within rule (a) of main\'s playground @slow', async function () {
			var shot = (await screens.shotsOf('playground', ROOT)).find(function (s) { return s.id == id; });
			should.exist(shot, 'the playground has the sample ' + id);
			var pics = {};
			for (var build of [ 'playground-legacy.html', 'playground.html' ]) {
				pics[build] = await screens.shoot('playground', Object.assign({}, shot, { url : url.pathToFileURL(path.join(dir, build)).href }), { chrome : where });
			}
			var a = pics['playground-legacy.html'], b = pics['playground.html'];
			var rule = png.compareRule(png.decode(a.png), png.decode(b.png));
			if (process.env.DRAW_SPEC_OUT) {
				fs.mkdirSync(process.env.DRAW_SPEC_OUT, { recursive : true });
				var stem = path.join(process.env.DRAW_SPEC_OUT, 'playground-' + id);
				fs.writeFileSync(stem + '.legacy.png', a.png); fs.writeFileSync(stem + '.playground.png', b.png); fs.writeFileSync(stem + '.diff.png', png.encode(rule.image));
			}
			console.log('      ' + id + ': ' + rule.differing + ' differing pixels (target 0), rule (a) ' + (rule.pass ? 'passes' : 'fails: ' + rule.failing + ' failing'));
			rule.pass.should.be.true();
			// main's playground warned that PCFSoftShadowMap is gone (three.js r187 draws with PCFShadowMap): the adapter asks
			// for PCFShadowMap, so this build draws the same without the warning
			var quiet = function (n) { return !/ResizeObserver|PCFSoftShadowMap has been removed/.test(n); };
			(b.notes || []).filter(quiet).should.eql((a.notes || []).filter(quiet));
		});
	});
});
