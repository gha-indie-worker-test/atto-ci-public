import {compatibility} from '../reference/protocol-registry/compatibility.mjs';
import assert from 'node:assert/strict';
const states=[null,{type:"bool",required:false},{type:"bool",required:true},{type:"string",required:false},{type:"string",required:true}];
const schemas=states.flatMap(a=>states.flatMap(b=>states.map(c=>({version:1,fields:[a,b,c].flatMap((v,i)=>v?[{name:["a","b","c"][i],...v}]:[])}))));
const messages=s=>s.fields.reduce((acc,f)=>acc.flatMap(m=>[...(f.required?[]:[m]),{...m,[f.name]:f.type}]),[{}]);
const accepts=(r,m,mode)=>r.fields.every(f=>Object.hasOwn(m,f.name)?m[f.name]===f.type:!f.required)&&(mode==="ignore"||Object.keys(m).every(k=>r.fields.some(f=>f.name===k)));
let pairs=0,positive=0,negative=0,modeSensitive=0;
for(const w of schemas)for(const r of schemas){
 const ms=messages(w);
 const ignore=compatibility(w,r,"ignore").compatible,reject=compatibility(w,r,"reject").compatible;
 if(ignore&&!reject)modeSensitive++;
 for(const [mode,actual] of [["ignore",ignore],["reject",reject]]){
  assert.equal(actual,ms.every(m=>accepts(r,m,mode)));
  pairs++;if(actual)positive++;else negative++;
 }
}
const empty={version:1,fields:[]},extra={version:1,fields:[{name:"a",type:"bool",required:false}]};
assert.equal(compatibility(extra,empty).compatible,true);
assert.deepEqual(compatibility(extra,empty,"reject"),{compatible:false,reasons:[{field:"a",reason:"unknown_writer_field"}]});
assert.equal(compatibility(empty,extra,"reject").compatible,true);
for(const mode of [null,false,"unknown",{}])assert.throws(()=>compatibility(empty,empty,mode));
console.log(JSON.stringify({schemas:schemas.length,pairs,positive,negative,modeSensitive,controls:7}));
