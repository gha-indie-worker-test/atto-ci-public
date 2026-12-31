import fs from 'node:fs';
function validate(m){
 const paths=["std.theatre","std.theatre.stage","std.theatre.director","std.theatre.ensemble","std.theatre.ensemble.groups","std.theatre.ensemble.pubsub","std.theatre.ensemble.registry","std.theatre.ensemble.keyed","std.theatre.ensemble.sharding","std.theatre.ensemble.router","std.theatre.ensemble.placement","std.theatre.cluster","std.theatre.persistence","std.theatre.application","std.theatre.deployment","std.theatre.events","std.theatre.telemetry"];
 const bs=["java","llvm","net","wasm","forge","cranelift","rs","js","hdl","atto","realtime"];
 const ok=(v,msg)=>{if(!v)throw Error(msg)};
 const keys=(o,k)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&JSON.stringify(Object.keys(o).sort())===JSON.stringify([...k].sort());
 ok(keys(m,["schema","spec","root","productionOwner","separateComponentRepositories","modules","backends"]),"manifest fields");
 ok(m.schema==="atto.theatre-module-targets/1"&&m.root==="std.theatre"&&m.productionOwner==="atto-source.*"&&m.separateComponentRepositories===false,"ownership");
 ok(/^https:\/\/github\.com\/atto-lang\/atto-spec\/blob\/[0-9a-f]{40}\/architecture\/atto-theater-v1\.md$/.test(m.spec),"unpinned spec");
 ok(Array.isArray(m.modules)&&JSON.stringify(m.modules.map(x=>x.path))===JSON.stringify(paths),"namespace paths/order");
 for(const r of m.modules)ok(keys(r,["path","positive","negative"])&&typeof r.positive==="string"&&r.positive.trim()&&typeof r.negative==="string"&&r.negative.trim(),"module case");
 ok(keys(m.backends,bs),"backend roster");
 // atto-runtime.wasm was renamed from atto-source.wasm (runtime host, not a compiler).
 for(const b of bs){const r=m.backends[b];ok(keys(r,["repository","modules"])&&r.repository===(b==="wasm"?"atto-lang/atto-runtime.wasm":"atto-lang/atto-source."+b),"backend owner");ok(keys(r.modules,paths),"module coverage");for(const p of paths)ok(r.modules[p]==="NOT_EXECUTED","unverified status");}
 return {modules:paths.length,backends:bs.length,cells:paths.length*bs.length};
}
function selftest(m){
 const result=validate(m);
 const mutations=[
 x=>x.root="std.theater",
 x=>x.modules.pop(),
 x=>x.modules[5].path="std.theatre.ensemble.chorus",
 x=>x.modules[6].path=x.modules[5].path,
 x=>x.modules[0].negative="",
 x=>x.separateComponentRepositories=true,
 x=>x.productionOwner="atto-theatre",
 x=>x.spec="https://github.com/atto-lang/atto-spec/blob/main/architecture/atto-theater-v1.md",
 x=>delete x.backends.hdl,
 x=>x.backends.rs.repository="atto-lang/atto-ensemble",
 x=>delete x.backends.java.modules["std.theatre.events"],
 x=>x.backends.llvm.modules["std.theatre"]="PASS",
 x=>x.backends.js.modules["std.theatre.ensemble.chorus"]="NOT_EXECUTED",
 x=>x.receipts=[]
 ];
 for(const change of mutations){const copy=JSON.parse(JSON.stringify(m));change(copy);let refused=false;try{validate(copy)}catch{refused=true}if(!refused)throw Error("invalid manifest accepted");}
 return {...result,negativeMutations:mutations.length};
}
const m=JSON.parse(fs.readFileSync(new URL('../contracts/atto-theatre-module-targets-v1.json',import.meta.url),'utf8'));
console.log(JSON.stringify(selftest(m)));
