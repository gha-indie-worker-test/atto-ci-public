// Bounded reference model: one owner, two generations, two physical leases.
// Host lifecycle abstraction only; not actual allocator or guest execution.
import assert from 'node:assert/strict';
const initial={epoch:1,present:true,sealed:false,running:false,leases:0,closed:false};
const events=['retain','release','begin','end','retire','restart','fault','admit'];
function step(s,e){
 const n={...s};
 const active=s.present&&!s.sealed&&!s.closed;
 let accepted=false;
 switch(e){
 case 'retain':if(active&&s.leases<2){n.leases++;accepted=true;}break;
 case 'release':if(s.leases>0){n.leases--;accepted=true;}break;
 case 'begin':if(active&&!s.running){n.running=true;accepted=true;}break;
 case 'end':if(s.running){n.running=false;accepted=true;}break;
 case 'retire':if(active){n.sealed=true;accepted=true;}break;
 case 'restart':if(!s.present&&!s.closed&&s.epoch<2){n.epoch++;n.present=true;n.sealed=false;accepted=true;}break;
 case 'fault':n.closed=true;n.sealed=true;break;
 case 'admit':accepted=active;break;
 }
 if(n.sealed&&!n.running&&n.leases===0)n.present=false;
 return [n,accepted];
}
function check(s,e,n,accepted){
 assert(n.leases>=0&&n.leases<=2);
 if(n.running||n.leases>0)assert(n.present);
 if(n.sealed&&!n.running&&n.leases===0)assert(!n.present);
 if(s.closed)assert(n.closed&&n.epoch===s.epoch);
 if(s.sealed&&n.epoch===s.epoch)assert(n.sealed);
 if((s.sealed||s.closed||!s.present)&&['admit','retain','begin'].includes(e))assert(!accepted);
 if(n.epoch!==s.epoch)assert(e==='restart'&&!s.present&&!s.closed&&!s.running&&s.leases===0&&n.epoch===s.epoch+1);
 if(s.present&&!n.present)assert(!n.running&&n.leases===0&&n.sealed);
 if(e==='retire'&&s.present&&!s.sealed&&!s.closed)assert(accepted&&n.sealed);
}
const seen=new Set(),queue=[initial];let transitions=0;
while(queue.length){
 const s=queue.shift(),key=JSON.stringify(s);if(seen.has(key))continue;seen.add(key);
 for(const e of events){const [n,a]=step(s,e);check(s,e,n,a);transitions++;if(!seen.has(JSON.stringify(n)))queue.push(n);}
}
const trace=events=>events.reduce((s,e)=>{const [n,a]=step(s,e);check(s,e,n,a);return n;},initial);
assert(trace(['retain','retire']).present);
assert(!step(trace(['retain','retire']),'admit')[1]);
assert(!step(trace(['begin','retire','retain']),'restart')[1]);
assert.equal(trace(['retain','retain','retire','release','release','restart']).epoch,2);
assert.equal(trace(['retain','retire','fault','release','restart']).epoch,1);
const pin=trace(['retain','retire']);
for(const [e,n,a] of [['admit',pin,true],['restart',{...pin,epoch:2,sealed:false},true],['retire',{...pin,present:false},true]])assert.throws(()=>check(pin,e,n,a));
console.log(JSON.stringify({subject:'reference_model',states:seen.size,transitions,trace_controls:5,mutation_controls:3,backend_execution:'NOT_EXECUTED'}));
