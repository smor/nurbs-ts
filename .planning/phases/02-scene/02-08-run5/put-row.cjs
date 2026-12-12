// scratch: replaces one editor row of a speed.json (out) by the row of a one-sample speed.json measured apart (--only),
// refusing files that differ in commit, base, runs, warm-ups, limit or machine
const fs = require('fs');
const [ out, file ] = process.argv.slice(2);
const all = JSON.parse(fs.readFileSync(out, 'utf8')), one = JSON.parse(fs.readFileSync(file, 'utf8'));
const key = d => JSON.stringify([ d.commit.sha, d.before.sha, d.runs, d.warmups, d.limit, d.machine ]);
if (key(all) !== key(one)) throw new Error('the files differ: ' + key(one) + ' against ' + key(all));
if (one.samples.length !== 1) throw new Error('not one sample');
const r = one.samples[0], i = all.samples.findIndex(s => s.title === r.title);
if (i < 0) throw new Error('no row ' + r.title);
all.samples[i] = r;
fs.writeFileSync(out, JSON.stringify(all));
console.log('row', r.title, 'put at', i, 'of', all.samples.length);
