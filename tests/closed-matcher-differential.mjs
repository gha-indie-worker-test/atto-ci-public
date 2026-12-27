import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const d=JSON.parse(readFileSync(new URL('../contracts/closed-matcher-i64-v1.json',import.meta.url),'utf8'));
assert.equal(d.cases.length,11);assert.equal(new Set(d.cases.map(c=>c.id)).size,11);
assert.equal(d.cases.filter(c=>c.expected===42).length,7);
assert.ok(Object.values(d.backend_status).every(s=>s==='not_executed'));
const [mode,rootArg]=process.argv.slice(2);
if(mode==='validate'){ console.log('HOST_ONLY corpus integrity 11 cases');process.exit(0); }
assert.ok(['js','rs','llvm'].includes(mode));assert.ok(rootArg);
const root=resolve(rootArg),dir=mkdtempSync(join(tmpdir(),'atto-matcher-'));
const run=(cmd,args)=>{const r=spawnSync(cmd,args,{encoding:'utf8',timeout:30000});assert.ifError(r.error);assert.equal(r.signal,null);return r;};
let passed=0;
try{
  const js=mode==='js'?await import(pathToFileURL(join(root,'src/program-v2.mjs'))):null;
  for(const c of d.cases){
    if(js){
      if(c.reject){assert.throws(()=>js.compileProgramV2(c.source),new RegExp(c.reject,'i'),c.id);}
      else{const ir=js.compileToProgramIRV2(c.source);const esm=js.compileProgramIRV2(JSON.parse(JSON.stringify(ir)));assert.equal((await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(esm))).main(),42n,c.id);}
    }else{
      const input=join(dir,c.id+'.atto'),output=join(dir,c.id+(mode==='rs'?'.wasm':'.ll'));
      writeFileSync(input,c.source);
      const compiler=join(root,mode==='rs'?'target/dev-fast/attoc':'target/release/atto-llvm');
      const built=run(compiler,[input,'-o',output,...(mode==='llvm'?['--emit-llvm']:[])]);
      if(c.reject){assert.equal(built.status,1,c.id);assert.ok(!existsSync(output),c.id);assert.match(built.stderr+built.stdout,new RegExp(c.reject,'i'),c.id);}
      else{assert.equal(built.status,0,c.id+' '+built.stderr);
        if(mode==='rs'){const bytes=readFileSync(output);assert.ok(WebAssembly.validate(bytes));const trap=()=>{throw Error('unexpected host call');};const guest=new WebAssembly.Instance(new WebAssembly.Module(bytes),{atto:{print_i64:trap,print_bool:trap,print_str:trap,print_newline:trap,print_f64:trap,actor_spawn:trap,actor_send:trap}});assert.equal(guest.exports.main(),42n,c.id);assert.equal(guest.exports.panic_code.value,0);}
        else{const executable=join(dir,c.id);const link=run('clang',['-x','ir','-O2','-o',executable,output]);assert.equal(link.status,0,link.stderr);assert.equal(run(executable,[]).status,42,c.id);}
      }
    }
    passed++;console.log(mode+' '+c.id+' PASS');
  }
}finally{rmSync(dir,{recursive:true,force:true});}
assert.equal(passed,d.cases.length);console.log('CLOSED_MATCHER_DIFFERENTIAL '+mode+' '+passed+'/'+d.cases.length);
