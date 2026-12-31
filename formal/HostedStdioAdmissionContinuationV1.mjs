// Finite SC admission/continuation model. No physical sink, OS, actual codegen, or unbounded liveness refinement.
function verify(){
 const check=(b,m)=>{if(!b)throw Error(m)};
 const key=s=>JSON.stringify(s),copy=s=>JSON.parse(JSON.stringify(s));
 let programs=[[]],front=[[]];for(let i=0;i<4;i++){front=front.flatMap(p=>[0,1].map(fd=>[...p,fd]));programs.push(...front);}
 let states=0,transitions=0,parks=0,resumes=0,denials=0,peerProgress=0;
 const caught=new Set();
 for(const p of programs){
  const initial={pc:0,evaluated:[],accepted:[],delivered:[[],[]],fd:[{active:null,failed:false},{active:null,failed:false}],pending:null,exit:null};
  function inv(s){
   const prefix=(a)=>a.every((id,i)=>id===i);
   check(prefix(s.evaluated)&&s.evaluated.length<=p.length,'evaluation exactly once in source order');
   check(prefix(s.accepted)&&s.accepted.length<=s.evaluated.length,'admission prefix');
   check(s.pc>=0&&s.pc<=p.length&&s.pc<=s.accepted.length,'advanced without admission');
   if(s.exit===null){
    check(s.evaluated.length===s.pc+Number(s.pending!==null),'evaluation/continuation relation');
    check(s.accepted.length===s.pc+Number(s.pending?.status==='accepted'),'commit/continuation relation');
   }else{
    check(s.pending===null,'shutdown with pending continuation');
    if(s.exit===1)check(s.pc===p.length&&s.accepted.length===p.length,'normal shutdown before all admissions');
    if(s.exit===74)check(s.evaluated.length===s.accepted.length+1,'admission failure without rejected record');
   }
   if(s.pending){check(s.pending.id===s.pc&&p[s.pc]===s.pending.fd,'pending authority mismatch');
    if(s.pending.status==='waiting')check(s.fd[s.pending.fd].active!==null&&!s.fd[s.pending.fd].failed,'invalid wait');
    if(s.pending.status==='failed')check(s.fd[s.pending.fd].failed,'false rejection');
   }
   for(let fd=0;fd<2;fd++){
    const x=s.fd[fd],d=s.delivered[fd];check(d.every((id,i)=>p[id]===fd&&s.accepted.includes(id)&&(i===0||d[i-1]<id)),'descriptor FIFO');
    if(x.active!==null)check(p[x.active]===fd&&s.accepted.includes(x.active)&&!d.includes(x.active)&&!x.failed,'invalid active authority');
   }
  }
  function edges(s){
   const es=[],add=(op,f)=>{const t=copy(s);f(t);es.push([op,t]);};
   if(s.exit===null&&!s.pending){
    if(s.pc===p.length)add('shutdown',t=>{t.exit=1;});
    else{const id=s.pc,fd=p[id],x=s.fd[fd];
     if(x.failed)add('reject',t=>{t.evaluated.push(id);t.exit=74;});
     else if(x.active===null)add('immediate',t=>{t.evaluated.push(id);t.accepted.push(id);t.fd[fd].active=id;t.pc++;});
     else add('park',t=>{t.evaluated.push(id);t.pending={id,fd,status:'waiting'};});
    }
   }
   if(s.pending?.status==='accepted')add('resume',t=>{t.pending=null;t.pc++;});
   if(s.pending?.status==='failed')add('resume-failed',t=>{t.pending=null;t.exit=74;});
   for(let fd=0;fd<2;fd++){
    const x=s.fd[fd];
    if(x.active!==null)add('retire:'+fd,t=>{t.delivered[fd].push(t.fd[fd].active);t.fd[fd].active=null;
     if(t.pending?.fd===fd&&t.pending.status==='waiting'){t.accepted.push(t.pending.id);t.fd[fd].active=t.pending.id;t.pending.status='accepted';}
    });
    if(!x.failed)add('abort:'+fd,t=>{t.fd[fd].failed=true;t.fd[fd].active=null;if(t.pending?.fd===fd&&t.pending.status==='waiting')t.pending.status='failed';});
   }
   return es;
  }
  function edge(s,op,t){
   inv(t);
   const eq=(a,b)=>key(a)===key(b);
   if(s.exit!==null)check(t.exit===s.exit&&eq(s.evaluated,t.evaluated)&&eq(s.accepted,t.accepted),'admission after shutdown');
   check(s.evaluated.every((v,i)=>t.evaluated[i]===v)&&s.accepted.every((v,i)=>t.accepted[i]===v),'history rollback');
   if(op==='park')check(t.pc===s.pc&&eq(t.accepted,s.accepted)&&eq(t.fd,s.fd),'pressure committed or advanced');
   if(op==='resume')check(eq(t.evaluated,s.evaluated)&&eq(t.accepted,s.accepted)&&t.pc===s.pc+1,'resume replay or skip');
   if(op==='resume-failed')check(t.exit===74&&t.pc===s.pc,'rejection continued');
   if(op==='immediate')check(t.pending===null&&t.pc===s.pc+1,'immediate yielded or skipped');
   if(s.pending?.status==='waiting'&&op.startsWith('retire:')&&Number(op.at(-1))!==s.pending.fd)check(eq(t.pending,s.pending),'foreign promotion');
  }
  const work=[initial],seen=new Set([key(initial)]);
  for(let i=0;i<work.length;i++){
   const s=work[i];inv(s);
   for(const [op,t] of edges(s)){
    edge(s,op,t);transitions++;if(op==='park')parks++;if(op==='resume')resumes++;if(op==='reject'||op==='resume-failed')denials++;
    if(s.pending?.status==='waiting'&&op.startsWith('retire:')&&Number(op.at(-1))!==s.pending.fd)peerProgress++;
    const k=key(t);if(!seen.has(k)){seen.add(k);work.push(t);}
    const mutations=[
     ['pressure-advances',op==='park',z=>{z.pc++;}],
     ['resume-reevaluates',op==='resume',z=>{z.evaluated.push(s.pc);}],
     ['resume-failed-continues',op==='resume-failed',z=>{z.exit=null;z.pc++;}],
     ['route-wrong-descriptor',op==='immediate',z=>{const fd=p[s.pc];z.fd[fd].active=null;z.fd[1-fd].active=s.pc;}],
     ['early-shutdown',op==='park',z=>{z.pending=null;z.exit=1;}],
     ['duplicate-commit',op==='retire:'+s.pending?.fd&&s.pending?.status==='waiting',z=>{z.accepted.push(s.pending.id);}]
    ];
    for(const [name,on,mutate] of mutations)if(on&&!caught.has(name)){const z=copy(t);mutate(z);try{edge(s,op,z);}catch{caught.add(name);}}
   }
  }
  states+=work.length;
 }
 check(caught.size===6&&parks>0&&resumes>0&&denials>0&&peerProgress>0,'vacuous model');
 return{programs:programs.length,states,transitions,parks,resumes,denials,peerProgress,mutationsRejected:caught.size,guestExecutions:0};
}
console.log(JSON.stringify(verify()));
