// Reads a stuck page's state over its local DevTools port: node peek.mjs <port>
const port = process.argv[2];
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
const ask = expr => new Promise(res => { const id = Math.floor(Math.random() * 1e9); ws.addEventListener('message', function on(e) { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', on); res(m.result); } }); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true } })); });
const r = await ask(`JSON.stringify({ vis: document.visibilityState, timing: window.__shots && window.__shots.timing, errors: window.__shots && window.__shots.errors, status: document.body.innerText.slice(0, 200) })`);
console.log(port, r.result ? r.result.value : JSON.stringify(r));
const t = await Promise.race([ ask('new Promise(r => requestAnimationFrame(() => r("frame")))').then(x => 'got frame'), new Promise(r => setTimeout(() => r('no frame in 2 s'), 2000)) ]);
console.log(port, t);
process.exit(0);
