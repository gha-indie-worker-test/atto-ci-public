// Bounded abstract Record constructor, not production compiler execution.
// Three distinct exact labels, all source permutations and ownership roles.
// Failure occurs immediately before or after a field's committed initialization.
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
const labels=["A","a","a b"];
const roles=["copy","move","borrow"];
const permutations=xs=>xs.length===0?[[]]:xs.flatMap((x,i)=>permutations(xs.filter((_,j)=>j!==i)).map(p=>[x,...p]));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const failSites=[null,...[0,1,2].flatMap(i=>["before","after"].flatMap(phase=>["trap","cancel"].map(reason=>({i,phase,reason}))))];
function execute(fields,fail,mutant=""){
 const keys=fields.map(f=>f.key);
 const layout=[...keys].sort(); // ASCII subset only; no Unicode comparator proof.
 const sources=Object.fromEntries(keys.map(k=>[k,"ready"]));
 const slots=Array(3).fill(null), init=[], cleaned=[], trace=[];
 let charge=0,published=false,loans=0;
 if(new Set(keys).size!==keys.length)return {sources,slots,init,cleaned,trace,charge,published,loans};
 charge=24;
 const order=mutant==="canonical-order"?[...fields].sort((a,b)=>a.key<b.key?-1:1):fields;
 for(let i=0;i<order.length;i++){
  const f=order[i];
  if(fail?.i===i&&fail.phase==="before")break;
  trace.push(f.key);
  if(f.role==="move")sources[f.key]="moved";
  if(f.role==="borrow")loans++;
  const slot=layout.indexOf(f.key);
  slots[slot]=f.key;init.push(f);
  if(fail?.i===i&&fail.phase==="after")break;
 }
 published=!fail||mutant==="early-publish";
 const visible=published?[...slots]:null;
 const teardown=mutant==="forward-cleanup"?init:[...init].reverse();
 for(const f of teardown){
  if(mutant==="skip-cleanup"&&f===teardown[0])continue;
  cleaned.push(f.key);
  if(f.role==="borrow")loans--;
  if(mutant==="restore-moved"&&f.role==="move")sources[f.key]="ready";
  slots[layout.indexOf(f.key)]=null;
 }
 if(mutant!=="leak-arena")charge=0;
 return {sources,slots,init:init.map(f=>f.key),cleaned,trace,charge,published,loans,visible};
}
function reference(fields,fail){
 const count=fail?fail.i+(fail.phase==="after"?1:0):fields.length;
 const committed=fields.slice(0,count), trace=committed.map(f=>f.key);
 const sources=Object.fromEntries(fields.map((f,i)=>[f.key,i<count&&f.role==="move"?"moved":"ready"]));
 return {sources,slots:[null,null,null],init:trace,cleaned:[...trace].reverse(),trace,charge:0,published:!fail,loans:0,visible:fail?null:fields.map(f=>f.key).sort()};
}
const mutants=["canonical-order","early-publish","forward-cleanup","skip-cleanup","restore-moved","leak-arena"];
let cases=0,success=0,aborted=0;const killed=new Set();
for(const order of permutations(labels))for(const a of roles)for(const b of roles)for(const c of roles){
 const fields=order.map((key,i)=>({key,role:[a,b,c][i]}));
 for(const fail of failSites){
  const want=reference(fields,fail);
  assert(same(execute(fields,fail),want),"refinement mismatch");
  cases++;if(fail)aborted++;else success++;
  for(const mutant of mutants)if(!killed.has(mutant)&&!same(execute(fields,fail,mutant),want))killed.add(mutant);
 }
}
const duplicate=execute([{key:"a",role:"move"},{key:"a",role:"borrow"},{key:"A",role:"copy"}],null);
assert(duplicate.charge===0&&!duplicate.published&&duplicate.trace.length===0&&duplicate.loans===0&&Object.values(duplicate.sources).every(s=>s==="ready"),"duplicate preflight");
assert(killed.size===mutants.length,"mutation coverage");
console.log(JSON.stringify({cases,success,aborted,duplicatePreflight:1,mutants:killed.size,scope:"ABSTRACT_ONLY"}));
