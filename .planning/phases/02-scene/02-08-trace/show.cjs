// prints two summaries side by side: times, GC, the main thread's and the worker's top self times
const [ a, b, n = '18' ] = process.argv.slice(2);
const m = xs => [ ...xs ].sort((x, y) => x - y)[xs.length >> 1];
for (const [ side, f ] of [ [ 'before', a ], [ 'after', b ] ]) {
	const s = require(f);
	console.log(`== ${side}: ms ${m(s.times.map(t => t.ms)).toFixed(1)}, reply ${m(s.times.map(t => t.reply)).toFixed(1)}, page ${m(s.times.map(t => t.page)).toFixed(1)}`);
	console.log('  gc ' + Object.entries(s.gc).filter(([ k ]) => /MinorGC|MajorGC/.test(k)).map(([ k, v ]) => `${k}: ${v.perEdit}x ${v.msPerEdit} ms`).join('; '));
	for (const [ k, v ] of Object.entries(s.cpu)) if (/CrRendererMain|Worker/.test(k)) console.log('  ' + k + '\n    ' + v.filter(x => !/^\((idle|program)\)/.test(x[0])).slice(0, Number(n)).map(x => x[1] + ' ' + x[0]).join('\n    '));
}
