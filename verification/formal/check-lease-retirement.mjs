// Exact ordered Z3 output gate. No unknown, omitted, repeated, extra or
// substituted query results. Does not establish backend execution.
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
const models=[
 {file:"lease-retirement-v2.smt2",blob:"0f885d81674bdc0e06eecf6fe06a45a0fc94a6d4",unsat:11,names:["base","induction","stale-ticket-denial","foreign-incarnation-denial","duplicate-release-denial","peer-noninterference","no-wrap","sealed-no-issue","failed-scrub-atomic","no-early-refund","no-double-refund","issue-control","release-control","refund-control","missing-ticket-mutant","missing-epoch-mutant","early-scrub-mutant"]},
 {file:"lease-retirement-overlap-v3.smt2",blob:"250f06e82ef5ae389ca740f7ad06f2e5c4a0158f",unsat:9,names:["base","induction","foreign-epoch-denial","stale-ticket-denial","peer-noninterference","failed-scrub-atomic","no-early-refund","no-double-refund","peer-charge-preserved","overlap-control","old-refund-new-live-control","foreign-epoch-mutant-control","early-refund-mutant-control"]},
 {"file":"lease-retirement-budget-v4.smt2","blob":"50e8de66bbcf6d7b13d9b66eea7e2057f47aab73","unsat":8,"names":["base","induction","no-reserve-wrap","no-refund-underflow","failed-scrub-atomic","no-early-refund","peer-charge-preserved","no-over-budget","exact-limit-control","overlap-refund-control","missing-cap-guard-control","signed-overflow-mutant-control"]},
 {"file":"lease-retirement-pair-v5.smt2","blob":"6265d7fb2b4c5f4b3552bcd06fe2a761eb0f2b77","unsat":10,"names":["base","induction","process-denial-atomic","tenant-denial-atomic","alias-no-double-charge","alias-no-double-refund","peer-isolation","failed-scrub-atomic","duplicate-refund-atomic","invalid-target-atomic","alias-reserve-control","paired-refund-control","missing-process-guard-control","missing-tenant-guard-control"]},
 {"file":"lease-retirement-receipt-v6.smt2","blob":"b25e73e32e0de69a5321c84a827efb0adfcb977a","unsat":10,"names":["base","induction","foreign-denial","stale-denial","retained-identity-immutable","settlement-retires-generation","stale-remains-stale","peer-isolation","no-generation-wrap","exhausted-slot-denial","tracked-settlement-control","stale-live-reuse-control","foreign-equal-generation-mutant-control","missing-generation-mutant-control","exhaustion-control"]}
];
function expected(m){return m.names.flatMap((name,i)=>[name,i<m.unsat?"unsat":"sat"]).join("\n")+"\n";}
function check(m,actual){
 if(actual!==expected(m))throw Error(m.file+": unexpected solver transcript");
}
let rejected=0;
for(const m of models){
 const want=expected(m), lines=want.trimEnd().split("\n");
 for(let i=0;i<lines.length;i++){
  for(const replacement of [null,"unknown","unexpected",lines[i]==="sat"?"unsat":"sat"]){
   const mutant=lines.slice();if(replacement===null)mutant.splice(i,1);else mutant[i]=replacement;
   let denied=false;try{check(m,mutant.join("\n")+"\n");}catch{denied=true;}
   if(!denied)throw Error("transcript mutation accepted");rejected++;
  }
 }
 for(const altered of [want+"sat\n",want+want,want.replace(/\n/g,"\r\n")]){
  let denied=false;try{check(m,altered);}catch{denied=true;}
  if(!denied)throw Error("transcript mutation accepted");rejected++;
 }
 const file=new URL(m.file,import.meta.url);
 const bytes=readFileSync(file);
 const oid=createHash("sha1").update("blob "+bytes.length+"\0").update(bytes).digest("hex");
 if(oid!==m.blob)throw Error(m.file+": proof blob drift");
 const r=spawnSync("z3",["-in"],{input:bytes,encoding:"utf8",timeout:30000,maxBuffer:65536});
 if(r.error||r.status!==0||r.signal||r.stderr!=="")throw Error(m.file+": solver failed");
 check(m,r.stdout);console.log(m.file+" PASS "+m.names.length+" queries");
}
console.log("TRANSCRIPT_MUTATIONS_REJECTED="+rejected);
console.log("HOST_ABSTRACT_ONLY; BACKENDS=NOT_EXECUTED");
