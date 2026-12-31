import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve, sep} from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
const registry = JSON.parse(await readFile(new URL('../contracts/susp-effect-alias-v1.json',import.meta.url),'utf8'));
function validateSuspRegistry(r){
 const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);const require=(b,m)=>{if(!b)throw Error(m)};
 require(r.schema==="atto.susp-effect-alias.v1"&&r.version===1&&r.canonical==="susp","schema or canonical");
 require(equal(r.aliases,["susp","suspends","⧖","∂"]),"alias set");
 require(equal(r.forbidden_aliases,["#","▽"])&&r.effect_identity.includes("distinct"),"forbidden or effect identity");
 require(r.status==="FOUR_ALIAS_CONTRACT_CANDIDATE_NOT_EXECUTED","status");
 const expectedBackends=["rs-browser","java","llvm","net","wasm-independent","forge","cranelift","js","hdl","atto","realtime"];
 require(equal(Object.keys(r.backend_status).sort(),expectedBackends.sort())&&Object.values(r.backend_status).every(s=>s==="NOT_EXECUTED"),"uncertified backend");
 const expectedIds=["await_short","await_long","class_and_type_parse","generator_effect_parse","generator_long_effect_parse","await_unmarked","pure_susp","duplicate_marker","direct_suspend_lambda","not_a_callable_type","await_hourglass","await_partial","unicode_class_and_type_parse","generator_hourglass_parse","generator_partial_parse","duplicate_symbol_markers","duplicate_mixed_marker","pure_hourglass","pure_partial","lookalike_triangle","unicode_trivia_and_word_boundary"];
 require(equal(r.required_cases.map(c=>c.id).sort(),expectedIds.sort()),"case inventory");
 for(const c of r.required_cases){
  require(["pass","fail"].includes(c.kind)&&["frontend_parse","parse","compile","guest_jspsi"].includes(c.stage),"invalid stage");
  require(c.path===`fixtures/susp/${c.kind}/${c.id}.atto`,"fixture path");
  if(c.id==="lookalike_triangle")require(c.kind==="fail"&&c.stage==="parse"&&c.expected_diagnostic?.positioned===true&&c.expected_diagnostic?.no_guest_artifact===true&&equal(c.expected_diagnostic?.categories,["lexical","syntax"]),"lookalike rejection oracle");
  else if(c.kind==="fail")require(/^E_[A-Z_]+$/.test(c.expected_error),"missing diagnostic");
  if(c.stage==="guest_jspsi")require(c.kind==="pass"&&c.expected_result===42&&c.expected_explicit_suspensions_min===0&&!Object.hasOwn(c,'expected_yields_min'),"suspension execution oracle");
 }
 require(r.focused_evidence.scope.includes("historical two-spelling subset only")&&r.focused_evidence.scope.includes("not been individually executed")&&r.focused_evidence.mirrored_source_test_blob_count>0&&r.evidence_rule.includes("Zero-step workflows are NOT_EXECUTED"),"historical evidence scope");
 return r.required_cases.length;
}
test('four canonical-equivalent spellings and exact unexecuted backend inventory',()=>assert.equal(validateSuspRegistry(registry),21));
test('negative controls reject missing aliases, fixtures, diagnostics and false promotion',()=>{
 const mutations=[r=>r.aliases.pop(),
r=>r.aliases[2]="▽",
r=>r.backend_status["rs-browser"]="FOCUSED_PASS",
r=>delete r.backend_status.llvm,
r=>r.required_cases.pop(),
r=>r.required_cases.find(c=>c.id==="lookalike_triangle").expected_diagnostic.positioned=false,
r=>r.required_cases.find(c=>c.id==="await_hourglass").expected_explicit_suspensions_min=1,
r=>r.required_cases.find(c=>c.id==="pure_partial").expected_error=""];
 for(const m of mutations){const x=structuredClone(registry);m(x);assert.throws(()=>validateSuspRegistry(x));}
});
test('all required positive and negative fixtures exist and are nonempty',async() => {
  const ids = new Set();
  for (const c of registry.required_cases) {
    assert.ok(!ids.has(c.id),'duplicate case: '+c.id);
    ids.add(c.id);
    assert.ok(['pass','fail'].includes(c.kind));
    assert.ok(['frontend_parse','parse','compile','guest_jspsi'].includes(c.stage));
    if (c.kind === 'fail') {
      if (c.id === 'lookalike_triangle') {
        assert.equal(c.stage,'parse');
        assert.equal(c.expected_error,undefined);
        assert.match(c.note,/positioned lexical or syntax diagnostic; no guest artifact/);
      } else assert.match(c.expected_error,/^E_[A-Z_]+$/);
    }
    const full=resolve(root,c.path);
    assert.ok(full.startsWith(root+sep),'no escaping fixture path');
    const text=await readFile(full,'utf8');
    assert.ok(text.includes('fnc'),'fixture must declare a callable');
    assert.ok(text.trim().length>25);
  }
  assert.equal(ids.size,21);
  for (const id of ['await_short','await_long','await_hourglass','await_partial',
    'duplicate_symbol_markers','duplicate_mixed_marker','pure_hourglass','pure_partial',
    'lookalike_triangle','unicode_trivia_and_word_boundary']) assert.ok(ids.has(id),id);
});
test('unverified backends cannot be presented as passing', () => {
  for (const [name,status] of Object.entries(registry.backend_status)) {
    assert.equal(status,'NOT_EXECUTED',name);
  }
  assert.equal(registry.backend_status['rs-browser'],'NOT_EXECUTED');
  assert.match(registry.status,/NOT_EXECUTED$/);
  assert.match(registry.focused_evidence.scope,/historical two-spelling subset only/);
  assert.match(registry.focused_evidence.scope,/not been individually executed/);
  assert.ok(registry.focused_evidence.mirrored_source_test_blob_count>0);
});

