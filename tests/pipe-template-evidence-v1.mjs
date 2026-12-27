import {readFileSync} from 'node:fs';
function validateEvidence(x) {
 const hash=s=>typeof s==="string"&&/^[a-f0-9]{40}$/.test(s);
 const fail=msg=>{throw Error(msg)};
 if(x.status!=="NOT_EXECUTED"||Object.values(x.profiles).some(v=>v!=="NOT_EXECUTED")||x.cases.some(c=>c.status!=="NOT_EXECUTED"))fail("unqualified parity promotion");
 if(new Set(x.cases.map(c=>c.id)).size!==x.cases.length)fail("duplicate case ID");
 const roster={js_static_string_locals:["js","PASSED_SCOPE_ONLY"],java_lexer_ast:["java","PASSED_LEXER_ONLY"],rs_lexer:["rs","PASSED_LEXER_ONLY"],forge_compiler_negative:["forge","PASSED_LEXER_ONLY"],rs_static_guest:["rs","PASSED_SCOPE_ONLY"],java_checked_pipe_jdbc:["java","PASSED_HOST_ONLY"],net_static_stdio:["net","PASSED_SCOPE_ONLY"],js_scalar_dynamic:["js","PASSED_SCOPE_ONLY"]};
 if(Object.keys(x.restricted_stage_receipts).sort().join()!==Object.keys(roster).sort().join())fail("receipt roster");
 for(const [id,r] of Object.entries(x.restricted_stage_receipts)){
  if(r.backend!==roster[id][0]||r.status!==roster[id][1]||!hash(r.head)||!hash(r.tree)||!/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/[1-9][0-9]*$/.test(r.run)||!Number.isSafeInteger(r.job_id)||r.job_id<=0||!Number.isSafeInteger(r.tests)||r.tests<=0||r.failures!==0||typeof r.scope!=="string"||!r.scope.trim())fail("invalid scoped receipt: "+id);
 }
 const guest=x.restricted_stage_receipts.rs_static_guest;
 if(guest.positive!==7||guest.negative!==7||guest.tests!==guest.positive+guest.negative)fail("incomplete Rust guest case roster");
 const net=x.restricted_stage_receipts.net_static_stdio;
 if(net.records!==9||net.negative!==7||net.permission_denials!==1||net.tests!==net.records+net.negative+net.permission_denials||net.coreclr!==true||net.nativeaot!==true)fail("incomplete .NET guest receipt");
 const e=x.formal_sql_evaluation_prefix;
 if(!e||e.status!=="PASSED_BOUNDED_ABSTRACT_ONLY"||!hash(e.verified_head)||!hash(e.blob)||e.checked!==108640||e.success!==104||e.failure!==107708||e.driverFailures!==828||e.success+e.failure+e.driverFailures!==e.checked||e.earlyDenials!==105000||e.mutantsKilled!==8||typeof e.scope!=="string"||!e.scope.trim())fail("invalid evaluation prefix model receipt");
 const validReceipt=r=>!!r&&hash(r.head)&&hash(r.tree)&&/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/[1-9][0-9]*$/.test(r.run)&&Number.isSafeInteger(r.job_id)&&r.job_id>0&&typeof r.scope==="string"&&!!r.scope.trim();
 const d=x.restricted_stage_receipts.js_scalar_dynamic;
 if(d.tests!==30||d.guest_cases!==1492||d.byte_limit!==256||d.hole_limit!==8)fail("invalid JS dynamic scope");
 const pe=x.production_sql_evaluation_prefix;
 if(!validReceipt(pe)||pe.backend!=="java"||pe.status!=="PASSED_BOUNDED_HOST_REFINEMENT"||pe.checked!==108640||pe.success!==104||pe.denied!==107708||pe.driverFailures!==828||pe.success+pe.denied+pe.driverFailures!==pe.checked||pe.early!==105000||pe.tests!==42)fail("invalid production evaluation evidence");
 const c=x.static_compiled_differential;
 if(!validReceipt(c)||c.status!=="PASSED_SCOPE_ONLY"||c.vectors!==24||c.js!==48||c.rs!==48||c.denials!==12||!hash(c.js_head)||!hash(c.rs_head)||!hash(c.js_tree)||!hash(c.rs_tree))fail("invalid differential evidence");
 const b=x.formal_scalar_pipe_byte_bound;
 if(!validReceipt(b)||b.status!=="PASSED_CONDITIONAL_ABSTRACT_ONLY"||!hash(b.blob)||b.unsat!==6||b.sat!==3||b.unknown!==0)fail("invalid conditional induction receipt");
 const p=x.production_sql_binding_fold;
 if(!p||p.backend!=="java"||p.status!=="PASSED_BOUNDED_HOST_REFINEMENT"||!hash(p.head)||!hash(p.tree)||!hash(p.binder_blob)||!hash(p.witness_blob)||!/^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/[1-9][0-9]*$/.test(p.run)||!Number.isSafeInteger(p.job_id)||p.job_id<=0||p.checked!==234050||p.accepted!==2033||p.rejected!==232017||p.accepted+p.rejected!==p.checked||p.repeated!==1948||p.zero!==1||p.nullable!==792||typeof p.scope!=="string"||!p.scope.trim())fail("invalid production refinement receipt");
 const f=x.formal_sql_binding_fold;
 if(f.status!=="PASSED_BOUNDED_ABSTRACT_ONLY"||!hash(f.blob)||!hash(f.verified_head)||f.checked!==234050||f.accepted<=0||f.rejected<=0||f.accepted+f.rejected!==f.checked||f.mutantsKilled!==8)fail("invalid abstract model receipt");
}
function testEvidence(j){
 validateEvidence(j);
 const mutants=[
  x=>x.status="PASS",x=>x.profiles.java="PASS",x=>x.cases[0].status="PASS",x=>x.cases.push(x.cases[0]),
  x=>delete x.restricted_stage_receipts.rs_lexer,x=>x.restricted_stage_receipts.forge_compiler_negative.status="PASSED_SCOPE_ONLY",
  x=>x.restricted_stage_receipts.rs_lexer.head="main",x=>x.restricted_stage_receipts.java_lexer_ast.tree="",
  x=>x.restricted_stage_receipts.js_static_string_locals.failures=1,x=>x.restricted_stage_receipts.rs_lexer.tests=0,
  x=>x.restricted_stage_receipts.rs_lexer.job_id=0,x=>x.formal_sql_binding_fold.accepted=0,x=>x.formal_sql_binding_fold.mutantsKilled=7,
  x=>x.restricted_stage_receipts.java_checked_pipe_jdbc.status="PASSED_SCOPE_ONLY",x=>x.restricted_stage_receipts.rs_static_guest.negative=0,
  x=>x.production_sql_binding_fold.status="PASSED_SCOPE_ONLY",x=>x.production_sql_binding_fold.binder_blob="main",x=>x.production_sql_binding_fold.repeated=0,
  x=>x.production_sql_binding_fold.checked=234049,x=>x.production_sql_binding_fold.witness_blob="",x=>delete x.production_sql_binding_fold,
  x=>x.restricted_stage_receipts.net_static_stdio.nativeaot=false,x=>x.restricted_stage_receipts.net_static_stdio.permission_denials=0,
  x=>x.formal_sql_evaluation_prefix.status="PASSED_SCOPE_ONLY",x=>x.formal_sql_evaluation_prefix.earlyDenials=0,x=>x.formal_sql_evaluation_prefix.mutantsKilled=7,x=>delete x.formal_sql_evaluation_prefix,
  x=>x.restricted_stage_receipts.js_scalar_dynamic.guest_cases=0,x=>x.restricted_stage_receipts.js_scalar_dynamic.hole_limit=9,
  x=>x.production_sql_evaluation_prefix.status="PASSED_SCOPE_ONLY",x=>x.production_sql_evaluation_prefix.early=0,x=>delete x.production_sql_evaluation_prefix,
  x=>x.static_compiled_differential.rs=0,x=>x.static_compiled_differential.js_tree="main",x=>delete x.static_compiled_differential,
  x=>x.formal_scalar_pipe_byte_bound.status="PASSED_SCOPE_ONLY",x=>x.formal_scalar_pipe_byte_bound.unknown=1,x=>x.formal_scalar_pipe_byte_bound.sat=0,x=>delete x.formal_scalar_pipe_byte_bound
 ];for(const mutate of mutants){let copy=JSON.parse(JSON.stringify(j));mutate(copy);let killed=false;try{validateEvidence(copy)}catch{ killed=true }if(!killed)throw Error("surviving evidence mutant")}
 return {cases:j.cases.length,profiles:Object.keys(j.profiles).length,scopedReceipts:Object.keys(j.restricted_stage_receipts).length,mutantsRejected:mutants.length};
}
const registry=JSON.parse(readFileSync(new URL('../contracts/pipe-template-strings-v1.json',import.meta.url),'utf8'));
console.log(JSON.stringify(testEvidence(registry)));
