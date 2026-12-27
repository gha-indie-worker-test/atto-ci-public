// Full Atto only. Four leaves, bounded signed cell and leaf values; exact mathematical prefix oracle.
// Atomic staged update model, not a concrete storage, concurrent, compiler or crash proof.
function verifyFenwick(mutant = "") {
  const n=4, min=-3, max=3;
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const fits=x=>x>=min&&x<=max;
  const direct=(a)=>a.map((_,j)=>{const k=j+1;return a.slice(k-(k&-k),k).reduce((x,y)=>x+y,0);});
  const check=(ok,label)=>{if(!ok)throw new Error(label);};
  const queue=[{a:[0,0,0,0],t:[0,0,0,0]}],seen=new Set([JSON.stringify(queue[0].a)]);
  let transitions=0,accepted=0,overflow=0,cancelled=0,late=0;
  for(let q=0;q<queue.length;q++){
    const {a,t}=queue[q];
    check(eq(t,direct(a)),"representation");
    for(let k=0;k<=n;k++){
      let sum=0;for(let j=k;j>0;j-=j&-j)sum+=t[j-1];
      check(sum===a.slice(0,k).reduce((x,y)=>x+y,0),"prefix refinement");
    }
    for(let i=0;i<n;i++)for(const d of [-2,-1,0,1,2])for(const cancel of [false,true]){
      transitions++;
      const next=a.slice();next[i]+=d;
      const target=direct(next);
      const allowed=!cancel&&next.every(fits)&&target.every(fits);
      const out=t.slice(), staged=[];let ok=fits(next[i]),writes=0;
      if(ok)for(let j=i+1;j<=n;j+=j&-j){
        const v=t[j-1]+d;
        if(!fits(v)){ok=false;if(writes>0)late++;break;}
        staged.push([j-1,v]);writes++;
        if(mutant==="partial-write")out[j-1]=v;
        if(mutant==="skip-ancestor")break;
      }
      if(cancel&&mutant!=="ignore-cancel")ok=false;
      if(ok)for(const [j,v] of staged)out[j]=v;
      check(ok===allowed,"admission refinement");
      if(!ok){check(eq(out,t),"failure atomicity");if(cancel)cancelled++;else overflow++;continue;}
      accepted++;check(eq(out,target),"update refinement");
      const key=JSON.stringify(next);
      if(!seen.has(key)){seen.add(key);queue.push({a:next,t:out});}
    }
  }
  check(accepted>0&&overflow>0&&cancelled>0&&late>0,"nonvacuous coverage");
  return {states:seen.size,transitions,accepted,overflow,cancelled,late};
}
function main(){
  const result=verifyFenwick();
  const controls={"partial-write":"failure atomicity","skip-ancestor":"update refinement","ignore-cancel":"admission refinement"};
  for(const [name,expected] of Object.entries(controls)){
    let caught=false;try{verifyFenwick(name);}catch(e){if(e.message!==expected)throw e;caught=true;}
    if(!caught)throw new Error("undetected mutant "+name);
  }
  return {...result,mutationControls:3,evidence:"BOUNDED_ABSTRACT_MODEL_ONLY"};
}
console.log(JSON.stringify(main()));
