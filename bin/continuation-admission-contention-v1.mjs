// Bounded abstract reference; does not prove lock implementation or external resource retirement.
function verifyContention(){
 const initial={closed:false,pin:1,a:0,b:0}; // 0 pending attempt, 1 accepted, 2 denied, 3 released
 const events=['a','b','release_a','release_b','release_pin','close'];
 const key=JSON.stringify;
 function step(s,e){const n={...s};const occupied=s.pin+(s.a===1?1:0)+(s.b===1?1:0);
 if(e==='a'||e==='b'){if(s[e]===0)n[e]=!s.closed&&occupied<2?1:2;}
 else if(e==='release_a'&&s.a===1)n.a=3;
 else if(e==='release_b'&&s.b===1)n.b=3;
 else if(e==='release_pin')n.pin=0;
 else if(e==='close'){n.closed=true;if(s.a===1)n.a=3;if(s.b===1)n.b=3;}
 return n;}
 const occupied=s=>s.pin+(s.a===1?1:0)+(s.b===1?1:0);
 const check=(s,e,n)=>{
 if(occupied(n)>2||n.pin<0||n.pin>1)throw Error('capacity');
 if(s.closed&&!n.closed)throw Error('reopened');
 if(n.pin>s.pin||(e!=='release_pin'&&n.pin!==s.pin))throw Error('pin changed without release');
 if(n.closed&&(n.a===1||n.b===1))throw Error('closed pending credit');
 if(e==='a'||e==='b'){const peer=e==='a'?'b':'a';if(n[peer]!==s[peer]||n.closed!==s.closed)throw Error('peer mutation');
 const expected=s[e]!==0?s[e]:!s.closed&&occupied(s)<2?1:2;if(n[e]!==expected)throw Error('incorrect admission');}
 if(s.pin===1&&n.pin===1&&n.a===1&&n.b===1)throw Error('over-admission');
 };
 const seen=new Map([[key(initial),initial]]),q=[initial];let transitions=0;
 for(let i=0;i<q.length;i++)for(const e of events){const s=q[i],n=step(s,e);check(s,e,n);transitions++;const k=key(n);if(!seen.has(k)){seen.set(k,n);q.push(n);}}
 const trace=(...es)=>es.reduce((s,e)=>{const n=step(s,e);check(s,e,n);return n;},initial);
 const assert=x=>{if(!x)throw Error('trace failed');};
 let v=trace('a','b');assert(v.a===1&&v.b===2);v=trace('b','a');assert(v.b===1&&v.a===2);
 v=trace('a','release_a','b');assert(v.a===3&&v.b===1);
 v=trace('close','a','b');assert(v.pin===1&&v.a===2&&v.b===2);
 v=trace('a','close','release_pin');assert(occupied(v)===0&&v.closed);
 const bad=[[trace('a'),'b',{...trace('a'),b:1}],[initial,'close',{...initial,closed:true,pin:0}],[trace('close'),'a',{...trace('close'),a:1}],[initial,'a',{...initial,a:2}]];
 for(const [s,e,n] of bad){let rejected=false;try{check(s,e,n);}catch{rejected=true;}assert(rejected);}
 return {subject:'bounded_serialized_reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:bad.length,backend_refinement:'NOT_PROVEN',assumptions:'one retained execution, two single-attempt producers, atomic transitions, cancellation clears pending tickets'};
}
console.log(JSON.stringify(verifyContention()));
