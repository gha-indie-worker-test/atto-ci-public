// Policy only: trusted adapter must independently authenticate evidence.
// No guest, solver replay, workflow authentication or live release wiring here.
import {isProxy} from 'node:util/types';
const HEX40=/^[a-f0-9]{40}$/; const HEX64=/^[a-f0-9]{64}$/;
const hex=(v,p)=>typeof v==='string'&&p.test(v)&&!/^0+$/.test(v);
export const BACKENDS=Object.freeze(['java','llvm','forge','wasm','wasmtime','net','rs','cranelift','js','hdl','atto','realtime']);
export const REQUIRED=Object.freeze(['CBC-REF-01','CBC-REF-02','CBC-TX-01','CBC-TX-02','CBC-EFF-01','CBC-EFF-02','CBC-IR-01','CBC-ACTOR-01']);
const keys=['backend','head','tree','artifact'];
function snapshot(request){
 if(!request||typeof request!=='object'||isProxy(request)||Array.isArray(request))return null;
 const proto=Object.getPrototypeOf(request);
 if(proto!==Object.prototype&&proto!==null)return null;
 const d=Object.getOwnPropertyDescriptors(request);
 if(Reflect.ownKeys(d).length!==keys.length||!keys.every(k=>Object.hasOwn(d[k]??{},'value')))return null;
 const q=Object.fromEntries(keys.map(k=>[k,d[k].value]));
 if(!BACKENDS.includes(q.backend)||!hex(q.head,HEX40)||!hex(q.tree,HEX40)||!hex(q.artifact,HEX64))return null;
 // Policy-owned immutable obligations; never accept a caller-supplied subset.
 return Object.freeze({...q,required:REQUIRED});
}
export function createAdmissionGate(fetchVerifiedEvidence){
 if(typeof fetchVerifiedEvidence!=='function')throw new TypeError('trusted evidence adapter required');
 const issued=new WeakMap();
 async function admit(request){
  const deny=reason=>({admitted:false,reason});
  const q=snapshot(request);
  if(!q)return deny('invalid-request');
  try{
   const v=await fetchVerifiedEvidence(q);
   if(!v||keys.some(k=>v[k]!==q[k]))return deny('identity-mismatch');
   if(v.status!=='PASS'||!Number.isSafeInteger(v.executedSteps)||v.executedSteps<1||v.positiveGuest!==true||v.negativeGuest!==true)return deny('material-execution-required');
   if(!(v.obligations instanceof Map))return deny('missing-obligations');
   for(const id of REQUIRED){
    const o=v.obligations.get(id);
    if(!o||o.status!=='PROVED'||o.scope!=='implementation'||keys.some(k=>o[k]!==q[k]))return deny('required-obligation:'+id);
   }
   const decision=Object.freeze({admitted:true,reason:'scoped-policy-pass',identity:q});
   issued.set(decision,q);
   return decision;
  }catch{return deny('evidence-unavailable');}
 }
 // Only an actual decision from this gate can be consumed, once, for the
 // same artifact identity. This is local policy authority, not a signature
 // or a substitute for a trusted atomic loader/revocation boundary.
 Object.defineProperty(admit,'consume',{value:(decision,request)=>{
  const q=snapshot(request);
  const bound=issued.get(decision);
  if(!q||!bound||keys.some(k=>q[k]!==bound[k]))return false;
  issued.delete(decision);
  return true;
 }});
 return admit;
}
