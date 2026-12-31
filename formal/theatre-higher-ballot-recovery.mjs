// Bounded 3-member, 3-ballot, 1-slot model. Atomic phase-one and one value per ballot assumed.
function explore(mode='correct'){
 const n=3,B=3,init={a:Array.from({length:n},()=>[0,0,0]),bind:[0,0,0],votes:[0,0,0],chosen:0};
 const q=[init],seen=new Set([JSON.stringify(init)]),parents=[[-1,'start']];let edges=0,denied=0,adoptions=0;
 const ids=m=>[0,1,2].filter(i=>m&(1<<i));
 const witness=(k)=>{let t=[];for(;k>=0;k=parents[k][0])t.push(parents[k][1]);return t.reverse()};
 for(let k=0;k<q.length;k++){
  const s=q[k];if(s.chosen===3)return {fault:'conflicting decisions',states:q.length,trace:witness(k)};
  const add=(t,event)=>{edges++;const key=JSON.stringify(t);if(!seen.has(key)){seen.add(key);q.push(t);parents.push([k,event]);}};
  for(let b=1;b<=B;b++){
   for(const mask of [3,5,6,7])for(const want of [1,2]){
    const members=ids(mask);if(s.bind[b-1]||members.some(i=>s.a[i][0]>b)){denied++;continue;}
    const best=members.map(i=>s.a[i]).reduce((x,y)=>x[1]>=y[1]?x:y,[0,0,0]);
    const val=mode==='ignore-adoption'?want:best[2]||want;
    if(best[2]&&val===best[2])adoptions++;
    const t=structuredClone(s);t.bind[b-1]=val;for(const i of members)t.a[i][0]=b;add(t,`prepare ${b} ${mask} ${val}`);
   }
   for(let i=0;i<n;i++){
    const v=s.bind[b-1];if(!v||s.a[i][0]>b&&mode!=='ignore-promise'){denied++;continue;}
    const t=structuredClone(s);t.a[i]=[Math.max(b,s.a[i][0]),b,v];t.votes[b-1]|=1<<i;
    let votes=t.votes[b-1];if(mode==='mix-ballots')for(let j=0;j<B;j++)if(t.bind[j]===v)votes|=t.votes[j];
    if(ids(votes).length>=2){
      if(mode==='mix-ballots'&&!t.votes.some((mask,j)=>t.bind[j]===v&&ids(mask).length>=2))return {fault:'uncertified mixed-ballot decision',states:q.length,trace:[...witness(k),`accept ${b} ${i} ${v}`]};
      t.chosen|=v;
    }
    add(t,`accept ${b} ${i} ${v}`);
   }
  }
 }
 return {states:q.length,edges,denied,adoptions};
}
function verify(){const good=explore();if(good.fault||!good.adoptions)throw Error(JSON.stringify(good));const mutants={};for(const m of ['ignore-adoption','ignore-promise','mix-ballots']){const r=explore(m);if(!r.fault)throw Error('mutant survived '+m);mutants[m]=r;}return {good,mutants};}
console.log(JSON.stringify(verify()));
