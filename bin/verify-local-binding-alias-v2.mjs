// Real guest qualification of the same byte-identical integer source corpus.
// No frontend rewriting or error fallback. Adapter executables and include
// paths are supplied by the caller; pin exact revisions in the workflow.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {executeGuest} from './local-binding-evidence.mjs';
import {requirePrimaryDiagnostic} from './local-binding-diagnostic.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'contracts/local-binding-alias-v2.json'),'utf8'));
assert.equal(manifest.schema,'atto.local-binding-alias.v2');
assert.equal(manifest.status,'AUTHORED');
assert.equal(manifest.cases.length,29);
const lane=process.argv[2];
assert.ok(['rs','js','llvm-browser','forge'].includes(lane),'select rs, js, llvm-browser or forge');
const compiler=process.env[{'rs':'RS_ATTOC','js':'JS_COMPILER','llvm-browser':'LLVM_BROWSER_ATTOC','forge':'FORGE_SCALAR'}[lane]];
const forgeIncludes=process.env.FORGE_INCLUDE;
if(lane==='forge')assert.ok(forgeIncludes&&path.isAbsolute(forgeIncludes)&&fs.statSync(forgeIncludes).isDirectory(),'absolute Forge include directory required');
assert.ok(compiler&&path.isAbsolute(compiler),'absolute actual compiler path required');
assert.ok(fs.statSync(compiler).isFile(),'compiler not found');
const js=lane==='js'?await import(pathToFileURL(compiler).href):null;
const ids=new Set();
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'atto-binding-alias-v2-'));
const counts={guest:0,reject:0,warnings:0};
const errorMap={immutable_reassignment:{rs:'E_IMMUTABLE','llvm-browser':'E_IMMUTABLE',forge:'E_IMMUTABLE',js:/E_OWNERSHIP: transfer set requires an existing writable unshared int let/},
  duplicate_binding:{rs:'E_DUPLICATE','llvm-browser':'E_DUPLICATE',forge:'E_DUPLICATE_LOCAL',js:/LOCAL_DUPLICATE_OR_SHADOW:/}};
