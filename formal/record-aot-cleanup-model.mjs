// Model only: deterministic ownership and cleanup, not compiled runtime evidence.
function verifyAotCleanup(){
 // Abstract move-only handles. Every initialized slot has one owner.
 const initial={src:[true,true,true],dst:[false,false,false],drops:[0,0,0],phase:"building",cursor:0};
 let checks=0,published=0,aborted=0;const mutants={};
 const clone=s=>({...s,src:[...s.src],dst:[...s.dst],drops:[...s.drops]});
 function step(s,event,mutation=""){
  const n=clone(s); if(s.phase==="building"){
   if(event==="move"&&s.cursor<3){const i=s.cursor;n.src[i]=mutation==="duplicate-owner";n.dst[i]=true;n.cursor++;}
   if(event==="abort"){n.phase="aborted";for(let i=0;i<3;i++)if(n.dst[i]&&(mutation!=="skip-drop"||i!==0)){n.dst[i]=false;n.drops[i]++;}}
   if(event==="publish"&&(s.cursor===3||mutation==="partial-publish"))n.phase="published";
  }else if(event==="destroy"){for(let i=0;i<3;i++){if(n.src[i]){n.src[i]=false;n.drops[i]++;}if(n.dst[i]){n.dst[i]=false;n.drops[i]++;}}n.phase="destroyed";}
  return n;
 }
 function invariant(s){return s.src.every((x,i)=>Number(x)+Number(s.dst[i])+s.drops[i]===1)&&
 (s.phase!=="published"||s.dst.every(Boolean))&&(s.phase!=="aborted"||s.dst.every(x=>!x))&&
 (s.phase!=="destroyed"||s.drops.every(x=>x===1));}
 const events=["move","abort","publish","destroy"];
 function explore(s,trace,remaining,mutation=""){if(!mutation)checks++;if(!invariant(s)){if(!mutation)throw Error(trace.join("/"));mutants[mutation]=trace;return;}if(!mutation){if(s.phase==="published")published++;if(s.phase==="aborted")aborted++;}if(remaining&&s.phase!=="destroyed")for(const e of events){if(mutation&&mutants[mutation])break;explore(step(s,e,mutation),[...trace,e],remaining-1,mutation);}}
 explore(initial,[],7);for(const m of ["duplicate-owner","skip-drop","partial-publish"])explore(initial,[],7,m);if(Object.keys(mutants).length!==3)throw Error("mutation survived");
 return {checks,published,aborted,mutants,scope:"bounded move-only ownership model, no runtime allocation or GC proof"};
}
console.log(JSON.stringify(verifyAotCleanup()));
