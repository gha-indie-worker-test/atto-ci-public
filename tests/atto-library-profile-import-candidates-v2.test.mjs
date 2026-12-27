import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=p=>readFileSync(root+p);
const m=JSON.parse(read('contracts/atto-library-profile-import-candidates-v2.json'));
const ids=['atto','cranelift','forge','hdl','java','js','llvm','mini','net','realtime','rs','rust','wasm','wasmtime'];
const caseIds=['identity-typed','identity-unused','identity-unimported','identity-wrong-arity','identity-duplicate','identity-collision','mini-deploy-excluded','mini-timeseries-excluded','mini-actor-excluded'];
function validate(c) {
  assert.equal(c.schema,'atto.library-profile-import-candidates.v2');
  assert.equal(c.status,'NOT_EXECUTED');
  assert.deepEqual(c.backends,ids.map(backend=>({backend,execution:'NOT_EXECUTED',artifact:'NOT_VERIFIED'})));
  assert.deepEqual(c.cases.map(x=>x.id),caseIds);
  assert.equal(new Set(c.cases.map(x=>x.file)).size,caseIds.length);
  for(const [i,v] of c.cases.entries()){
    assert.equal(v.file,'fixtures/atto-library-profiles/v2/'+v.id+'.atto');
    assert.equal(v.scope,i>=6?'mini_only':'all_applicable');
    assert.equal(v.expected,i<2?'EXECUTE_RETURN_42':'REJECT_NO_ARTIFACT');
    const bytes=read(v.file);
    assert.ok(bytes.length>0 && bytes.at(-1)===10 && !bytes.includes(13) && !bytes.includes(0));
    assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),v.gitBlob);
  }
  assert.equal(c.cases[1].aotOptimization,'IF_REACHABILITY_PRUNING_CLAIMED_IDENTITY_BODY_ABSENT');
  assert.equal(c.canonicalSource.pinStatus,'MERGED_COMMON_SOURCE');
  assert.ok(c.requiredEvidence.includes('real_compiled_guest_execution'));
  assert.ok(c.requiredEvidence.includes('real_negative_no_artifact'));
  assert.ok(c.requiredEvidence.includes('independent_symbol_or_link_map_for_pruning_claim'));
}
test('versioned matrix preserves all 14 backend identities and fail-closed evidence',()=>validate(m));
test('reject evidence upgrades, missing targets, relaxed Mini exclusions and missing negative evidence',()=>{
  for(const mutate of [
    x=>x.backends[7].execution='PASSED',
    x=>x.backends.pop(),
    x=>x.cases[6].expected='EXECUTE_RETURN_42',
    x=>x.cases[6].scope='all_applicable',
    x=>x.requiredEvidence=x.requiredEvidence.filter(e=>e!=='real_negative_no_artifact'),
    x=>x.canonicalSource.pinStatus='UNVERIFIED',
    x=>x.cases[0].gitBlob='0'.repeat(40),
  ]){const copy=structuredClone(m);mutate(copy);assert.throws(()=>validate(copy));}
});
test('canonical identity source and backend profile pin match actual immutable Git objects',()=>{
  const up=process.env.ATTO_COMMON_SOURCE;
  assert.ok(up,'ATTO_COMMON_SOURCE required; cannot skip source verification');
  const git=(...args)=>execFileSync('git',['-C',up,...args],{env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1'}});
  const p=m.canonicalSource;
  assert.equal(git('rev-parse','HEAD').toString().trim(),p.revision);
  assert.equal(git('rev-parse','HEAD^{tree}').toString().trim(),p.tree);
  const bytes=git('show',p.revision+':'+p.path);
  assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),p.gitBlob);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),p.sha256);
  assert.match(bytes.toString(),/^pub fnc identity\(int value\) -> int/);
  const profiles=git('show',p.revision+':contracts/stdlib-profiles-v1/backends.tsv').toString().trim().split('\n').slice(1).map(l=>l.split('\t')[0]);
  assert.deepEqual(profiles,ids);
  const catalog=new Map(git('show',p.revision+':contracts/stdlib-profiles-v1/modules.tsv').toString().trim().split('\n').slice(1).map(l=>{const a=l.split('\t');return[a[0],a[3]];}));
  assert.equal(catalog.get(p.path),'general');
  assert.equal(catalog.get('stdlib/core/deploy_route.atto'),'hot_deployment');
  assert.equal(catalog.get('stdlib/core/timeseries_bounds.atto'),'time_series');
  assert.equal(catalog.get('stdlib/std/deployment.atto'),'actors,hot_deployment');
});
