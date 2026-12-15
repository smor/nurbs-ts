// The viewer and the playground, built as viewer/build.mjs and playground/build.mjs build them, from this tree's sources
// or with the frozen copy of main's main.ts (../legacy/<app>.main.ts.txt, byte for byte main's at 1247db4) in place of
// the app's own main.ts (#195). The frozen copy is bundled from esbuild's stdin with the app's folder as its resolve
// directory, so its imports (./examples.js, ../src/…, three) resolve as they did in main; everything else (the worker,
// the page, the library) is this tree's. The two pages differ only by the drawing code.
var fs = require('fs'), path = require('path');
var esbuild = require('esbuild');
var alias = require('../../../../scripts/bundle-alias.cjs');

var ROOT = path.join(__dirname, '..', '..', '..', '..');
var APPS = [ 'viewer', 'playground' ];

/**
 * Writes `<app>.html` (this tree's app) or `<app>-legacy.html` (with the frozen copy) into `dir`; returns its path.
 * @param app 'viewer' or 'playground'
 * @param dir the folder to write into
 * @param frozen true for the frozen copy of main's drawing
 */
function build(app, dir, frozen) {
	if (APPS.indexOf(app) < 0) throw new Error('no app ' + app);
	var here = path.join(ROOT, app);
	var common = { alias : alias.PACKAGE_ALIAS, bundle : true, format : 'iife', minify : true, write : false, target : 'es2020', absWorkingDir : ROOT, logLevel : 'silent' };
	var worker = esbuild.buildSync(Object.assign({ entryPoints : [ path.join(here, 'worker.ts') ] }, common));
	var entry = frozen
		? { stdin : { contents : fs.readFileSync(path.join(__dirname, '..', 'legacy', app + '.main.ts.txt'), 'utf8'), resolveDir : here, sourcefile : app + '/main.ts', loader : 'ts' } }
		: { entryPoints : [ path.join(here, 'main.ts') ] };
	var main = esbuild.buildSync(Object.assign(entry, common, { define : { WORKER_SOURCE : JSON.stringify(worker.outputFiles[0].text) } }));
	var js = main.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
	var html = fs.readFileSync(path.join(here, 'index.html'), 'utf8').replace('<!--BUNDLE-->', function () { return '<script>' + js + '</script>'; });
	var out = path.join(dir, app + (frozen ? '-legacy' : '') + '.html');
	fs.writeFileSync(out, html);
	return out;
}

module.exports = { build : build };
