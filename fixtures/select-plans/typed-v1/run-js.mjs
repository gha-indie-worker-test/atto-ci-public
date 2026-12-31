// Run from a checked-out JS backend with this corpus mounted read-only.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('.',import.meta.url));
const cases=JSON.parse(readFileSync(join(root,'cases.json'),'utf8'));
assert.equal(new Set(cases.map(c=>c.name)).size,22);
assert.equal(cases.length,22);
const temp=mkdtempSync(resolve('.typed-select-'));
let run=0, rejected=0;
try {
  for(const c of cases) {
    assert.match(c.name,/^[a-z0-9-]+$/);
    const out=join(temp,c.name+'.mjs');
    const r=spawnSync(process.execPath,['bin/oreslang-jsc.mjs','--live-select-v1',
      join(root,c.name+'.atto'),'--out='+out],{encoding:'utf8',timeout:15000});
    assert.ifError(r.error);
    assert.equal(r.signal,null);
    if(c.reject) {
      assert.notEqual(r.status,0,c.name);
      assert(r.stderr.includes('E_LIVE_SELECT_PROFILE')&&r.stderr.includes(c.reject),r.stderr);
      assert(!existsSync(out),c.name);
      rejected++;
    } else {
      assert.equal(r.status,0,r.stderr);
      const guest=spawnSync(process.execPath,['--input-type=module','-e',
        "import {pathToFileURL} from 'node:url'; const {main}=await import(pathToFileURL(process.argv[1])); const value=await main(); if(typeof value!=='bigint') throw Error('wrong result type'); console.log(value.toString());",out],
        {encoding:'utf8',timeout:5000});
      assert.ifError(guest.error);
      assert.equal(guest.status,0,c.name+' '+guest.stderr);
      assert.equal(guest.stdout.trim(),String(c.value),c.name);
      run++;
    }
  }
  assert.equal(run,9);
  assert.equal(rejected,13);
  console.log('TYPED_SELECT_JS_PASS guests=9 rejected=13');
} finally {rmSync(temp,{recursive:true,force:true});}
