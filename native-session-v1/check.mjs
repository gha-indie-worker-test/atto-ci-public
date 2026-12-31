// Linux host qualification for an explicit native profile, never for tenant VMs.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash, randomBytes} from 'node:crypto';

const [js,llvm,forge,abi,manager,c] = process.argv.slice(2).map(x=>resolve(x));
if (!manager) throw Error('Expected JS LLVM FORGE ABI MANAGER [C]');
const {lowerNativeMain} = await import(pathToFileURL(join(js,'src/compiler.mjs')));
const {compileNativeNodeMain,createNativeBudget} = await import(pathToFileURL(join(js,'src/native-host.node.mjs')));
const tmp = mkdtempSync(join(tmpdir(),'native-session-'));
const db = join(tmp,'db'), store = join(tmp,'store'), file = join(tmp,'main.atto');
const image = join(abi,'build/archive_store.so'), helper = join(abi,'build/pinned');
const manifest = join(tmp,'.atto.pkg.toml');
const pkg = 'archive_store', symbol = 'session_blocking';
const digest = createHash('sha256').update(readFileSync(image)).digest('hex');
const budget = createNativeBudget(1);
const grant = {profile:'regular',package:pkg,symbol,signature:'archive-session-v1',
  mode:'project',manager,helper,store,manifest,digest,workDir:db,budget};
const targets = [[llvm,'llvm','ll'],[forge,'forge','s']];
if (c) targets.push([c,'c','c']);
for (const [label,ext] of Object.entries({rust:'s',rs:'o',cranelift:'o',java:'java',net:'cs',gcc:'c',zig:'zig',qbe:'ssa',mlir:'mlir',haskell:'ll',ocaml:'ssa',lean:'ll',atto:'c',compcert:'c'})) {
  const dir=process.env['ATTO_SESSION_'+label.toUpperCase()];
  if (dir) targets.push([resolve(dir),label,ext]);
}
const preview=process.env.ATTO_SESSION_COMPCERT_PREVIEW;
const ccomp=process.env.CCOMP;
let compiler;
if (preview) targets.push([resolve(preview),'compcert-preview','c']);
const cc = process.env.CC || 'cc';
function run(bin,args,input,deny=false,cwd=tmp,raw=false) {
  const r = spawnSync(bin,args,{cwd,input,timeout:180000,maxBuffer:4000000});
  if (r.error) throw r.error;
  assert.equal(r.signal,null);
  if (deny) {
    assert.ok(r.status>0,bin+' unexpectedly accepted '+args.join(' '));
    assert.equal(r.stdout.length,0);
  } else assert.equal(r.status,0,bin+' '+args.join(' ')+' '+r.stderr);
  return raw ? r.stdout : r.stdout.toString();
}
const prefix='import store from "native:archive_store"; pub fnc main(Bytes payload): int { const NativeHandle<store.Archive> db = store.open_blocking(); ';
const append='const int row = db.append_blocking(payload); ';
const prep='const NativeHandle<store.Statement> stmt = db.prepare_verify_blocking(); ';
const verify='stmt.verify_blocking(row, payload)';
const guest = prefix+'defer db.close(); '+prep+'defer stmt.close(); '+append+
    'const int n = '+verify+'; return '+verify+'; }';
