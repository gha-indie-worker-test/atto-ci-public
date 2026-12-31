function storageModel(){
 const assert=(x,m)=>{if(!x)throw Error(m)};
 const mutants=["stackEscape","nativeAcrossSuspend","foreignOffset","staleGeneration","boxSuccess","earlyRefund","partialCharge","dropTwice","identityElision"];
 const stages=["local","localBorrow","return","suspend","actorState","foreignSend","unknownCall"];
 const values=["scalar","ownedRef","error","borrow"];
 const contexts=["main","actor"];
 function classify(v,use,complete,identity,bounded,mutation=""){
  if(v==="borrow"&& !["local","localBorrow"].includes(use)) return mutation==="stackEscape"?"nativeStack":"reject";
  if(use==="foreignSend") return mutation==="foreignOffset"?"rawRef":"transportRequired";
  if(!complete||use==="unknownCall")return "unqualified";
  if(use==="suspend")return mutation==="nativeAcrossSuspend"?"nativeStack":bounded?"continuation":"reject";
  if(use==="return")return "callerResult";
  if(use==="actorState")return "contextHeap";
  if(v==="error"&&identity)return mutation==="identityElision"?"ssa":"contextHeap";
  if(use==="localBorrow")return bounded?"nativeStack":"unqualified";
  if(v==="scalar")return mutation==="boxSuccess"?"contextHeap":"ssa";
  return "inlineRef";
 }
 function expected(v,use,complete,identity,bounded){
  if(v==="borrow"&&use!=="local"&&use!=="localBorrow")return "reject";
  if(use==="foreignSend")return "transportRequired";
  if(!complete||use==="unknownCall")return "unqualified";
  const direct={return:"callerResult",actorState:"contextHeap"};
  if(use in direct)return direct[use];
  if(use==="suspend")return bounded?"continuation":"reject";
  if(v==="error"&&identity)return "contextHeap";
  if(use==="localBorrow")return bounded?"nativeStack":"unqualified";
  return v==="scalar"?"ssa":"inlineRef";
 }
 const killed=new Set();let placement=0,transactions=0,refs=0;
 for(const v of values)for(const use of stages)for(const complete of [false,true])for(const identity of [false,true])for(const bounded of [false,true])for(const owner of contexts){
  const want=expected(v,use,complete,identity,bounded);
  assert(classify(v,use,complete,identity,bounded)===want,owner+" placement");
  placement++;
  for(const m of mutants)if(classify(v,use,complete,identity,bounded,m)!==want)killed.add(m);
 }
 // Independent actor/incarnation/heap-epoch origin, generation and extent sidecars.
 const resolve=(ref,current,slot,mutation="")=>
   ref.offset!==0 && ref.offset===slot.offset && slot.live &&
   (mutation==="foreignOffset"||ref.owner===current.owner&&ref.inc===current.inc&&ref.epoch===current.epoch)&&
   (mutation==="staleGeneration"||ref.gen===slot.gen)&&
   ref.offset%8===0 && ref.offset<=current.capacity&&slot.length<=current.capacity-ref.offset;
 for(const owner of [1,2])for(const inc of [1,2])for(const epoch of [1,2])for(const gen of [1,2])for(const offset of [0,8,16,25,32,40])for(const live of [false,true])for(const len of [8,32]){
  const ref={owner,inc,epoch,gen,offset},current={owner:1,inc:1,epoch:1,capacity:32},slot={offset,live,gen:1,length:len};
  const want=owner===1&&inc===1&&epoch===1&&gen===1&&live&&[8,16].includes(offset)&&offset+len<=32;
  assert(resolve(ref,current,slot)===want,"reference admission");
  refs++;
  for(const m of mutants)if(resolve(ref,current,slot,m)!==want)killed.add(m);
 }
 // Scalar transaction abstractly tracks old heap charge, newly allocated error,
 // frame reservation, and one drop, assuming physical quiescence at release.
 function transaction(old,limit,charge,phase,quiescent,mutation=""){
  const admitted=charge<=limit-old;
  const heap=admitted?old+charge:mutation==="partialCharge"?old+charge:old;
  const frame=phase==="release"&&quiescent||mutation==="earlyRefund"&&phase==="suspend"?0:16;
  const drops=phase==="release"&&quiescent?(mutation==="dropTwice"?2:1):0;
  return {admitted,heap,frame,drops};
 }
 for(let limit=0;limit<=64;limit+=8)for(let old=0;old<=limit;old+=8)for(const charge of [0,8,16,32])for(const phase of ["running","suspend","cleanup","release"])for(const quiescent of [false,true]){
  const want={admitted:old+charge<=limit,heap:old+charge<=limit?old+charge:old,frame:phase==="release"&&quiescent?0:16,drops:phase==="release"&&quiescent?1:0};
  const eq=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
  assert(eq(transaction(old,limit,charge,phase,quiescent),want),"quota/drop");
  transactions++;
  for(const m of mutants)if(!eq(transaction(old,limit,charge,phase,quiescent,m),want))killed.add(m);
 }
 assert(killed.size===mutants.length,"survived "+mutants.filter(m=>!killed.has(m)));
 return {placement_cases:placement,reference_cases:refs,transaction_cases:transactions,total:placement+refs+transactions,mutants_detected:killed.size,guest_executions:0};
}
console.log(JSON.stringify(storageModel()));
