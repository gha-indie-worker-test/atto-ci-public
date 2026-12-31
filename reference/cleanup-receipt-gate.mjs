// SOURCE_FREE_SHAPE_GATE_ONLY. The registry stays NOT_EXECUTED.
// expected must come from an independently trusted execution/artifact manifest.
// No signature, log authenticity, runtime behavior, or physical allocator proof.
function validateCleanupReceipt(registry, expected, r){
  const fail=why=>{throw Error(why)};
  const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
  const count=x=>Number.isSafeInteger(x)&&x>=0;
  const hash=(x,n)=>typeof x==="string"&&x.length===n&&/^[a-f0-9]+$/.test(x)&&!/^0+$/.test(x);
  const nonempty=x=>typeof x==="string"&&x.trim().length>0&&x.length<=4096;
  if(!plain(expected)||!plain(r)||r.evidenceKind!=="COMPILED_GUEST")fail("evidence kind");
  if(!registry.backends.includes(expected.backend)||r.backend!==expected.backend||r.caseId!==expected.caseId||!["strict_pre_reserved","bounded_segmented"].includes(expected.profile)||r.profile!==expected.profile)fail("scope");
  const scenario=registry.cases.find(c=>c.id===expected.caseId);
  if(!scenario)fail("case");
  for(const [k,n] of [["source_commit_sha",40],["source_root_tree_sha",40],["compiler_artifact_sha256",64],["runtime_artifact_sha256",64],["guest_source_sha256",64],["guest_artifact_sha256",64],["execution_log_sha256",64]]){
    if(!hash(expected[k],n)||r[k]!==expected[k])fail("identity "+k);
  }
  for(const k of ["target_and_toolchain","actual_test_command"]){
    if(!nonempty(expected[k])||r[k]!==expected[k])fail("identity "+k);
  }
  if(!plain(r.execution)||!plain(expected.execution)||!["hosted","local"].includes(expected.execution.kind)||r.execution.kind!==expected.execution.kind||!nonempty(expected.execution.id)||r.execution.id!==expected.execution.id||!Number.isSafeInteger(r.execution.executedSteps)||r.execution.executedSteps<=0||r.execution.executedSteps!==expected.execution.executedSteps||r.execution.exitCode!==0||expected.execution.exitCode!==0)fail("execution");
  if(!Array.isArray(r.events)||r.events.length>65536||r.events.some(e=>!nonempty(e)))fail("events");
  let i=0;
  for(const e of r.events)if(e===scenario.requiredEvents[i])i++;
  if(i!==scenario.requiredEvents.length)fail("event ordering");
  if(!plain(r.observations)||Object.keys(r.observations).length!==scenario.requiredObservations.length||scenario.requiredObservations.some(k=>!Object.prototype.hasOwnProperty.call(r.observations,k)||r.observations[k]!==true))fail("observations");
  if(!plain(r.counters))fail("counters");
  for(const k of registry.evidence.allocationCounters)if(!Object.prototype.hasOwnProperty.call(r.counters,k)||!count(r.counters[k]))fail("counter "+k);
  if(r.counters.closure_environment_allocations!==0)fail("closure allocation");
  if(r.profile==="strict_pre_reserved"&&(r.counters.ordinary_guest_heap_allocations!==0||r.counters.stack_backing_acquisitions!==0))fail("strict allocation");
  // These measurements must be extracted independently from the identified
  // execution, not supplied only by the claimant. Still no log authenticity.
  if(!Array.isArray(expected.events)||expected.events.length!==r.events.length)fail("event identity");
  for(let j=0;j<r.events.length;j++)if(!nonempty(expected.events[j])||r.events[j]!==expected.events[j])fail("event identity");
  if(!plain(expected.counters)||Object.keys(expected.counters).length!==registry.evidence.allocationCounters.length||Object.keys(r.counters).length!==registry.evidence.allocationCounters.length)fail("counter identity");
  for(const k of registry.evidence.allocationCounters)if(!Object.hasOwn(expected.counters,k)||!count(expected.counters[k])||r.counters[k]!==expected.counters[k])fail("counter identity");
  if(["CL06","CL09","CL10","CL14","CL15"].includes(r.caseId)&&(r.profile!=="strict_pre_reserved"||!plain(r.allocatorControl)||r.allocatorControl.deliberateAllocationDetected!==true||!hash(r.allocatorControl.log_sha256,64)||r.allocatorControl.log_sha256===r.execution_log_sha256||r.allocatorControl.log_sha256!==expected.allocator_control_log_sha256))fail("allocator control");
  if(r.caseId==="CL10"){
    const b=r.stackBound,t=expected.stackBound;
    if(!plain(b)||!plain(t))fail("stack bound identity");
    for(const k of ["graph_sha256","certificate_sha256","bound_control_log_sha256"]){
      if(!hash(t[k],64)||b[k]!==t[k])fail("stack bound identity");
    }
    if(b.bound_control_log_sha256===r.execution_log_sha256||b.bound_control_log_sha256===r.allocatorControl.log_sha256)fail("stack bound identity");
    for(const k of ["measured_peak_bytes","proved_bound_bytes","reserve_bytes"]){
      if(!count(b[k])||b[k]!==t[k]||b[k]>0xffffffff)fail("stack bound bytes");
    }
    if(b.measured_peak_bytes===0||b.measured_peak_bytes>b.proved_bound_bytes||b.proved_bound_bytes>b.reserve_bytes)fail("stack bound bytes");
  }
  if(r.caseId==="CL11"){
    const a=r.codeEpoch,b=expected.codeEpoch;
    if(!plain(a)||!plain(b))fail("epoch identity");
    for(const k of ["old_code_sha256","new_code_sha256","old_certificate_sha256","new_certificate_sha256","epoch_control_log_sha256"]){
      if(!hash(b[k],64)||a[k]!==b[k])fail("epoch identity");
    }
    if(a.old_code_sha256===a.new_code_sha256||a.epoch_control_log_sha256===r.execution_log_sha256)fail("epoch identity");
    for(const k of ["old_generation","new_generation","dispatched_generation"]){
      if(!count(a[k])||a[k]!==b[k])fail("epoch generation");
    }
    if(a.old_generation===0||a.new_generation<=a.old_generation||a.dispatched_generation!==a.old_generation)fail("epoch generation");
  }
  if(r.caseId==="CL12"){
    const a=r.pool,b=expected.pool;
    if(!plain(a)||!plain(b))fail("pool identity");
    for(const k of ["history_sha256","linearization_log_sha256","negative_control_log_sha256"]){
      if(!hash(b[k],64)||a[k]!==b[k])fail("pool identity");
    }
    if(new Set([a.history_sha256,a.linearization_log_sha256,a.negative_control_log_sha256,r.execution_log_sha256]).size!==4)fail("pool identity");
    for(const k of ["capacity_bytes","peak_total_charge_bytes","final_charge_bytes","overlap_pairs","checked_histories"]){
      if(!count(a[k])||a[k]!==b[k])fail("pool accounting");
    }
    if(a.capacity_bytes===0||a.peak_total_charge_bytes===0||a.peak_total_charge_bytes>a.capacity_bytes||a.final_charge_bytes!==0||a.overlap_pairs===0||a.checked_histories===0)fail("pool accounting");
  }
  if(r.caseId==="CL13"){
    const a=r.drain,b=expected.drain;
    if(!plain(a)||!plain(b))fail("drain identity");
    for(const k of ["inventory_sha256","rank_certificate_sha256","progress_control_log_sha256"]){
      if(!hash(b[k],64)||a[k]!==b[k])fail("drain identity");
    }
    if(new Set([a.inventory_sha256,a.rank_certificate_sha256,a.progress_control_log_sha256,r.execution_log_sha256]).size!==4)fail("drain identity");
    for(const k of ["initial_rank","internal_steps","final_rank","admitted_records","settled_records","faulted_records"]){
      if(!count(a[k])||a[k]!==b[k])fail("drain rank");
    }
    if(a.initial_rank===0||a.internal_steps===0||a.internal_steps>a.initial_rank||a.final_rank!==0||a.admitted_records<2||a.settled_records!==a.admitted_records||a.faulted_records===0||a.faulted_records>a.settled_records||a.settled_records>a.internal_steps)fail("drain rank");
  }
  if(r.caseId==="CL14"){
    const a=r.recursion,b=expected.recursion;
    if(!plain(a)||!plain(b))fail("recursion identity");
    for(const k of ["fuel_certificate_sha256","work_certificate_sha256","recursive_control_log_sha256"]){
      if(!hash(b[k],64)||a[k]!==b[k])fail("recursion identity");
    }
    if(new Set([a.fuel_certificate_sha256,a.work_certificate_sha256,a.recursive_control_log_sha256,r.execution_log_sha256,r.allocatorControl.log_sha256]).size!==5)fail("recursion identity");
    for(const k of ["actual_fuel","certified_fuel","measured_stack_bytes","proved_stack_bytes","reserved_stack_bytes","measured_work","proved_work","reserved_work"]){
      if(!count(a[k])||a[k]!==b[k])fail("recursion budget");
    }
    if(a.actual_fuel===0||a.actual_fuel>a.certified_fuel||a.certified_fuel>32||a.measured_stack_bytes===0||a.measured_stack_bytes>a.proved_stack_bytes||a.proved_stack_bytes>a.reserved_stack_bytes||a.measured_work===0||a.measured_work>a.proved_work||a.proved_work>a.reserved_work)fail("recursion budget");
  }
  if(r.caseId==="CL15"){
    const a=r.wholeUnwind,b=expected.wholeUnwind;
    if(!plain(a)||!plain(b))fail("whole unwind identity");
    for(const k of ["inventory_sha256","envelope_certificate_sha256","stage_trace_sha256","budget_control_log_sha256"]){
      if(!hash(b[k],64)||a[k]!==b[k])fail("whole unwind identity");
    }
    if(new Set([a.inventory_sha256,a.envelope_certificate_sha256,a.stage_trace_sha256,a.budget_control_log_sha256,r.execution_log_sha256,r.allocatorControl.log_sha256]).size!==6)fail("whole unwind identity");
    for(const k of ["record_count","invoked_count","skipped_count","invoke_work","skip_work","overhead_work","measured_work","proved_work","reserved_work","measured_scratch","proved_scratch","reserved_scratch"]){
      if(!count(a[k])||a[k]>0xffffffff||a[k]!==b[k])fail("whole unwind budget");
    }
    if(a.record_count<2||a.record_count>1024||a.invoked_count===0||a.skipped_count===0||a.invoked_count+a.skipped_count!==a.record_count||a.invoke_work<a.invoked_count||a.skip_work<a.skipped_count||a.overhead_work===0||a.invoke_work+a.skip_work+a.overhead_work!==a.measured_work||a.measured_work>a.proved_work||a.proved_work>a.reserved_work||a.measured_scratch===0||a.measured_scratch>a.proved_scratch||a.proved_scratch>a.reserved_scratch)fail("whole unwind budget");
  }
  if(r.caseId==="CL16"){
    const a=r.armFault,b=expected.armFault;
    if(!plain(a)||!plain(b))fail("arm fault identity");
    for(const k of ["wake_trace_sha256","successful_arm_control_log_sha256","stale_completion_control_log_sha256"]){
      if(!hash(b[k],64)||a[k]!==b[k])fail("arm fault identity");
    }
    if(new Set([a.wake_trace_sha256,a.successful_arm_control_log_sha256,a.stale_completion_control_log_sha256,r.execution_log_sha256]).size!==4)fail("arm fault identity");
    for(const k of ["failed_arms","inline_completions","revoked_completions","failed_arm_resumes","terminal_publications","stale_completion_denials","final_retained_credits"]){
      if(!count(a[k])||a[k]>0xffffffff||a[k]!==b[k])fail("arm fault accounting");
    }
    if(a.failed_arms===0||a.inline_completions===0||a.inline_completions>a.failed_arms||a.revoked_completions!==a.inline_completions||a.failed_arm_resumes!==0||a.terminal_publications!==a.failed_arms||a.stale_completion_denials<a.failed_arms||a.final_retained_credits!==0)fail("arm fault accounting");
  }
  // A structurally matching receipt is not an authenticated or replayed execution.
  return "SHAPE_VALID_NOT_CERTIFIED";
}

