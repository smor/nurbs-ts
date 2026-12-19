var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var support = require('./support/chrome.cjs');

// The drawing specs' Chrome (#195, test/support/chrome.cjs): it fails plainly when Chrome is missing, and it draws WebGL
// 2 on SwiftShader, read back from the real canvas. Both tests take well under a second, so neither is tagged @slow: the
// spec runs whenever gate:fast runs every spec (a change to scripts/ or test/support/), and every night.
describe("The drawing specs' Chrome", function(){
	this.timeout(120000);

	it('fails plainly when Chrome is missing, starting no browser', async function(){
		var was = process.env.CHROME;
		var nowhere = path.join(os.tmpdir(), 'no-chrome-here', 'chrome');
		process.env.CHROME = nowhere;
		try {
			var error = null;
			try { await support.chrome(); } catch (e) { error = e; }
			should.exist(error);
			error.message.should.equal('Google Chrome is needed by this spec and was not found at ' + nowhere + ': install it, or set CHROME to its path (test/README.md)');
		} finally {
			if (was === undefined) delete process.env.CHROME; else process.env.CHROME = was;
		}
	});

	it('opens a page on SwiftShader, clears a WebGL 2 canvas and reads its colour back', async function(){
		var dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-chrome-'));
		var file = path.join(dir, 'clear.html');
		// a colour no default holds, with distinct channels, cleared and read back from the drawing buffer
		fs.writeFileSync(file, '<!doctype html><canvas id="c" width="8" height="8"></canvas><script>\n' +
			'var gl = document.getElementById("c").getContext("webgl2", { preserveDrawingBuffer : true });\n' +
			'window.result = gl === null ? null : (function(){ gl.clearColor(51 / 255, 102 / 255, 153 / 255, 1); gl.clear(gl.COLOR_BUFFER_BIT);\n' +
			'  var px = new Uint8Array(4); gl.readPixels(3, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);\n' +
			'  return { pixel : Array.from(px), renderer : gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL), version : gl.getParameter(gl.VERSION) }; })();\n' +
			'</script>\n');
		var browser = await support.chrome();
		try {
			var p = await support.page(browser, url.pathToFileURL(file).href);
			var r = await p.value('window.result');
			should.exist(r, 'no WebGL 2 context');
			r.pixel.should.eql([ 51, 102, 153, 255 ]);
			r.version.should.match(/^WebGL 2\.0/);
			r.renderer.should.match(/SwiftShader/);
			await p.close();
		} finally {
			await support.close(browser);
			fs.rmSync(dir, { recursive : true, force : true });
		}
	});
});
