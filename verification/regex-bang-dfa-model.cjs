"use strict";
function verify() {
  const alphabet=[0,1];
  const all=[];
  for(let mask=0;mask<16;mask++) for(let f=0;f<4;f++) all.push({t:Array.from({length:2},(_,q)=>alphabet.map(a=>(mask>>(q*2+a))&1)), f:[!!(f&1),!!(f&2)]});
  function accept(d,w){let q=0;for(const a of w)q=d.t[q][a];return d.f[q];}
  function witness(a,b,p,limit=4) {
    const todo=[[0,0,[]]], seen=new Set(["0,0"]);
    let expanded=0;
    for(let i=0;i<todo.length;i++){
      if(expanded>=limit)return {status:"UNKNOWN"};
      expanded++;
      const [x,y,w]=todo[i];
      if(p(a.f[x],b.f[y]))return {status:"WITNESS",word:w};
      for(const c of alphabet){const u=a.t[x][c],v=b.t[y][c],k=u+","+v;if(!seen.has(k)){seen.add(k);todo.push([u,v,[...w,c]]);}}
    }
    return {status:"EMPTY"};
  }
  const words=[[]]; for(let i=0;i<3;i++)for(const w of words.filter(w=>w.length===i))for(const c of alphabet)words.push([...w,c]);
  const ops=[(x,y)=>x&&y,(x,y)=>x&&!y,(x,y)=>!x&&!y,(x,y)=>x!==y];
  let checked=0;
  for(const a of all)for(const b of all)for(const p of ops){
    const r=witness(a,b,p);
    const expected=words.some(w=>p(accept(a,w),accept(b,w)));
    if(r.status==="UNKNOWN"||(r.status==="WITNESS")!==expected)throw Error("product disagreement");
    if(r.status==="WITNESS"&&!p(accept(a,r.word),accept(b,r.word)))throw Error("invalid witness");
    if(witness(a,b,p,0).status!=="UNKNOWN")throw Error("budget must not prove emptiness");
    checked++;
  }
  const reject={t:[[0,0],[1,1]],f:[false,false]}, later={t:[[1,0],[1,1]],f:[false,true]}, yes={t:[[0,0],[1,1]],f:[true,true]};
  if(witness(reject,later,ops[0]).status!=="EMPTY"||witness(yes,later,ops[0],1).status!=="UNKNOWN"||witness(yes,yes,ops[0]).word.length!==0)throw Error("boundary regression");
  return {automata:all.length,product_obligations:checked,budget_checks:checked,word_oracle_max_length:3,boundary_checks:3};
}
console.log(JSON.stringify(verify()));
