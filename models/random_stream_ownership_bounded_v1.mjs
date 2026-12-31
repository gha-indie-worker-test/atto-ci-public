// Bounded abstract single-stream ownership model. Not compiler, cryptographic or distributed-system evidence.
function verifyStreamOwnership() {
  const LIMIT=3;
  const initial={owner:0,issued:false,retired:false,next:0,emitted:0,snapshot:-1};
  const key=s=>JSON.stringify(s);
  const popcount=n=>n.toString(2).split('1').length-1;
  function invariant(s) {
    if(popcount(s.owner)>1) return 'duplicate-owner';
    if(s.retired&&s.owner!==0) return 'retired-owner';
    if(s.owner!==0&&!s.issued) return 'unissued-owner';
    if(s.next<0||s.next>LIMIT) return 'cursor-bounds';
    if(s.emitted!==((1<<s.next)-1)) return 'nonmonotonic-cursor';
    return null;
  }
  function edges(s,mutant) {
    const out=[];
    const add=(label,patch)=>out.push([label,{...s,...patch}]);
    for(const actor of [1,2]) {
      if(s.owner===0&&(!s.issued||mutant==='recycle'&&s.retired))
        add('allocate-'+actor,{owner:actor,issued:true,next:0,...(mutant==='recycle'&&s.retired?{retired:false}:{})});
      if(s.owner===actor&&!s.retired) {
        add('transfer-'+actor,{owner:mutant==='copy-transfer'?3:3-actor});
        add('checkpoint-'+actor,{snapshot:s.next});
        if(s.snapshot>=0&&(s.snapshot===s.next||mutant==='rewind'))
          add('restore-'+actor,{next:s.snapshot});
        if(s.next<LIMIT) {
          if(s.emitted&(1<<s.next)) throw Error('repeated emission admitted');
          add('emit-'+actor,{next:s.next+1,emitted:s.emitted|(1<<s.next)});
        }
        add('retire-'+actor,{owner:0,retired:true});
      }
    }
    return out;
  }
  function explore(mutant) {
    const queue=[[initial,[]]],seen=new Set([key(initial)]);
    let transitions=0;
    for(let i=0;i<queue.length;i++) {
      const [s,trace]=queue[i]; const bad=invariant(s);
      if(bad) return {states:seen.size,transitions,violation:bad,trace};
      for(const [label,next] of edges(s,mutant)) {
        transitions++;
        if(mutant==='recycle'&&s.retired&&!next.retired)
          return {states:seen.size,transitions,violation:'retirement-reversed',trace:[...trace,label]};
        if(!seen.has(key(next))) {seen.add(key(next));queue.push([next,[...trace,label]]);}
      }
    }
    return {states:seen.size,transitions,violation:null};
  }
  const good=explore(null);
  if(good.violation)throw Error(JSON.stringify(good));
  const controls={};
  for(const [m,want] of [['copy-transfer','duplicate-owner'],['rewind','nonmonotonic-cursor'],['recycle','retirement-reversed']]) {
    const result=explore(m);
    if(result.violation!==want)throw Error('negative control failed '+m+JSON.stringify(result));
    controls[m]=result;
  }
  return {scope:'HOST_ONLY_BOUNDED_SINGLE_STREAM_TWO_ACTORS_THREE_WORDS',good,controls};
}
console.log(JSON.stringify(verifyStreamOwnership()));