test('all four suspending generator fixture spellings change only the marker',async()=>{
 const pairs=[['generator_effect_parse','susp'],['generator_long_effect_parse','suspends'],['generator_hourglass_parse','⧖'],['generator_partial_parse','∂']];
 const sources=await Promise.all(pairs.map(async ([id,marker])=>{
  const text=(await readFile(resolve(root,'fixtures/susp/pass/'+id+'.atto'),'utf8')).split('\n').filter(line=>!line.trimStart().startsWith('//')).join('\n');
  assert.ok(text.includes('pub '+marker+' fnc *gen'),id);
  return text.replace('pub '+marker+' fnc *gen','pub susp fnc *gen').replace(/\{\s*yield 42;\s*\}/g,'{ yield 42; }');
 }));
 for(const source of sources)assert.equal(source,sources[0]);
});

function validateInventory(r) {
 const need=(ok,message)=>{if(!ok)throw new Error(message)};
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const backends=['rs-browser','java','llvm','net','wasm-independent','forge','cranelift','js','hdl','atto','realtime'];
 const cases={
 await_short:['pass','guest_jspsi'],await_long:['pass','guest_jspsi'],class_and_type_parse:['pass','frontend_parse'],generator_effect_parse:['pass','frontend_parse'],generator_long_effect_parse:['pass','frontend_parse'],await_unmarked:['fail','compile','E_EFFECT'],pure_susp:['fail','compile','E_PURE'],duplicate_marker:['fail','parse','E_UNSUPPORTED'],direct_suspend_lambda:['fail','compile','E_UNSUPPORTED'],not_a_callable_type:['fail','parse','E_TYPE'],await_hourglass:['pass','guest_jspsi'],await_partial:['pass','guest_jspsi'],unicode_class_and_type_parse:['pass','frontend_parse'],generator_hourglass_parse:['pass','frontend_parse'],generator_partial_parse:['pass','frontend_parse'],duplicate_symbol_markers:['fail','parse','E_UNSUPPORTED'],duplicate_mixed_marker:['fail','parse','E_UNSUPPORTED'],pure_hourglass:['fail','compile','E_PURE'],pure_partial:['fail','compile','E_PURE'],lookalike_triangle:['fail','parse'],unicode_trivia_and_word_boundary:['pass','frontend_parse']};
 need(r.schema==='atto.susp-effect-alias.v1'&&r.version===1&&r.canonical==='susp','registry identity');
 need(eq(r.aliases,['susp','suspends','⧖','∂']),'alias inventory');
 need(eq(r.forbidden_aliases,['#','▽']),'forbidden aliases');
 need(r.status==='FOUR_ALIAS_CONTRACT_CANDIDATE_NOT_EXECUTED','registry status');
 need(typeof r.evidence_rule==='string'&&r.evidence_rule.includes('Zero-step workflows are NOT_EXECUTED'),'evidence rule');
 need(eq(Object.keys(r.backend_status).sort(),backends.sort()),'backend inventory');
 need(Object.values(r.backend_status).every(s=>s==='NOT_EXECUTED'),'backend evidence promotion');
 need(eq(r.required_cases.map(c=>c.id).sort(),Object.keys(cases).sort()),'case inventory');
 for(const c of r.required_cases){
 const [kind,stage,diagnostic]=cases[c.id];
 need(c.kind===kind&&c.stage===stage,'case classification: '+c.id);
 need(c.path===`fixtures/susp/${kind}/${c.id}.atto`,'case path: '+c.id);
 need(c.expected_error===diagnostic,'case diagnostic: '+c.id);
 if(c.id==='lookalike_triangle')need(typeof c.note==='string'&&c.note.includes('positioned lexical or syntax diagnostic; no guest artifact'),'lookalike diagnostic');
 if(stage==='guest_jspsi')need(c.expected_result===42,'guest result: '+c.id);
 }

 // V1 is an exact, non-authorizing inventory. New fields or evidence require
 // an intentional reviewed contract revision, not permissive schema drift.
 const exactKeys=(value,keys,message)=>need(value!==null&&typeof value==='object'&&!Array.isArray(value)&&eq(Object.keys(value).sort(),[...keys].sort()),message);
 exactKeys(r,["schema","version","status","normative_spec","canonical","aliases","forbidden_aliases","effect_identity","required_cases","backend_status","focused_evidence","evidence_rule"],'registry field inventory');
 const notes={
  "await_short": "Literal await is not a genuinely pending operation. Do not require a physical yield; this fixture does not certify pending/resume behavior or zero allocation.",
  "await_long": "Literal await is not a genuinely pending operation. Do not require a physical yield; this fixture does not certify pending/resume behavior or zero allocation.",
  "generator_effect_parse": "Parser must preserve both independent suspension and generator markers; this is not a generator runtime execution claim",
  "generator_long_effect_parse": "Same AST effect dimensions as generator_effect_parse, with legacy suspends spelling",
  "direct_suspend_lambda": "Temporary fail-closed slice; portable semantics ultimately require supported suspension-capable closures",
  "await_hourglass": "Literal await is not a genuinely pending operation. Do not require a physical yield; this fixture does not certify pending/resume behavior or zero allocation.",
  "await_partial": "Literal await is not a genuinely pending operation. Do not require a physical yield; this fixture does not certify pending/resume behavior or zero allocation.",
  "unicode_class_and_type_parse": "Require identical semantic suspension flags and callable type identity, not executable closure support.",
  "generator_hourglass_parse": "Parse-only generator and suspension flags.",
  "generator_partial_parse": "Parse-only generator and suspension flags.",
  "lookalike_triangle": "Reject with a positioned lexical or syntax diagnostic; no guest artifact.",
  "unicode_trivia_and_word_boundary": "Comment/string content must not become effect tokens; word prefix is not a marker."
};
 for(const c of r.required_cases){
   const keys=['id','kind','stage','path'];
   if(c.id==='lookalike_triangle')keys.push('expected_diagnostic');
   else if(c.kind==='fail')keys.push('expected_error');
   if(c.stage==='guest_jspsi')keys.push('expected_result','expected_explicit_suspensions_min');
   if(Object.hasOwn(notes,c.id))keys.push('note');
   exactKeys(c,keys,'case field inventory: '+c.id);
   if(Object.hasOwn(notes,c.id)&&c.stage!=='guest_jspsi')need(c.note===notes[c.id],'case note: '+c.id);
   if(c.id==='lookalike_triangle')exactKeys(c.expected_diagnostic,['categories','positioned','no_guest_artifact'],'lookalike diagnostic fields');
 }
 // These are historical reference values, not new authenticated run evidence.
 const historical={
  "source_repo": "atto-lang/atto-source.rs",
  "source_pr": 189,
  "source_head": "00ca6f4f1ee6303abf18aadf0f4b4126e9ddf4b5",
  "carrier_repo": "agent-pontifex/atto-ci",
  "carrier_tree": "de3243d6b76c1aae489c246587f9b79a5eb3820a",
  "carrier_run_url": "https://github.com/agent-pontifex/atto-ci/actions/runs/43803038123",
  "mirrored_source_test_blob_count": 35,
  "scope": "Exact-source Rust focused tests, wasm32 compiler build and Chromium JSPI suite; this registry's fixture paths have not been individually executed; historical two-spelling subset only, not evidence for Unicode cases or the current registry."
};
 exactKeys(r.focused_evidence,Object.keys(historical),'historical evidence fields');
 for(const [key,value] of Object.entries(historical))need(r.focused_evidence[key]===value,'historical evidence value: '+key);
 need(r.evidence_rule==="Record exact backend compiler HEAD/tree, generated guest, executed positive and negative cases and runtime/toolchain. Zero-step workflows are NOT_EXECUTED; host-only/parser evidence is not guest parity.",'evidence rule identity');
 return r.required_cases.length;
}

