function verify(){
 const events=[{kind:"restart"}];for(let key=0;key<2;key++)for(let generation=1;generation<=2;generation++)for(let payload=0;payload<2;payload++)events.push({kind:"command",key,generation,payload});
 const start={generation:1,records:[null,null],effects:[]};
 const same=(a,b)=>a.generation===b.generation&&a.payload===b.payload;
 function step(s,e,defect){const n=JSON.parse(JSON.stringify(s));if(e.kind==="restart"){n.generation=2;return [n,"RESTART"];}const old=s.records[e.key];if(old&&defect!=="double_effect"){if(same(old,e))return [n,"ORIGINAL_RECEIPT_NO_EFFECT"];return [n,"CONFLICT_NO_EFFECT"];}if(e.generation!==s.generation&&defect!=="stale_generation")return [n,"CONFLICT_NO_EFFECT"];n.records[e.key]={generation:e.generation,payload:e.payload};n.effects.push({key:e.key,generation:e.generation,payload:e.payload});return [n,"ACCEPTED_ONCE"];}
 function valid(s,e,n,out){if(e.kind==="restart")return n.effects.length===s.effects.length&&JSON.stringify(n.records)===JSON.stringify(s.records);
 const old=s.records[e.key];if(old){return out===(same(old,e)?"ORIGINAL_RECEIPT_NO_EFFECT":"CONFLICT_NO_EFFECT")&&JSON.stringify(n)===JSON.stringify(s);}
 if(e.generation!==s.generation)return out==="CONFLICT_NO_EFFECT"&&JSON.stringify(n)===JSON.stringify(s);
 return out==="ACCEPTED_ONCE"&&n.effects.length===s.effects.length+1&&n.effects.filter(x=>x.key===e.key).length===1&&same(n.records[e.key],e);
 }
 function run(defect){const q=[[start,[]]],seen=new Set([JSON.stringify(start)]);let transitions=0;for(let i=0;i<q.length;i++){const [s,path]=q[i];for(const e of events){const [n,out]=step(s,e,defect);transitions++;if(!valid(s,e,n,out))return {states:seen.size,transitions,counterexample:[...path,e]};const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);q.push([n,[...path,e]]);}}}return {states:seen.size,transitions,counterexample:null};}
 const reference=run(null),double_effect=run("double_effect"),stale_generation=run("stale_generation");if(reference.counterexample||!double_effect.counterexample||!stale_generation.counterexample)throw Error("reference/negative control failed");return {reference,double_effect,stale_generation};
}
console.log(JSON.stringify(verify()));
