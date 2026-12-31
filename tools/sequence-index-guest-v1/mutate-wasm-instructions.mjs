// Test-only mutation of pinned compiler-generated bounded sequence Wasm.
// Rebuild section/body lengths; restrict mutations to exact known local-only
// function bodies. No generic binary rewriting or production artifact updates.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const [compilerArg,fixtureArg]=process.argv.slice(2);
assert.ok(compilerArg&&fixtureArg);
const compiler=resolve(compilerArg),root=resolve(fixtureArg);
const manifest=JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
assert.equal(manifest.cases.length,12);
const dir=mkdtempSync(join(tmpdir(),'atto-sequence-wasm-mutation-'));
const ids=['array-write-frame','tuple-dynamic-read'];
const inputs=[...Array.from({length:41},(_,i)=>BigInt(i-20)),-9223372036854775808n,-4294967296n,-2147483649n,-256n,255n,256n,2147483648n,4294967296n,9223372036854775807n];
const sha=b=>createHash('sha256').update(b).digest('hex');
const uleb=n=>{assert.ok(Number.isSafeInteger(n)&&n>=0&&n<=1048576);const a=[];do{const b=n%128;n=Math.floor(n/128);a.push(b|(n?128:0));}while(n);return Buffer.from(a);};
const B=(...v)=>Buffer.from(v);
const C=(...v)=>Buffer.concat(v);
class Reader{
 constructor(b){this.b=b;this.at=0;}
 byte(){assert.ok(this.at<this.b.length);return this.b[this.at++];}
 uint(){let n=0,m=1;for(let i=0;i<5;i++){const b=this.byte();n+=(b&127)*m;if(!(b&128)){assert.ok(n<=1048576);return n;}m*=128;}throw Error('oversized section integer');}
 take(n){assert.ok(n>=0&&this.at+n<=this.b.length);const b=this.b.subarray(this.at,this.at+n);this.at+=n;return b;}
 done(){assert.equal(this.at,this.b.length);}
}
function once(body,anchor,replacement){
 const at=body.indexOf(anchor);
 assert.ok(at>=0,'missing exact opcode anchor '+anchor.toString('hex'));
 assert.equal(body.indexOf(anchor,at+1),-1,'ambiguous opcode anchor');
 return C(body.subarray(0,at),replacement,body.subarray(at+anchor.length));
}
const helperBody=B(0,0x20,0,0x20,1,0x53,0x20,0,0x20,2,0x55,0x72,0x04,0x40,0x20,3,0x24,0,0x00,0x0b,0x20,0,0x0b);
function parse(bytes){
 assert.ok(WebAssembly.validate(bytes));
 const mod=new WebAssembly.Module(bytes);
 assert.deepEqual(WebAssembly.Module.imports(mod),[{module:'atto',name:'print_i64',kind:'function'},{module:'atto',name:'print_newline',kind:'function'}]);
 assert.deepEqual(WebAssembly.Module.exports(mod).map(e=>[e.name,e.kind]),[['main','function'],['__atto_sequence_run','function'],['panic_code','global']]);
 const r=new Reader(bytes);assert.equal(r.take(8).toString('hex'),'0061736d01000000');
 const sections=[];let runner=-1,global=-1,codeAt=-1,bodies=[];
 while(r.at<bytes.length){
  const id=r.byte(),data=r.take(r.uint());sections.push({id,data});
  if(id===7){
   const e=new Reader(data),n=e.uint();
   for(let k=0;k<n;k++){const name=e.take(e.uint()).toString('utf8'),kind=e.byte(),idx=e.uint();
    if(name==='__atto_sequence_run'){assert.equal(kind,0);runner=idx-2;}
    if(name==='panic_code'){assert.equal(kind,3);global=idx;}
   }e.done();
  }
  if(id===10){assert.equal(codeAt,-1);codeAt=sections.length-1;const c=new Reader(data),n=c.uint();for(let k=0;k<n;k++)bodies.push(c.take(c.uint()));c.done();}
 }
 assert.ok(runner>=0&&runner<bodies.length&&codeAt>=0);assert.equal(global,0);
 const matches=bodies.flatMap((b,i)=>b.equals(helperBody)?[i]:[]);
 assert.equal(matches.length,1);const helper=matches[0];assert.notEqual(helper,runner);
 return {sections,codeAt,bodies,runner,helper,helperIndex:helper+2};
}
function encode(p,bodyIndex,body){
 const bodies=p.bodies.map((b,i)=>i===bodyIndex?body:b);
 const payload=C(uleb(bodies.length),...bodies.map(b=>C(uleb(b.length),b)));
 return C(B(0,97,115,109,1,0,0,0),...p.sections.map((s,i)=>{
  const data=i===p.codeAt?payload:s.data;return C(B(s.id),uleb(data.length),data);
 }));
}
function mutate(bytes,id,name){
 const p=parse(bytes),body=p.bodies[p.runner],call=C(B(0x10),uleb(p.helperIndex));
 const firstCheck=C(B(0x20,0,0x42,0,0x42,1,0x41,10),call,B(0x21,3));
 let edited;
 switch(name){
 case 'narrow_first':
  assert.equal(id,ids[1]);edited=once(body,firstCheck,C(B(0x20,0,0xa7,0xac),firstCheck.subarray(2)));break;
 case 'wrong_write_slot':
  assert.equal(id,ids[0]);edited=once(body,B(0x42,42,0x21,2),B(0x42,42,0x21,1));break;
 case 'wrong_read_slot':
  assert.equal(id,ids[1]);edited=once(body,B(0x20,2,0x10,0,0x10,1),B(0x20,1,0x10,0,0x10,1));break;
 case 'premature_output':
  assert.equal(id,ids[1]);edited=once(body,firstCheck,C(B(0x20,1,0x10,0,0x10,1),firstCheck));break;
 case 'wrong_denial_status':
  assert.equal(id,ids[1]);edited=once(body,firstCheck,C(B(0x20,0,0x42,0,0x42,1,0x41,11),call,B(0x21,3)));break;
 case 'wrong_success_status':
  assert.equal(id,ids[1]);assert.ok(body.subarray(-2).equals(B(0x0f,0x0b)));
  edited=C(body.subarray(0,-2),B(0x41,10,0x24,0,0x0f,0x0b));break;
 case 'disjoint_guard_control':{
  // Both comparisons cannot be true for a valid nonempty bound.
  // XOR is equivalent to OR on this profile; do not count this as a kill.
  const h=once(p.bodies[p.helper],B(0x55,0x72,0x04,0x40),B(0x55,0x73,0x04,0x40));
  return encode(p,p.helper,h);
 }
 default:throw Error('unknown test mutation');
 }
 return encode(p,p.runner,edited);
}
function expected(id,i){
 if(id===ids[0]&&i>=0n&&i<3n){const a=[11,22,33];a[Number(i)]=42;return {failed:false,panic:0,stdout:[a[0],42,a[2]].join('\n')+'\n'};}
 if(id===ids[1]&&i>=0n&&i<2n)return {failed:false,panic:0,stdout:[11,42][Number(i)]+'\n'};
 return {failed:true,panic:10,stdout:''};
}
function evaluate(id,name,bytes){
 assert.ok(WebAssembly.validate(bytes),'mutation does not validate');
 const mod=new WebAssembly.Module(bytes);let differences=[];
 for(const i of inputs){
  let stdout='';
  const inst=new WebAssembly.Instance(mod,{atto:{print_i64(v){assert.equal(typeof v,'bigint');stdout+=String(v);},print_newline(){stdout+='\n';}}});
  assert.equal(inst.exports.panic_code.value,0);
  let failed=false;
  try{inst.exports.__atto_sequence_run(i);}catch(e){assert.ok(e instanceof WebAssembly.RuntimeError);failed=true;}
  const actual={failed,panic:inst.exports.panic_code.value,stdout},want=expected(id,i);
  if(actual.failed!==want.failed||actual.panic!==want.panic||actual.stdout!==want.stdout)differences.push({input:String(i),actual,want});
  executions++;
 }
 console.log(JSON.stringify({id,name,artifact_sha256:sha(bytes),executions:inputs.length,mismatches:differences.length,first:differences[0]??null}));
 return differences;
}
const variants=[
 [ids[0],'wrong_write_slot',1n],
 [ids[1],'narrow_first',4294967296n],
 [ids[1],'wrong_read_slot',1n],
 [ids[1],'premature_output',-1n],
 [ids[1],'wrong_denial_status',-1n],
 [ids[1],'wrong_success_status',0n],
 [ids[1],'disjoint_guard_control',null]
];
let executions=0,killed=0,controls=0,baselines=0;
try{
 for(const id of ids){
  const c=manifest.cases.find(x=>x.id===id);assert.ok(c);assert.equal(c.path,id+'.atto');
  const file=join(root,c.path),source=readFileSync(file);
  assert.equal(createHash('sha1').update('blob '+source.length+'\0').update(source).digest('hex'),c.blob);
  const out=join(dir,id+'.wasm'),r=spawnSync(compiler,[file,'-o',out],{encoding:'utf8',timeout:60000});
  assert.ifError(r.error);assert.equal(r.signal,null);assert.equal(r.status,0,r.stderr);
  const bytes=readFileSync(out);parse(bytes);assert.deepEqual(evaluate(id,'baseline',bytes),[]);baselines++;
  for(const [,name,witness] of variants.filter(v=>v[0]===id)){
   const mutated=mutate(bytes,id,name);assert.notDeepEqual(mutated,bytes);
   const d=evaluate(id,name,mutated);
   if(witness===null){assert.deepEqual(d,[]);controls++;}
   else{assert.ok(d.some(x=>x.input===String(witness)),name+' expected witness absent');killed++;}
  }
 }
 assert.deepEqual([baselines,killed,controls,executions],[2,6,1,450]);
 console.log('SEQUENCE_WASM_INSTRUCTION_MUTATION_PASS baselines=2 killed=6 controls=1 executions=450');
}finally{rmSync(dir,{recursive:true,force:true});}
