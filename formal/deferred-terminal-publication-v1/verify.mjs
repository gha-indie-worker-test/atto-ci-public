// Abstract terminal publisher/cancellation admission race; assumes physical retirement already complete.
function verify(){
 // The publisher samples the cancellation request, then attempts settlement.
 // Cancellation admission and the terminal CAS are atomic individually.
 const init={p:0,c:0,requested:false,terminal:0,sample:false,receipts:0};
 const key=JSON.stringify;
 function step(s,action,retry){const t={...s};
 if(action==="sample"&&s.p===0){t.p=1;t.sample=s.requested;}
 else if(action==="publish"&&s.p===1){t.p=2;if(!s.terminal&&(s.sample||!s.requested)){t.terminal=s.sample?2:1;t.receipts++;}}
 else if(action==="cancel"&&s.c===0){t.c=1;if(!s.terminal)t.requested=true;}
 else if(action==="hook"&&s.c===1){t.c=2;if(retry&&s.requested&&!s.terminal){t.terminal=2;t.receipts++;}}
 else return null;return t;
 }
 function walk(retry){const q=[init],seen=new Set([key(init)]);let edges=0,dead=0,success=0,cancelled=0;
 for(let i=0;i<q.length;i++){const s=q[i];if(s.receipts>1||s.terminal===1&&s.requested)throw Error("settlement safety");if(s.p===2&&s.c===2){if(!s.terminal)dead++;else if(s.terminal===1)success++;else cancelled++;}
 for(const a of ["sample","publish","cancel","hook"]){const t=step(s,a,retry);if(!t)continue;edges++;if(!seen.has(key(t))){seen.add(key(t));q.push(t)}}}
 return {states:q.length,edges,dead,success,cancelled};}
 const baseline=walk(false),candidate=walk(true);if(baseline.dead!==1||candidate.dead!==0||!candidate.success||!candidate.cancelled)throw Error("coverage");return {baseline,candidate};
}
const r=verify();if(JSON.stringify(r)!=="{\"baseline\":{\"states\":15,\"edges\":17,\"dead\":1,\"success\":1,\"cancelled\":1},\"candidate\":{\"states\":15,\"edges\":17,\"dead\":0,\"success\":1,\"cancelled\":2}}")throw Error('coverage changed');console.log('DEFERRED_TERMINAL_PUBLICATION_PASS '+JSON.stringify(r));
