"use strict";
function verifyNfa() {
  // Two-state epsilon-NFAs, binary alphabet, start state 0.
  const words=[[]];
  for(let n=0;n<3;n++)for(const w of words.filter(x=>x.length===n))for(const c of [0,1])words.push([...w,c]);
  const bits=m=>[0,1].filter(q=>m&(1<<q));
  function close(m,e){for(let old=-1;old!==m;){old=m;for(const q of bits(m))m|=e[q];}return m;}
  function step(m,c,t,e){let n=0;for(const q of bits(m))n|=t[q][c];return close(n,e);}
  // Independent path search in the finite (state,input-offset) graph.
  function oracle(t,e,f,w){
    const queue=[[0,0]],seen=new Set(["0:0"]);
    for(let i=0;i<queue.length;i++){
      const [q,k]=queue[i];
      if(k===w.length&&(f&(1<<q)))return true;
      const next=bits(e[q]).map(p=>[p,k]);
      if(k<w.length)for(const p of bits(t[q][w[k]]))next.push([p,k+1]);
      for(const [p,j] of next){const key=p+":"+j;if(!seen.has(key)){seen.add(key);queue.push([p,j]);}}
    }
    return false;
  }
  function determinize(t,e,f,budget){
    if(!Number.isSafeInteger(budget)||budget<1)return {kind:"UNKNOWN"};
    const start=close(1,e),queue=[start],seen=new Set(queue),rows=new Map();
    for(let i=0;i<queue.length;i++){
      const m=queue[i],row=[0,1].map(c=>step(m,c,t,e));
      for(const n of row)if(!seen.has(n)){
        if(seen.size>=budget)return {kind:"UNKNOWN"};
        seen.add(n);queue.push(n);
      }
      rows.set(m,row);
    }
    return {kind:"COMPLETE",start,rows,f};
  }
  function accept(d,w){let m=d.start;for(const c of w)m=d.rows.get(m)[c];return !!(m&d.f);}
  let machines=0,checks=0,budgets=0,unknown=0;
  for(let m=0;m<256;m++)for(let ep=0;ep<16;ep++)for(let f=0;f<4;f++){
    const t=[[m&3,(m>>2)&3],[(m>>4)&3,(m>>6)&3]],e=[ep&3,(ep>>2)&3];
    const d=determinize(t,e,f,4);
    if(d.kind!=="COMPLETE")throw Error("complete budget rejected");
    for(const w of words){if(accept(d,w)!==oracle(t,e,f,w))throw Error("determinization mismatch");checks++;}
    for(let b=0;b<=4;b++){
      const limited=determinize(t,e,f,b);
      if((limited.kind==="COMPLETE")!==(b>=d.rows.size))throw Error("wrong admission");
      if(limited.kind==="UNKNOWN"){unknown++;if("rows" in limited)throw Error("partial executable program escaped");}
      else for(const w of words)if(accept(limited,w)!==accept(d,w))throw Error("budget changed semantics");
      budgets++;
    }
    machines++;
  }
  return {machines,checks,budgets,unknown,words:words.length};
}
console.log(JSON.stringify(verifyNfa()));
