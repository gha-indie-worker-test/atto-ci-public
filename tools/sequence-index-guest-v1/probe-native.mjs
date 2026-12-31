// Real compiler admission + guest execution probe. Missing diagnostic mappings fail closed.
import assert from 'node:assert/strict';
import {readFileSync, existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const self = fileURLToPath(import.meta.url);
if (process.argv[2] === '--wasm-child') {
  let output = '', instance;
  const module = new WebAssembly.Module(readFileSync(process.argv[3]));
  const hosts = {print_i64(v){output += String(v) + '\n'; assert.ok(output.length <= 65536);}};
  for (const i of WebAssembly.Module.imports(module))
    assert.ok(i.module === 'atto' && i.kind === 'function' && i.name === 'print_i64', 'unsupported import '+i.module+'.'+i.name);
  instance = new WebAssembly.Instance(module,{atto:hosts});
  assert.equal(typeof instance.exports.main,'function');
  let trap = null, result;
  try { result = instance.exports.main(); }
  catch (e) { if (!(e instanceof WebAssembly.RuntimeError)) throw e; trap = e.message; }
  const panic = instance.exports.panic_code?.value;
  console.log(JSON.stringify({stdout:output,trap,panic:panic === undefined ? null : String(panic),result:result === undefined ? null : String(result)}));
} else {
  const [backend, executable] = process.argv.slice(2);
  assert.ok(['rs','llvm'].includes(backend) && executable, 'usage: probe-native.mjs rs|llvm compiler');
  const root = resolve(dirname(self),'../../fixtures/sequence-index-guest-v1');
  const manifest = JSON.parse(readFileSync(join(root,'manifest.json'),'utf8'));
  assert.equal(manifest.cases.length,12);
  const compiler = resolve(executable);
  const dir = mkdtempSync(join(tmpdir(),'atto-index-probe-'));
  let pass=0;
  const results=[];
  const run=(cmd,args,timeout=30000)=>spawnSync(cmd,args,{encoding:'utf8',timeout,maxBuffer:1024*1024,cwd:dir});
  try {
    for(const c of manifest.cases) {
      assert.match(c.id,/^[a-z0-9-]+$/);
      assert.equal(c.path,c.id+'.atto');
      const input=join(root,c.path), bytes=readFileSync(input);
      assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),c.blob);
      const output=join(dir,c.id+(backend==='rs'?'.wasm':'.exe'));
      assert.ok(!existsSync(output));
      const b=run(compiler,[input,'-o',output],120000);
      let outcome, evidence={};
      if(b.error || b.signal) {outcome='compiler_infrastructure_failure'; evidence={error:String(b.error??b.signal)};}
      else if(b.status!==0) {
        const diagnostic=b.stderr.trim().slice(0,4096);
        outcome=existsSync(output)||!diagnostic||/panicked at|internal compiler error/i.test(diagnostic)?'compiler_failure':'compile_rejected';
        evidence={exit:b.status,diagnostic};
      } else if(!existsSync(output)) outcome='missing_artifact';
      else {
        const artifact=readFileSync(output);
        evidence.sha256=createHash('sha256').update(artifact).digest('hex');
        if(backend==='rs') {
          if(!WebAssembly.validate(artifact)) outcome='invalid_artifact';
          else {
            const g=run(process.execPath,[self,'--wasm-child',output]);
            if(g.error||g.signal||g.status!==0) {outcome='guest_harness_failure'; evidence.error=String(g.error??g.signal??g.stderr).slice(0,4096);}
            else {
              const actual=JSON.parse(g.stdout);
              evidence={...evidence,...actual};
              // A generic Wasm trap or nonzero panic code is not a specific index error.
              if(c.expected.kind==='stdout') outcome=actual.trap===null&&actual.panic==='0'&&(actual.result===null||actual.result==='0')&&actual.stdout===c.expected.value?'passed':'guest_mismatch';
              else outcome=(actual.trap!==null||(actual.panic!==null&&actual.panic!=='0'))&&actual.stdout===''?'runtime_reject_unclassified':'guest_mismatch';
            }
          }
        } else {
          if(artifact.subarray(0,4).toString('hex')!=='7f454c46') outcome='invalid_artifact';
          else {
            const g=run(output,[]);
            evidence={...evidence,exit:g.status,signal:g.signal,stdout:g.stdout,stderr:g.stderr?.slice(0,4096)};
            if(g.error) outcome='guest_infrastructure_failure';
            else if(c.expected.kind==='stdout') outcome=g.status===0&&!g.signal&&g.stdout.replaceAll('\r\n','\n')===c.expected.value?'passed':'guest_mismatch';
            else outcome=(g.status!==0||g.signal)&&g.stdout===''?'runtime_reject_unclassified':'guest_mismatch';
          }
        }
      }
      if(outcome==='passed') pass++;
      results.push({id:c.id,outcome,evidence});
      console.log(JSON.stringify({backend,id:c.id,outcome,evidence}));
    }
    assert.equal(results.length,12);
    console.log(JSON.stringify({backend,profile:'sequence-index-guest-v1',total:12,passed:pass,counts:Object.fromEntries([...new Set(results.map(r=>r.outcome))].map(k=>[k,results.filter(r=>r.outcome===k).length]))}));
    // Until a reviewed backend-specific index diagnostic mapping exists, runtime
    // rejection is deliberately unqualified. Do not promote parity from traps.
    if(pass!==12) process.exitCode=1;
  } finally {rmSync(dir,{recursive:true,force:true});}
}
