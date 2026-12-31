// Executable finite abstract oracle, not a compiled guest or production scheduler proof.
// Run: node conformance/stdio-park-retire-handshake-v1.mjs
function verify() {
  // Finite abstract model: each producer submits one unit-sized record.
  // P = physical carrier still owns frame; W = parked; Q = scheduler-ready.
  const check = (n,cap,mutant) => {
    const initial = {p:Array(n).fill("R"),o:Array(n).fill("-"),buf:Array.from({length:cap},(_,i)=>-1-i),wait:[],ready:[],accepted:[],drained:[],closed:false};
    const copy = s => JSON.parse(JSON.stringify(s));
    const settle = (s,i,out) => {
      s.o[i]=out;
      if(s.p[i]==="W" || (s.p[i]==="P" && mutant==="early-ready")) {s.p[i]="Q";s.ready.push(i);if(mutant==="duplicate-ready")s.ready.push(i);}
    };
    const admit = (s,i) => {s.buf.push(i);s.accepted.push(i);settle(s,i,"ok");};
    const refill = s => {while(!s.closed && s.buf.length<cap && s.wait.length) admit(s,s.wait.shift());};
    const edges = s => {
      const e=[];
      const add=(label,f)=>{const t=copy(s);f(t);e.push([label,t]);};
      for(let i=0;i<n;i++){
        if(s.p[i]==="R")add("submit "+i,t=>{
          if(t.closed){t.p[i]="D";t.o[i]="closed";}
          else if(t.buf.length<cap && !t.wait.length){t.buf.push(i);t.accepted.push(i);t.p[i]="D";t.o[i]="ok";}
          else {t.p[i]="P";t.wait.push(i);}
        });
        if(s.p[i]==="P")add("retire "+i,t=>{
          if(t.o[i]==="-" || mutant==="lost-wake"){t.p[i]="W";}
          else{t.p[i]="Q";t.ready.push(i);}
        });
        if(s.wait.includes(i))add("cancel "+i,t=>{t.wait.splice(t.wait.indexOf(i),1);settle(t,i,"cancel");refill(t);});
        if(s.p[i]==="Q"&&s.ready.includes(i))add("dispatch "+i,t=>{t.ready.splice(t.ready.indexOf(i),1);t.p[i]="D";});
        if(mutant==="postcommit-cancel"&&s.o[i]==="ok"&&s.p[i]!=="D")add("late cancel "+i,t=>{t.o[i]="cancel";});
      }
      if(s.buf.length)add("drain",t=>{const i=t.buf.shift();if(i>=0)t.drained.push(i);if(mutant!=="miss-handoff")refill(t);});
      if(!s.closed)add("seal",t=>{t.closed=true;for(const i of t.wait.splice(0))settle(t,i,"closed");});
      return e;
    };
    const invariant=s=>{
      if(s.buf.length>cap) return "capacity";
      for(const arr of [s.wait,s.ready,s.accepted,s.drained])if(new Set(arr).size!==arr.length)return "duplicate token";
      if(s.closed&&s.wait.length)return "sealed waiter";
      if(!s.closed&&s.buf.length<cap&&s.wait.length)return "stranded capacity";
      if(JSON.stringify(s.accepted)!==JSON.stringify([...s.drained,...s.buf.filter(i=>i>=0)]))return "conservation/FIFO";
      for(let i=0;i<n;i++){
        const p=s.p[i],o=s.o[i],waiting=s.wait.includes(i),ready=s.ready.includes(i),accepted=s.accepted.includes(i);
        if(accepted!==(o==="ok"))return "commit monotonicity";
        if(waiting!==((p==="P"||p==="W")&&o==="-"))return "wait ownership";
        if(ready!==(p==="Q"))return "ready ownership";
        if((p==="W"&&o!=="-")||(p==="Q"&&o==="-")||(p==="D"&&o==="-"))return "lost wake/invalid outcome";
      }
      return null;
    };
    const seen=new Set([JSON.stringify(initial)]),queue=[[initial,[]]];let transitions=0;
    for(let k=0;k<queue.length;k++){
      const [s,trace]=queue[k];
      const err=invariant(s);if(err)return {error:err,trace,states:seen.size,transitions};
      // A ready notification during P must not change P before physical retirement.
      for(const [label,t] of edges(s)){
        transitions++;
        if(s.p.some((p,i)=>p==="P"&&label!=="retire "+i&&t.p[i]!=="P"))
          return {error:"resume before retirement",trace:[...trace,label],states:seen.size,transitions};
        const key=JSON.stringify(t);
        if(!seen.has(key)){seen.add(key);queue.push([t,[...trace,label]]);}
      }
      if(!edges(s).length && (s.p.some(p=>p!=="D")||s.buf.length))return {error:"nonterminal deadlock",trace,states:seen.size,transitions};
    }
    return {states:seen.size,transitions};
  };
  const profiles=[];
  for(const n of [2,3])for(const cap of [1,2]){const r=check(n,cap,"");if(r.error)throw Error(JSON.stringify(r));profiles.push({n,cap,...r});}
  const controls=[];
  for(const m of ["lost-wake","early-ready","duplicate-ready","miss-handoff","postcommit-cancel"]){const r=check(2,1,m);if(!r.error)throw Error("undetected mutant "+m);controls.push({mutant:m,...r});}
  return {profiles,controls};
}
console.log(JSON.stringify(verify(),null,2));
