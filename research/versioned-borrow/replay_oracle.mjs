// Research-only bounded replay/rollback model, abstract reader gate, independent prefix oracle.
// Two fields bounded to 4, six two-op batches, at most three publications.
function check(){
 const batches=[[[0,"add",1],[1,"add",2]],[[0,"set",1],[0,"add",1]],[[0,"add",1],[0,"set",1]],[[1,"set",2],[0,"add",2]],[[0,"add",1],[2,"add",1]],[[1,"add",3],[1,"add",2]]];
 const key=JSON.stringify, same=(a,b)=>key(a)===key(b);
 function apply(s,b){let n=s.slice();for(const [i,k,v] of b){if(i<0||i>=n.length)return null;let x=k==="set"?v:n[i]+v;if(x>4)return null;n[i]=x;}return n;}
 // Independent declarative oracle: take the suffix after the last set, sum increments.
 function oracle(s,b){if(b.some(([i])=>i<0||i>1))return null;
   const result=s.map((x,i)=>{const ops=b.filter(o=>o[0]===i);const last=ops.map(o=>o[1]).lastIndexOf("set");return (last<0?x:ops[last][2])+ops.slice(last+1).reduce((a,o)=>a+o[2],0);});
   // Every intermediate prefix must satisfy the bound, even if a later set hides overflow.
   for(let j=1;j<=b.length;j++){const pre=b.slice(0,j);for(let i=0;i<2;i++){const ops=pre.filter(o=>o[0]===i);const last=ops.map(o=>o[1]).lastIndexOf("set");if((last<0?s[i]:ops[last][2])+ops.slice(last+1).reduce((a,o)=>a+o[2],0)>4)return null;}}
   return result;
 }
 const start={g:0,active:[0,0],old:[0,0],pending:null,pin:false,expected:[0,0]};
 function* moves(s,f){if(!s.pin)yield ["pin old",{...s,pin:true}];else yield ["release",{...s,pin:false}];
   if(s.pin)return;
   if(s.pending){let log=s.pending;if(f==="reverse")log=log.slice().reverse();if(f==="drop")log=log.slice(1);
     const old=apply(s.old,log);yield ["replay",{...s,old,pending:null}];return;}
   if(s.g===3)return;
   for(const [i,b] of batches.entries()){const expected=oracle(s.expected,b),next=apply(s.old,b);if(!same(expected,next))throw Error("oracle discrepancy");
     if(next===null){if(f==="partial_reject"){const partial=apply(s.old,b.slice(0,1));if(partial&&!same(partial,s.old))yield [`invalid partial ${i}`,{...s,old:partial}];}continue;}
     yield [`publish ${i}`,{g:s.g+1,active:next,old:s.active,pending:b,pin:false,expected}];
   }
 }
 function bad(s){if(!same(s.active,s.expected))return "published payload mismatch";if(!s.pending&&!same(s.active,s.old))return "replay/rollback divergence";return null;}
 function explore(f){let q=[start],parent=[null],seen=new Set([key(start)]),edges=0;for(let i=0;i<q.length;i++){let s=q[i],v=bad(s);if(v){let t=[],j=i;while(parent[j]){let [p,l]=parent[j];t.push(l);j=p;}return {states:q.length,edges,violation:v,trace:t.reverse()};}for(const [l,n] of moves(s,f)){edges++;let k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);parent.push([i,l]);}}}return {states:q.length,edges,violation:null};}
 const results=[null,"reverse","drop","partial_reject"].map(f=>({fault:f??"baseline",...explore(f)}));if(results.some((r,i)=>Boolean(r.violation)!==Boolean(i)))throw Error(JSON.stringify(results));return results;
}
for(const r of check())console.log(JSON.stringify(r));
