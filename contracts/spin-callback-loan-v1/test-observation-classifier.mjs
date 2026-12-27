import assert from 'node:assert/strict';
import {classify,BACKENDS,EXPECTATIONS} from './classify-observation.mjs';
const oid='a'.repeat(40), other='b'.repeat(40);
const makeCase=id=>({id,expected:EXPECTATIONS[id],blob:oid});
const makeReceipt=(c,b)=>({backend:b,caseId:c.id,fixtureBlob:c.blob,compilerHead:oid,compilerTree:other,corpusHead:oid,corpusTree:other,materialSteps:1,executed:true,parse:'ACCEPT',check:'ACCEPT',guestExecuted:false,guestCompleted:false,artifactEmitted:false});
let total=0;
function verify(c,r,expected){assert.equal(classify(c,r),expected);total++;}
for(const b of BACKENDS){
  for(const id of Object.keys(EXPECTATIONS)){
    const c=makeCase(id), r=makeReceipt(c,b);
    verify(c,{...r,materialSteps:0},'NOT_EXECUTED');
    verify(c,{...r,executed:false},'NOT_EXECUTED');
    verify(c,{...r,fixtureBlob:other},'IDENTITY_MISMATCH');
    verify(c,{...r,compilerHead:'main'},'IDENTITY_MISMATCH');
    verify(c,{...r,parse:'REJECT'},'PARSE_NOT_ACCEPTED');
    verify(c,{...r,check:'UNKNOWN'},'CHECK_NOT_OBSERVED');
    verify(c,{...r,check:'REJECT',diagnostic:'E_PARSE'},'UNQUALIFIED_REJECTION');
    verify(c,{...r,check:'REJECT',diagnostic:'E_BORROW',artifactEmitted:true},'UNQUALIFIED_REJECTION');
    verify(c,{...r,check:'REJECT',diagnostic:'E_LIFETIME',guestExecuted:true},'UNQUALIFIED_REJECTION');
    const rejected={...r,check:'REJECT',diagnostic:'E_LIFETIME'};
    if(c.expected==='SEMANTIC_REJECT'){
      verify(c,rejected,'SEMANTIC_REJECT_OBSERVED');
      verify(c,r,'UNEXPECTED_ACCEPTANCE');
    } else if(c.expected==='CURRENT_JAVA_REJECT_TARGET_UNRESOLVED'){
      verify(c,rejected,'CHARACTERIZATION_REJECT_ONLY');
      verify(c,r,'CHARACTERIZATION_ACCEPT_ONLY');
    } else if(c.expected==='CHECK_ACCEPT'){
      verify(c,r,'CHECK_ACCEPT_OBSERVED');
      verify(c,rejected,'UNEXPECTED_REJECTION');
    } else {
      verify(c,r,'GUEST_NOT_EXECUTED');
      verify(c,{...r,guestExecuted:true,guestCompleted:true,guestValue:41},'WRONG_GUEST_RESULT');
      verify(c,{...r,guestExecuted:true,guestCompleted:true,guestValue:'42'},'WRONG_GUEST_RESULT');
      verify(c,{...r,guestExecuted:true,guestCompleted:true,guestValue:42},'GUEST_RESULT_OBSERVED');
      verify(c,rejected,'UNEXPECTED_REJECTION');
    }
  }
}
console.log('SPIN_OBSERVATION_CLASSIFIER_HOST_ONLY_PASS assertions='+total+' backends='+BACKENDS.length+' actual_guest_execution=NOT_EXECUTED');
