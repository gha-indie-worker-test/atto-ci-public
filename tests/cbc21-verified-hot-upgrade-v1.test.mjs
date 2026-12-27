import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkUpgrade } from '../scripts/cbc21-migrate-totality-v1.mjs';

const load = p => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const registry = load('../contracts/cbc21-verified-hot-upgrade-v1.json');
const parent = load('../contracts/cbc-agent-native-v1.json');
const fixtures = load('../fixtures/cbc21-verified-hot-upgrade-v1/migrate-totality-cases.json');

test('CBC21 registry: HU01..HU16 present, unique, NOT_EXECUTED, no guest claim', () => {
  assert.equal(registry.schema_version, 1);
  assert.equal(registry.status, 'PROPOSED');
  const ids = registry.cases.map(c => c.id);
  assert.deepEqual(ids, Array.from({ length: 16 }, (_, i) => 'HU' + String(i + 1).padStart(2, '0')));
  for (const c of registry.cases) {
    assert.equal(c.initiative, 'CBC21');
    assert.ok(['positive', 'negative'].includes(c.control));
    assert.ok(c.intent.trim() && c.expected.trim() && c.obligation.trim());
    assert.equal(c.status, 'NOT_EXECUTED');
  }
  assert.ok(registry.cases.some(c => c.control === 'positive'));
  assert.ok(registry.cases.some(c => c.control === 'negative'));
  for (const s of Object.values(registry.profiles)) assert.equal(s, 'NOT_EXECUTED');
  for (const f of ['old_heap_digest_before', 'old_heap_digest_after', 'run_url', 'executed_material_steps']) {
    assert.ok(registry.evidence_required.includes(f));
  }
});

test('CBC21 registry is additive: the CBC01..CBC20 parent registry is untouched', () => {
  assert.equal(parent.cases.length, 40);
  assert.ok(!parent.cases.some(c => c.initiative === 'CBC21'));
});

test('HU-M/HU-L2/HU-E1 reference oracle: every fixture yields exactly its expected codes', () => {
  assert.ok(fixtures.cases.length >= 10);
  for (const c of fixtures.cases) {
    const r = checkUpgrade(c.old, c.new, c.migration, c.admission);
    const codes = [...new Set(r.errors.map(e => e.code))].sort();
    assert.deepEqual(codes, [...c.expect].sort(), `${c.id}: ${JSON.stringify(r.errors)}`);
    assert.equal(r.ok, c.expect.length === 0, c.id);
  }
});

test('every negative fixture has a paired positive for the same HU case', () => {
  const hu = id => id.slice(0, 4);
  const pos = new Set(fixtures.cases.filter(c => c.expect.length === 0).map(c => hu(c.id)));
  for (const c of fixtures.cases.filter(c => c.expect.length > 0)) {
    // HU03/HU05/HU06 positives are covered by HU02-P / HU04-P-move (complete, linear-preserving, pure).
    const covering = { HU03: 'HU02', HU05: 'HU04', HU06: 'HU02' }[hu(c.id)] ?? hu(c.id);
    assert.ok(pos.has(covering), `${c.id} lacks paired positive ${covering}`);
  }
});

test('oracle defects are detected (mutation controls)', () => {
  // A defective oracle that ignores linearity would accept HU04-N; ours must not.
  const hu04 = fixtures.cases.find(c => c.id === 'HU04-N');
  const naive = (o, n, m) => ({ ok: n.fields.every(f => m.assign?.[f.name]) });
  assert.equal(naive(hu04.old, hu04.new, hu04.migration).ok, true);
  assert.equal(checkUpgrade(hu04.old, hu04.new, hu04.migration).ok, false);
  // A defective oracle that counts moves without linearity would accept HU05-N.
  const hu05 = fixtures.cases.find(c => c.id === 'HU05-N');
  assert.equal(naive(hu05.old, hu05.new, hu05.migration).ok, true);
  assert.equal(checkUpgrade(hu05.old, hu05.new, hu05.migration).ok, false);
});

test('ambiguous descriptors, unproved effects and linearity changes fail closed', () => {
  const linear = {name:'a', type:'Socket', linear:true};
  const old = {fields:[linear]};
  const move = {assign:{a:{from:'a'}}};
  for (const [o,n,m] of [
    [{fields:[linear,linear]},old,move],
    [old,{fields:[linear,linear]},move],
    [old,{fields:[{...linear,linear:'true'}]},move],
    [old,{fields:[{...linear,linear:false}]},move],
    [{fields:[{...linear,linear:false}]},old,move],
    [old,old,{...move,effects:['unproved-effect']}],
    [old,old,{assign:[{from:'a'}]}],
    [old,old,{assign:{a:42}}],
    [old,{fields:[]},{drop:{a:null}}],
  ]) assert.equal(checkUpgrade(o,n,m).ok,false);
  assert.equal(checkUpgrade(old,old,move).ok,true);
});

test('bounded linear-state conservation oracle: all two-resource descriptor mappings', () => {
  const old = {fields:['a','b'].map(name=>({name,type:'Resource',linear:true}))};
  const choices = ['a','b','default'];
  let cases=0, admitted=0;
  for (let n=0;n<=2;n++) {
    for (let mapping=0;mapping<choices.length**n;mapping++) {
      for (let mask=0;mask<4;mask++) {
        const fields=Array.from({length:n},(_,i)=>({name:'next'+i,type:'Resource',linear:true}));
        const assign={}, drop={};
        let encoded=mapping;
        const census={a:0,b:0};
        let valid=true;
        for (const field of fields) {
          const choice=choices[encoded%choices.length];encoded=Math.floor(encoded/choices.length);
          if(choice==='default'){assign[field.name]={default:null};valid=false;}
          else {assign[field.name]={from:choice};census[choice]++;}
        }
        for (const [i,name] of ['a','b'].entries()) if(mask&(1<<i)){
          drop[name]={cleanup:'authorized'};census[name]++;
        }
        valid=valid&&census.a===1&&census.b===1;
        const result=checkUpgrade(old,{fields},{assign,drop});
        assert.equal(result.ok,valid,JSON.stringify({fields,assign,drop,result}));
        cases++;if(valid)admitted++;
      }
    }
  }
  assert.equal(cases,52);
  assert.equal(admitted,5);
});
