// gate:fast draws: editor/ packages/draw-three/ scripts/check-page/ test/support/chrome.cjs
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

		var spec = await pages.specOf('editor/samples/wall-bracket.graph.json');
		var legacy = pages.bundle('legacy/main.ts', dir, 'legacy', { width : CW, height : CH, background : PAGE });
		var browser = await chrome.chrome();
		try {
			var p = await chrome.page(browser, legacy);
			await p.send('Emulation.setDeviceMetricsOverride', { width : CW, height : CH, deviceScaleFactor : 1, mobile : false });
			await p.value('window.view.draw(' + JSON.stringify(spec) + ')');
			var r = await p.send('Page.captureScreenshot', { format : 'png', clip : { x : 0, y : 0, width : CW, height : CH, scale : 1 } });
			var frozen = png.decode(Buffer.from(r.data, 'base64'));
			var whole = png.decode(app.png), editor = { width : CW, height : CH, rgba : whole.rgba.subarray(0, 4 * CW * CH) };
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
