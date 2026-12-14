// The drawing specs' Chrome (#195): headless Chrome drawing WebGL 2 on SwiftShader, the gate's device, found and
// started as the check page's pictures do (scripts/check-page/screens.mjs: findChrome, launch, GPU_FLAGS). When no
// Chrome is found, a spec that asks for one fails with what to do; it never skips, so a machine without Chrome cannot
// pass a drawing test it did not run (test/README.md, "The drawing specs need Google Chrome").
var fs = require('fs'), path = require('path'), url = require('url');

var screens = function(){ return import(url.pathToFileURL(path.join(__dirname, '..', '..', 'scripts', 'check-page', 'screens.mjs')).href); };

/** The browser a drawing spec runs: CHROME when set, else the Chrome Headless Shell screens.mjs finds; null when none. */
async function chromePath(){
	var s = await screens();
	try { return s.findChrome().chrome; } catch (e) { return null; }
}

var missing = function(where){
	return new Error('Google Chrome is needed by this spec and was not found' + (where ? ' at ' + where : '') +
		': install it, or set CHROME to its path (test/README.md)');
};

/**
 * Starts the drawing specs' Chrome. Rejects, starting nothing, when it is not found or its path does not exist.
 * @param flags the GPU flags: WebGL 2 on SwiftShader (screens.mjs GPU_FLAGS) by default
 * @returns screens.mjs launch()'s `{ cdp, child, profile, close }`
 */
async function chrome(flags){
	var s = await screens();
	var where = await chromePath();
	if (where === null) throw missing(process.env.CHROME || null);
	if (!fs.existsSync(where)) throw missing(where);
	return s.launch(where, flags || s.GPU_FLAGS);
}

/**
 * Opens `address` in a new page of `browser`, with every http and https request failed (the pages are files, and the
 * network stays off, as screens.mjs openApp does). Resolves once the page has loaded, with `{ send, value, close }`:
 * `send( method, params )` a DevTools command to the page, `value( expression )` its value (promises awaited).
 */
async function page(browser, address){
	var cdp = browser.cdp;
	var target = await cdp.send('Target.createTarget', { url : 'about:blank' });
	var session = (await cdp.send('Target.attachToTarget', { targetId : target.targetId, flatten : true })).sessionId;
	var send = function(m, p){ return cdp.send(m, p || {}, session); };
	var loaded = null;
	var stop = cdp.on(function(m){
		if (m.sessionId !== session) return;
		if (m.method === 'Fetch.requestPaused') send('Fetch.failRequest', { requestId : m.params.requestId, errorReason : 'BlockedByClient' }).catch(function(){});
		else if (m.method === 'Page.loadEventFired' && loaded !== null) loaded();
	});
	await send('Page.enable');
	await send('Runtime.enable');
	await send('Fetch.enable', { patterns : [ { urlPattern : 'http://*' }, { urlPattern : 'https://*' } ] });
	// a page that cannot be opened (a wrong file path) rejects, rather than leaving Chrome's error page to be read
	await new Promise(function(resolve, reject){
		loaded = resolve;
		send('Page.navigate', { url : address }).then(function(r){ if (r.errorText) reject(new Error('Chrome could not open ' + address + ': ' + r.errorText)); }, reject);
	});
	var value = async function(expression){
		var r = await send('Runtime.evaluate', { expression : expression, returnByValue : true, awaitPromise : true });
		if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text);
		return r.result.value;
	};
	return { send : send, value : value, close : function(){ stop(); return cdp.send('Target.closeTarget', { targetId : target.targetId }); } };
}

/** Closes the browser chrome() started, and removes its profile. */
function close(browser){ return browser.close(); }

module.exports = { chromePath : chromePath, chrome : chrome, page : page, close : close };
