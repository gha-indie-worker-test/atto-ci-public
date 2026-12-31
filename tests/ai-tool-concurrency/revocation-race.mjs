// Exhaustive finite-state reference for the AttoToolRevocationCAS TLA+ model.
function explore(cap,costs){
 const start={used:0,version:0,gen:0,revoked:false,token:true,
  L:[0,1].map(()=>({p:0,used:0,version:0,gen:0,token:false,result:null,commitGen:null}))};
 const key=s=>JSON.stringify(s),q=[start],seen=new Set([key(start)]);
 let edges=0,terminal=0,retries=0,revocations=0,admitted=0;
 for(let qi=0;qi<q.length;qi++){
  const s=q[qi];
  if(s.L.every(x=>x.p===2)){terminal++;const n=s.L.filter(x=>x.result===true).length;
   const total=s.L.reduce((z,x,i)=>z+(x.result?costs[i]:0),0);
   if(s.used!==total||s.used>cap||n>1||(!s.token&&n!==1&&!s.revoked)|| (s.revoked&&s.token))throw Error("revocation invariant");
   continue;
  }
  const next=[];
  if(!s.revoked){const t={...s,gen:s.gen+1,revoked:true,token:false,L:s.L.map(x=>({...x}))};next.push({t,kind:"revoke"});}
  for(let i=0;i<2;i++){
   if(s.L[i].p===2)continue;
   const t={...s,L:s.L.map(x=>({...x}))},l=t.L[i],c=costs[i];
   if(l.p===0){l.used=t.used;l.version=t.version;l.gen=t.gen;l.token=t.token;l.p=1;}
   else if(l.version!==t.version||l.gen!==t.gen){l.p=0;retries++;}
   else if(!t.revoked&&t.token&&l.token&&c>0&&c<=cap-l.used){
    t.used+=c;t.version++;t.token=false;l.p=2;l.result=true;l.commitGen=t.gen;admitted++;
   }else{l.p=2;l.result=false;}
   next.push({t,kind:"actor"});
  }
  for(const {t} of next){const k=key(t);if(!seen.has(k)){seen.add(k);q.push(t);edges++;}}
 }
 return {states:seen.size,edges,terminal,retries,admitted,revocations};
}
const result={pairs:0,states:0,edges:0,terminal:0,retries:0,violations:0};
for(let cap=0;cap<=6;cap++)for(let a=0;a<=6;a++)for(let b=0;b<=6;b++){
 const r=explore(cap,[a,b]);result.pairs++;
 for(const k of ["states","edges","terminal","retries"])result[k]+=r[k];
}
if(result.pairs!==343)throw Error("incomplete grid");
console.log(JSON.stringify(result));
