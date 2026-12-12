// Runs screens.mjs's run() and lists what keeps the process alive afterwards.
import { createHook } from 'node:async_hooks';
const made = new Map();
createHook({ init(id, type, _t, _r) { if (type === 'Timeout' || type === 'TCPWRAP' || type === 'PIPEWRAP' || type === 'PROCESSWRAP' || type === 'FSEVENTWRAP') { const e = {}; Error.captureStackTrace(e); made.set(id, { type, stack: e.stack.split('\n').slice(2, 9).join('\n') }); } }, destroy(id) { made.delete(id); } }).enable();
const { run } = await import(process.argv[2]);
const out = await run(process.argv.slice(3), m => {});
console.log('run() returned; active:', process.getActiveResourcesInfo());
const { execSync } = await import('node:child_process');
const helpers = () => execSync('ps -axo pid,ppid,etime,pcpu,command').toString().split('\n').filter(l => /Google Chrome/.test(l) && /nurbs-ts-screens-|--type=/.test(l)).filter(l => l.trim().split(/ +/)[1] === '1').map(l => l.slice(0, 170));
console.log('orphan helpers:', helpers().length, '\n' + helpers().join('\n'));
const ht = setInterval(() => console.log('orphans now:', helpers().length), 15000); ht.unref();
for (const [ id, v ] of made) console.log(id, v.type, '\n' + v.stack);
const t0 = Date.now(); let last = '';
const tick = setInterval(() => { const now = [ ...made.values() ].map(v => v.type).join(','); const info = process.getActiveResourcesInfo().join(','); if (now + info !== last) { console.log(((Date.now() - t0) / 1000).toFixed(0) + ' s:', info, '| made:', now); last = now + info; } }, 1000); tick.unref();
process.on('exit', () => console.log('exit after', ((Date.now() - t0) / 1000).toFixed(0), 's'));
