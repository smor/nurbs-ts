const lib = require('/home/claude/nurbs-ts/dist/index.js');
const docs = {
  "porte-clés (plaque arrondie + trou)": { version:1, parameters:{L:50,e:3},
    features:{ tag:{type:"prism", outline:[[0,0,6],["L",0,6],["L",20,6],[0,20,6]], height:"e"},
      hole:{type:"cylinder", from:[7,10,-1], to:[7,10,"e+1"], radius:2.5},
      out:{type:"difference", from:"tag", minus:["hole"]} }, output:"out" },
  "vase au tour (lathe, paroi 1,6)": { version:1, parameters:{h:90},
    features:{ v:{type:"lathe", profile:{outer:{kind:"path",start:[0,0],segments:[
      {type:"line",to:[30,0]},{type:"cubic",c1:[45,30],c2:[10,60],to:[14,"h"]},{type:"line",to:[12.4,"h"]},
      {type:"cubic",c1:[8.4,60],c2:[43.4,30],to:[28.4,1.6]},{type:"line",to:[0,1.6]},{type:"line",to:[0,0]}]}}} }, output:"v" },
  "boîte (box − box)": { version:1, parameters:{w:60,d:40,h:30,t:2},
    features:{ a:{type:"box",min:[0,0,0],max:["w","d","h"]}, b:{type:"box",min:["t","t","t"],max:["w-t","d-t","h+1"]},
      out:{type:"difference",from:"a",minus:["b"]} }, output:"out" },
  "boîte (shell)": { version:1, parameters:{w:60,d:40,h:30,t:2},
    features:{ a:{type:"box",min:[0,0,0],max:["w","d","h"]}, out:{type:"shell",of:"a",thickness:"t",open:["top"]} }, output:"out" },
  "médaille (cylindre − cylindre décentré)": { version:1, parameters:{r:25,e:3},
    features:{ a:{type:"cylinder",from:[0,0,0],to:[0,0,"e"],radius:"r"}, b:{type:"cylinder",from:[0,"r-5",-1],to:[0,"r-5","e+1"],radius:2},
      c:{type:"cylinder",from:[0,0,"e-1"],to:[0,0,"e+1"],radius:"r-4"},
      out:{type:"difference",from:"a",minus:["b","c"]} }, output:"out" },
  "pot (revolve creux + trou)": { version:1, parameters:{r:40},
    features:{ p:{type:"lathe", profile:{outer:{kind:"path",start:[0,0],segments:[
      {type:"line",to:[30,0]},{type:"line",to:["r",70]},{type:"line",to:["r-2",70]},{type:"line",to:[28,2]},{type:"line",to:[0,2]},{type:"line",to:[0,0]}]}}},
      h:{type:"cylinder",from:[0,0,-1],to:[0,0,3],radius:4}, out:{type:"difference",from:"p",minus:["h"]} }, output:"out" },
};
for (const [name, doc] of Object.entries(docs)) {
  try {
    doc.certify = true; const m = new lib.Model(); let t = Date.now(); const r = m.evaluate(doc); const cold = Date.now()-t;
    const k = Object.keys(doc.parameters)[0]; const d2 = JSON.parse(JSON.stringify(doc)); d2.parameters[k] *= 1.05;
    t = Date.now(); const r2 = m.evaluate(d2); const warm = Date.now()-t;
    console.log(`${name}\tfroid ${cold} ms\tretouche(${k}) ${warm} ms\tverdict ${r.verdict?.kind} / ${r2.verdict?.kind}`);
  } catch(e) { console.log(name, 'ERR', e.message.slice(0,140)); }
}
