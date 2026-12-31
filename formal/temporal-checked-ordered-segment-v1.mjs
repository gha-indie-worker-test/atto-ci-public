// Full Atto only. Four leaves, bounded concatenation, atomic staged point updates.
// Partial associative operation under a length limit; no generic storage or compiler proof.
function checkedSegment(mutant=""){
  // Ordered bounded concatenation, empty identity; length bound applies to every node.
  const n=4,limit=4,values=["","a","b","ab","ba","aaa"];
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const fail=m=>{throw Error(m)};
  const direct=a=>["",a.join(""),a.slice(0,2).join(""),a.slice(2).join(""),...a];
  const start={a:["","","",""],t:Array(8).fill("")};
  const q=[start],seen=new Set([JSON.stringify(start.a)]);
  let transitions=0,commits=0,rollbacks=0,cancellations=0,queries=0,late=0;
  for(let i=0;i<q.length;i++){
    const s=q[i];if(!same(s.t,direct(s.a)))fail("representation");
    for(let l=0;l<=n;l++)for(let r=l;r<=n;r++){
      let x="",y="",p=l+n,k=r+n;
      while(p<k){if(p&1)x+=s.t[p++];if(k&1)y=s.t[--k]+y;p>>=1;k>>=1;}
      if(x+y!==s.a.slice(l,r).join(""))fail("ordered range");
      queries++;
    }
    for(let k=0;k<n;k++)for(const value of values)for(const cancel of [false,true]){
      transitions++;const a=s.a.slice();a[k]=value;const expected=direct(a);
      const okExpected=!cancel&&expected.every(v=>v.length<=limit);
      const out=s.t.slice(),staged=new Map();let p=n+k,v=value,ok=true;
      while(p>=1){
        if(v.length>limit){ok=false;if(staged.size>1)late++;break;}
        staged.set(p,v);if(mutant==="partial")out[p]=v;
        if(p===1)break;
        const sibling=s.t[p^1];
        v=(p&1)?(mutant==="reverse"?v+sibling:sibling+v):v+sibling;
        p>>=1;
      }
      if(cancel&&mutant!=="ignore-cancel")ok=false;
      if(ok)for(const [p,v] of staged)out[p]=v;
      if(ok!==okExpected)fail("admission");
      if(!ok){if(!same(out,s.t))fail("rollback");if(cancel)cancellations++;else rollbacks++;continue;}
      if(!same(out,expected))fail("ordered update");
      commits++;const key=JSON.stringify(a);if(!seen.has(key)){seen.add(key);q.push({a,t:out});}
    }
  }
  if(!commits||!rollbacks||!cancellations||!late)fail("vacuous");
  return {states:seen.size,transitions,commits,rollbacks,cancellations,queries,late};
}
function main(){const result=checkedSegment();const mutants={"partial":"rollback","reverse":"ordered update","ignore-cancel":"admission"};for(const [m,expected] of Object.entries(mutants)){let caught=false;try{checkedSegment(m)}catch(e){if(e.message!==expected)throw e;caught=true;}if(!caught)throw Error("undetected "+m);}return {...result,mutants:3,evidence:"BOUNDED_ABSTRACT_MODEL_ONLY"}}
console.log(JSON.stringify(main()));
