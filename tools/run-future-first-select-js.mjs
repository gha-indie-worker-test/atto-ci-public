// Diagnostic only: actual CLI -> ESM in explicitly selected ready-only profile.
// Shared classifier prevents unsupported positives or generic parser rejection
// from promoting any full backend status. The registry source is unmodified.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {classify} from './run-future-first-select-rust.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
// Accept only exact diagnostic categories at the compiler-owned prefix.
// A generic parse failure or a missing positive control is not evidence.
export function classifyJs(c, observed, control) {
  const basic=classify(c,observed,control);
  if(basic!=='rejected_needs_diagnostic_review')return basic;
  const diagnostics={
    'Future-to-value': /^E_COUNTED_READY_PROFILE: Future-to-value:/,
    'unused-select-future': /^E_COUNTED_READY_PROFILE: unused-select-future:/,
    'incompatible-arm-result': /^E_COUNTED_READY_PROFILE: incompatible-arm-result:/,
    'retired-nb-select': /^E_COUNTED_READY_PROFILE: retired nb select;/
  };
  const pattern=Object.hasOwn(diagnostics,c.expect.reject)?diagnostics[c.expect.reject]:null;
  return pattern?.test(observed.diagnostic??'')?'rejected_expected_diagnostic':basic;
}

const executeScript=`
const {main}=await import(process.argv[1]);
if(typeof main!=='function')throw Error('missing emitted main');
const result=await main();
if(typeof result!=='bigint'||result<-2147483648n||result>2147483647n)throw Error('invalid guest result');
process.stdout.write(JSON.stringify({value:Number(result)}));
`;
export function runJsCorpus(compiler,reg){
  assert.equal(reg.contract,'future-first-select-v1');
  assert.equal(reg.cases.length,12);
  const root=dirname(dirname(compiler));
  const dir=mkdtempSync(join(root,'.future-first-exact-'));
  try{
    const cases=reg.cases.map((c,i)=>{
      const input=join(dir,'case'+i+'.atto'),output=join(dir,'case'+i+'.mjs');
      writeFileSync(input,c.source,'utf8');
      const r=spawnSync(process.execPath,[compiler,'--counted-ready-v1',input,'--out='+output],{cwd:root,encoding:'utf8',timeout:30000});
      assert.ifError(r.error);assert.equal(r.signal,null,c.id);
      let observed;
      if(r.status===1){
        assert.ok(!existsSync(output),c.id+' rejected but emitted guest');
        assert.ok(r.stderr.trim(),c.id+' missing diagnostic');
        observed={kind:'rejected',diagnostic:r.stderr.trim()};
      }else{
        assert.equal(r.status,0,c.id+' compiler failure: '+r.stderr);
        const guest_sha256=sha(readFileSync(output));
        if(c.expect.reject!==undefined)observed={kind:'emitted',guest_sha256};
        else{
          const guest=spawnSync(process.execPath,['--input-type=module','-e',executeScript,pathToFileURL(output).href],{cwd:root,encoding:'utf8',timeout:30000});
          assert.ifError(guest.error);assert.equal(guest.signal,null,c.id);
          assert.equal(guest.status,0,c.id+' guest failure: '+guest.stderr);
          assert.equal(guest.stderr,'',c.id+' unexpected guest stderr');
          const {value}=JSON.parse(guest.stdout);
          // Here panic=0 denotes actual successful ESM completion, not a Wasm ABI register.
          observed={kind:'executed',value,panic:0,abi:'esm-ready-only',guest_sha256};
        }
      }
      return {id:c.id,paired_control:c.paired_control??null,source_sha256:sha(c.source),observed};
    });
    const byId=new Map(cases.map(c=>[c.id,c]));
    for(const c of reg.cases.filter(c=>c.expect.exit!==undefined)){
      const r=byId.get(c.id);r.status=classify(c,r.observed,null);
    }
    for(const c of reg.cases.filter(c=>c.expect.reject!==undefined)){
      const r=byId.get(c.id);r.status=classifyJs(c,r.observed,byId.get(c.paired_control)?.status);
    }
    return {contract:reg.contract,scope:'exact-source-js-ready-only-diagnostic-not-full-parity',cases};
  }finally{rmSync(dir,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  assert.ok(process.argv[2],'usage: node tools/run-future-first-select-js.mjs /path/to/bin/oreslang-jsc.mjs');
  const reg=JSON.parse(readFileSync(new URL('../contracts/future-first-select-v1.json',import.meta.url),'utf8'));
  const receipt=runJsCorpus(resolve(process.argv[2]),reg);
  console.log(JSON.stringify(receipt,null,2));
  if(receipt.cases.some(r=>['positive_failed','negative_not_rejected'].includes(r.status)))process.exitCode=1;
}
