// Abstract bounded model, not a compiler or guest execution receipt.
// Enumerate complete decompositions independently of suffix feasibility DP.
function* words(n, alphabet) {
  if (n===0) { yield []; return; }
  for (const t of words(n-1,alphabet)) for (const x of alphabet) yield [...t,x];
}
function witnesses(p,x,i=0,j=0,rests=[],captures=[]) {
  if(i===p.length) return j===x.length?[{rests,captures}]:[];
  const a=p[i];
  if(a==='*') {
    const out=[];
    for(let k=j;k<=x.length;k++) out.push(...witnesses(p,x,i+1,k,[...rests,k-j],captures));
    return out;
  }
  if(j===x.length || (typeof a==='number' && a!==x[j])) return [];
  return witnesses(p,x,i+1,j+1,rests,a==='c'?[...captures,x[j]]:captures);
}
function lower(p,x,mutation='') {
  const m=p.length,n=x.length;
  const dp=Array.from({length:m+1},()=>Array(n+1).fill(false));
  for(let j=0;j<=n;j++) dp[m][j]=mutation==='prefix'||j===n;
  for(let i=m-1;i>=0;i--) for(let j=n;j>=0;j--) {
    const a=p[i];
    dp[i][j]=a==='*' ? dp[i+1][j]||(j<n&&dp[i][j+1])
      : j<n&&(typeof a!=='number'||a===x[j])&&dp[i+1][j+1];
  }
  if(!dp[0][0]) return null;
  let j=0;const rests=[],captures=[];
  for(let i=0;i<m;i++) {
    if(!dp[i][j]) throw Error('lost invariant');
    if(p[i]==='*') {
      const ks=[];
      for(let k=j;k<=n;k++) if(dp[i+1][k]) ks.push(k);
      if(!ks.length) throw Error('missing suffix');
      const k=mutation==='greedy'?ks.at(-1):ks[0];rests.push(k-j);j=k;
    } else {
      if(j>=n) throw Error('out of bounds');
      if(p[i]==='c') captures.push(x[j]);
      j++;
    }
  }
  if(mutation!=='prefix'&&j!==n) throw Error('partial witness');
  return {rests,captures};
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const guard=w=>w===null||!w.captures.length||w.captures[0]<=0?null:w.captures;
function verify(){
  let cases=0,matched=0,mutants={greedy:0,prefix:0,retry_guard:0};
  for(let m=0;m<=5;m++) for(const p of words(m,['*','_','c',0,1])) {
    if(p.some((a,i)=>a==='*'&&p[i+1]==='*'))continue;
    for(let n=0;n<=4;n++) for(const x of words(n,[-1,0,1])) {
      const ws=witnesses(p,x),first=ws[0]??null,actual=lower(p,x);
      if(!same(first,actual))throw Error('first witness mismatch '+JSON.stringify({p,x,first,actual}));
      cases++;matched+=Number(first!==null);
      mutants.greedy+=Number(!same(first,lower(p,x,'greedy')));
      mutants.prefix+=Number(!same(first,lower(p,x,'prefix')));
      const retry=ws.find(w=>guard(w)!==null)??null;
      mutants.retry_guard+=Number(!same(guard(first),guard(retry)));
    }
  }
  if(cases!==412610||matched!==56120||mutants.greedy!==10164||mutants.prefix!==25596||mutants.retry_guard!==1212)throw Error('coverage or mutation drift');
  return {scope:'HOST_REFERENCE_ONLY',compiler_refinement:'NOT_PROVEN',cases,matched,mutants};
}
console.log(JSON.stringify(verify()));
