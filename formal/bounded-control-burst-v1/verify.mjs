// Bounded reference scheduler, not implementation refinement or real-time evidence.
function check(){
const init={q:[],ages:[0,0],streak:0};
const key=JSON.stringify;
const Q=[init],seen=new Set([key(init)]);let edges=0,peak=0,saturated=0;const faults={};
function advance(s,mask,ctrl,mutant=""){
 let q=s.q.slice(),ages=s.ages.slice();for(let i=0;i<2;i++)if((mask&(1<<i))&&!q.includes(i)){q.push(i);ages[i]=0;}
 const ready=q.length>0;
 let streak=s.streak,serviced=-1;
 if(ctrl&&(!ready||streak<3||mutant==="strictControl")){streak=Math.min(streak+1,3);}
 else if(ready){serviced=mutant==="lifo"?q.pop():q.shift();streak=0;ages[serviced]=0;}
 else streak=0;
 for(const i of q){ages[i]++;if(ages[i]>7)return {bad:true,age:ages[i],i};}
 return {q,ages,streak,serviced,ready};
}
for(let k=0;k<Q.length;k++){const s=Q[k];for(let mask=0;mask<4;mask++)for(let ctrl=0;ctrl<2;ctrl++){
 const t=advance(s,mask,ctrl);if(t.bad)throw Error("reference exceeded "+key({s,mask,ctrl,t}));edges++;
 peak=Math.max(peak,...t.ages);if(ctrl&&t.ready)saturated++;
 const n={q:t.q,ages:t.ages,streak:t.streak};
 if(!seen.has(key(n))){seen.add(key(n));Q.push(n);}
}}
for(const m of ["strictControl","lifo"]){
 const q=[init],visited=new Set([key(init)]);let found=null;
 for(let k=0;k<q.length&&!found;k++){const s=q[k];for(let mask=0;mask<4&&!found;mask++)for(let ctrl=0;ctrl<2&&!found;ctrl++){
 const t=advance(s,mask,ctrl,m);if(t.bad){found={s,mask,ctrl,t};break;}
 const n={q:t.q,ages:t.ages,streak:t.streak};if(!visited.has(key(n))){visited.add(key(n));q.push(n);}
 }}if(!found)throw Error("mutant survived "+m);faults[m]=found;
}
return {states:Q.length,edges,peak,saturated,faults};
}
const result=check();
if(JSON.stringify(result)!=="{\"states\":110,\"edges\":880,\"peak\":7,\"saturated\":436,\"faults\":{\"strictControl\":{\"s\":{\"q\":[0],\"ages\":[7,0],\"streak\":3},\"mask\":0,\"ctrl\":1,\"t\":{\"bad\":true,\"age\":8,\"i\":0}},\"lifo\":{\"s\":{\"q\":[0],\"ages\":[7,0],\"streak\":3},\"mask\":2,\"ctrl\":0,\"t\":{\"bad\":true,\"age\":8,\"i\":0}}}}")throw Error('coverage changed');
console.log('BOUNDED_CONTROL_BURST_PASS '+JSON.stringify(result));
