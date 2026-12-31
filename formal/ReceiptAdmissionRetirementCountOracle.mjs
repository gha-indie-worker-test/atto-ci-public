// Symmetry quotient of the atomic receipt state machine. No JVM memory-order
// or runtime refinement claim. Every edge carries a labeled multiplicity.
const labels=["U","P","S","F","Cs","Cf","Rs","Rf"];
const fac=[1];for(let i=1;i<=12;i++)fac.push(fac[i-1]*i);
const weight=(n,c)=>fac[n]/c.reduce((a,x)=>a*fac[x],1);
const rank=(g,c)=>g+c.reduce((a,x,i)=>a+x*[0,1,2,2,3,3,3,3][i],0);
const credit=(g,c)=>c[5]+(g===2?c[3]+c[7]:0);
function demand(ok,msg){if(!ok)throw Error(msg);}
function verify(n,mutant=""){
 const init=[n,0,0,0,0,0,0,0], queue=[[0,init,0]], seen=new Set(["0:"+init]);
 let states=0,edges=0,stutters=0,published=0,dead=0;
 for(let at=0;at<queue.length;at++){
  const [g,c,v]=queue[at],w=weight(n,c);states+=w;if(g===2)published+=w;
  demand(c.reduce((a,b)=>a+b,0)===n&&c.every(x=>Number.isInteger(x)&&x>=0),"population conservation");
  demand(v===credit(g,c)&&v>=0&&v<=n,"failure credit conservation");
  demand(g!==2||c[1]===0,"publish before completion");
  demand(g!==0||(c[6]===0&&c[7]===0),"snapshot before close");
  let progress=0;
  function edge(ng,next,nv,m){
   edges+=w*m;
   demand(nv===credit(ng,next),"failure credit conservation");
   demand(ng!==2||next[1]===0,"publish before completion");
   demand(!(g!==0&&next[0]<c[0]),"late admission");
   const key=ng+":"+next;
   if(key===g+":"+c){stutters+=w*m;return;}
   demand(rank(ng,next)>rank(g,c)&&rank(ng,next)<=3*n+2,"strict progress rank");
   progress++;
   if(!seen.has(key)){seen.add(key);queue.push([ng,next,nv]);}
  }
  function move(i,j,delta=0){if(!c[i])return;const t=c.slice();t[i]--;t[j]++;edge(g,t,v+delta,c[i]);}
  if(g===0||mutant==="late-admit")move(0,1);
  move(1,2);move(1,3);
  if(g===0){move(2,4);move(3,5,mutant==="drop-early"?0:1);}
  else {move(2,6);move(3,7,mutant==="snapshot-double"?1:0);}
  for(const i of [4,5,6,7])if(c[i])edge(g,c,v+(mutant==="duplicate-count"&&i===5?1:0),c[i]);
  if(g===0)edge(1,c,v,1);
  if(g===1&&(c[1]===0||mutant==="early-publish"))edge(2,c,v+(mutant==="drop-snapshot"?0:c[3]+c[7]),1);
  if(!progress&&g!==2)dead+=w;
 }
 const expected={states:6**n+8**n+7**n,edges:7*n*6**(n-1)+6**n+8*n*8**(n-1)+7**n+6*n*7**(n-1),stutters:2*n*6**(n-1)+4*n*8**(n-1)+4*n*7**(n-1),published:7**n,dead:0};
 const actual={states,edges,stutters,published,dead};
 demand(JSON.stringify(actual)===JSON.stringify(expected),"weighted census");
 return {n,quotientStates:seen.size,...actual};
}
const results=[];for(let n=1;n<=10;n++)results.push(verify(n));
const mutants={};
for(const m of ["late-admit","drop-early","snapshot-double","duplicate-count","early-publish","drop-snapshot"]){
 let detected=false;try{verify(2,m);}catch(e){detected=true;mutants[m]=e.message;}
 demand(detected,"undetected mutant "+m);
}
const report={results,mutants,scope:"atomic symmetric receipt model; weighted labeled census and conditional rank"};
console.log(JSON.stringify(report));
