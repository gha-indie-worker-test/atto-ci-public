// Real compiler diagnostic + independent checker + actual Wasm guest.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const compiler=resolve(process.argv[2]??'');
const here=dirname(fileURLToPath(import.meta.url));
const checker=resolve(here,'../../bin/verify_checked_new_diagnostic.py');
const work=mkdtempSync(join(tmpdir(),'atto-partial-fixtures-'));
const expectations=[['adjacent',1,0],['scalar-gap',1,0],['block-barrier',0,0],['scalar-only',0,0],['return',0,1],['move-return',0,1],['move-barrier',0,0]];
try{
  for(const [name,retains,returns] of expectations){
    const src=join(here,name+'.atto'), unit='fixtures/'+name+'.atto';
    const receipt=join(work,name+'.json'), guest=join(work,name+'.wasm');
    const raw=execFileSync(compiler,['--escape-new-seed-v1',src,unit],{timeout:30000});
    writeFileSync(receipt,raw);
    execFileSync(compiler,[src,'-o',guest],{timeout:30000});
    const got=JSON.parse(execFileSync('python3',[checker,'--receipt',receipt,'--source',src,'--guest',guest,'--unit',unit],{timeout:30000,encoding:'utf8'}));
    assert.equal(got.coverage,'partial');
    assert.equal(got.placement_authorized,false);
    assert.equal(got.unknown,got.sites);
    assert.equal(got.retains,retains,name);
    assert.equal(got.observed_return_reachable,returns,name);
    if(name==='scalar-only')assert.equal(got.sites,0);
    if(name.startsWith('move-'))assert.equal(got.sites,1);
    const instance=new WebAssembly.Instance(new WebAssembly.Module(readFileSync(guest)),{});
    assert.equal(instance.exports.main(),42n,name);
    assert.equal(instance.exports.panic_code.value,0,name);
    console.log('CHECKED_NEW_FIXTURE_PASS '+name);
  }
  console.log('CHECKED_NEW_SHARED_PASS guests=7 partial=7 retain=2 return=2 barriers=2 empty=1');
}finally{rmSync(work,{recursive:true,force:true});}
