// HOST_ONLY: exact BigInt reference policy binder and bounded traces; no compiler/runtime proof.
import { test } from 'node:test';
function checkReadyPolicies() {
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
  const max=9223372036854775807n;
  const canonical=(arg, aliases=new Map(), path=new Set())=>{
    if(typeof arg==="string"){
      if(path.has(arg)||path.size>=32||!aliases.has(arg))throw Error("alias");
      return canonical(aliases.get(arg),aliases,new Set([...path,arg]));
    }
    if(arg.schema!=="intrinsic:Ready"||!Array.isArray(arg.entries))throw Error("schema");
    const values=new Map();
    for(const [k,v] of arg.entries){
      if(!["rl","per","burst","cooldown","limit"].includes(k)||values.has(k)||typeof v!=="bigint"||v<=0n||v>max)throw Error("invalid formal");
      values.set(k,v);
    }
    const R=values.get("rl"),P=values.get("per")??(R!==undefined?1000n:null),B=values.get("burst");
    if(R===undefined&&(values.has("per")||B!==undefined))throw Error("missing rl");
    if(R!==undefined&&R>1000000n)throw Error("history budget");
    if(B!==undefined&&(B>R||B*P>max))throw Error("burst bound");
    return {R:R??null,P,B:B??null,C:values.get("cooldown")??null,L:values.get("limit")??null};
  };
  const inline=(entries)=>({schema:"intrinsic:Ready",entries});
  const key=p=>JSON.stringify(p,(_,v)=>typeof v==="bigint"?String(v):v);
  const init=(p,t=0n)=>({last:t,credit:p.B===null?null:p.B*p.P,h:[],count:0n});
  const commit=(p,s,t,win=true)=>{
    if(t<s.last||t>max)throw Error("clock");
    if(!win)return s;
    const h=p.R===null?[]:s.h.filter(x=>x>t-p.P);
    const credit=p.B===null?null:((s.credit+p.R*(t-s.last))>p.B*p.P?p.B*p.P:s.credit+p.R*(t-s.last));
    if((p.L!==null&&s.count>=p.L)||(p.C!==null&&s.count>0n&&t-s.last<p.C)||(p.R!==null&&BigInt(h.length)>=p.R)||(credit!==null&&credit<p.P))return s;
    return {last:t,credit:credit===null?null:credit-p.P,h:p.R===null?[]:[...h,t],count:s.count+1n};
  };
  const input=inline([["rl",100n],["per",1000n],["burst",20n]]);
  const aliases=new Map([["MyReadyParams",input],["Alias","MyReadyParams"]]);
  const p=canonical(input),q=canonical("Alias",aliases);
  assert(key(p)===key(q),"alias equality");
  assert(key(p)===key(canonical(inline([["burst",20n],["rl",100n]]))),"default/order");
  let negative=0;
  for(const arg of [inline([["rl",1n],["rl",1n]]),inline([["burst",1n]]),inline([["rl",2n],["burst",3n]]),inline([["rl",0n]]),inline([["rl",1n],["per",0n]]),inline([["rl",1n],["unknown",1n]]),inline([["rl",1]]),{schema:"user:Ready",entries:input.entries},"Missing","Cycle",inline([["rl",2n],["per",max],["burst",2n]]),inline([["rl",1000001n]])]){
    let failed=false;try{canonical(arg,new Map([...aliases,["Cycle","Cycle"]]))}catch{failed=true}assert(failed,"negative accepted");negative++;
  }
  let s=init(p),other=init(q);for(let i=0;i<20;i++)s=commit(p,s,0n);
  assert(s.count===20n&&commit(p,s,0n)===s,"initial burst");
  assert(commit(p,s,9n)===s,"refill rounding");
  assert(commit(p,s,10n).count===21n,"refill exact");
  assert(commit(p,s,100n,false)===s,"failed commit");
  assert(commit(q,other,0n).count===1n,"per-arm state");
  for(let t=10n;t<1000n;t+=10n)s=commit(p,s,t);
  assert(s.count===100n&&commit(p,s,999n)===s,"rolling cap");
  assert(commit(p,s,1000n).count===101n,"rolling expiry");
  assert(commit(p,init(p),max).count===1n,"large idle saturation");
  const small=canonical(inline([["rl",3n],["per",4n],["burst",2n]]));
  let states=[{s:init(small),t:0n,all:[]}],seen=new Set(),edges=0;
  for(let d=0;d<10;d++){
    const next=[];
    for(const x of states)for(const a of ["tick","commit","lose"]){
      const t=x.t+(a==="tick"?1n:0n);
      const n=a==="tick"?x.s:commit(small,x.s,t,a==="commit");
      const all=n===x.s?x.all:[...x.all,t];
      assert(n.credit>=0n&&n.credit<=small.B*small.P,"credit bounds");
      assert(BigInt(all.filter(v=>v>t-small.P).length)<=small.R,"rolling bound");
      for(const start of [0n,...all]){
        const k=BigInt(all.filter(v=>v>=start&&v<=t).length);
        assert(k*small.P<=small.B*small.P+small.R*(t-start),"burst envelope");
      }
      if(a==="lose")assert(n===x.s,"loser effect");
      // Compare alias and inline transition for every explored edge.
      assert(key(n)===key(a==="tick"?x.s:commit(canonical("Small",new Map([["Small",inline([["burst",2n],["per",4n],["rl",3n]])]])),x.s,t,a==="commit")),"alias trace");
      edges++;
      const x2={s:n,t,all},k=key(x2);if(!seen.has(k)){seen.add(k);next.push(x2)}
    }
    states=next;
  }
  return {negative,states:seen.size,edges,depth:10,directed:"PASS"};
}

test('Ready aliases, burst and rolling-window refinement',()=>console.log(JSON.stringify(checkReadyPolicies())));
