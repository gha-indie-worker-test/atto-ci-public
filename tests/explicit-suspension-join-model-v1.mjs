// Finite-state reference model only; no guest/compiler/runtime certification.
// Atomic registration of a prevalidated pair, two children, one terminal commit each.
// Cancellation requests do not imply physical retirement. No fairness proof or memory model.
function explore(mutation="none") {
  // Two independently admitted children; each has a unique receipt owned by join.
  const init={joined:false,cancel:false,returned:false,freed:false,k:[0,0],retired:[false,false],registered:[false,false],ticket:[0,0],taken:[0,0]};
  const key=s=>JSON.stringify(s);
  const copy=s=>JSON.parse(key(s));
  function steps(s){
    const out=[];
    const add=(name,fn)=>{let t=copy(s);fn(t);out.push([name,t]);};
    if(!s.joined) add("register both",t=>{t.joined=true;for(let i=0;i<2;i++){t.registered[i]=true;if(t.k[i]!==0&&mutation!=="lost-wake")t.ticket[i]=1;}});
    if(!s.cancel&&!s.freed) add("parent cancel",t=>{t.cancel=true;});
    for(let i=0;i<2;i++){
      if(s.k[i]===0){
        add(`commit ${i}`,t=>{t.k[i]=1;if(t.registered[i])t.ticket[i]=1;});
        if(s.cancel)add(`cancel ${i}`,t=>{t.k[i]=2;if(t.registered[i])t.ticket[i]=1;});
      }
      if(s.k[i]!==0&&!s.retired[i])add(`retire ${i}`,t=>{t.retired[i]=true;});
      if(s.joined&&s.ticket[i]===1&&s.taken[i]===0)add(`consume ${i}`,t=>{t.taken[i]=1;t.ticket[i]=0;});
      if(mutation==="double-receipt"&&s.taken[i]===1)add(`consume again ${i}`,t=>{t.taken[i]=2;});
    }
    if(s.joined&&!s.returned&&s.taken.every(x=>x===1))add("join returns",t=>{t.returned=true;});
    if(s.returned&&!s.freed&&(mutation==="early-free"||s.retired.every(Boolean)))add("scope frees",t=>{t.freed=true;});
    return out;
  }
  function invariant(s){
    if(s.taken.some(x=>x>1))return "receipt consumed twice";
    if(s.freed&&!s.retired.every(Boolean))return "scope freed before physical retirement";
    if(s.returned&&!s.taken.every(x=>x===1))return "join returned before observation";
    for(let i=0;i<2;i++){
      if(s.taken[i]&&s.k[i]===0)return "observed nonterminal child";
      if(s.retired[i]&&s.k[i]===0)return "retired before terminal commitment";
      if(s.joined&&s.k[i]!==0&&s.taken[i]===0&&s.ticket[i]!==1)return "lost wakeup";
      if(s.ticket[i]&&(!s.registered[i]||s.k[i]===0||s.taken[i]))return "invalid wake ticket";
    }
    return null;
  }
  const q=[{s:init,trace:[]}],seen=new Set([key(init)]);let transitions=0,terminals=0;
  for(let n=0;n<q.length;n++){
    const {s,trace}=q[n];const bad=invariant(s);if(bad)return {mutation,states:seen.size,transitions,violation:bad,trace};
    const next=steps(s);if(next.length===0){terminals++;if(!s.freed)return {mutation,states:seen.size,transitions,violation:"non-retired sink",trace};}
    for(const [name,t] of next){transitions++;const k=key(t);if(!seen.has(k)){seen.add(k);q.push({s:t,trace:[...trace,name]});}}
  }
  return {mutation,states:seen.size,transitions,terminals,violation:null};
}
function run(){
  const good=explore();if(good.violation)throw Error(JSON.stringify(good));
  const mutants=["lost-wake","early-free","double-receipt"].map(explore);
  for(const m of mutants)if(!m.violation)throw Error("undetected mutant "+m.mutation);
  return {good,mutants};
}
console.log(JSON.stringify(run(),null,2));