test('exact suspension fixture and backend inventory', () => {
  assert.equal(validateInventory(registry),21);
});

test('inventory rejects missing, substituted and falsely promoted evidence', () => {
  const mutations = [
    ["missing backend", r=>delete r.backend_status.llvm, "backend inventory"],
    ["extra backend", r=>r.backend_status.other='NOT_EXECUTED', "backend inventory"],
    ["false promotion", r=>r.backend_status.java='PASS', "backend evidence promotion"],
    ["wrong alias", r=>r.aliases[2]='▽', "alias inventory"],
    ["missing forbidden alias", r=>r.forbidden_aliases.pop(), "forbidden aliases"],
    ["missing case", r=>r.required_cases.pop(), "case inventory"],
    ["duplicate case", r=>r.required_cases[0]=JSON.parse(JSON.stringify(r.required_cases[1])), "case inventory"],
    ["substituted case", r=>r.required_cases[0].id='substitute', "case inventory"],
    ["wrong stage", r=>r.required_cases[0].stage='parse', "case classification"],
    ["wrong path", r=>r.required_cases[0].path='fixtures/susp/pass/await_long.atto', "case path"],
    ["wrong diagnostic", r=>r.required_cases.find(c=>c.id==='pure_susp').expected_error='E_EFFECT', "case diagnostic"],
    ["missing lookalike diagnostic", r=>delete r.required_cases.find(c=>c.id==='lookalike_triangle').note, "lookalike diagnostic"],
    ["wrong guest result", r=>r.required_cases[0].expected_result=41, "guest result"],
    ["false registry promotion", r=>r.status='PASS', "registry status"],
    ["missing zero-step rule", r=>delete r.evidence_rule, "evidence rule"],
  ];
  for (const [name,mutate,expected] of mutations) {
    const r=JSON.parse(JSON.stringify(registry));
    mutate(r);
    assert.throws(()=>validateInventory(r), error=>error.message.startsWith(expected),name);
  }
});