const again = prefix+append+prep+'stmt.close(); const other = db.prepare_verify_blocking(); return other.verify_blocking(row, payload); }';
const invalid = [
  guest.replace('defer stmt.close();','db.close();'),guest.replace('defer stmt.close();','stmt.close();'),
  guest.replace('defer stmt.close();','defer stmt.close(); stmt.close();'),
  guest.replace('store.Statement','store.Archive'),guest.replace('stmt =','db ='),
  guest.replace('row, payload','stmt, payload'),guest.replace('stmt.verify','other.verify'),
  guest.replace('return '+verify,'return stmt'),guest.replace('defer stmt.close();','spawn x.send(stmt);'),
  guest.replace('const int n', 'const int copy = stmt; const int n'),
  again.replace('return other.', 'return stmt.'),guest+' extra','// oreslang:checked-i64\n'+guest,
  guest.replaceAll('payload','susp'),guest.replace('archive_store','other'),
  prefix+Array.from({length:65},(_,i)=>append.replace('row','r'+i)).join('')+'return r0; }'
];
function compile([dir,label,ext],source,scenario) {
  const driver=join(dir,'driver'), stem=join(tmp,label+'-'+scenario);
  const emit=stem+'.'+ext, obj=stem+'.o';
  const args=['--native-session-v1','regular',pkg,symbol,digest,file];
  if (!scenario) for (const bad of invalid) {
    writeFileSync(file,bad);
    run(driver,args,undefined,true);
  }
  writeFileSync(file,source);
  for (const [index,value] of [[1,'tenant'],[2,'bad'],[3,'bad'],[4,'bad']])
    run(driver,args.with(index,value),undefined,true);
  writeFileSync(emit,run(driver,args,undefined,false,tmp,true));
  const program=stem;
  if (ext==='java' || ext==='cs') {
    run('/bin/sh',[join(dir,'native-deps/link.sh'),emit,program,llvm]);
  } else {
    if (label==='compcert') {
      run(ccomp,['-c','-o',obj,emit]);
    } else if (ext==='ll' || ext==='mlir') {
      const ir=ext==='ll' ? emit : stem+'.ll';
      if (ext==='mlir') run(process.env.MLIR_TRANSLATE||'mlir-translate',['--mlir-to-llvmir',emit,'-o',ir]);
      run(process.env.LLC||'llc',['-filetype=obj','-relocation-model=pic','-o',obj,ir]);
    } else if (ext==='ssa') {
      run(process.env.QBE||'qbe',['-o',stem+'.s',emit]);
      run(cc,['-c','-o',obj,stem+'.s']);
    } else if (ext==='zig') {
      run(process.env.ZIG||'zig',['build-obj','-O','ReleaseSmall','-fPIC','-femit-bin='+obj,emit]);
    } else if (['gcc','atto','compcert-preview'].includes(label)) {
      run(process.env.GCC||'gcc',['-std=c11','-O2','-fPIC','-Wall','-Wextra','-Werror','-c','-o',obj,emit]);
    }
    else if (ext!=='o') run(cc,['-c','-o',obj,emit]);
    run(cc,[obj,join(tmp,'launch.o'),'-o',program]);
  }
  // A denial is too late if the launcher already contacted the manager.
  // Use a valid empty input so a framing error cannot mask a grant failure.
  const sentinel=join(tmp,'probe'), marker=join(db,'manager-started');
  const wrong=(digest[0]==='0'?'1':'0')+digest.slice(1);
  const host=['regular',pkg,symbol,digest,sentinel,manifest,helper,store,'0'];
  for (const [index,value] of [[0,'tenant'],[1,'other'],[2,'other'],[3,wrong],[8,'00']]) {
    run(program,host.with(index,value),Buffer.alloc(0),true,db);
    assert(!existsSync(marker),label+' contacted manager for denied field '+index);
  }
  return (input,deny=false,profile='regular',length=input.length) =>
    run(program,[profile,pkg,symbol,digest,manager,manifest,helper,store,String(length)],input,deny,db);
}

