// Bounded reader crash/recovery and stale completion model.
// Atomic durable reservation, authority and writer admission are assumptions.
// This is not distributed locking, Raft, network transport or a compiled guest.
function explore(mode="correct") {
  // writer: 0 idle, 1 reserved, 2 committed, 3 applied, 4 aborted.
  // reader: 0 idle, 1 active, 2 completed, 3 aborted.
  // [writer, applied mask, reader, reservation, incarnation, reader owner,
  //  online, first sample, second sample, initial snapshot, published owner,
  //  current incarnation at publication]
  const initial=[0,0,0,0,1,0,1,-1,-1,-1,0,0];
  const states=[{s:initial,parent:-1,label:"initial"}], seen=new Set([initial.join(",")]);
  let edges=0, completed=0, adopted=0, crashed=0, aborted=0, partial=0, blocked=0, staleRejected=0;
  for(let i=0;i<states.length;i++){
    const {s}=states[i],[w,mask,r,res,inc,owner,online,a,b,snapshot,publisher,publishEpoch]=s;
    const trace=(why,label)=>{const labels=label?[label]:[];for(let j=i;j>0;j=states[j].parent)labels.push(states[j].label);return {mode,why,trace:labels.reverse(),state:s}};
    const step=(changes,label)=>{const t=s.slice();for(const [idx,v] of changes)t[idx]=v;edges++;const key=t.join(",");if(!seen.has(key)){seen.add(key);states.push({s:t,parent:i,label})}};
    const balance=[mask&1?40:100,mask&2?60:0];
    if(r===1&&!res)return trace("active durable read lost reservation");
    if(res&&r!==1)return trace("terminal or absent read retains reservation");
    if(r===1&&(w===1||w===2))return trace("writer overlaps reserved snapshot");
    if(r===2&&(a+b!==100||a!==(snapshot===0?100:40)||b!==(snapshot===0?0:60)))return trace("torn snapshot published");
    if(r===2&&(publisher!==owner||publisher!==publishEpoch))return trace("stale incarnation published result");
    if(r===3&&publisher)return trace("aborted reader published result");
    if(r===2)completed++;
    if(r===3)aborted++;
    if(w===2&&mask!==0&&mask!==3)partial++;
    if(r===1&&!online)crashed++;
    if(online&&inc===1)step([[6,0],[3,mode==="drop_on_crash"?0:res]],"crash reader");
    if(!online)step([[6,1],[4,2]],"restart reader with next incarnation");
    if(r===0&&online&&(w!==1&&w!==2||mode==="read_partial")){
      step([[2,1],[3,1],[5,inc],[9,mask===3?1:0]],"durably reserve full read set");
    }
    if(r===1&&online&&owner!==inc){
      adopted++;step([[5,inc]],"adopt durable read reservation");
      step([[2,3],[3,0]],"authoritatively abort stranded read");
    }
    if(r===1){
      for(const sender of [1,2]){
        if(sender>inc)continue;
        const authority=online&&sender===inc&&sender===owner;
        if(!authority)staleRejected++;
        if(authority&&a<0)step([[7,balance[0]]],"persist first sample");
        if(authority&&a>=0&&b<0)step([[8,balance[1]]],"persist second sample");
        const bypass=online&&((mode==="stale_finish"&&sender!==owner)||(mode==="pre_adoption_finish"&&sender===owner&&sender!==inc));
        if(a>=0&&b>=0&&(authority||bypass)){
          step([[2,2],[3,0],[10,sender],[11,inc]],"publish result from incarnation "+sender);
        }
      }
      if(online&&owner===inc)step([[2,3],[3,0]],"abort current read");
    }
    if(w===0){
      if(!res||mode==="ignore_reservation")step([[0,1]],"prepare writer");else blocked++;
      step([[0,4]],"abort unused writer");
    }
    if(w===1){step([[0,2]],"decide commit");step([[0,4]],"decide abort")}
    if(w===2){
      for(const bit of [1,2])if(!(mask&bit)){
        const m=mask|bit;
        step([[1,m],[0,m===3?3:2]],"apply actor "+bit);
      }
    }
  }
  if(mode!=="correct")throw Error("undetected mutant "+mode);
  if(!completed||!adopted||!crashed||!aborted||!partial||!blocked||!staleRejected)throw Error("vacuous model");
  return {mode,states:states.length,edges,completed,adopted,crashed,aborted,partial,blocked,staleRejected};
}
const results=[explore(),...["drop_on_crash","ignore_reservation","read_partial","stale_finish","pre_adoption_finish"].map(explore)];
if(results.slice(1).some(v=>!v.why))throw Error("negative control failed");
console.log(JSON.stringify(results,null,2));
