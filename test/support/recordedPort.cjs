// Two ends of an in-process channel that records what crosses it (#175): each message is copied with structuredClone at
// post time, its listed buffers transferred, and delivered on a later macrotask, as `EngineClient.local`'s channel does.
// Every post is kept in `posted` as { from, message, transfer }, with `message` the sender's own object, so a test can
// check which buffers a reply put in its transfer list. `engineEnd` is the side an engine serves (a worker's `self`),
// `clientEnd` the side an `EngineClient` is made with.
function recordedPort() {
	var listeners = [[], []], closed = false, posted = [];
	var end = function (me) {
		return {
			postMessage : function (message, transfer) {
				if (closed) return;
				posted.push({ from : me, message : message, transfer : transfer || [] });
				var data = structuredClone(message, { transfer : transfer || [] });
				setTimeout(function () { if (!closed) listeners[1 - me].slice().forEach(function (l) { l({ data : data }); }); }, 0);
			},
			addEventListener : function (type, listener) { if (type == 'message') listeners[me].push(listener); },
			start : function () {},
			close : function () { closed = true; listeners[0].length = 0; listeners[1].length = 0; }
		};
	};
	return { engineEnd : end(0), clientEnd : end(1), posted : posted };
}

module.exports = { recordedPort : recordedPort };
