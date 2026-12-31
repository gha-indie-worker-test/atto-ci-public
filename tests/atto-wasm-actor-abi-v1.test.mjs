import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
function admit(c,profiles){
  const prefix=profiles[c.profile],m=c.module;if(!prefix||m.imports!==0||m.start!==false||m.tables!==0||m.memoryCount!==1||m.exports.length!==4)return false;
  const names=new Set(m.exports.map(e=>e.name));if(names.size!==4)return false;
  const exact=[["init",[],[]],["on_message",["i64"],["i64"]],["teardown",[],[]]];
  for(const [name,p,r] of exact){const e=m.exports.find(e=>e.name===prefix+name);if(!e||e.kind!=="function"||JSON.stringify(e.params)!==JSON.stringify(p)||JSON.stringify(e.results)!==JSON.stringify(r))return false;}
  const mem=m.exports.find(e=>e.name==="memory");return !!mem&&mem.kind==="memory"&&mem.index===0&&mem.min===2&&mem.max===2&&mem.shared===false&&mem.memory64===false;
}
const corpus=JSON.parse(readFileSync(new URL('../contracts/atto-wasm-actor-abi-v1.json',import.meta.url),'utf8'));
for(const c of corpus.cases)test(c.id,()=>assert.equal(admit(c,corpus.profiles),c.expected));
test('all backend receipts explicitly unexecuted',()=>{assert.equal(Object.keys(corpus.backendEvidence).length,9);assert.ok(Object.values(corpus.backendEvidence).every(x=>x==='NOT_EXECUTED'));});
