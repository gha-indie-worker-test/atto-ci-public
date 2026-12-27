import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [jsCompiler,jsRunner,compiler,...wasmRunners]=process.argv.slice(2);
const url=p=>pathToFileURL(resolve(p)).href;
const {compileHostedStdinEchoV1:compile}=await import(url(jsCompiler));
const fixture=readFileSync(new URL('../fixtures/stdio-channel/hosted-stdin-echo-v1/main.atto',import.meta.url),'utf8');
const dir=mkdtempSync(join(tmpdir(),'atto-echo-'));let seq=0;
function build(source,expected=0){
  const input=join(dir,seq+'.atto'),file=join(dir,seq+++'.wasm');
  writeFileSync(input,source);
  const args=process.env.FULL_ATTOC==='1'?['--hosted-stdin-echo-v1',input,'-o',file]:[input,file,'--echo'];
  const r=spawnSync(resolve(compiler),args,{timeout:10000});
  assert.ifError(r.error);assert.equal(r.status,expected,source+'\n'+r.stderr.toString());
  if(expected){assert.throws(()=>compile(source));return;}
  return {esm:'data:text/javascript;base64,'+Buffer.from(compile(source)).toString('base64'),file};
}
const source=bytes=>({async *[Symbol.asyncIterator](){if(bytes.length)yield bytes;}});
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
try{
  const {esm,file}=build(fixture);
  const alias=build(fixture.replace('suspends','susp').replace('stdio.in','process.stdin').replace('stdio.out','process.stdout'));
  assert.equal(esm,alias.esm);assert.deepEqual(readFileSync(file),readFileSync(alias.file));
  for(const bad of [fixture.replace('Some(-> item)','Some(item)'),fixture.replace('Some(-> item)','Some(_)'),
    fixture.replace('stdio.out, item','stdio.out, other'),fixture.replace('stdio.out','stdio.in'),
    fixture.replace('stdio.in over','stdio.err over'),fixture.replace('suspends ',''),fixture.replace('using io, suspend ',''),
    fixture.replace('on Err(_) -> 12','on Ok(_) -> 12'),fixture.replace('-> 12','-> 256')])build(bad,1);
  const w=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(file))).exports;
  assert.throws(()=>w.resume_read(0,0));assert.equal(w.begin(),1);assert.throws(()=>w.begin());
  for(const [tag,len] of [[-1,0],[3,0],[0,-1],[0,65537],[1,1],[2,1]])assert.throws(()=>w.resume_read(tag,len));
  assert.throws(()=>w.resume_write(0));assert.equal(w.resume_read(0,65536),-1);assert.throws(()=>w.resume_read(0,0));
  assert.throws(()=>w.resume_write(2));assert.equal(w.resume_write(1),12);assert.throws(()=>w.resume_write(0));assert.throws(()=>w.memory.grow(1));
  const {instantiate}=await import(esm);
  const j=instantiate();assert.throws(()=>j.resumeRead(0,'x'));assert.equal(j.begin(),1);
  assert.throws(()=>j.resumeRead(1,'x'));assert.throws(()=>j.resumeWrite(0));
  assert.deepEqual(j.resumeRead(0,'x'),{write:'x'});assert.throws(()=>j.resumeRead(0,'x'));
  assert.throws(()=>j.resumeWrite(2));assert.equal(j.resumeWrite(1),12);assert.throws(()=>j.resumeWrite(0));
  let pipes=0,pressure=0;
  for(const [path,wasm] of [[jsRunner,false],...wasmRunners.map(p=>[p,true])]){
    const hostUrl=new URL('./dual-stdio-shutdown.mjs',url(path)).href;
    const {DualStdioShutdown:H}=await import(hostUrl);
    const runner=await import(url(path)),mod=new WebAssembly.Module(readFileSync(file));
    const execute=(s,h,limit=8)=>wasm?runner.runHostedStdinEchoWasmV1(mod,s,h,limit,65536):runner.runHostedStdinEchoV1(instantiate(),s,h,limit,65536);
    const cases=[
      [Buffer.alloc(0),11,Buffer.alloc(0),8],
      [Buffer.from('\n'),0,Buffer.alloc(0),8],
      [Buffer.from('😀\r\n'),0,Buffer.from('😀'),8],
      [Buffer.from('x\r'),0,Buffer.from('x\r'),8],
      [Buffer.from([0,10]),0,Buffer.from([0]),8],
      [Buffer.from([239,187,191,65,10]),0,Buffer.from([239,187,191,65]),8],
      [Buffer.from([255,10]),14,Buffer.alloc(0),8],
      [Buffer.from('123456789\n'),14,Buffer.alloc(0),8],
      [Buffer.alloc(65536,65),0,Buffer.alloc(65536,65),65536],
      [Buffer.alloc(65537,65),14,Buffer.alloc(0),65536]
    ];
    for(const [bytes,status,expected,limit] of cases){
      const run=wasm?'import {readFileSync} from "node:fs";import {runHostedStdinEchoWasmV1 as run} from '+JSON.stringify(url(path))+';const guest=new WebAssembly.Module(readFileSync('+JSON.stringify(file)+'));':
        'import {instantiate} from '+JSON.stringify(esm)+';import {runHostedStdinEchoV1 as run} from '+JSON.stringify(url(path))+';const guest=instantiate();';
      const child=spawnSync(process.execPath,['--input-type=module','-e',run+'import {DualStdioShutdown as H} from '+JSON.stringify(hostUrl)+';const sink=s=>({write:t=>new Promise((r,j)=>s.write(t,e=>e?j(e):r())),flush:async()=>{}});const h=new H(sink(process.stdout),sink(process.stderr));const r=await run(guest,process.stdin,h,'+limit+',65536);await h.quiescence;if(!r.retirement.ok)throw Error("close");process.exitCode=r.exitCode;'],{input:bytes,timeout:10000,maxBuffer:262144});
      assert.ifError(child.error);assert.equal(child.status,status,child.stderr.toString());assert.deepEqual(child.stdout,expected);assert.equal(child.stderr.length,0);pipes++;
    }
    // Force actual output capacity pressure before running the compiled guest.
    const entered=defer(),release=defer(),got=[];
    const h=new H({write:async x=>{if(x==='prefix'){entered.resolve();await release.promise;}got.push(x);},flush:async()=>{}},{write:async()=>{},flush:async()=>{}},[1,8,1,8]);
    assert(h.stdout.tryAdmitImmediate('prefix').ok);await entered.promise;
    let settled=false;const p=execute(source(Buffer.from('echo\n')),h).then(x=>{settled=true;return x;});
    for(let i=0;i<50&&h.stdout.accounting.pendingRecords===0;i++)await new Promise(r=>setTimeout(r,1));
    try{assert.equal(h.stdout.accounting.pendingRecords,1);assert.equal(settled,false);assert.deepEqual(got,[]);}finally{release.resolve();}
    const r=await p;await h.quiescence;assert.equal(r.exitCode,0);assert.equal(r.admissionFailure,null);assert.deepEqual(got,['prefix','echo']);pressure++;
    const outs=[];const tiny=new H({write:async x=>outs.push(x),flush:async()=>{}},{write:async()=>{},flush:async()=>{}},[1,2,1,2]);
    const bad=await execute(source(Buffer.from('echo\n')),tiny);await tiny.quiescence;
    assert.equal(bad.exitCode,12);assert.equal(bad.admissionFailure,'OVERSIZE');assert.deepEqual(outs,[]);
    const failed=new H({write:async()=>{throw Error('broken sink');},flush:async()=>{}},{write:async()=>{},flush:async()=>{}});
    const drain=await execute(source(Buffer.from('echo\n')),failed);await failed.quiescence;
    assert.equal(drain.exitCode,74);assert.equal(drain.admissionFailure,null);assert.equal(drain.stdout.code,'SINK_FAILURE');
  }
  console.log(JSON.stringify({pipeExecutions:pipes,pressureExecutions:pressure,negativePairs:9,admissionFailures:pressure,deliveryFailures:pressure}));
}finally{rmSync(dir,{recursive:true,force:true});}
