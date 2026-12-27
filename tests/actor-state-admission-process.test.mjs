// Host harness self-test. The subprocess below is NOT an Atto compiler;
// its receipts are deliberately discarded and must never qualify a backend.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { extractDiagnosticCodes } from './actor-state-admission-result.mjs';
const root = fileURLToPath(new URL('..',import.meta.url));
const registry = JSON.parse(readFileSync(join(root,'contracts/actor-attached-state-v1.json'),'utf8'));
const expected = Object.fromEntries(registry.required_cases.filter(c=>c.kind==='fail').map(c=>[c.id,'E_EXPECTED']));
const stub = `import {writeFileSync,mkdirSync,symlinkSync} from 'node:fs';
const [source,artifact,mode] = process.argv.slice(2);
if(source.includes('/pass/')){
  writeFileSync(artifact,'HOST_SELFTEST_NOT_GUEST');
  if(mode==='positive-error')console.error('E_WRONG');
  process.exit(0);
}
if(mode==='empty')writeFileSync(artifact,'');
if(mode==='dir')mkdirSync(artifact);
if(mode==='symlink')symlinkSync(artifact+'.missing',artifact);
if(mode==='ambiguous')console.error('E_EXPECTED E_WRONG');
else if(mode==='unsupported')console.error('E_UNSUPPORTED');
else if(mode==='wrong')console.error('E_WRONG');
else console.error('E_EXPECTED E_EXPECTED');
process.exit(1);`;
test('process admission rejects ambiguous codes, spurious outputs and unsupported cases', () => {
  const temp=mkdtempSync(join(tmpdir(),'actor-state-harness-test-'));
  try {
    const script=join(temp,'stub.mjs');writeFileSync(script,stub);
    for(const [mode,want] of [['clean','COMPILER_ONLY'],['ambiguous','INCOMPLETE'],['unsupported','UNSUPPORTED'],['wrong','INCOMPLETE'],['empty','FAILED'],['dir','FAILED'],['symlink','FAILED'],['positive-error','FAILED']]){
      const p=spawnSync(process.execPath,[join(root,'tests/actor-attached-state-compiler.mjs')],{
        encoding:'utf8',timeout:45000,env:{...process.env,ATTO_ACTOR_STATE_BACKEND:'atto-source.js',
          ATTO_COMPILER_BIN:process.execPath,ATTO_SOURCE_SHA:'0'.repeat(40),
          ATTO_COMPILER_ARGS_JSON:JSON.stringify([script,'{source}','{artifact}',mode]),
          ATTO_EXPECT_DIAGNOSTICS_JSON:JSON.stringify(expected)}
      });
      assert.equal(p.error,undefined,p.stderr);
      assert.equal(p.status,want==='COMPILER_ONLY'?0:1,p.stderr);
      const line=p.stdout.split('\n').find(x=>x.startsWith('ATTO_ACTOR_ATTACHED_STATE_RECEIPT='));
      assert.ok(line,p.stdout+p.stderr);
      const receipt=JSON.parse(line.split('=',2)[1]);
      assert.equal(receipt.result,want,mode);
      assert.equal(receipt.results.length,registry.required_cases.length);
      if(mode==='ambiguous')for(const row of receipt.results.filter(x=>x.kind==='fail')){
        assert.deepEqual(row.diagnostic_codes,['E_EXPECTED','E_WRONG']);
        assert.equal(row.diagnostic,null);
      }
      if(['empty','dir','symlink'].includes(mode))for(const row of receipt.results.filter(x=>x.kind==='fail')){
        assert.equal(row.artifact_emitted,true);
        assert.equal(row.status,'FAILED');
      }
    }
    console.log('ACTOR_STATE_HARNESS_SELFTEST_PASS modes=8 HOST_ONLY');
  } finally {rmSync(temp,{recursive:true,force:true});}
});
test('distinct diagnostic codes are deterministic and duplicate occurrences are not ambiguous',()=>{
  assert.deepEqual(extractDiagnosticCodes('E_Z\nE_A E_Z xE_FAKE E_1'),['E_A','E_Z']);
});