const checkedRun=run=>{
  if(run.error)throw run.error;
  assert.equal(run.signal,null,'compiler/guest terminated by signal');
};
try{
  for(const item of manifest.cases){
    assert.match(item.id,/^[a-z0-9-]+$/);
    assert.ok(!ids.has(item.id),'duplicate case ID');ids.add(item.id);
    assert.ok(typeof item.source==='string'&&item.source.length<=4096&&!item.source.includes('\0'));
    assert.ok(['guest','reject'].includes(item.kind));
    assert.ok(Number.isInteger(item.warnings)&&item.warnings>=0&&item.warnings<=2);
    assert.ok(Array.isArray(item.warning_positions));
    assert.equal(item.warning_positions.length,item.warnings);
    for(const [line,col] of item.warning_positions){
      assert.equal(line,1);assert.ok(Number.isInteger(col)&&col>0);
      assert.equal(item.source.slice(col-1,col+2),'mut');
    }
    assert.equal(new Set(item.warning_positions.map(p=>p.join(':'))).size,item.warnings);
    if(item.kind==='guest')assert.equal(item.result,42);
    else {assert.ok(Object.hasOwn(errorMap,item.category));assert.equal(item.no_artifact,true);}
    const src=path.join(tmp,item.id+'.atto');
    const artifact=path.join(tmp,item.id+(lane==='forge'?'.cpp':lane==='js'?'.mjs':'.wasm'));
    fs.writeFileSync(src,item.source,{flag:'wx'});
    assert.equal(fs.existsSync(artifact),false);
    if(lane==='rs'||lane==='llvm-browser'){
      const run=spawnSync(compiler,[src,'-o',artifact],
        {encoding:'utf8',timeout:30000,killSignal:'SIGKILL',maxBuffer:1048576});
      checkedRun(run);
      assert.equal(run.stdout,'',item.id+': unexpected compiler stdout');
      const lines=run.stderr.split(/\r?\n/).filter(Boolean);
      const warningPattern=/^(1):([1-9][0-9]*): warning\[redundant_mut\]: 'val' already implies mutable contents$/;
      const warnings=lines.filter(s=>warningPattern.test(s));
      assert.equal(warnings.length,item.warnings,item.id+': warning count');
      assert.deepEqual(warnings.map(s=>warningPattern.exec(s).slice(1,3).map(Number)),item.warning_positions,item.id+': exact ordered warning positions');
      const primary=lines.filter(s=>!warnings.includes(s));
      if(item.kind==='reject'){
        assert.equal(run.status,1,item.id+': compiler did not reject semantically');
        assert.equal(fs.existsSync(artifact),false,item.id+': illegal artifact');
        assert.equal(primary.length,1,item.id+': exactly one primary diagnostic');
        const diagnostic=lane==='llvm-browser'&&primary[0].startsWith(src+':')?
          src+': '+primary[0].slice(src.length+1):primary[0];
        requirePrimaryDiagnostic(diagnostic,src,errorMap[item.category][lane]);
      }else{
        assert.equal(run.status,0,item.id+': '+run.stderr);
        assert.deepEqual(primary,[],item.id+': unexpected diagnostic');
        executeGuest(artifact,item.result);
      }
    }else if(lane==='forge'){
      const run=spawnSync(compiler,[src,'-o',artifact],
        {encoding:'utf8',timeout:30000,killSignal:'SIGKILL',maxBuffer:1048576});
      checkedRun(run);assert.equal(run.stdout,'');
      const lines=run.stderr.split(/\r?\n/).filter(Boolean);
      const warningPattern=/^warning\[redundant_mut\] byte=(0|[1-9][0-9]*): 'val' already implies mutable contents$/;
      const warnings=lines.filter(s=>warningPattern.test(s));
      assert.equal(warnings.length,item.warnings,item.id+': warning count');
      assert.deepEqual(warnings.map(s=>[1,Number(warningPattern.exec(s)[1])+1]),item.warning_positions,item.id+': exact ordered warning byte positions');
      const primary=lines.filter(s=>!warnings.includes(s));
      if(item.kind==='reject'){
        assert.equal(run.status,2,item.id+': compiler rejection');
        assert.equal(fs.existsSync(artifact),false,item.id+': illegal artifact');
        assert.equal(primary.length,1,item.id+': primary diagnostic cardinality');
        const match=/^([A-Z_]+) byte=([0-9]+)$/.exec(primary[0]);
        assert.ok(match,item.id+': malformed primary diagnostic');
        assert.equal(match[1],errorMap[item.category].forge,item.id);
        assert.ok(Number(match[2])<Buffer.byteLength(item.source),item.id+': diagnostic offset out of range');
      }else{
        assert.equal(run.status,0,item.id+': '+run.stderr);
        assert.deepEqual(primary,[],item.id+': unexpected diagnostic');
        const native=path.join(tmp,item.id+'.native');
        const build=spawnSync('c++',['-std=c++20','-O1','-I',forgeIncludes,artifact,'-o',native],
          {encoding:'utf8',timeout:30000,killSignal:'SIGKILL',maxBuffer:1048576});
        checkedRun(build);assert.equal(build.status,0,item.id+': '+build.stderr);
        const guest=spawnSync(native,[],{encoding:'utf8',timeout:5000,killSignal:'SIGKILL',maxBuffer:65536});
        checkedRun(guest);assert.equal(guest.status,0,item.id+': '+guest.stderr);
        assert.equal(guest.stderr,'');assert.equal(guest.stdout,String(item.result)+'\n');
      }
    }else{
      const warnings=[];
      let failure=null;
      try{
        const esm=js.compileProgramV2(item.source,{onWarning:w=>warnings.push(w)});
        fs.writeFileSync(artifact,esm,{flag:'wx'});
      }catch(e){failure=e;}
      assert.equal(warnings.length,item.warnings,item.id+': warning count');
      for(const w of warnings){
        assert.equal(w.code,'redundant_mut');assert.equal(w.severity,'warning');
      }
      assert.deepEqual(warnings.map(w=>[w.line,w.column]),item.warning_positions,item.id+': exact ordered warning positions');
      if(item.kind==='reject'){
        assert.ok(failure,item.id+': expected rejection');
        assert.match(String(failure.message),errorMap[item.category].js,item.id);
        assert.equal(fs.existsSync(artifact),false,item.id+': illegal artifact');
      }else{
        assert.equal(failure,null,item.id+': '+failure);
        const run=spawnSync(process.execPath,['--input-type=module','-e',
          'import {pathToFileURL} from "node:url"; const ns=await import(pathToFileURL(process.argv[1]).href); if(ns.main()!==BigInt(process.argv[2]))process.exit(1); console.log("LOCAL_BINDING_GUEST_OK");',
          artifact,String(item.result)],{encoding:'utf8',timeout:5000,killSignal:'SIGKILL',maxBuffer:65536});
        checkedRun(run);assert.equal(run.status,0,item.id+': '+run.stderr);
        assert.equal(run.stderr,'');assert.equal(run.stdout,'LOCAL_BINDING_GUEST_OK\n');
      }
    }
    counts[item.kind]++;counts.warnings+=item.warnings;
    console.log(item.id+': PASS');
  }
  assert.equal(counts.guest,22);assert.equal(counts.reject,7);
  console.log(JSON.stringify({lane,...counts,status:'EXECUTED_SCALAR_ONLY'}));
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
