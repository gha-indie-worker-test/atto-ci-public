// HOST_ONLY: bounded abstract commit exploration; not real channel concurrency or guest execution.
import { test } from 'node:test';
function verify() {
  function check(v,m){if(!v)throw Error(m)}
  const initial={t:0,stock:7,one:0,h:[],q:[],phase:0,gen:0};
  // stock is a bitset of three independent messages; phase 0=open,1=committed,2=cancelled.
  function step(s,a){
    if(a==="tick")return s.t<4?{...s,t:s.t+1}:s;
    if(a==="refill")return s.stock!==7?{...s,stock:7}:s;
    if(a==="cancel")return s.phase===0?{...s,phase:2}:s;
    if(a==="next")return s.phase!==0?{...s,phase:0}:s;
    if(a==="reset")return s.phase!==0&&s.gen===0?{...initial,t:s.t,stock:s.stock,gen:1}:s;
    if(s.phase!==0)return s;
    if(a==="false_guard"||a==="failed_reservation"||a==="stale_generation")return s;
    if(a==="once")return !s.one&&(s.stock&1)?{...s,one:1,stock:s.stock&~1,phase:1}:s;
    if(a==="rate"){
      const h=s.h.filter(t=>t>s.t-2);
      return h.length<2&&(s.stock&2)?{...s,h:[...h,s.t],stock:s.stock&~2,phase:1}:s;
    }
    const candidates={all:[7],quorum:[3,5,6],any:[1,2,4]};
    const m=candidates[a]?.find(m=>(s.stock&m)===m);
    return m&&(s.stock&m)===m?{...s,stock:s.stock&~m,q:[m],phase:1}:s;
  }
  const actions=["tick","refill","cancel","next","reset","false_guard","failed_reservation","stale_generation","once","rate","all","quorum","any"];
  let visited=new Map([[JSON.stringify(initial),initial]]),front=[initial],edges=0;
  for(let d=0;d<10;d++){
    const next=[];
    for(const s of front)for(const a of actions){
      const n=step(s,a);edges++;
      const changed=n!==s;
      check(n.one<=1,"once limit");
      check(n.h.filter(t=>t>n.t-2).length<=2,"rolling window");
      if(["false_guard","failed_reservation","stale_generation"].includes(a))check(!changed,"loser changed state");
      if(s.phase!==0&&!["next","reset","tick","refill"].includes(a))check(!changed,"second commit or late cancellation");
      if(a==="reset"&&changed)check(n.gen===s.gen+1&&n.one===0&&n.h.length===0,"fresh generation");
      if(a==="refill")check(n.stock===7,"refill");
      if(s.stock!==n.stock&&a!=="refill"){
        check(s.phase===0&&n.phase===1,"consumption without commit");
        check((n.stock&s.stock)===n.stock,"invented payload");
        const m=s.stock^n.stock;
        const bits=[1,2,4].filter(b=>m&b).length;
        check(bits===({all:3,quorum:2}[a]??1),"partial/extra consumption");
      }
      if(a==="cancel"&&changed)check(n.stock===s.stock&&n.one===s.one&&n.h===s.h,"cancel charged policy");
      const k=JSON.stringify(n);if(!visited.has(k)){visited.set(k,n);next.push(n)}
    }
    front=next;
  }
  // Direct rate traces with replenished source, boundary and same timestamp.
  let r=step(initial,"rate");r=step(r,"next");r={...r,stock:r.stock|2};
  r=step(r,"rate");r=step(r,"next");r={...r,stock:r.stock|2};
  check(step(r,"rate")===r,"same tick third commit");
  r=step(r,"tick");check(step(r,"rate")===r,"early refill");
  r=step(r,"tick");check(step(r,"rate").phase===1,"exact boundary");
  let o=step(initial,"once");o=step(o,"next");o={...o,stock:o.stock|1};
  check(step(o,"once")===o,"once repeat with data");
  check(step({...initial,stock:5},"all").stock===5,"all partial");
  check(step({...initial,stock:5},"quorum").stock===0,"alternative quorum available");
  check(step({...initial,stock:1},"quorum").stock===1,"insufficient quorum");
  check(step({...initial,stock:4},"any").stock===0,"alternative any ready");
  check(step(initial,"quorum").stock===4,"quorum consumes exactly two");
  return {states:visited.size,edges,depth:10};
}

test('select policies bounded abstract safety and directed boundaries', () => {
  console.log(JSON.stringify(verify()));
});