// Test actual emitted plans across the same exhaustive four-step lifetime
// corpus used by the JS compiler. Batch only the pure C++ parser, never execution.
function differential() {
  const sources=[];
  function walk(trace) {
    let child='unbound', body=prefix+append;
    for (const [i,op] of [...trace].entries()) {
      if (op==='P') child='stmt'+i;
      body+=({A:append.replace('row','r'+i),C:'db.close();',D:'defer db.close();',
        P:'const '+child+' = db.prepare_verify_blocking();',R:child+'.close();',
        S:'defer '+child+'.close();',V:'const int v'+i+' = '+child+'.verify_blocking(row,payload);'})[op];
    }
    sources.push(body+'return row; }');
    if(trace.length<4) for(const op of 'ACDPRSV') walk(trace+op);
  }
  walk('');
  const op=(key,index=0)=>key+String(index).padStart(2,'0');
  const expected=sources.map(source=>{
    let plan;
    try {plan=lowerNativeMain(source,grant);}
    catch(e){assert.match(e.message,/E_NATIVE_/); return '-';}
    return plan.steps.map(x=>{
      switch (x.op) {
        case 'append_blocking': return op('a');
        case 'prepare_verify_blocking': return op('p');
        case 'close': return op('c');
        case 'verify_blocking': return op(x.slot?'s':'v',x.row);
        default: throw Error(x.op);
      }
    }).join('')+op('r',plan.output);
  });
  assert.equal(sources.length,2801);
  assert.equal(expected.filter(x=>x!=='-').length,135);
  writeFileSync(join(tmp,'batch.cpp'),`#include "handle_plan.hpp"
#include <iostream>
int main(){std::string s,p; while(std::getline(std::cin,s))
 std::cout << (atto_native::handle_plan(s,p)?p:"-") << '\\n';}`);
  for (const dir of [llvm,forge]) {
    run(process.env.CXX||'c++',['-std=c++17','-I'+join(dir,'native-deps'),'batch.cpp','-o','batch']);
    const actual=run(join(tmp,'batch'),[],sources.join('\n')+'\n').trimEnd().split('\n');
    assert.equal(actual.length,expected.length);
    actual.forEach((x,i)=>assert.equal(x,expected[i],sources[i]));
  }
  console.log('2801 lifetime traces matched JS, LLVM and Forge plans (135 accepted)');
}
try {
  if (process.env.ATTO_SESSION_COMPCERT) {
    assert(!preview,'choose preview or CompCert execution');
    assert(ccomp && isAbsolute(ccomp),'absolute CCOMP required');
    const sha256=createHash('sha256').update(readFileSync(ccomp)).digest('hex');
    assert.equal(sha256,process.env.CCOMP_SHA256,'unapproved CCOMP');
    const version=run(ccomp,['-version']).trim();
    assert.match(version,/^CompCert C Compiler,? version [0-9]/i);
    compiler={version,sha256};
  }
  for (const dir of [db,store]) mkdirSync(dir,{mode:0o700});
  const probe=join(tmp,'probe');
  writeFileSync(probe,'#!/bin/sh\n: > manager-started\nexit 1\n',{mode:0o700});
  run(probe,[],undefined,true,db);
  assert(existsSync(join(db,'manager-started')));
  rmSync(join(db,'manager-started'));
  differential();
  run(cc,['-std=c17','-Wall','-Wextra','-Werror','-c',join(llvm,'native-deps/launch.c'),'-o','launch.o']);
  const base='schema_version="1"\n[project]\nroot="."\nname="test"\nversion="1"\n[entrypoints]\nmain="main.atto"\n';
  const declared=base+'[native]\narchive_store="'+digest+'"\n';
  writeFileSync(manifest,declared);
  writeFileSync(file,guest);
  run(manager,[manifest,'--profile','regular','--allow-native',pkg,digest,'--host',helper,store,'install',image]);
  for(const source of invalid) assert.throws(()=>lowerNativeMain(source,grant));
  assert.throws(()=>compileNativeNodeMain(guest,{...grant,profile:'tenant'}),/DENIED/);
  let rows=0;
  for(const source of [guest,again,prefix+append+'db.close(); return row; }']) {
    const programs=targets.map(target=>compile(target,source,rows));
    const node=compileNativeNodeMain(source,grant);
    for(const invoke of programs) {
      invoke(Buffer.alloc(0),true,'tenant',1);
      invoke(Buffer.of(7),true,'regular',0);
      invoke(Buffer.of(7),true,'regular',2);
      invoke(Buffer.alloc(0),true,'regular',1048577);
    }
    if (!rows) {
      writeFileSync(manifest,base);
      for(const invoke of programs) invoke(Buffer.of(0),true);
      await assert.rejects(node.main(Buffer.of(0)));
      assert(!existsSync(join(db,'events.db')));
      writeFileSync(manifest,declared);
    }
    for(const data of [Buffer.alloc(0),Buffer.of(0,255,128),randomBytes(1048576)]) {
      for(const invoke of [...programs,async bytes=>String(await node.main(bytes))+'\n']) {
        const result=await invoke(data);
        rows++;
        assert.equal(result,String(source.includes('return row;')?rows:data.length)+'\n');
        const request=Buffer.alloc(8+data.length);
        request.writeBigInt64LE(BigInt(rows)); data.copy(request,8);
        assert.equal(run(helper,['regular',pkg,pkg,digest,store,'call-bytes','verify_bytes_blocking',String(request.length)],request,false,db),data.length+'\n');
      }
    }
  }
  console.log(rows+' committed rows independently reopened and verified across JS and '+targets.map(t=>t[1]).join(', '));
} finally {await budget.close();rmSync(tmp,{recursive:true,force:true});}

// Attach coverage only after successful execution. A missing target must
// never silently turn a filtered qualification into a family-wide pass.
const inventory=JSON.parse(readFileSync(new URL('./targets.json',import.meta.url)));
const measured=new Set(['atto-source.js',...targets.filter(t=>t[1]!=='compcert-preview').map(t=>'atto-source.'+t[1])]);
const names=new Set(inventory.map(t=>t.repository));
assert.equal(names.size,inventory.length);
for (const name of measured) assert(inventory.find(t=>t.repository===name)?.adapter);
const pending=inventory.filter(t=>!measured.has(t.repository)).map(t=>t.repository);
console.log(JSON.stringify({profile:'archive-session-v1',executed:[...measured],notExecuted:pending,
  bootstrap:measured.has('atto-source.atto')?['atto-source.atto']:[],
  emitterOnly:preview?['atto-source.compcert']:[],compiler}));
if (process.env.ATTO_REQUIRE_ALL==='1' && pending.length) process.exitCode=1;
