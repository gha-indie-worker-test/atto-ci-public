// Host-only receipt classifier regression grid.
import { classify, overall } from './actor-state-admission-result.mjs';
function verify(){
  let cases=0;
  const eq=(a,b)=>{if(a!==b)throw Error(`${a} != ${b}`);cases++;};
  const missing={present:false,regular:false,size:0};
  const forms=[missing,{present:true,regular:true,size:0},{present:true,regular:true,size:4},{present:true,regular:false,size:0},{present:true,regular:false,size:4}];
  for(const kind of ["pass","fail"])for(const status of [0,1,2,null])for(const art of forms)for(const diag of [null,"E_UNSUPPORTED","E_UNSUPPORTED_TYPE","E_WRONG","E_EXPECTED"]){
    const want=status!==0&&status!==1?"INFRA_FAILURE":status===0?(kind==="pass"&&art.regular&&art.size>0&&diag===null?"COMPILED_GUEST_NOT_EXECUTED":"FAILED"):art.present?"FAILED":diag?.startsWith("E_UNSUPPORTED")?"UNSUPPORTED":kind==="pass"?"FAILED":diag==="E_EXPECTED"?"DIAGNOSTIC_AND_ZERO_ARTIFACT_VERIFIED":"REJECTED_DIAGNOSTIC_NOT_VERIFIED";
    eq(classify(kind,{status},art,diag,"E_EXPECTED"),want);
  }
  eq(classify("pass",{status:0,signal:"SIGTERM"},forms[2],null,null),"INFRA_FAILURE");
  eq(classify("fail",{status:1,error:"timeout"},missing,"E_EXPECTED","E_EXPECTED"),"INFRA_FAILURE");
  eq(overall([]),"FAILED");
  eq(overall(["UNSUPPORTED","REJECTED_DIAGNOSTIC_NOT_VERIFIED"]),"INCOMPLETE");
  eq(overall(["UNSUPPORTED","FAILED"]),"FAILED");
  eq(overall(["UNSUPPORTED","COMPILED_GUEST_NOT_EXECUTED"]),"UNSUPPORTED");
  eq(overall(["COMPILED_GUEST_NOT_EXECUTED","DIAGNOSTIC_AND_ZERO_ARTIFACT_VERIFIED"]),"COMPILER_ONLY");
  eq(overall(["PASS"]),"FAILED");
  return cases;
}
console.log('ACTOR_STATE_ADMISSION_CLASSIFIER_PASS cases='+verify());
