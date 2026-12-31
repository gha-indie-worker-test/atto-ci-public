// Host-only conversion differential and registry audit, not compiler parity.
function admit(op,c,mutant="none"){
 const local=c.sameActor&&c.sameDomain,readable=c.from!=="tag",mutableOwner=["iso","trn","ref"].includes(c.from),closed=c.complete&&c.noMutableAlias&&c.noLoan;
 if(!c.live||mutant==="reject-all")return false;
 switch(op){
 case "box":return c.to==="box"&&readable&&(local||mutant==="remote-box")&&!(mutant==="reject-local-ref-box"&&c.from==="ref");
 case "tag":return c.to==="tag"&&local;
 case "freeze":return c.to==="val"&&mutableOwner&&(c.from!=="ref"||mutant==="ref-freeze")&&local&&c.consumes&&(closed||mutant==="unchecked-freeze");
 case "share":return c.to==="val"&&(c.from==="val"||mutant==="box-share")&&c.complete&&c.noMutableAlias&&c.boundaryProof&&(mutant!=="extra-share-no-loan"||c.noLoan);
 case "transfer":return c.to==="iso"&&c.from==="iso"&&closed&&c.boundaryProof&&(c.consumes||mutant==="copy-iso");
 default:return false;
 }
}

function run(){
 const kinds=["iso","val","ref","box","trn","tag"],flags=["sameActor","sameDomain","live","complete","noMutableAlias","noLoan","consumes","boundaryProof"];
 const table={box:{from:["iso","val","ref","box","trn"],to:"box",need:7},tag:{from:kinds,to:"tag",need:7},freeze:{from:["iso","trn"],to:"val",need:127},share:{from:["val"],to:"val",need:156},transfer:{from:["iso"],to:"iso",need:252}};
 const mutants=["remote-box","ref-freeze","unchecked-freeze","box-share","copy-iso","reject-all","reject-local-ref-box","extra-share-no-loan"];
 const controls=Object.fromEntries(mutants.map(x=>[x,{falseAccept:0,falseReject:0}])),accepted=Object.fromEntries(Object.keys(table).map(x=>[x,0]));
 let cases=0,forbidden=0;
 for(const [op,row] of Object.entries(table))for(const from of kinds)for(const to of kinds)for(let mask=0;mask<256;mask++){
 const c={from,to};flags.forEach((f,i)=>{c[f]=Boolean(mask&(1<<i))});
 const expected=row.from.includes(from)&&row.to===to&&(mask&row.need)===row.need,actual=admit(op,c);
 if(actual!==expected)throw Error("oracle mismatch");
 cases++;if(actual)accepted[op]++;else forbidden++;
 for(const m of mutants){const got=admit(op,c,m);if(got&&!expected)controls[m].falseAccept++;if(!got&&expected)controls[m].falseReject++;}
 }
 if(cases!==46080||Object.values(controls).some(x=>!x.falseAccept&&!x.falseReject))throw Error("coverage failure");
 return {cases,accepted,forbidden,controls};
}

function validate(registry){
 const sets=[["RC-",registry.capability_cases,[]],["RL-",registry.lease_cases,["BLOCK_OR_REJECT","DEFER_RECLAMATION"]],["RG-",registry.graph_and_lifetime_cases,[]],["RS-CAP-",registry.strict_profile_cases,["REJECT_OWNER_WRITE"]]];
 const seen=new Set();
 for(const [prefix,rows,extra] of sets){
 if(!Array.isArray(rows)||rows.length===0)throw Error("missing group "+prefix);
 for(const x of rows){
 if(typeof x.id!=="string"||!x.id.startsWith(prefix)||!x.id.slice(prefix.length).match(/^[0-9]{3}$/)||seen.has(x.id))throw Error("invalid or duplicate ID "+x.id);
 if(typeof x.scenario!=="string"||!x.scenario.trim()||!["ACCEPT","REJECT",...extra].includes(x.expect))throw Error("invalid case "+x.id);
 seen.add(x.id);
 }}
 const backends=registry.strict_profile_evidence.backend_status,expected=["cranelift","forge","java","js","llvm","net","rs","wasm","wasmtime"];
 if(JSON.stringify(Object.keys(backends).sort())!==JSON.stringify(expected)||Object.values(backends).some(v=>v!=="NOT_VERIFIED"))throw Error("unqualified backend evidence");
 return {cases:seen.size,backends:expected.length};
}

function registryControls(registry){
 let controls=0;
 for(const mutate of [o=>o.lease_cases.push({...o.lease_cases[0]}),o=>o.lease_cases[0].expect="UNKNOWN",o=>o.strict_profile_evidence.backend_status.rs="PASS",o=>delete o.strict_profile_evidence.backend_status.wasm,o=>o.strict_profile_cases[0].scenario=""]){
 const copy=JSON.parse(JSON.stringify(registry));mutate(copy);try{validate(copy)}catch(e){controls++;continue}throw Error("registry negative unexpectedly passed");
 }return controls;
}

import {readFileSync} from "node:fs";
const registry=JSON.parse(readFileSync(new URL("../conformance/reference-capabilities-v1.json",import.meta.url),"utf8"));
console.log(JSON.stringify(run()));
console.log(JSON.stringify(validate(registry)));
console.log(JSON.stringify({registryNegativeControls:registryControls(registry)}));
