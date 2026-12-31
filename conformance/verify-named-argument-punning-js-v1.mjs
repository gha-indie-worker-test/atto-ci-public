// JS program-v2 restricted executable slice; other fixtures remain targets.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const registry=JSON.parse(readFileSync(new URL('./named-argument-punning-v1.json',import.meta.url),'utf8'));
assert.equal(registry.schema,'atto.named-argument-punning-v1');
assert.equal(registry.status,'TARGET_NOT_EXECUTED');
assert.ok(Array.isArray(registry.cases)&&registry.cases.length>=41);
const cases=new Map();
for(const item of registry.cases){
  assert.match(item.id,/^[a-z0-9-]+$/);
  assert.ok(!cases.has(item.id),'duplicate ID '+item.id);
  assert.ok(typeof item.source==='string'&&item.source.length>0);
  if(item.expected.kind==='return-i64')assert.match(item.expected.decimal,/^-?\d+$/);
  else {assert.match(item.expected.kind,/^(semantic-rejection|semantic-or-syntax-rejection)$/);assert.equal(item.expected.artifact,false);assert.ok(item.expected.category);}
  cases.set(item.id,item);
}
const positive=['scalar-0','scalar-1','scalar-2','scalar-3','scalar-4','nested',
 'pair-derived-renamed','pair-original-example','pair-alias','pair-val-alias','pair-lexical-mixed',
 'pair-positional-prefix','pair-explicit-mixed','pair-repeated-payload','pair-factory-key'];
const negative={
 'duplicate':'duplicate argument binding',
 'positional-collision':'duplicate argument binding',
 'unknown-label':'unknown named argument',
 'positional-after':'positional argument cannot follow',
 'expression-pun':'requires a single identifier',
 'member-pun':'requires a single identifier',
 'literal-pun':'requires a single identifier',
 'empty-pun':'requires a single identifier',
 'unbound-lexical':'unresolved identifier',
 'pair-duplicate-explicit':'duplicate argument binding',
 'pair-duplicate-pun':'duplicate argument binding',
 'pair-positional-collision':'duplicate argument binding',
 'pair-unknown-key':'unknown named argument',
 'pair-const-alias-runtime':'valid const provenance',
 'pair-invalid-key':'invalid or reserved Pair binding/key'
};
const selected=[...positive,...Object.keys(negative)];
assert.equal(new Set(selected).size,selected.length);
for(const id of selected)assert.ok(cases.has(id),'missing required case '+id);
for(const id of positive)assert.equal(cases.get(id).expected.kind,'return-i64');
for(const id of Object.keys(negative))assert.equal(cases.get(id).expected.artifact,false);
if(process.argv[2]==='--validate-only'){
  console.log(JSON.stringify({status:'HOST_REGISTRY_VALIDATED_NOT_GUEST',cases:cases.size,requiredJsCases:selected.length}));
}else{
  assert.equal(process.argv.length,3,'provide exact-head JS compiler checkout directory');
  const compiler=await import(pathToFileURL(resolve(process.argv[2],'src/program-v2.mjs')).href);
  const results=[];
  for(const id of positive){
    const c=cases.get(id), esm=compiler.compileProgramV2(c.source);
    const guest=await import('data:text/javascript;base64,'+Buffer.from(esm).toString('base64'));
    assert.equal(guest.main(),BigInt(c.expected.decimal),id);
    results.push({id,status:'EXECUTED_MATCH'});
  }
  for(const [id,diagnostic] of Object.entries(negative)){
    const c=cases.get(id);
    assert.throws(()=>compiler.compileProgramV2(c.source),e=>String(e).includes(diagnostic),id);
    results.push({id,status:'EXPECTED_REJECTION_NO_ARTIFACT'});
  }
  for(const id of cases.keys())if(!selected.includes(id))results.push({id,status:'TARGET_NOT_EXECUTED'});
  console.log(JSON.stringify({profile:'js-program-v2-immutable-pair-int',positive:positive.length,rejected:Object.keys(negative).length,unexecuted:cases.size-selected.length,results}));
}
