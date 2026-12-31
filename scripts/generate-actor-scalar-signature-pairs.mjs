// Deterministic portable fixture generator; no backend execution or certification.
import { pathToFileURL } from "node:url";
export function generateActorSignaturePairs(){
 const parameters=["int","bool","int mut","bool mut"];
 const shapes=[];
 for(const returns of ["int","bool","void"]){
  shapes.push({args:[],returns});
  for(const a of parameters){
   shapes.push({args:[a],returns});
   for(const b of parameters) shapes.push({args:[a,b],returns});
  }
 }
 const fmt=s=>s.args.map((a,i)=>`${a} p${i}`).join(", ");
 const body={int:"return 1;",bool:"return true;",void:"return;"};
 const out=[];
 for(let i=0;i<shapes.length;i++) for(let j=0;j<shapes.length;j++){
  const required=shapes[i],actual=shapes[j];
  const equal=required.returns===actual.returns&&required.args.length===actual.args.length&&required.args.every((a,k)=>a===actual.args[k]);
  out.push({id:`scalar-signature-${String(i).padStart(2,"0")}-${String(j).padStart(2,"0")}`,stage:"static_signature",expect:equal?"accept_metadata_only":"reject",required,actual,
   sourceUnits:{"src/actor.atto":"namespace billing;\ndeclare pub actor Worker implements WorkerApi;\n","src/contract.atto":`namespace billing;\ndefine pub contract WorkerApi for actor as mtd ping(${fmt(required)}): ${required.returns}; end\n`,"src/method.atto":`namespace billing;\npub mtd (Worker self) ping(${fmt(actual)}): ${actual.returns} { ${body[actual.returns]} }\n`},
   bodyCertified:false,runtimeAuthority:false});
 }
 return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
 for (const vector of generateActorSignaturePairs()) console.log(JSON.stringify(vector));
}