function testReceiptGate(registry){
  const clone=x=>JSON.parse(JSON.stringify(x));
  const assert=(x)=>{if(!x)throw Error("test assertion")};
  let accepted=0,denied=0;
  for(const backend of registry.backends)for(const scenario of registry.cases)for(const profile of ["strict_pre_reserved","bounded_segmented"]){
    const e={backend,caseId:scenario.id,profile,source_commit_sha:"1".repeat(40),source_root_tree_sha:"2".repeat(40),compiler_artifact_sha256:"3".repeat(64),runtime_artifact_sha256:"4".repeat(64),guest_source_sha256:"5".repeat(64),guest_artifact_sha256:"6".repeat(64),execution_log_sha256:"7".repeat(64),allocator_control_log_sha256:"8".repeat(64),target_and_toolchain:"synthetic target",actual_test_command:"synthetic command",execution:{kind:"local",id:"synthetic run",executedSteps:3,exitCode:0}};
    if(scenario.id==="CL10")e.stackBound={graph_sha256:"9".repeat(64),certificate_sha256:"a".repeat(64),bound_control_log_sha256:"b".repeat(64),measured_peak_bytes:64,proved_bound_bytes:80,reserve_bytes:96};
    if(scenario.id==="CL11")e.codeEpoch={old_code_sha256:"a".repeat(64),new_code_sha256:"b".repeat(64),old_certificate_sha256:"c".repeat(64),new_certificate_sha256:"d".repeat(64),epoch_control_log_sha256:"e".repeat(64),old_generation:1,new_generation:2,dispatched_generation:1};
    if(scenario.id==="CL12")e.pool={history_sha256:"a".repeat(64),linearization_log_sha256:"b".repeat(64),negative_control_log_sha256:"c".repeat(64),capacity_bytes:256,peak_total_charge_bytes:256,final_charge_bytes:0,overlap_pairs:2,checked_histories:4};
    if(scenario.id==="CL13")e.drain={inventory_sha256:"a".repeat(64),rank_certificate_sha256:"b".repeat(64),progress_control_log_sha256:"c".repeat(64),initial_rank:15,internal_steps:12,final_rank:0,admitted_records:3,settled_records:3,faulted_records:1};
    if(scenario.id==="CL14")e.recursion={fuel_certificate_sha256:"a".repeat(64),work_certificate_sha256:"b".repeat(64),recursive_control_log_sha256:"c".repeat(64),actual_fuel:3,certified_fuel:4,measured_stack_bytes:64,proved_stack_bytes:80,reserved_stack_bytes:96,measured_work:12,proved_work:15,reserved_work:20};
    if(scenario.id==="CL15")e.wholeUnwind={inventory_sha256:"a".repeat(64),envelope_certificate_sha256:"b".repeat(64),stage_trace_sha256:"c".repeat(64),budget_control_log_sha256:"d".repeat(64),record_count:3,invoked_count:2,skipped_count:1,invoke_work:6,skip_work:3,overhead_work:4,measured_work:13,proved_work:16,reserved_work:20,measured_scratch:32,proved_scratch:40,reserved_scratch:48};
    if(scenario.id==="CL16")e.armFault={wake_trace_sha256:"a".repeat(64),successful_arm_control_log_sha256:"b".repeat(64),stale_completion_control_log_sha256:"c".repeat(64),failed_arms:3,inline_completions:2,revoked_completions:2,failed_arm_resumes:0,terminal_publications:3,stale_completion_denials:6,final_retained_credits:0};
    e.events=[...scenario.requiredEvents];
    e.counters=Object.fromEntries(registry.evidence.allocationCounters.map(k=>[k,0]));
    e.counters.host_managed_allocations=3;
    const r={...clone(e),evidenceKind:"COMPILED_GUEST",observations:Object.fromEntries(scenario.requiredObservations.map(k=>[k,true])),allocatorControl:{deliberateAllocationDetected:true,log_sha256:e.allocator_control_log_sha256}};
    const no=(mut,reason)=>{const x=clone(r);mut(x);try{validateCleanupReceipt(registry,e,x)}catch(err){assert(err.message===reason);denied++;return}throw Error("accepted "+reason)};
    if(["CL06","CL09","CL10","CL14","CL15"].includes(scenario.id)&&profile==="bounded_segmented"){no(()=>{},"allocator control");continue;}
    assert(validateCleanupReceipt(registry,e,r)==="SHAPE_VALID_NOT_CERTIFIED");accepted++;
    no(x=>x.evidenceKind="SOURCE_FREE_MODEL_ONLY","evidence kind");
    no(x=>x.backend="other","scope");
    no(x=>x.profile="other","scope");
    no(x=>x.source_commit_sha="0".repeat(40),"identity source_commit_sha");
    no(x=>x.guest_artifact_sha256="f".repeat(64),"identity guest_artifact_sha256");
    no(x=>x.execution_log_sha256="e".repeat(64),"identity execution_log_sha256");
    no(x=>x.execution.executedSteps=0,"execution");
    no(x=>x.execution.exitCode=1,"execution");
    no(x=>x.execution.id="different","execution");
    no(x=>x.events.reverse(),"event ordering");
    no(x=>x.events.push("unverified_event"),"event identity");
    no(x=>x.events.unshift("unverified_event"),"event identity");
    no(x=>x.counters.host_managed_allocations=0,"counter identity");
    no(x=>x.counters.host_gc_events=1,"counter identity");
    no(x=>x.counters.extra_counter=0,"counter identity");
    for(const [field,reason] of [["events","event identity"],["counters","counter identity"]]){
      const z=clone(e);delete z[field];
      try{validateCleanupReceipt(registry,z,r)}catch(err){assert(err.message===reason);denied++;continue}
      throw Error("accepted missing trusted measurements");
    }
    const z=clone(e),y=clone(r);z.events.push("extra_observed_event");y.events.push("extra_observed_event");
    assert(validateCleanupReceipt(registry,z,y)==="SHAPE_VALID_NOT_CERTIFIED");accepted++;
    no(x=>delete x.observations[scenario.requiredObservations[0]],"observations");
    no(x=>x.observations[scenario.requiredObservations[0]]=false,"observations");
    no(x=>x.counters.closure_environment_allocations=1,"closure allocation");
    no(x=>x.counters.host_managed_allocations=-1,"counter host_managed_allocations");
    no(x=>delete x.counters.host_gc_events,"counter host_gc_events");
    if(profile==="strict_pre_reserved"){
      no(x=>x.counters.stack_backing_acquisitions=1,"strict allocation");
      no(x=>x.counters.ordinary_guest_heap_allocations=1,"strict allocation");
    }
    if(scenario.id==="CL16"){
      no(x=>delete x.armFault,"arm fault identity");
      no(x=>x.armFault.wake_trace_sha256="f".repeat(64),"arm fault identity");
      no(x=>x.armFault.failed_arm_resumes=1,"arm fault accounting");
      for(const [k,v,reason] of [["failed_arms",0,"arm fault accounting"],["inline_completions",0,"arm fault accounting"],["inline_completions",4,"arm fault accounting"],["revoked_completions",1,"arm fault accounting"],["failed_arm_resumes",1,"arm fault accounting"],["terminal_publications",4,"arm fault accounting"],["stale_completion_denials",2,"arm fault accounting"],["final_retained_credits",1,"arm fault accounting"],["successful_arm_control_log_sha256",e.execution_log_sha256,"arm fault identity"]]){
        const z=clone(e),y=clone(r);z.armFault[k]=v;y.armFault[k]=v;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted inconsistent arm fault manifest");
      }
    }
    if(scenario.id==="CL15"){
      no(x=>delete x.wholeUnwind,"whole unwind identity");
      no(x=>x.wholeUnwind.stage_trace_sha256="f".repeat(64),"whole unwind identity");
      no(x=>x.wholeUnwind.measured_work=14,"whole unwind budget");
      for(const [k,v,reason] of [["skipped_count",0,"whole unwind budget"],["invoked_count",1,"whole unwind budget"],["skip_work",0,"whole unwind budget"],["overhead_work",0,"whole unwind budget"],["measured_work",12,"whole unwind budget"],["proved_work",12,"whole unwind budget"],["reserved_work",15,"whole unwind budget"],["measured_scratch",41,"whole unwind budget"],["budget_control_log_sha256",e.allocator_control_log_sha256,"whole unwind identity"]]){
        const z=clone(e),y=clone(r);z.wholeUnwind[k]=v;y.wholeUnwind[k]=v;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted inconsistent whole unwind manifest");
      }
    }
    if(scenario.id==="CL14"){
      no(x=>delete x.recursion,"recursion identity");
      no(x=>x.recursion.fuel_certificate_sha256="f".repeat(64),"recursion identity");
      no(x=>x.recursion.measured_work=21,"recursion budget");
      for(const [k,v,reason] of [["actual_fuel",0,"recursion budget"],["actual_fuel",5,"recursion budget"],["certified_fuel",33,"recursion budget"],["measured_stack_bytes",81,"recursion budget"],["reserved_stack_bytes",79,"recursion budget"],["measured_work",16,"recursion budget"],["reserved_work",14,"recursion budget"],["recursive_control_log_sha256",e.allocator_control_log_sha256,"recursion identity"]]){
        const z=clone(e),y=clone(r);z.recursion[k]=v;y.recursion[k]=v;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted inconsistent recursion manifest");
      }
    }
    if(scenario.id==="CL13"){
      no(x=>delete x.drain,"drain identity");
      no(x=>x.drain.rank_certificate_sha256="f".repeat(64),"drain identity");
      no(x=>x.drain.internal_steps=16,"drain rank");
      for(const [k,v,reason] of [["initial_rank",0,"drain rank"],["internal_steps",16,"drain rank"],["final_rank",1,"drain rank"],["settled_records",2,"drain rank"],["faulted_records",0,"drain rank"],["faulted_records",4,"drain rank"],["progress_control_log_sha256",e.execution_log_sha256,"drain identity"]]){
        const z=clone(e),y=clone(r);z.drain[k]=v;y.drain[k]=v;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted inconsistent drain manifest");
      }
    }
    if(scenario.id==="CL12"){
      no(x=>delete x.pool,"pool identity");
      no(x=>x.pool.history_sha256="f".repeat(64),"pool identity");
      no(x=>x.pool.peak_total_charge_bytes=257,"pool accounting");
      for(const [k,v,reason] of [["capacity_bytes",0,"pool accounting"],["peak_total_charge_bytes",257,"pool accounting"],["final_charge_bytes",1,"pool accounting"],["overlap_pairs",0,"pool accounting"],["checked_histories",0,"pool accounting"],["linearization_log_sha256",e.execution_log_sha256,"pool identity"],["negative_control_log_sha256",e.pool.history_sha256,"pool identity"]]){
        const z=clone(e),y=clone(r);z.pool[k]=v;y.pool[k]=v;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted inconsistent pool manifest");
      }
    }
    if(scenario.id==="CL11"){
      no(x=>delete x.codeEpoch,"epoch identity");
      no(x=>x.codeEpoch.old_certificate_sha256="f".repeat(64),"epoch identity");
      no(x=>x.codeEpoch.dispatched_generation=2,"epoch generation");
      for(const [k,v,reason] of [["new_code_sha256",e.codeEpoch.old_code_sha256,"epoch identity"],["epoch_control_log_sha256",e.execution_log_sha256,"epoch identity"],["new_generation",1,"epoch generation"],["dispatched_generation",2,"epoch generation"]]){
        const z=clone(e),y=clone(r);z.codeEpoch[k]=v;y.codeEpoch[k]=v;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted inconsistent epoch manifest");
      }
    }
    if(scenario.id==="CL10"){
      no(x=>delete x.stackBound,"stack bound identity");
      no(x=>x.stackBound.graph_sha256="f".repeat(64),"stack bound identity");
      no(x=>x.stackBound.certificate_sha256="f".repeat(64),"stack bound identity");
      no(x=>x.stackBound.bound_control_log_sha256=x.execution_log_sha256,"stack bound identity");
      no(x=>x.stackBound.measured_peak_bytes=0,"stack bound bytes");
      no(x=>x.stackBound.proved_bound_bytes=63,"stack bound bytes");
      no(x=>x.stackBound.reserve_bytes=79,"stack bound bytes");
      for(const [key,value,reason] of [["measured_peak_bytes",0,"stack bound bytes"],["measured_peak_bytes",81,"stack bound bytes"],["reserve_bytes",79,"stack bound bytes"],["bound_control_log_sha256",e.execution_log_sha256,"stack bound identity"]]){
        const z=clone(e),y=clone(r);z.stackBound[key]=value;y.stackBound[key]=value;
        try{validateCleanupReceipt(registry,z,y)}catch(err){assert(err.message===reason);denied++;continue}
        throw Error("accepted matching but inconsistent stack bound manifest");
      }
    }
    if(["CL06","CL09","CL10","CL14","CL15"].includes(scenario.id)){
      no(x=>x.allocatorControl.deliberateAllocationDetected=false,"allocator control");
      no(x=>x.allocatorControl.log_sha256=x.execution_log_sha256,"allocator control");
    }
  }
  return {accepted,denied};
}

import { readFileSync } from 'node:fs';
const registry=JSON.parse(readFileSync(new URL('../contracts/stack-local-cleanup-evidence-v1.proposed.json',import.meta.url),'utf8'));
if(process.argv.length===2)console.log(JSON.stringify(testReceiptGate(registry)));
else if(process.argv.length===4)console.log(validateCleanupReceipt(registry,JSON.parse(readFileSync(process.argv[2],'utf8')),JSON.parse(readFileSync(process.argv[3],'utf8'))));
else throw Error('expected either no arguments (self-test), or expected-manifest.json receipt.json');
