// Bounded HOST_ONLY reference for connection-incarnation credit accounting.
// One shared capacity pool, two stream IDs, two incarnations, one ticket per pair.
// Reconnect revokes unused credits; admitted work remains charged until retirement.
import { test } from 'node:test';

function explore(mutant = 'none') {
  const capacity = 2, epochs = 2, streams = 2;
  const start = {epoch:0, free:capacity, tickets:Array(epochs*streams).fill(0)};
  const key = s => JSON.stringify(s);
  const epoch_of = i => Math.floor(i/streams);
  const seen = new Set([key(start)]), queue = [start];
  let transitions = 0;
  function check(s) {
    const held = s.tickets.filter(x=>x===1||x===2).length;
    if(s.free<0 || s.free>capacity || s.free+held!==capacity) throw Error('capacity conservation');
    if(s.tickets.some((x,i)=>x===1 && epoch_of(i)!==s.epoch)) throw Error('wrong-incarnation unused credit');
  }
  function next(s,op,i) {
    const n = {...s,tickets:[...s.tickets]}, current = epoch_of(i)===s.epoch, old=s.tickets[i];
    if(op==='grant' && (current||mutant==='wrong_epoch_grant') && old===0 && (s.free>0||mutant==='overcommit')) {
      n.tickets[i]=1; n.free--;
    }
    if(op==='admit' && current && old===1) n.tickets[i]=2;
    if(op==='retire' && (old===2||(mutant==='double_retire'&&old===3))) {
      n.tickets[i]=3; n.free++;
    }
    if(op==='reconnect' && s.epoch+1<epochs) {
      n.epoch++;
      if(mutant!=='leak_credit') for(let j=0;j<n.tickets.length;j++) if(n.tickets[j]===1){n.tickets[j]=3;n.free++;}
    }
    return n;
  }
  for(let k=0;k<queue.length;k++){
    const s=queue[k]; check(s);
    for(const op of ['grant','admit','retire','reconnect']) for(let i=0;i<epochs*streams;i++){
      const n=next(s,op,i); transitions++; check(n);
      if(!seen.has(key(n))){seen.add(key(n));queue.push(n);}
    }
  }
  return {states:seen.size,transitions};
}
test('credit pool bounded reconnect exploration and mutation controls',()=>{
  const result=explore();
  const controls={wrong_epoch_grant:'wrong-incarnation unused credit',overcommit:'capacity conservation',double_retire:'capacity conservation',leak_credit:'wrong-incarnation unused credit'};
  for(const [mutant,expected] of Object.entries(controls)){
    let rejected=false;
    try{explore(mutant)}catch(e){if(e.message!==expected)throw e;rejected=true;}
    if(!rejected)throw Error('surviving mutant '+mutant);
  }
  console.log(JSON.stringify({...result,mutants:Object.keys(controls)}));
});