function checkMaySuspend(r) {
  const need=(condition,message)=>{if(!condition)throw Error(message)};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  need(r.normative_spec==="atto-lang/atto-spec:language/susp-effect-shorthand-v1.md (merged PRs #284 and #427)",'normative provenance');
  need(r.effect_identity==="All four spellings are identical may-suspend effects (zero or more explicit suspensions); susp fnc(T)->R is distinct from plain fnc(T)->R. Duplicate spellings must reject.",'may-suspend semantics');
  const ready=r.required_cases.filter(c=>c.stage==='guest_jspsi');
  need(eq(ready.map(c=>c.id).sort(),['await_hourglass','await_long','await_partial','await_short']),'ready fixture inventory');
  for(const c of ready){
    need(c.expected_result===42,'ready result: '+c.id);
    need(c.expected_explicit_suspensions_min===0,'ready minimum: '+c.id);
    need(!Object.hasOwn(c,'expected_yields_min'),'obsolete physical yield: '+c.id);
    need(c.note==="Literal await is not a genuinely pending operation. Do not require a physical yield; this fixture does not certify pending/resume behavior or zero allocation.",'ready evidence scope: '+c.id);
  }
  const look=r.required_cases.find(c=>c.id==='lookalike_triangle');
  need(look.expected_diagnostic?.positioned===true&&look.expected_diagnostic?.no_guest_artifact===true&&eq(look.expected_diagnostic?.categories,['lexical','syntax']),'lookalike rejection oracle');
  return ready.length;
}

