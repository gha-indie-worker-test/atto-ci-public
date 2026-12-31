// HOST_ONLY bounded reference model; not a production parser or guest proof.
function checkCaptureContract(){
 const values=[0,5,false,"",null,{x:5},{v:{x:5}},[1,{x:5}]];
 const names=["v","r","Name","name","é","e\u0301"];
 let checks=0,dups=0,mutants=0;
 const make=(entries,env,kind)=>{const fields=new Map();for(const entry of entries){const key=entry.key;if(fields.has(key))throw Error("duplicate");if(entry.capture&&!env.has(key))throw Error("unbound");fields.set(key,entry.capture?env.get(key):entry.value);}return {kind,fields};};
 for(const k of names)for(const v of values)for(const kind of ["Record","DynRecord"]){const env=new Map([[k,v]]);const a=make([{key:k,capture:true}],env,kind),b=make([{key:k,value:v}],env,kind);if(a.kind!==b.kind||a.fields.size!==1||!Object.is(a.fields.get(k),b.fields.get(k)))throw Error("capture mismatch");checks++;try{make([{key:k,capture:true},{key:k,value:v}],env,kind);throw Error("accepted duplicate");}catch(e){if(e.message!=="duplicate")throw e;dups++;} }
 for(const a of names)for(const b of names){const expected=a===b;const actual=new Set([a,b]).size===1;if(actual!==expected)throw Error("key identity");checks++;if(!expected&&(a.normalize("NFC").toLowerCase()===b.normalize("NFC").toLowerCase()))mutants++;}
 for(const v of values){let r=make([{key:"v",capture:true}],new Map([["v",v]]),"Record");if(!r.fields.has("v")||r.fields.size!==1)throw Error("flatten");checks++}
 return {checks,duplicateRejections:dups,normalizationCollisionCounterexamples:mutants,evidence:"HOST_ONLY"};
}
console.log(JSON.stringify(checkCaptureContract()));
