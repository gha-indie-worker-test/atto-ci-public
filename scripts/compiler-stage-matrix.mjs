#!/usr/bin/env node
// Advisory stage inventory. No claim here authenticates or certifies a run.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export const backends = Object.freeze('atto cranelift forge hdl java js llvm mini net realtime rs rust wasm wasmtime'.split(' '));
export const stages = Object.freeze('parsing type_checking ownership_verification ir code_generation runtime_execution optimization aot_compilation'.split(' '));
const extra = 'core-option core-result core-tuples-records core-iterators core-ranges core-comparison core-checked-arithmetic core-errors core-symbols alloc-vec alloc-string alloc-hash-map alloc-hash-set alloc-ring-buffer alloc-linked-queue alloc-immutable-collections alloc-arena-collections alloc-owned-buffer std-channels std-streams std-logging std-serialization std-networking std-processes std-timers std-filesystem hir-mir-export differential-testing'.split(' ');
const sha = /^[0-9a-f]{40}$/;
const id = /^[a-z][a-z0-9_-]*$/;
const fail = msg => { throw new Error('E_STAGE_MATRIX: '+msg); };
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (x, keys) => object(x) && Object.keys(x).sort().join(',') === keys.slice().sort().join(',');
export function featuresFromInventory(tsv) {
  const rows = tsv.split(/\r?\n/).filter(x=>x.trim() && !x.startsWith('#'));
  if (rows.shift()?.split('\t')[0] !== 'feature_id') fail('invalid AOT inventory header');
  const ids = rows.map(x=>x.split('\t')[0]);
  if (!ids.length || ids.some(x=>!id.test(x)) || new Set(ids).size !== ids.length) fail('invalid feature inventory');
  return [...new Set([...ids,...extra])].sort();
}
export function buildMatrix(features, manifests) {
  if (!Array.isArray(features) || !features.length || features.some(x=>typeof x!=='string'||!id.test(x)) || new Set(features).size!==features.length) fail('invalid feature set');
  if (!Array.isArray(manifests)) fail('manifest array required');
  const profiles = new Map();
  for (const m of manifests) {
    if (!exact(m,['schema','backend','target','compiler_sha','compiler_tree','claims']) || m.schema!=='atto.compiler-stage-claims.v1' || !backends.includes(m.backend) || typeof m.target!=='string' || !id.test(m.target) || m.target==='unreported' || typeof m.compiler_sha!=='string'||!sha.test(m.compiler_sha)||typeof m.compiler_tree!=='string'||!sha.test(m.compiler_tree)||!Array.isArray(m.claims)) fail('invalid manifest');
    const key = m.backend+'/'+m.target;
    if (profiles.has(key)) fail('duplicate backend/target');
    const claims = new Map();
    for (const c of m.claims) {
      if (!exact(c,['feature','stage','status','evidence']) || !features.includes(c.feature) || !stages.includes(c.stage) || !['not_executed','passed','failed','unsupported'].includes(c.status)) fail('invalid claim');
      const ck = c.feature+'/'+c.stage;
      if (claims.has(ck)) fail('duplicate stage claim');
      if (c.status==='not_executed') {
        if (c.evidence!==null) fail('unexecuted claim must have no receipt');
      } else {
        const e=c.evidence;
        if (!exact(e,['kind','compiler_sha','compiler_tree','fixture_blob','run_url','job_id','step','executed_cases']) || e.kind!==c.stage || e.compiler_sha!==m.compiler_sha || e.compiler_tree!==m.compiler_tree || typeof e.fixture_blob!=='string'||!sha.test(e.fixture_blob)||typeof e.run_url!=='string'||!new RegExp('^https://github[.]com/atto-lang/atto-source[.]'+m.backend+'/actions/runs/[1-9][0-9]*$').test(e.run_url)||!Number.isSafeInteger(e.job_id)||e.job_id<=0||typeof e.step!=='string'||!e.step.trim()||!Number.isSafeInteger(e.executed_cases)||e.executed_cases<=0) fail('missing or mismatched stage receipt metadata');
      }
      claims.set(ck,c);
    }
    profiles.set(key,{m,claims});
  }
  const rows=[];
  for(const backend of backends) {
    const found=[...profiles.values()].filter(x=>x.m.backend===backend).sort((a,b)=>a.m.target.localeCompare(b.m.target));
    for(const p of found.length?found:[null]) for(const feature of [...features].sort()) for(const stage of stages) {
      const c=p?.claims.get(feature+'/'+stage);
      rows.push({backend,target:p?.m.target??'unreported',compiler_sha:p?.m.compiler_sha??null,compiler_tree:p?.m.compiler_tree??null,feature,stage,status:!c?'not_declared':c.status==='not_executed'?c.status:'reported_'+c.status,evidence:c?.evidence??null});
    }
  }
  const counts=Object.create(null);
  for(const row of rows) counts[row.status]=(counts[row.status]??0)+1;
  return {schema:'atto.compiler-stage-matrix.v1',certification:'NOT_CERTIFIED',counts,rows};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url) {
  try {
    const args=process.argv.slice(2);
    const strict=args[0]==='--require-declarations';
    if(strict) args.shift();
    const inventory=readFileSync(new URL('../conformance/full-aot-feature-inventory-v1.tsv',import.meta.url),'utf8');
    const report=buildMatrix(featuresFromInventory(inventory),args.map(p=>JSON.parse(readFileSync(p,'utf8'))));
    console.log(JSON.stringify(report,null,2));
    if(strict && (report.counts.not_declared??0)>0) process.exitCode=1;
  } catch(e) { console.error(e.message); process.exitCode=2; }
}
