var should = require('should');
var fs = require('fs');
var os = require('os');
var path = require('path');
var http = require('http');
var url = require('url');
var chrome = require('./support/chrome.cjs');

// The editor's dev server (editor/dev.mjs, #629): it serves the editor, rebuilds it when a watched file changes and
// tells the open pages to reload, keeps the last good page when a build fails, rebuilds the bundled packages before
// the bundle, moves to the next free port, reports TypeScript's errors, and a reload keeps the document being edited.

var ROOT = path.join(__dirname, '..');
var dev = function () { return import(url.pathToFileURL(path.join(ROOT, 'editor', 'dev.mjs')).href); };
var quiet = function () {};

var get = function (address) {
	return new Promise(function (resolve, reject) {
		http.get(address, function (res) { var body = ''; res.on('data', function (d) { body += d; }); res.on('end', function () { resolve({ status : res.statusCode, body : body }); }); }).on('error', reject);
	});
};
// the server's events, as a page's EventSource reads them: `next(name)` resolves with the next event of that name
var events = function (address) {
	var seen = [], waiting = [], req;
	var deliver = function () {
		waiting = waiting.filter(function (w) {
			var i = seen.findIndex(function (e) { return e.event === w.name; });
			if (i < 0) return true;
			w.resolve(seen.splice(i, 1)[0].data); return false;
		});
	};
	var ready = new Promise(function (resolve) {
		req = http.get(address + 'events', function (res) {
			var buf = '';
			res.on('data', function (d) {
				buf += d;
				var k;
				while ((k = buf.indexOf('\n\n')) >= 0) {
					var block = buf.slice(0, k); buf = buf.slice(k + 2);
					var ev = /^event: (.*)$/m.exec(block), data = /^data: (.*)$/m.exec(block);
					if (ev) seen.push({ event : ev[1], data : JSON.parse(data[1]) });
				}
				deliver();
			});
			resolve();
		});
	});
	return {
		ready : ready,
		next : function (name, ms) {
			return new Promise(function (resolve, reject) {
				var t = setTimeout(function () { reject(new Error('no "' + name + '" event within ' + ms + ' ms')); }, ms || 20000);
				waiting.push({ name : name, resolve : function (d) { clearTimeout(t); resolve(d); } });
				deliver();
			});
		},
		close : function () { req.destroy(); },
	};
};
var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
var tmp = function () { return fs.mkdtempSync(path.join(os.tmpdir(), 'editor-dev-')); };

