// HOST_ONLY reference qualification for one initially owned allocation over acyclic CFGs.
// Requires complete access effects, no transfers, no asynchronous debt, no exceptional destructor.
// Observable finalization stays at the original exit. This is not a compiler pass or unbounded proof.
function verifyLastUse() {
 const N=5, end=N-1;
 const pairs=[];for(let i=0;i<N;i++)for(let j=i+1;j<N;j++)pairs.push([i,j]);
 function paths(g,i=0){if(i===end)return [[end]];return g[i].flatMap(j=>paths(g,j).map(p=>[i,...p]));}
 function plan(g,uses,observable,mutant="none"){
  const live=Array(N).fill(false);
  for(let i=end;i>=0;i--){
   const successors=mutant==="first_branch"?g[i].slice(0,1):g[i];
   live[i]=Boolean(uses&(1<<i))||successors.some(j=>live[j]);
  }
  return g.map((next,i)=>({
    before:(!observable||mutant==="early_effect")&&(!live[i]||(mutant==="ignore_current"&&!next.some(j=>live[j]))),
    after:i===end?mutant!=="omit_terminal":(!observable||mutant==="early_effect")&&!next.some(j=>live[j])
  }));
 }
 function check(g,ps,uses,observable,mutant){
  const p=plan(g,uses,observable,mutant);
  for(const path of ps){
   let done=false,actual=-1;
   for(let i=0;i<path.length;i++){
    const node=path[i];
    if(!done&&p[node].before){done=true;actual=2*i;}
    if(done&&(uses&(1<<node)))return {reason:"release precedes access",path,node};
    if(!done&&p[node].after){done=true;actual=2*i+1;}
   }
   if(!done)return {reason:"missing terminal release",path};
   let earliest=-1;
   // Independent prefix oracle: enumerate full continuations sharing the
   // observed prefix, never assume a branch decision before it is taken.
   for(let k=0;k<path.length&&earliest<0;k++){
    const prefix=path.slice(0,k+1);
    const candidates=ps.filter(q=>prefix.every((v,i)=>q[i]===v));
    if(!observable&&!candidates.some(q=>q.slice(k).some(v=>uses&(1<<v))))earliest=2*k;
    else if((!observable||k===path.length-1)&&!candidates.some(q=>q.slice(k+1).some(v=>uses&(1<<v))))earliest=2*k+1;
   }
   if(actual!==earliest)return {reason:"not earliest permitted checkpoint",path,actual,earliest};
  }
  return null;
 }
 let graphs=0,profiles=0,pathChecks=0;
 const mutants=["first_branch","ignore_current","early_effect","omit_terminal"];
 const counterexamples={};
 for(let mask=0;mask<(1<<pairs.length);mask++){
  const g=Array.from({length:N},()=>[]);
  for(let k=0;k<pairs.length;k++)if(mask&(1<<k)){const [a,b]=pairs[k];g[a].push(b);}
  const ps=paths(g);
  if(!ps.length||new Set(ps.flat()).size!==N||g.slice(0,end).some(a=>!a.length))continue;
  graphs++;
  for(let uses=0;uses<(1<<N);uses++)for(const observable of [false,true]){
   const bad=check(g,ps,uses,observable,"none");
   if(bad)throw Error(JSON.stringify({g,uses,observable,bad}));
   profiles++;pathChecks+=ps.length;
   for(const m of mutants)if(!counterexamples[m]){
    const failure=check(g,ps,uses,observable,m);
    if(failure)counterexamples[m]={g,uses,observable,...failure};
   }
  }
 }
 if(Object.keys(counterexamples).length!==mutants.length)throw Error("surviving mutation");
 return {graphs,profiles,pathChecks,counterexamples};
}
console.log(JSON.stringify(verifyLastUse(),null,2));
