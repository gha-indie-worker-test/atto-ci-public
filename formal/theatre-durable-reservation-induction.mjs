// Finite inductive closure of a two-identity single-reservation abstraction.
// Models atomic durable state, not SQLite, authentication, liveness or arbitrary transaction counts.
function check(){
 const phases=['idle','prepared','committed','applied','aborted'];
 const states=[];
 for(const p of phases)for(const q of phases)for(const lock of [-1,0,1])for(const effect of [0,1,2,3]) {
  states.push({p:[p,q],lock,effect});
 }
 const valid=s=>s.p.every((p,i)=>((p==='prepared'||p==='committed')===(s.lock===i))&&((p==='applied')===!!(s.effect&(1<<i))));
 const step=(s,i,op,mode)=>{
  const n={p:[...s.p],lock:s.lock,effect:s.effect};const p=s.p[i];
  if(op==='prepare'&&p==='idle'&&s.lock===-1){n.p[i]='prepared';n.lock=i;}
  else if(op==='commit'&&p==='prepared'&&s.lock===i){n.p[i]='committed';if(mode==='earlyRelease')n.lock=-1;}
  else if(op==='apply'&&p==='committed'&&s.lock===i){n.p[i]='applied';n.lock=-1;if(mode!=='lostEffect')n.effect|=1<<i;}
  else if(op==='abort'&&p==='prepared'&&s.lock===i){n.p[i]='aborted';n.lock=-1;}
  else if(op==='abort'&&p==='idle'){n.p[i]='aborted';if(mode==='foreignRelease')n.lock=-1;}
  else if(op==='crash'){if(mode==='volatileLock')n.lock=-1;}
  return n;
 };
 const modes=['correct','earlyRelease','lostEffect','foreignRelease','volatileLock'];
 const results={};
 for(const mode of modes){
  let cases=0,bad=0,witness=null;
  for(const s of states.filter(valid))for(let i=0;i<2;i++)for(const op of ['prepare','commit','apply','abort','crash']){
   const n=step(s,i,op,mode);cases++;
   if(!valid(n)){bad++;if(!witness)witness={s,i,op,n};}
  }
  results[mode]={cases,bad,witness};
 }
 if(results.correct.bad||!results.correct.cases||modes.slice(1).some(m=>!results[m].bad))throw Error('induction or mutant failed');
 return {allStates:states.length,validStates:states.filter(valid).length,results};
}
console.log(JSON.stringify(check(),null,2));