test('all four ready-operation fixtures obey may-suspend semantics',()=>assert.equal(checkMaySuspend(registry),4));

test('may-suspend oracles reject stale mandatory yield and unsupported claims',()=>{
  const mutations=[
    ["mandatory yield", r=>r.required_cases.find(c=>c.id==='await_short').expected_yields_min=1, "obsolete physical yield"],
    ["must suspend", r=>r.required_cases.find(c=>c.id==='await_long').expected_explicit_suspensions_min=1, "ready minimum"],
    ["wrong result", r=>r.required_cases.find(c=>c.id==='await_partial').expected_result=41, "ready result"],
    ["missing evidence limitation", r=>r.required_cases.find(c=>c.id==='await_hourglass').note='verified pending', "ready evidence scope"],
    ["lookalike artifact", r=>r.required_cases.find(c=>c.id==='lookalike_triangle').expected_diagnostic.no_guest_artifact=false, "lookalike rejection oracle"],
    ["unpositioned lookalike", r=>r.required_cases.find(c=>c.id==='lookalike_triangle').expected_diagnostic.positioned=false, "lookalike rejection oracle"],
    ["wrong provenance", r=>r.normative_spec='draft', "normative provenance"],
    ["must-suspend effect", r=>r.effect_identity='must suspend', "may-suspend semantics"],
  ];
  for(const [name,mutate,expected] of mutations){
    const r=JSON.parse(JSON.stringify(registry));
    mutate(r);
    assert.throws(()=>checkMaySuspend(r),error=>error.message.startsWith(expected),name);
  }
});

test('v1 inventory rejects injected evidence fields and substituted historical authority',()=>{
 const check=x=>{validateInventory(x);checkMaySuspend(x);};
 for(const id of registry.required_cases.map(c=>c.id)){
   for(const field of ['status','execution_evidence','expected_yields_min']){
     const x=JSON.parse(JSON.stringify(registry));
     x.required_cases.find(c=>c.id===id)[field]='PASS';
     assert.throws(()=>check(x),id+' '+field);
   }
 }
 for(const key of Object.keys(registry.focused_evidence)){
   for(const remove of [true,false]){
     const x=JSON.parse(JSON.stringify(registry));
     if(remove)delete x.focused_evidence[key];else x.focused_evidence[key]='substituted';
     assert.throws(()=>check(x),key);
   }
 }
 for(const change of [
   x=>x.guest_parity='PASS',
   x=>x.normative_spec='untrusted text merged PRs #284 and #427',
   x=>x.effect_identity='zero or more explicit suspensions; actually must suspend',
   x=>x.required_cases.find(c=>c.id==='lookalike_triangle').expected_diagnostic.extra='PASS'
 ]){
   const x=JSON.parse(JSON.stringify(registry));change(x);assert.throws(()=>check(x));
 }
});
