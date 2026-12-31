// Bounded snapshot read cut, two overlapping writers and independent application.
// Atomic lock admission and durable recovery are assumed; not a distributed locking implementation.
function explore(mode="correct"){
 const plans=[[0,1],[0,2]],delta=[60,40],init=[0,0,0,0,100,0,0,0,-1,-1,-1,1,0,0,0];
 // phases A/B, apply bitsets A/B, balances, read next index (0 idle,1..3 reading,4 done), read values, online, expected balances.
 const q=[{s:init,parent:-1,label:"start"}],seen=new Set([init.join(",")]);let edges=0,reads=0,partial=0,blocked=0,crashPending=0;
 for(let k=0;k<q.length;k++){
   const {s}=q[k],phase=s.slice(0,2),applied=s.slice(2,4),bal=s.slice(4,7),r=s[7],values=s.slice(8,11),online=s[11],expect=s.slice(12,15);
   const active=phase.map((p,i)=>p===1||p===2&&!(mode==="early_release"&&applied[i]!==0));
   if(r===4&&(values.some((v,i)=>v!==expect[i])||values.reduce((a,b)=>a+b,0)!==100)){
      let trace=[];for(let j=k;j>0;j=q[j].parent)trace.push(q[j].label);
      return {mode,fault:"non-atomic read cut",trace:trace.reverse(),values,expect};
   }
   if(r===4)reads++;
   if(phase.some((p,i)=>p===2&&applied[i]!==0&&applied[i]!==3))partial++;
   if(!online&&active.some(Boolean))crashPending++;
   const add=(t,label)=>{edges++;let key=t.join(",");if(!seen.has(key)){seen.add(key);q.push({s:t,parent:k,label})}};
   let t=s.slice();t[11]=1-online;add(t,online?"crash coordinator":"recover coordinator");
   if(r===0){
      if(!active.some(Boolean)||mode==="read_while_reserved"){
        t=s.slice();t[7]=1;t.splice(12,3,...bal);add(t,"begin snapshot read");
      }else blocked++;
   }
   if(r>=1&&r<=3){t=s.slice();t[7]=r+1;t[7+r]=bal[r-1];add(t,"read actor "+(r-1))}
   if(r===4){t=s.slice();t[7]=0;t.splice(8,3,-1,-1,-1);t.splice(12,3,0,0,0);add(t,"finish read")}
   if(!online)continue;
   for(let i=0;i<2;i++){
      if(phase[i]===0){
         if(!active[1-i]&&(r===0||r===4||mode==="no_read_reservation")&&bal[0]>=delta[i]){
            t=s.slice();t[i]=1;add(t,"prepare tx "+i);
         }
         t=s.slice();t[i]=4;add(t,"abort tx "+i);
      }
      if(phase[i]===1){t=s.slice();t[i]=2;add(t,"commit tx "+i);t=s.slice();t[i]=4;add(t,"abort prepared tx "+i)}
      if(phase[i]===2){
         for(let j=0;j<2;j++)if(!(applied[i]&(1<<j))){
            t=s.slice();t[2+i]|=1<<j;t[4+plans[i][j]]+=j===0?-delta[i]:delta[i];if(t[2+i]===3)t[i]=3;add(t,"apply tx "+i+" actor "+plans[i][j]);
         }
      }
   }
 }
 if(mode!=="correct")throw Error("survived "+mode);
 if(!reads||!partial||!blocked||!crashPending)throw Error("vacuous");
 return {mode,states:q.length,edges,reads,partial,blocked,crashPending};
}
const results=[explore(),...["early_release","read_while_reserved","no_read_reservation"].map(explore)];
if(results[0].states!==216||results[0].edges!==530||results.slice(1).some(x=>!x.fault))throw Error('unexpected result');
console.log(JSON.stringify(results,null,2));
