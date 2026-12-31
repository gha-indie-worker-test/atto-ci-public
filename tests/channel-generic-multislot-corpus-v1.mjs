import { readFileSync } from 'node:fs';
function validate(m) {
 const require=(ok,msg)=>{if(!ok)throw Error(msg)};
 const inventory=[["generic-identity-retag","genericIdentityTransportCannotRetagKnownChannel","i8","int","incompatible-numeric-width","java-paired-test"],["generic-identity-write","genericIdentityTransportPreservesWriteWidth","127","128","numeric-literal-out-of-range","java-paired-test"],["explicit-generic-width","genericChannelInputsMustAgreeWithAnExplicitWidth","i8","int","incompatible-numeric-width","java-paired-test"],["same-slot-inferred-width","genericChannelInputsMustAgreeWithinOneSlot","int","i8","incompatible-numeric-width","java-paired-test"],["independent-generic-slots","independentGenericChannelSlotsMayHaveDifferentWidths","int","i8","incompatible-numeric-width","java-positive-derived-negative"]];
 const backends=["java-graalvm","llvm","net","rs","wasm","js","forge","cranelift","atto","hdl","realtime"];
 require(m.schema==="atto.channel.generic-multislot-pairs.v1" && m.evidenceStatus==="not-executed","schema or evidence");
 require(JSON.stringify(m.backends)===JSON.stringify(backends),"backend inventory");
 require(m.source.head==="f61817315caf66e4c022494ef5d25a233ecf319b" && m.source.testBlob==="f0be2647f7d1a5ef56fb9586ec65f2756a42be30" && m.source.referenceBlob==="e5cd4d04798f7b87cb975862c17423846486f461","source receipt");
 require(m.pairs.length===inventory.length,"pair count");
 for(let i=0;i<inventory.length;i++){
  const p=m.pairs[i], [id,method,a,b,reason,origin]=inventory[i];
  require(p.id===id && p.sourceMethod===method && p.origin===origin,"case identity");
  require(p.acceptSubstitution===a && p.rejectSubstitution===b && p.rejectReason===reason,"case expectation");
  require(p.template.split("@").length===2,"exactly one substitution");
  require(p.acceptSource===p.template.replace("@",a) && p.rejectSource===p.template.replace("@",b) && p.acceptSource!==p.rejectSource,"source reconstruction");
  require(JSON.stringify(Object.keys(p.evidence))===JSON.stringify(backends) && Object.values(p.evidence).every(v=>v==="not-executed"),"unqualified evidence");
 }
}
function verify(m) {
 validate(m);
 const mutants=[
  x=>x.pairs.pop(),
  x=>x.pairs[0].rejectSource=x.pairs[0].acceptSource,
  x=>x.pairs[0].evidence.llvm="passed",
  x=>delete x.pairs[0].evidence.wasm,
  x=>x.pairs[3].rejectSubstitution="int",
  x=>x.pairs[4].origin="java-paired-test"
 ];
 for(const mutate of mutants){const x=JSON.parse(JSON.stringify(m));mutate(x);let rejected=false;try{validate(x)}catch{rejected=true}if(!rejected)throw Error("mutation survived")}
 return {pairs:m.pairs.length,sourceTargets:m.pairs.length*2,backendCells:m.pairs.length*2*m.backends.length,mutationControls:mutants.length,compilerExecuted:0};
}
console.log(JSON.stringify(verify(JSON.parse(readFileSync(new URL('../fixtures/channel-generic-multislot-v1/manifest.json',import.meta.url),'utf8')))));
