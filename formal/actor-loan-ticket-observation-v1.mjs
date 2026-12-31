import {createHash} from "node:crypto";
// Host-only adapter observation comparator. Never authenticates GitHub, runner,
// artifacts, compiler, runtime, or guest execution; matching is not parity.
const backends=["java","llvm","rs","forge","net","wasm","cranelift","js","hdl","atto","realtime"];
const oid=x=>typeof x==="string"&&/^[0-9a-f]{40}$/.test(x)&&!/^0+$/.test(x);
const digest=x=>typeof x==="string"&&/^[0-9a-f]{64}$/.test(x)&&!/^0+$/.test(x);
function need(ok,message){if(!ok)throw Error(message);}
function shape(x,fields,label){
 need(x!==null&&typeof x==="object"&&!Array.isArray(x),label+": object required");
 need(Object.keys(x).length===fields.length&&fields.every(k=>Object.hasOwn(x,k)),label+": field inventory");
}
function exact(a,b,path){
 if(b===null||typeof b!=="object"){need(a===b,path+": value mismatch");return;}
 if(Array.isArray(b)){
  need(Array.isArray(a)&&a.length===b.length,path+": array length");
  b.forEach((v,i)=>exact(a[i],v,path+"["+i+"]"));return;
 }
 shape(a,Object.keys(b),path);
 for(const k of Object.keys(b))exact(a[k],b[k],path+"."+k);
}
function identity(x,label){
 shape(x,["backend","source_head","source_tree","adapter_sha256","fixture_sha256","artifact_sha256","toolchain"],label);
 need(backends.includes(x.backend),label+": backend");
 need(oid(x.source_head)&&oid(x.source_tree),label+": source identity");
 need(digest(x.adapter_sha256)&&digest(x.fixture_sha256)&&digest(x.artifact_sha256),label+": digest identity");
 need(typeof x.toolchain==="string"&&x.toolchain.length>0&&x.toolchain.length<=256&&!/[\u0000-\u001f\u007f]/.test(x.toolchain),label+": toolchain");
}
// expectedIdentity must be supplied independently, not copied from receipt.
// The caller must authenticate both identity and actual execution separately.
// Pin the exact UTF-8 fixture bytes, not a caller-provided mutable oracle.
// A fixture change requires a reviewed pin change and regenerated observations.
const FIXTURE_SHA256="cc610ecb798cf317c5e8232fc5a95e21dd9baacf7bdc14f7f6032f501cd634ae";
export function compareObservation(receipt,expectedIdentity,corpusText){
 need(typeof corpusText==="string"&&corpusText.length<=32768,"candidate fixture text");
 const fixtureDigest=createHash("sha256").update(corpusText,"utf8").digest("hex");
 need(fixtureDigest===FIXTURE_SHA256,"candidate fixture digest");
 const corpus=JSON.parse(corpusText);
 identity(expectedIdentity,"expected identity");
 need(expectedIdentity.fixture_sha256===fixtureDigest,"expected fixture digest");
 shape(receipt,["schema","scope","identity","cases"],"receipt");
 need(receipt.schema==="atto.actor-loan-ticket-observation.v1","receipt schema");
 need(receipt.scope==="UNAUTHENTICATED_OBSERVATIONS_ONLY","receipt scope");
 identity(receipt.identity,"receipt identity");
 exact(receipt.identity,expectedIdentity,"identity");
 need(corpus.schema===receipt.schema&&corpus.scope==="CANDIDATE_ABSTRACT_ONLY","candidate corpus");
 need(corpus.model_blob==="02395f0a65fd1a4c4530f2a8866460eb467a1b2f","candidate model");
 need(Array.isArray(corpus.cases)&&corpus.cases.length===4,"candidate case count");
 exact(receipt.cases,corpus.cases,"cases");
 return Object.freeze({status:"ABSTRACT_TRACE_MATCH_ONLY",cases:corpus.cases.length,
  events:corpus.cases.reduce((n,c)=>n+c.events.length,0),
  runtime_execution_authenticated:false,compiler_parity_certified:false});
}
