import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

const runner=fileURLToPath(new URL('../bin/check-file-session.mjs',import.meta.url));
for(const [name,body,pattern] of [
  ['generic denial',"console.error('E_PROTOCOL_RUNTIME_UNSUPPORTED');process.exit(1)",/RESULT rs 0 18 0/],
  ['conflicting diagnostics',"console.error('E_OTHER E_PROTOCOL_CFG_UNSUPPORTED');process.exit(1)",/RESULT rs 0 0 18/],
  ['unexpected emission',"require('node:fs').writeFileSync('out.wasm','');process.exit(1)",/out.wasm/],
  ['successful exit',"process.exit(0)",/AssertionError/],
  ['wrong diagnostic',"console.error('E_PROTOCOL_STATE');process.exit(1)",/RESULT rs 2 0 16/]
]){
  test('diagnostic gate rejects '+name,()=>{
    const dir=mkdtempSync(join(tmpdir(),'session-test-'));
    try {
      const fake=join(dir,'fake.cjs');
      writeFileSync(fake,'#!/usr/bin/env node\n'+body,{mode:0o700});
      const result=spawnSync(process.execPath,[runner,'rs',fake],{encoding:'utf8',timeout:30000});
      assert.equal(result.status,1);
      assert.match(result.stdout+result.stderr,pattern);
    } finally { rmSync(dir,{recursive:true,force:true}); }
  });
}
