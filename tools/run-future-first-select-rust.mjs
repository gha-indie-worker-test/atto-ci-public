// Run exact shared source bytes through an actual Rust attoc CLI and Wasm.
// This diagnostic deliberately does not promote the complete backend registry.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

export function classify(c, observed, control) {
  if (c.expect.exit !== undefined) {
    if (observed.kind === 'executed' && observed.value === c.expect.exit &&
        observed.panic === 0) return 'executed_expected_value';
    if (observed.kind === 'rejected') return 'positive_rejected';
    return 'positive_failed';
  }
  if (observed.kind !== 'rejected') return 'negative_not_rejected';
  if (control !== 'executed_expected_value') return 'unqualified_no_paired_control';
  // Diagnostics are collected verbatim but do not infer semantic equivalence
  // from a generic parser failure or an implementation-specific code.
  return 'rejected_needs_diagnostic_review';
}

// Independent minimal documented atto.task.v1 step driver. The task guest
// must not expose a scalar main. Only the exact corpus is qualified here;
// no external actor/channel host operations are implemented.
function executeTaskModule(mod, x) {
  const marker=WebAssembly.Module.customSections(mod,'atto.task.v1');
  assert.equal(marker.length,1);assert.equal(new Uint8Array(marker[0])[0],1);
  assert.equal(x.main,undefined);
  for(const name of ['atto_task_main','atto_task_resume','atto_task_request','atto_task_result','atto_task_close'])
    assert.equal(typeof x[name],'function',name);
  const tasks=new Map(),futures=new Set(),ready=[],timers=[];
  let next=1,now=0,turns=0,live=0;
  const admit=(h,kind)=>{assert.ok(h!==0&&h!==0n,'invalid task handle');const id=next++;tasks.set(id,{h,kind,wake:0n,waiters:[],done:false});live++;return id;};
  const wake=(id,v,front=false)=>{const t=tasks.get(id);assert.ok(t&&!t.done);t.wake=v;front?ready.unshift(id):ready.push(id);};
  const root=admit(x.atto_task_main(),'root');ready.push(root);
  while(live){
    const id=ready.shift();
    if(id===undefined){
      assert.ok(timers.length,'task deadlock');
      timers.sort((a,b)=>a.at-b.at||a.seq-b.seq);
      const t=timers.shift();now=Math.max(now,t.at);wake(t.id,0n);continue;
    }
    assert.ok(++turns<=100000,'turn budget');
    const t=tasks.get(id);assert.ok(t&&!t.done);
    const value=t.wake;t.wake=0n;
    const status=x.atto_task_resume(t.h,value);
    if(status===0){
      t.result=x.atto_task_result(t.h);t.done=true;x.atto_task_close(t.h);live--;
      for(const w of t.waiters)wake(w,t.result,t.kind==='call');
    }else if(status===1){
      const child=admit(x.atto_task_request(t.h),'call');tasks.get(child).waiters.push(id);ready.unshift(child);
    }else if(status===2){
      const f=Number(x.atto_task_request(t.h));assert.ok(futures.has(f),'bad Future handle');
      const producer=tasks.get(f);if(producer.done)wake(id,producer.result);else producer.waiters.push(id);
    }else if(status===3||status===4){
      const child=admit(x.atto_task_request(t.h),status===3?'task':'detached');
      if(status===3)futures.add(child);ready.push(child);wake(id,status===3?BigInt(child):0n,true);
    }else if(status===5){
      const delay=Number(x.atto_task_request(t.h));assert.ok(Number.isSafeInteger(delay)&&delay>=0);
      timers.push({id,at:now+delay,seq:turns});
    }else if(status===6)wake(id,0n);
    else throw Error('unknown task status '+status);
  }
  assert.equal(ready.length,0);assert.equal(timers.length,0);
  return {value:tasks.get(root).result,turns,virtual_time:now,abi:'atto.task.v1'};
}

export function runCorpus(compiler, registry) {
  assert.equal(registry.contract,'future-first-select-v1');
  assert.equal(registry.cases.length,12);
  const dir=mkdtempSync(join(tmpdir(),'atto-future-first-corpus-'));
  const observe = (source, execute=true) => {
    const input=join(dir,'case.atto'), output=join(dir,'case.wasm');
    rmSync(output,{force:true});writeFileSync(input,source,'utf8');
    const r=spawnSync(compiler,[input,'-o',output],{encoding:'utf8',timeout:30000});
    assert.ifError(r.error);assert.equal(r.signal,null);
    if(r.status===1) {
      assert.ok(!existsSync(output),'rejection emitted output');
      assert.ok(r.stderr.trim(),'rejection lacked diagnostic');
      return {kind:'rejected',diagnostic:r.stderr.trim()};
    }
    assert.equal(r.status,0,'compiler invocation failure: '+r.stderr);
    const bytes=readFileSync(output);
    const mod=new WebAssembly.Module(bytes);
    if(!execute) return {kind:'emitted',guest_sha256:createHash('sha256').update(bytes).digest('hex')};
    const host={atto:{print_i64(){throw Error('unexpected output')},print_bool(){throw Error('unexpected output')},print_str(){throw Error('unexpected output')},print_newline(){throw Error('unexpected output')},print_f64(){throw Error('unexpected output')}}};
    for(const imp of WebAssembly.Module.imports(mod)){
      assert.equal(imp.module,'atto');assert.equal(imp.kind,'function');
      assert.ok(Object.hasOwn(host.atto,imp.name),'unexpected import '+imp.name);
    }
    const {exports:e}=new WebAssembly.Instance(mod,host);
    const execution=typeof e.main==='function'
      ? {value:e.main(),abi:'scalar',turns:0,virtual_time:0}
      : executeTaskModule(mod,e);
    const {value,...meta}=execution;
    assert.equal(typeof value,'bigint');
    assert.ok(value>=-2147483648n&&value<=2147483647n);
    assert.ok(e.panic_code instanceof WebAssembly.Global,'missing panic receipt');
    return {kind:'executed',value:Number(value),panic:Number(e.panic_code.value),...meta,
      guest_sha256:createHash('sha256').update(bytes).digest('hex')};
  };
  try {
    assert.deepEqual((({kind,value,panic})=>({kind,value,panic}))(observe('pub fnc main(): int { return 42; }')),
      {kind:'executed',value:42,panic:0});
    const result=registry.cases.map(c=>({id:c.id,paired_control:c.paired_control??null,
      source_sha256:createHash('sha256').update(c.source,'utf8').digest('hex'),
      observed:observe(c.source,c.expect.exit!==undefined)}));
    const byId=new Map(result.map(r=>[r.id,r]));
    for(const c of registry.cases.filter(c=>c.expect.exit!==undefined)){
      const r=byId.get(c.id);r.status=classify(c,r.observed,null);
    }
    for(const c of registry.cases.filter(c=>c.expect.reject!==undefined)){
      const r=byId.get(c.id);r.status=classify(c,r.observed,byId.get(c.paired_control)?.status);
    }
    return {contract:registry.contract,scope:'exact-source-diagnostic-not-full-parity',cases:result};
  } finally {rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const cli=process.argv[2];assert.ok(cli,'usage: node tools/run-future-first-select-rust.mjs /path/to/attoc');
  const reg=JSON.parse(readFileSync(new URL('../contracts/future-first-select-v1.json',import.meta.url),'utf8'));
  const receipt=runCorpus(resolve(cli),reg);
  console.log(JSON.stringify(receipt,null,2));
  if(receipt.cases.some(r=>['positive_failed','negative_not_rejected'].includes(r.status))) process.exitCode=1;
}
