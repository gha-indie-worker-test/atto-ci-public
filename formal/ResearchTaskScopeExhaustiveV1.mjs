// Bounded two-child reference; no production runtime or fairness claim.
function suite() {
  const max = 3;
  const ops = [["cancel"],["dispose"]];
  for (let slot=0;slot<2;slot++) {
    ops.push(["spawn",slot]);
    for (let ticket=0;ticket<=max+1;ticket++) ops.push(["finish",slot,ticket]);
  }
  const check=(ok,msg)=>{if(!ok)throw Error(msg);};
  const encode=s=>s.next | (s.closing?4:0) | (s.disposed?8:0) | ((s.live.get(0)||0)<<4) | ((s.live.get(1)||0)<<6);
  const oracle=(s,[op,i,t])=>{
    const n={next:s.next,closing:s.closing,disposed:s.disposed,live:new Map(s.live)};
    let ok=false;
    if(op==="spawn"&&!n.closing&&!n.live.has(i)&&n.next<max){n.live.set(i,++n.next);ok=true;}
    else if(op==="finish"&&n.live.has(i)&&n.live.get(i)===t){n.live.delete(i);ok=true;}
    else if(op==="cancel"){n.closing=true;ok=true;}
    else if(op==="dispose"&&n.closing&&!n.disposed&&n.live.size===0){n.disposed=true;ok=true;}
    return [n,ok];
  };
  const candidate=(w,[op,i,t],mutation="none")=>{
    const g=w&3, closed=!!(w&4), disposed=!!(w&8);
    const shift=4+2*(i||0), active=(w>>shift)&3;
    if(op==="spawn"&&(!closed||mutation==="spawn_after_close")&&!active&&(g<max||mutation==="wrap_generation")){
      const next=(g+1)&3;
      return [(w&~3&~(3<<shift))|next|(next<<shift),true];
    }
    if(op==="finish"&&active&&(active===t||mutation==="ignore_ticket"))return [w&~(3<<shift),true];
    if(op==="cancel")return [w|4,true];
    if(op==="dispose"&&closed&&!disposed&&(!(w&240)||mutation==="early_dispose"))return [w|8,true];
    return [w,false];
  };
  const initial={next:0,closing:false,disposed:false,live:new Map()};
  const queue=[initial], seen=new Set([0]);
  const mutants=["spawn_after_close","wrap_generation","ignore_ticket","early_dispose"], witnesses=new Set();
  let transitions=0,accepted=0,rejected=0;
  for(let k=0;k<queue.length;k++){
    const s=queue[k],w=encode(s);
    check(!s.disposed||(s.closing&&s.live.size===0),"disposal invariant");
    check(s.next>=0&&s.next<=max,"generation bounds");
    check(new Set(s.live.values()).size===s.live.size,"duplicate generation");
    for(const g of s.live.values())check(g>0&&g<=s.next,"invalid live generation");
    for(const op of ops){
      const [n,ok]=oracle(s,op), expected=encode(n), [actual,got]=candidate(w,op);
      check(expected===actual&&got===ok,"candidate/oracle disagreement");
      check(n.next>=s.next&&(!s.closing||n.closing)&&(!s.disposed||n.disposed),"monotonicity");
      check(ok||expected===w,"rejection changed state");
      for(const mutant of mutants){
        const [a,b]=candidate(w,op,mutant);
        if(a!==expected||b!==ok)witnesses.add(mutant);
      }
      if(!seen.has(expected)){seen.add(expected);queue.push(n);}
      transitions++;if(ok)accepted++;else rejected++;
    }
  }
  check(witnesses.size===mutants.length,"mutation survived");
  return `TASK_SCOPE_EXHAUSTIVE_PASS states=${queue.length} transitions=${transitions} accepted=${accepted} rejected=${rejected} mutations=${witnesses.size}`;
}
console.log(suite());