describe('editor dev server (editor/dev.mjs)', function () {
	this.timeout(90000);

	describe('on a small bundle of its own', function () {
		var dir, server, ev;
		beforeEach(async function () {
			dir = tmp();
			fs.writeFileSync(path.join(dir, 'main.ts'), 'export const answer : number = 42; console.log(answer);\n');
			fs.writeFileSync(path.join(dir, 'worker.ts'), 'console.log("worker");\n');
			fs.mkdirSync(path.join(dir, 'pkg'));
			server = await (await dev()).start({ port : 0, types : false, log : quiet, watch : [dir], entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') },
				packages : { dirs : [path.join(dir, 'pkg')], command : 'node -e "require(\'fs\').writeFileSync(' + JSON.stringify(path.join(dir, 'packages-built')).replace(/"/g, '\\"') + ', String(Date.now()))"' } });
			ev = events(server.url);
			await ev.ready;
		});
		afterEach(async function () { ev.close(); await server.close(); fs.rmSync(dir, { recursive : true, force : true }); });

		it('serves the page with the live-reload client and an inline source map naming the TypeScript source', async function () {
			var r = await get(server.url);
			r.status.should.equal(200);
			r.body.should.containEql('new EventSource("/events")');
			var map = /sourceMappingURL=data:application\/json;base64,([A-Za-z0-9+/=]+)/.exec(r.body);
			should(map).not.be.null();
			var sources = JSON.parse(Buffer.from(map[1], 'base64').toString()).sources;
			sources.some(function (s) { return /main\.ts$/.test(s); }).should.be.true();
			(await get(server.url + 'nothing-here')).status.should.equal(404);
		});

		it('a change under a watched folder rebuilds the bundle and tells the pages to reload', async function () {
			fs.writeFileSync(path.join(dir, 'main.ts'), 'export const answer : number = 43; console.log(answer);\n');
			await ev.next('reload');
			server.page().should.containEql('43');
		});

		it('a failed build keeps the last good page, tells the open pages and a page opened later, and the fix clears it', async function () {
			var good = server.page();
			fs.writeFileSync(path.join(dir, 'main.ts'), 'export const answer = ;\n');
			var error = await ev.next('failed');
			error.should.match(/main\.ts:1:\d+: /);
			server.page().should.equal(good);
			// a page opened while the build is broken gets the error at once
			var late = events(server.url); await late.ready;
			(await late.next('failed', 5000)).should.equal(error);
			late.close();
			fs.writeFileSync(path.join(dir, 'main.ts'), 'export const answer : number = 44; console.log(answer);\n');
			await ev.next('reload');
			server.page().should.containEql('44');
		});

		it('a change under a package folder runs the package command before the bundle', async function () {
			fs.existsSync(path.join(dir, 'packages-built')).should.be.false();
			fs.writeFileSync(path.join(dir, 'pkg', 'index.ts'), 'export const x = 1;\n');
			await ev.next('reload');
			fs.existsSync(path.join(dir, 'packages-built')).should.be.true();
		});

		it('a taken port moves the server to the next one', async function () {
			var other = await (await dev()).start({ port : server.port, types : false, log : quiet, watch : [dir], packages : { dirs : [], command : 'true' },
				entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') } });
			try {
				other.port.should.be.above(server.port);
				(await get(other.url)).status.should.equal(200);
			} finally { await other.close(); }
		});

		it('reports TypeScript\'s errors with their file and line, and clears them once fixed', async function () {
			fs.writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions : { strict : true, noEmit : true, target : 'ES2020' }, files : ['typed.ts'] }));
			fs.writeFileSync(path.join(dir, 'typed.ts'), 'export const n : number = "a";\n');
			var typed = await (await dev()).start({ port : 0, log : quiet, tsconfig : path.join(dir, 'tsconfig.json'), watch : [], packages : { dirs : [], command : 'true' },
				entries : { main : path.join(dir, 'main.ts'), worker : path.join(dir, 'worker.ts') } });
			var tev = events(typed.url);
			try {
				await tev.ready;
				(await tev.next('types', 30000)).should.match(/typed\.ts\(1,14\): error TS2322/);
				fs.writeFileSync(path.join(dir, 'typed.ts'), 'export const n : number = 1;\n');
				(await tev.next('types', 30000)).should.equal('');
			} finally { tev.close(); await typed.close(); }
		});
	});

	describe('on the editor itself', function () {
		var dir, server, b;
		before(async function () {
			dir = tmp();
			server = await (await dev()).start({ port : 0, types : false, log : quiet, watch : [dir], packages : { dirs : [], command : 'true' } });
			b = await chrome.chrome();
		});
		after(async function () { if (b) await chrome.close(b); if (server) await server.close(); fs.rmSync(dir, { recursive : true, force : true }); });

		it('a reload keeps the document being edited, not the one in the link it was opened from @slow', async function () {
			var t = await b.cdp.send('Target.createTarget', { url : 'about:blank' });
			var s = (await b.cdp.send('Target.attachToTarget', { targetId : t.targetId, flatten : true })).sessionId;
			var ev = async function (e) { var r = await b.cdp.send('Runtime.evaluate', { expression : e, returnByValue : true, awaitPromise : true }, s); return r.result.value; };
			await b.cdp.send('Page.enable', {}, s);
			// the link's document, encoded as editor/storage.ts does (deflate-raw, base64url)
			var doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'samples', 'art-nouveau-vase.graph.json'), 'utf8'));
			doc.meta.name = 'From the link';
			var link = require('zlib').deflateRawSync(Buffer.from(JSON.stringify(doc))).toString('base64url');
			await b.cdp.send('Page.navigate', { url : server.url + '#g=' + link }, s);
			var until = async function (expr) { for (var k = 0; k < 400; k++) { if (await ev(expr)) return; await sleep(50); } throw new Error('timed out: ' + expr); };
			var KEY = '"nurbs-ts/editor/document"';
			await until('(JSON.parse(localStorage.getItem(' + KEY + ') || "null") || {}).meta?.name == "From the link"');
			// an edit since the link was opened, as the autosave holds it
			await ev('(() => { const d = JSON.parse(localStorage.getItem(' + KEY + ')); d.meta.name = "Edited since"; localStorage.setItem(' + KEY + ', JSON.stringify(d)); })()');
			(await ev('window.__beforeReload = 1')).should.equal(1);
			fs.writeFileSync(path.join(dir, 'touch.txt'), String(Date.now()));
			await until('window.__beforeReload === undefined && document.readyState == "complete"');
			await sleep(1500);
			(await ev('location.hash')).should.equal('');
			(await ev('JSON.parse(localStorage.getItem(' + KEY + ')).meta.name')).should.equal('Edited since');
		});
	});
});
