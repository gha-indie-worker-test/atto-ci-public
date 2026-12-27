// Finite lexical scope/snapshot model; no production stored-closure certification.
const report=(function verifySnapshots(){
 const events=["push","pop","shadow0","shadow1","invoke0","invoke1","define0","define1"];
 // Two lexical names, two definition-site snapshots, depth at most 2.
 const initial={scopes:[[10,20]],closures:[null,null],out:[]};
 const key=x=>JSON.stringify(x);
 function ref(s,e){const n=structuredCloneSafe(s);const i=Number(e.slice(-1));if(e==="push"){if(n.scopes.length===2)return null;n.scopes.push([null,null]);}
 else if(e==="pop"){if(n.scopes.length===1)return null;n.scopes.pop();for(let j=0;j<2;j++)if(n.closures[j]?.depth===2)n.closures[j]=null;}
 else if(e.startsWith("shadow")){if(n.scopes.length!==2||n.scopes[1][i]!==null)return null;n.scopes[1][i]=i===0?99:77;}
 else if(e.startsWith("define")){if(n.closures[i]!==null)return null;let v=n.scopes[n.scopes.length-1][i]??n.scopes[0][i];n.closures[i]={value:v,depth:n.scopes.length};}
 else if(e.startsWith("invoke")){if(n.closures[i]===null)return null;n.out=[n.closures[i].value];}
 return n;}
 function structuredCloneSafe(x){return JSON.parse(JSON.stringify(x));}
 function lowered(s,e,mut=""){
 const n=structuredCloneSafe(s),i=Number(e.slice(-1)),depth=n.scopes.length;
 if(e==="push"){if(depth>=2)return null;n.scopes.push([null,null]);return n;}
 if(e==="pop"){if(depth<=1)return null;n.scopes.pop();if(mut!=="retain-after-pop")n.closures=n.closures.map(c=>c?.depth===depth?null:c);return n;}
 if(e.startsWith("shadow")){if(depth!==2||n.scopes[depth-1][i]!==null)return null;n.scopes[depth-1][i]=[99,77][i];return n;}
 if(e.startsWith("define")){if(n.closures[i]!==null)return null;let v=null;for(let j=depth-1;j>=0;j--)if(n.scopes[j][i]!==null){v=n.scopes[j][i];break;}n.closures[i]={value:mut==="wrong-slot"?n.scopes[0][1-i]:v,depth};return n;}
 if(e.startsWith("invoke")){const c=n.closures[i];if(!c)return null;n.out=[mut==="late-lookup"?(n.scopes[depth-1][i]??n.scopes[0][i]):c.value];if(mut==="consume-on-call")n.closures[i]=null;return n;}
 return null;}
 const states=new Map([[key(initial),initial]]),work=[initial],mutants=new Map(["retain-after-pop","wrong-slot","late-lookup","consume-on-call"].map(m=>[m,null]));let accepted=0,rejected=0;
 for(let k=0;k<work.length;k++){const s=work[k];for(const e of events){const a=ref(s,e),b=lowered(s,e);if(key(a)!==key(b))throw Error("snapshot refinement mismatch");if(a){accepted++;const h=key(a);if(!states.has(h)){states.set(h,a);work.push(a);}}else rejected++;for(const [m,c] of mutants)if(c===null&&key(lowered(s,e,m))!==key(a))mutants.set(m,{state:s,event:e,reference:a,mutant:lowered(s,e,m)});}}
 if([...mutants.values()].some(x=>x===null))throw Error("undetected mutation");
 return {states:states.size,accepted,rejected,mutants:[...mutants].map(([name,witness])=>({name,witness}))};
})();
console.log(JSON.stringify(report,null,2));
