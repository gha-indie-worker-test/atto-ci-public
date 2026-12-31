// Bounded host orchestration contract; not a native scheduler or C++ memory-model proof.
function verifySplitLifetime(){
 const initial={owner:true,closed:false,execution:false,turn:false,loan:false,weak:0,payload:true,metadata:true};
 const events=["register","copy_ticket","drop_ticket","begin_execution","begin_turn","borrow","end_turn","release_loan","finish_execution","close","retire_payload","destroy_owner","release_metadata"];
 const key=JSON.stringify,assert=(v,m)=>{if(!v)throw Error(m);};
 const payloadReady=s=>s.closed&&!s.execution&&!s.turn&&!s.loan;
 const metadataReady=s=>!s.owner&&!s.execution&&!s.weak;
 function step(s,e){const n={...s};switch(e){
 case "register":if(s.owner&&!s.closed&&s.weak===0)n.weak=1;break;
 case "copy_ticket":if(s.weak===1)n.weak=2;break;
 case "drop_ticket":if(s.weak)n.weak--;break;
 case "begin_execution":if(s.owner&&!s.closed&&s.payload&&s.weak&&!s.execution)n.execution=true;break;
 case "begin_turn":if(s.payload&&!s.closed&&s.execution&&!s.turn)n.turn=true;break;
 case "borrow":if(s.turn&&!s.closed&&!s.loan)n.loan=true;break;
 case "end_turn":if(s.turn)n.turn=false;break;
 case "release_loan":if(s.loan)n.loan=false;break;
 case "finish_execution":if(s.execution&&!s.turn)n.execution=false;break;
 case "close":if(s.owner)n.closed=true;break;
 case "retire_payload":if(s.payload&&payloadReady(s))n.payload=false;break;
 case "destroy_owner":if(s.owner&&!s.payload)n.owner=false;break;
 case "release_metadata":if(s.metadata&&metadataReady(s))n.metadata=false;break;
 }return n;}
 function check(s,e,n){
 assert(n.weak>=0&&n.weak<=2,"weak bounds");
 assert(n.payload||payloadReady(n),"payload release while physical credit remains");
 assert(n.metadata||metadataReady(n),"metadata release while reference remains");
 assert(!n.turn||n.execution&&n.payload,"turn requires physical execution");
 assert(!n.loan||n.payload,"borrow requires payload");
 assert(n.owner||!n.payload,"supervisor owner required while payload live");
 if(s.closed)assert(n.closed,"closure monotonic");
 if(!s.owner)assert(!n.owner,"owner resurrection");
 if(!s.payload)assert(!n.payload,"payload resurrection");
 if(!s.metadata)assert(!n.metadata,"metadata resurrection");
 if(s.payload&&!n.payload)assert(e==="retire_payload"&&payloadReady(s)&&n.metadata===s.metadata&&n.weak===s.weak,"payload retirement changed metadata");
 if(s.metadata&&!n.metadata)assert(e==="release_metadata"&&metadataReady(s),"metadata release guard");
 if(s.loan&&!n.loan)assert(e==="release_loan","implicit borrow release");
 if(s.turn&&!n.turn)assert(e==="end_turn","implicit turn release");
 if(s.execution&&!n.execution)assert(e==="finish_execution","implicit execution release");
 if(n.weak<s.weak)assert(e==="drop_ticket"&&n.weak===s.weak-1,"implicit weak release");
 }
 const q=[initial],seen=new Set([key(initial)]);let transitions=0,splitStates=0,blockedPayload=0,blockedMetadata=0;
 for(let i=0;i<q.length;i++){const s=q[i];if(!s.payload&&s.metadata&&s.weak>0)splitStates++;
 for(const e of events){const n=step(s,e);check(s,e,n);transitions++;
 if(e==="retire_payload"&&s.payload&&!payloadReady(s))blockedPayload++;
 if(e==="release_metadata"&&s.metadata&&!metadataReady(s))blockedMetadata++;
 const k=key(n);if(!seen.has(k)){seen.add(k);q.push(n);}}
 }
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
 const live=trace("register","copy_ticket","begin_execution","begin_turn","borrow","close");
 assert(step(live,"retire_payload").payload,"live turn blocks retirement");
 const borrowed=trace("register","begin_execution","begin_turn","borrow","close","end_turn","finish_execution");
 assert(step(borrowed,"retire_payload").payload,"borrow blocks retirement");
 const separated=trace("register","copy_ticket","begin_execution","begin_turn","borrow","close","end_turn","release_loan","finish_execution","retire_payload","destroy_owner");
 assert(!separated.payload&&separated.metadata&&separated.weak===2,"independent payload reclamation");
 assert(step(separated,"release_metadata").metadata,"weak pins metadata");
 assert(!trace("register","close","retire_payload","destroy_owner","drop_ticket","release_metadata").metadata,"final metadata release");
 const mutations=[[live,"retire_payload",{...live,payload:false}],[borrowed,"retire_payload",{...borrowed,payload:false}],[separated,"release_metadata",{...separated,metadata:false}],[live,"close",{...live,loan:false}],[separated,"drop_ticket",{...separated,weak:0}]];
 for(const [s,e,n] of mutations){let rejected=false;try{check(s,e,n);}catch{rejected=true;}assert(rejected,"mutation survived");}
 return {subject:"bounded_split_payload_metadata_lifetime",states:seen.size,transitions,split_lifetime_states:splitStates,blocked_payload_retirement:blockedPayload,blocked_metadata_release:blockedMetadata,trace_controls:5,mutation_controls:5,backend_refinement:"NOT_PROVEN"};
}
console.log(JSON.stringify(verifySplitLifetime()));
