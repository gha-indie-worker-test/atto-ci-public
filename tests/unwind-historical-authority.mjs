import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
const read=p=>readFileSync(new URL(p,root));
const hash=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
function checkHistoricalUnwind(archived,live){
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 if(archived.cases.length!==15||!Array.isArray(live.cases)||new Set(live.cases.map(c=>c.id)).size!==live.cases.length)throw Error("invalid scenario inventory");
 for(const k of Object.keys(archived))if(k!=="cases"&&!same(archived[k],live[k]))throw Error("historical metadata changed: "+k);
 for(const c of archived.cases)if(!same(c,live.cases.find(x=>x.id===c.id)))throw Error("historical case changed: "+c.id);
 for(const c of live.cases)if(c.overall_status!=="not_executed"||!same(Object.keys(c.backend_statuses).sort(),[...archived.backends].sort())||Object.values(c.backend_statuses).some(s=>s!=="not_executed"))throw Error("unverified status changed: "+c.id);
 return archived.cases.length;
}
export function readPinnedAuthority(path,pin){
 if(path==='contracts/execution-context-unwind-v1.json'&&pin==='676536b204ba120de8c53469cdae382d35057036'){
   const archived=read('contracts/history/execution-context-unwind-v1-676536b204ba120de8c53469cdae382d35057036.json');
   assert.equal(hash(archived),pin,'historical registry bytes');
   checkHistoricalUnwind(JSON.parse(archived),JSON.parse(read(path)));
   return archived;
 }
 const bytes=read(path);
 assert.equal(hash(bytes),pin,path);
 return bytes;
}
