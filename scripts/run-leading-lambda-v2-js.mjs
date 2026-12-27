// Execute V2 targets using an exact clean JavaScript compiler checkout.
// Other routes require their own full-width value and typed trap adapters.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const [checkoutArg,head,tree]=process.argv.slice(2);
assert(checkoutArg&&/^[0-9a-f]{40}$/.test(head)&&/^[0-9a-f]{40}$/.test(tree),
  'usage: node scripts/run-leading-lambda-v2-js.mjs <checkout> <head> <tree>');
const checkout=resolve(checkoutArg);
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const bytes=readFileSync(join(root,'fixtures/leading-lambda-result-heads-v2/manifest.json'));
const manifest=JSON.parse(bytes);
const digest=b=>createHash('sha256').update(b).digest('hex');
function git(...args){
  const r=spawnSync('git',args,{cwd:checkout,encoding:'utf8',timeout:30000});
  assert.ifError(r.error);assert.equal(r.status,0,r.stderr);return r.stdout.trim();
}
function identity(){
  assert.equal(git('rev-parse','HEAD'),head);
  assert.equal(git('write-tree'),tree);
  assert.equal(git('status','--porcelain'),'');
}
identity();
assert.equal(manifest.schema,'leading-lambda-result-heads-v2-extension');
assert.equal(git('ls-files','--error-unmatch','src/compiler.mjs'),'src/compiler.mjs');
const {compile}=await import(pathToFileURL(join(checkout,'src/compiler.mjs')));
const rows=[];
for(const pair of manifest.pairs){
  assert.equal(pair.fixtures.length,2);
  for(const fixture of pair.fixtures){
    let observed,code;
    try {code=compile(fixture.source);}
    catch(error){
      assert(['CompileError','IntConstLambdaError'].includes(error.name),error);
      observed={compile:'reject',diagnostic:error.code??error.name,guest_artifact:false};
    }
    if(!observed){
      const artifactSha256=digest(code);
      const mod=await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(code));
      try{
        const result=mod.main();
        assert.equal(typeof result,'bigint','full-width signed i64 required');
        observed={compile:'accept',outcome:'return',value:result.toString(),artifactSha256};
      }catch(error){
        if(!(error instanceof RangeError)||!String(error.message).includes('E_OVERFLOW'))throw error;
        observed={compile:'accept',outcome:'trap',reason:'checked-i64-overflow',artifactSha256};
      }
    }
    const matches=Object.entries(pair.expected).every(([key,value])=>observed[key]===value);
    rows.push({id:fixture.id,sourceSha256:digest(fixture.source),expected:pair.expected,observed,matches});
  }
}
identity();
console.log(JSON.stringify({schema:'leading-lambda-result-heads-v2-js-receipt',head,tree,manifestSha256:digest(bytes),route:'generated Node ESM',rows,matches:rows.filter(r=>r.matches).length}));
if(rows.some(r=>!r.matches))process.exitCode=1;
