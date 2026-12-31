// Bounded model of retained admission; not a proof of SQLite or compaction.
function verifyRetention(){
 const initial={rows:[],commits:0,proposals:[]};
 const A=2,T=3,S=2,keys=[["t","a","s0","x"],["t","a","s1","x"],["t","a","s1","y"],["t","b","s0","x"],["t","b","s0","y"],["u","a","s0","x"]];
 const modes=["slotOnly","omitTenant","evictTerminal","replayAppend","splitCommit"];
 const clone=x=>JSON.parse(JSON.stringify(x));
 const counts=(rows,key)=>[rows.filter(r=>r[0]===key[0]&&r[1]===key[1]).length,rows.filter(r=>r[0]===key[0]).length,rows.filter(r=>r[0]===key[0]&&r[1]===key[1]&&r[2]===key[2]).length];
 const equal=(a,b)=>a.slice(0,4).every((v,i)=>v===b[i]);
 function edges(s,mode="none"){
  const out=[];
  for(const key of keys){
    const found=s.rows.find(r=>equal(r,key));
    if(found){if(mode==="replayAppend"){const t=clone(s);t.rows.push([...key,0]);t.commits++;out.push(["retry",t]);}else out.push(["retry",clone(s)]);continue;}
    let t=clone(s);let [a,n,z]=counts(t.rows,key);
    if(mode==="evictTerminal"&&(a>=A||n>=T)){const k=t.rows.findIndex(r=>r[0]===key[0]&&r[4]===1);if(k!==-1)t.rows.splice(k,1);[a,n,z]=counts(t.rows,key);}
    const fits=(mode==="slotOnly"?z<S:mode==="omitTenant"?a<A:a<A&&n<T)&&z<S;
    if(fits){t.rows.push([...key,0]);t.commits++;out.push(["commit",t]);}else out.push(["reject",mode==="splitCommit"?{...t,commits:t.commits+1}:t]);
  }
  for(let i=0;i<s.rows.length;i++)if(s.rows[i][4]===0){const t=clone(s);t.rows[i][4]=1;out.push(["terminal",t]);}
  out.push(["crash",clone(s)]);
  return out;
 }
 function valid(s,op,t){
  if(t.commits!==t.rows.length)return false;
  if(t.rows.some((r,i)=>t.rows.some((q,j)=>i!==j&&equal(r,q))))return false;
  if(t.rows.some(r=>{const [a,n,z]=counts(t.rows,r);return a>A||n>T||z>S;}))return false;
  if(s.rows.some(r=>!t.rows.some(q=>equal(r,q)&&q[4]>=r[4])))return false;
  if((op==="retry"||op==="reject"||op==="crash")&&JSON.stringify(s)!==JSON.stringify(t))return false;
  return true;
 }
 const canon=s=>JSON.stringify({...s,rows:s.rows.slice().sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)))});
 const q=[initial],seen=new Set([canon(initial)]),witnesses=Object.fromEntries(modes.map(m=>[m,0]));let transitions=0;
 for(let i=0;i<q.length;i++){const s=q[i];for(const [op,t] of edges(s)){if(!valid(s,op,t))throw Error(op);transitions++;const k=canon(t);if(!seen.has(k)){seen.add(k);q.push(t);}}for(const m of modes)for(const [op,t] of edges(s,m))if(!valid(s,op,t))witnesses[m]++;}
 if(Object.values(witnesses).some(x=>x===0))throw Error(JSON.stringify(witnesses));return {states:q.length,transitions,witnesses};
}
console.log(JSON.stringify(verifyRetention(),null,2));
