// Finite candidate model: borrowed rest views into an ordinary argument frame.
// No runtime escape or cross-actor transfer is admitted. Epochs are never reused
// in this bounded model; exhaustion rejects rather than wraps. Not an ABI proof.
function verify(){
  const initial={epoch:0,live:false,moved:0,loans:[null,null]};
  const ops=[['open'],['close']];
  for(let h=0;h<2;h++){
    for(let start=0;start<=3;start++)ops.push(['borrow',h,start]);
    ops.push(['release',h],['send',h]);
    for(let epoch=1;epoch<=3;epoch++)for(let index=0;index<=3;index++)ops.push(['read',h,epoch,index]);
  }
  for(let j=0;j<3;j++)ops.push(['move',j]);
  function step(s,[op,a,b,c],mut=''){
    const t={...s,loans:s.loans.slice()};
    const fail=()=>[s,'deny'];
    const ok=v=>[t,v??'ok'];
    switch(op){
      case 'open':
        if(s.live||s.epoch===3)return fail();
        t.epoch++;t.live=true;t.moved=0;return ok();
      case 'close':
        if(!s.live||(mut!=='retire-live'&&s.loans.some(Boolean)))return fail();
        t.live=false;return ok();
      case 'borrow':
        if(!s.live||s.loans[a]||((s.moved>>b)!==0))return fail();
        t.loans[a]={epoch:s.epoch,start:b};return ok();
      case 'release':
        if(!s.loans[a])return fail();t.loans[a]=null;return ok();
      case 'read': {
        const l=s.loans[a];
        if(!s.live||!l||(mut!=='ignore-epoch'&&(l.epoch!==b||b!==s.epoch))||l.start+c>=3)return fail();
        const j=l.start+c;
        if(s.moved&(1<<j))return fail();
        return [s,'arg:'+j];
      }
      case 'move':
        if(!s.live||(s.moved&(1<<a))||(mut!=='move-under-loan'&&s.loans.some(l=>l&&l.start<=a)))return fail();
        t.moved|=1<<a;return ok();
      case 'send': return mut==='send-view'&&s.loans[a]?ok():fail();
      default:throw Error('bad op');
    }
  }
  // Declarative oracle: read and move permissions derived from the set of
  // live owned elements and the union of all borrowed suffixes.
  function oracle(s,act){
    const [op,a,b,c]=act;
    const own=Array.from({length:3},(_,i)=>i).filter(i=>!(s.moved&(1<<i)));
    const covered=new Set(s.loans.flatMap(l=>l?Array.from({length:3-l.start},(_,i)=>l.start+i):[]));
    const permitted={
      open:!s.live&&s.epoch<3,
      close:s.live&&s.loans.every(l=>l===null),
      borrow:s.live&&s.loans[a]===null&&Array.from({length:Math.max(0,3-b)},(_,i)=>b+i).every(i=>own.includes(i)),
      release:!!s.loans[a],
      read:s.live&&!!s.loans[a]&&s.loans[a]?.epoch===s.epoch&&b===s.epoch&&c<3-(s.loans[a]?.start??3)&&own.includes((s.loans[a]?.start??3)+c),
      move:s.live&&own.includes(a)&&!covered.has(a),
      send:false
    }[op];
    if(!permitted)return [s,'deny'];
    if(op==='read')return [s,'arg:'+(s.loans[a].start+c)];
    if(op==='open')return [{...s,epoch:s.epoch+1,live:true,moved:0},'ok'];
    if(op==='close')return [{...s,live:false},'ok'];
    if(op==='move')return [{...s,moved:s.moved|(1<<a)},'ok'];
    return [{...s,loans:s.loans.map((l,i)=>i!==a?l:op==='borrow'?{epoch:s.epoch,start:b}:null)},'ok'];
  }
  const key=JSON.stringify, queue=[initial],seen=new Set([key(initial)]),killed=new Set();
  const mutants=['retire-live','ignore-epoch','move-under-loan','send-view'];
  let transitions=0,denials=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i];
    if(!s.live&&s.loans.some(Boolean))throw Error('retired loan');
    for(const l of s.loans)if(l&&(l.epoch!==s.epoch||s.moved>>l.start))throw Error('loan invariant');
    for(const op of ops){
      const want=oracle(s,op),got=step(s,op);
      if(key(want)!==key(got))throw Error(key({s,op,want,got}));
      transitions++;if(got[1]==='deny')denials++;
      for(const m of mutants)if(!killed.has(m)&&key(step(s,op,m))!==key(want))killed.add(m);
      const k=key(got[0]);if(!seen.has(k)){seen.add(k);queue.push(got[0]);}
    }
  }
  if(killed.size!==mutants.length)throw Error('mutation coverage');
  return {states:queue.length,actions:ops.length,transitions,denials,mutantsRejected:killed.size};
}
console.log(JSON.stringify(verify()));
