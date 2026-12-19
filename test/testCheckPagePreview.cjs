// gate:fast draws: scripts/check-page/ packages/draw-three/ src/model/Canonical.ts src/model/PreviewPlans.ts src/model/Model.ts test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');

// The check page's GPU preview band (#497, scripts/check-page/build.mjs `previewBand` and preview-page.mjs): the pictures
// the drawing spec wrote are recounted and a folder that disagrees with itself is refused; the live panel, opened in
// headless Chrome with no network, draws the document's preview from its operands by casting rays against their
// formulas (the editor's ray caster), and a slider changes the picture at the cost the plan says, without building the
// part.

var ROOT = path.join(__dirname, '..');
var LIVE = 'test/fixtures/check-pages/411/batten-bracket.graph.json';
var mod = function (f) { return import(url.pathToFileURL(path.join(ROOT, 'scripts/check-page', f)).href); };
var dataOf = function (html) {
	var open = '<script type="application/json" id="data">', start = html.indexOf(open) + open.length;
	return JSON.parse(html.slice(start, html.indexOf('</script>', start))).data;
};

describe('check pages: the GPU preview band (#497)', function () {
	this.timeout(budget(240000));
	var B, P, dir;

	before(async function () {
		B = await mod('build.mjs');
		P = await mod('png.mjs');
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ts-pv-'));
	});
	after(function () { if (dir) fs.rmSync(dir, { recursive : true, force : true }); });

	// a pictures folder as the drawing spec writes it: an 8 by 4 exact picture, and `marks` of its pixels in red
	var folder = function (name, marks, said) {
		var d = path.join(dir, name), W = 8, H = 4, exact = Buffer.alloc(4 * W * H, 200), diff = Buffer.from(exact);
		fs.mkdirSync(d);
		marks.forEach(function (i) { diff[4 * i] = 255; diff[4 * i + 1] = 0; diff[4 * i + 2] = 0; });
		fs.writeFileSync(path.join(d, 'run.json'), JSON.stringify({ spec : 'a test', settings : [ 'a' ], width : W, height : H, depth : 0.1, angle : 10, limit : 0.005 }));
		fs.writeFileSync(path.join(d, 'a.json'), JSON.stringify(Object.assign({ output : 'a', part : 20, offEdge : 0 }, said)));
		[ [ 'preview', exact ], [ 'exact', exact ], [ 'diff', diff ] ].forEach(function (k) { fs.writeFileSync(path.join(d, 'a.' + k[0] + '.png'), P.encode({ width : W, height : H, rgba : k[1] })); });
		return d;
	};

	it('recounts the differing pixels from the pictures, and refuses a folder whose count or whose reasons disagree with them', async function () {
		var ok = await B.previewBand({ root : ROOT, pictures : folder('ok', [ 3, 9, 17 ], { differing : 3, cover : 1, deep : 2, turned : 0 }) });
		ok.data.pictures.settings.length.should.equal(1);
		ok.data.pictures.settings[0].differing.should.equal(3);
		ok.data.pictures.settings[0].diff.should.startWith('data:image/png;base64,');
		should(ok.data.live).equal(null);
		await B.previewBand({ root : ROOT, pictures : folder('count', [ 3, 9 ], { differing : 3, cover : 1, deep : 2, turned : 0 }) }).should.be.rejectedWith(/says 3 pixels differ, but a\.diff\.png marks 2/);
		await B.previewBand({ root : ROOT, pictures : folder('sum', [ 3, 9, 17 ], { differing : 3, cover : 1, deep : 1, turned : 0 }) }).should.be.rejectedWith(/do not add up/);
		await B.previewBand({ root : ROOT, pictures : path.join(dir, 'none') }).should.be.rejectedWith(/no run\.json/);
		// a page rebuilt from saved data (--data) bundles the band's script on its own, with no pictures folder at hand
		var script = await B.previewScript(ROOT);
		script.should.match(/PreviewBand/);
		var html = B.page({ commit : { sha : 'x', short : 'x', subject : 'x' }, before : null, docs : [], preview : ok.data }, { title : 'Saved' }, undefined, null, null, script);
		dataOf(html).preview.pictures.settings[0].differing.should.equal(3);
	});

	it('refuses a live document outside the repository, an output it lacks, and a part with no GPU preview, with the tree\'s reason', async function () {
		await B.previewBand({ root : ROOT, live : '../outside.graph.json' }).should.be.rejected();
		await B.previewBand({ root : ROOT, live : LIVE + ':nothing' }).should.be.rejectedWith(/has no output nothing/);
		// a profile swept along a curve: a sweep has no formula (the same document's pipe has one now, a tube)
		var swept = 'test/fixtures/wires/curve-shared.graph.json', sweptDoc = JSON.parse(fs.readFileSync(path.join(ROOT, swept), 'utf8'));
		new lib.Graph().previewTree(sweptDoc, { output : 'groove' }).unsupported.should.match(/a sweep has no formula/);
		new lib.Graph().previewTree(sweptDoc, { output : 'tube' }).leaves.map(function (l) { return l.shape.kind; }).should.eql([ 'tube' ]);
		await B.previewBand({ root : ROOT, live : swept + ':groove' }).should.be.rejectedWith(/has no GPU preview: a sweep has no formula/);
	});

	it('in Chrome with no network, the pictures ring each marked pixel, and the live panel draws the bracket\'s preview from its operands by rays; the hole\'s slider sends numbers alone and, narrowing the holes, covers more pixels, the length\'s sends numbers alone too and covers more again, with the word "Preview" on it @slow', async function () {
		var band = await B.previewBand({ root : ROOT, live : LIVE, pictures : folder('page', [ 3, 9, 17 ], { differing : 3, cover : 1, deep : 2, turned : 0 }) });
		var html = B.page({ commit : band.data.live.commit, before : null, docs : [], preview : band.data }, { title : 'Preview test' }, undefined, null, null, band.script);
		// the band stores the document as it is in the repository, and nothing drawn
		var stored = dataOf(html).preview;
		stored.live.doc.should.eql(JSON.parse(fs.readFileSync(path.join(ROOT, LIVE), 'utf8')));
		Object.keys(stored.live).sort().should.eql([ 'commit', 'doc', 'file', 'name', 'output' ]);
		var file = path.join(dir, 'page.html'), browser = null;
		fs.writeFileSync(file, html);
		try {
			browser = await chrome.chrome();
			var page = await chrome.page(browser, url.pathToFileURL(file).href);
			await page.send('Emulation.setDeviceMetricsOverride', { width : 1000, height : 900, deviceScaleFactor : 1, mobile : false });
			var settled = async function (changes) {
				for (var k = 0; k < 400; k++) {
					var s = await page.value('window.previewBand.state()');
					if (s.changes >= changes && !s.pending) return s;
					await new Promise(function (r) { setTimeout(r, 25); });
				}
				throw new Error('the live panel did not draw change ' + changes);
			};
			var slide = function (id, value) {
				return page.value('(function(){ var e = document.getElementById("pv-in-' + id + '"); e.value = "' + value + '"; e.dispatchEvent(new Event("input", { bubbles : true })); return Number(e.value); })()');
			};
			// (the first picture builds the shader; the panel may draw it again once it knows its size)
			var first = await settled(1), tree = new lib.Graph().previewTree(stored.live.doc, { output : stored.live.output });
			[ 'program', 'uniforms' ].should.containEql(first.cost);
			should(first.error).equal(null);
			first.operands.should.equal(tree.leaves.length);
			(await page.value('document.getElementById("pv-tag").textContent')).should.equal('Preview');
			(await page.value('document.getElementById("pv-live-block").hidden')).should.be.false();
			// the pictures: both cropped alike, and a ring round each of the 3 marked pixels of the exact part
			var pics = await page.value('new Promise(function (done) { var n = 0, t = setInterval(function () { var c = Array.from(document.querySelectorAll("#pv-pictures canvas")); if (c.length == 2 && c[1].dataset.marks != null && c[0].width == c[1].width || ++n > 200) { clearInterval(t); done(c.map(function (x) { return { w : x.width, h : x.height, marks : x.dataset.marks == null ? null : Number(x.dataset.marks) }; })); } }, 25); })');
			pics.should.eql([ { w : 8, h : 4, marks : null }, { w : 8, h : 4, marks : 3 } ]);
			var a = await page.value('window.previewBand.covered()');
			a.covered.should.be.above(0.03 * a.width * a.height);
			// the screw holes from 4.5 to 3 mm: the same tree and outlines, so numbers alone; narrower holes hide more of
			// what is behind the part
			(await slide('hole', 3)).should.equal(3);
			var second = await settled(first.changes + 1), b = await page.value('window.previewBand.covered()');
			second.cost.should.equal('uniforms');
			b.covered.should.be.above(a.covered + 20);
			// the arms from 80 to 120 mm: the profile's outline changes, as numbers of the same shader (the ray caster
			// draws the outline from its formula: no display mesh is made); seen from the camera fitted at 80 mm, the
			// longer part covers more
			(await slide('L', 120)).should.equal(120);
			var third = await settled(second.changes + 1), c = await page.value('window.previewBand.covered()');
			third.cost.should.equal('uniforms');
			c.covered.should.be.above(1.15 * b.covered);
			should(third.error).equal(null);
			console.log('      the bracket covers ' + a.covered + ' of ' + a.width * a.height + ' pixels; with holes of 3 mm ' + b.covered + ' ("' + second.cost + '", ' + second.ms.toFixed(1) + ' ms); with arms of 120 mm '
				+ c.covered + ' ("' + third.cost + '", ' + third.ms.toFixed(1) + ' ms), on SwiftShader');
		} finally {
			if (browser) await chrome.close(browser);
		}
	});

	var stored = function (band) { return band.data.live; };

	it('in a browser that gives no WebGL context, the live panel still shows every slider, greyed, and says why it cannot draw', async function () {
		var band = await B.previewBand({ root : ROOT, live : LIVE });
		var html = B.page({ commit : band.data.live.commit, before : null, docs : [], preview : band.data }, { title : 'Preview test' }, undefined, null, null, band.script);
		// a browser without WebGL, as some apps' web views are: every WebGL context is refused before the page runs
		var refuse = '<script>(function(){ var g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k) { return /webgl/i.test(k) ? null : g.apply(this, arguments); }; })();</script>';
		var file = path.join(dir, 'page-no-webgl.html'), browser = null;
		fs.writeFileSync(file, html.replace(/<head>/i, '<head>' + refuse));
		try {
			browser = await chrome.chrome();
			var page = await chrome.page(browser, url.pathToFileURL(file).href);
			var seen = null;
			for (var k = 0; k < 200 && seen === null; k++) {
				var s = await page.value('(function(){ var r = Array.from(document.querySelectorAll("#pv-inputs input[type=range]")); return r.length ? { sliders : r.length, disabled : r.filter(function (x) { return x.disabled; }).length, status : document.getElementById("pv-status").textContent } : null; })()');
				if (s !== null) seen = s; else await new Promise(function (r) { setTimeout(r, 25); });
			}
			should(seen).not.equal(null, 'no slider was shown');
			var inputs = Object.keys(stored(band).doc.nodes).filter(function (id) { return stored(band).doc.nodes[id].type === 'number'; }).length;
			seen.sliders.should.be.above(0);
			seen.sliders.should.be.belowOrEqual(inputs);
			seen.disabled.should.equal(seen.sliders);
			seen.status.should.match(/no WebGL 2 context/);
		} finally {
			if (browser) await chrome.close(browser);
		}
	});
});
