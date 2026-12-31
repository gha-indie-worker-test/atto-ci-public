// Finite abstract two-session FIFO model, not executable actor code.
// phase/client/server/target/incarnation/sequence/settled.
export function explore(capacity, mutant = "") {
  if (![1,2].includes(capacity)) throw Error("capacity");
  const E=2,N=3,R=0,P=1,A=2,C=3,D=4,F=5;
  const fresh=e=>[R,0,0,-1,e,0,0], key=JSON.stringify;
  const initial={p:[fresh(1),fresh(1)],q:[]};
  const legal=(a,b)=>(a===0&&b===1)||(a===1&&(b===1||b===2));
  const pending=p=>p[0]>=P&&p[0]<=C;
  function inv(s){
    if(s.q.length>capacity||new Set(s.q).size!==s.q.length||s.q.some(i=>i!==0&&i!==1))return "queue bound";
    for(let i=0;i<2;i++){
      const [phase,c,v,t,e,n,k]=s.p[i];
      if(![R,P,A,C,D,F].includes(phase)||![0,1,2].includes(c)||![0,1,2].includes(v)||e<1||e>E||n<0||n>N||k<0||n!==k+(pending(s.p[i])?1:0))return "identity/obligation";
      if((phase===A)!==s.q.includes(i))return "queue correspondence";
      if((phase===P||phase===A)&&(c!==v||!legal(c,t)))return "precommit state";
      if(phase===C&&(v!==t||!legal(c,v)))return "commit state";
      if(!pending(s.p[i])&&t!==-1)return "settled target";
      if((phase===R||phase===D)&&c!==v)return "settled disagreement";
      if(phase===D&&c!==2)return "nonterminal completion";
    }
    return null;
  }
  const states=[initial],seen=new Set([key(initial)]),parents=[null];
  let edges=0,ignored=0,accepted=0,cancels=0,restarts=0;
  for(let j=0;j<states.length;j++){
    const s=states[j];let bad=null;
    for(let i=0;i<2&&!bad;i++){
      const a=s.p[i],[phase,c,v,t,e,n,k]=a;
      function emit(op,u,receipt=null){
        if(bad)return;
        edges++;const b=u.p[i];
        let err=inv(u);
        if(key(s.p[1-i])!==key(u.p[1-i]))err="cross-session mutation";
        if(op==="ignored"){ignored++;if(key(s)!==key(u))err="ignored delivery mutation";}
        if(op==="reply"){accepted++;if(phase!==C||key(receipt)!==key([i,e,n])||b[0]!==R)err="reply correlation";}
        if(op==="cancel_uncertain"){cancels++;if(b[0]!==F)err="uncertain cancellation resurrects";}
        if(op==="restart"){restarts++;if(b[4]!==e+1||b[5]!==0)err="identity restart";}
        if(b[4]<e||(b[4]===e&&b[5]<n))err="identity regression";
        if(err){let trace=[[i,op,receipt]],at=j;while(parents[at]){trace.push(parents[at].action);at=parents[at].from;}bad={capacity,mutant,error:err,trace:trace.reverse(),states:states.length,edges};return;}
        const id=key(u);if(!seen.has(id)){seen.add(id);states.push(u);parents.push({from:j,action:[i,op,receipt]});}
      }
      function add(op,change,receipt=null){const u=JSON.parse(key(s));change(u,u.p[i]);emit(op,u,receipt);}
      if(phase===R&&n<N)for(let dst=1;dst<=2;dst++)if(legal(c,dst))add("prepare",(_,p)=>{p[0]=P;p[3]=dst;p[5]++;});
      if(phase===P){
        if(s.q.length<capacity)add("admit",(u,p)=>{p[0]=A;u.q.push(i);});
        else add("full_reject",(_,p)=>{p[0]=R;p[3]=-1;p[6]=n;});
        add("cancel_prepare",(_,p)=>{p[0]=R;p[3]=-1;p[6]=n;});
      }
      if(phase===A&&s.q[0]===i)add("commit",(u,p)=>{u.q.shift();p[0]=C;p[2]=t;});
      if(phase===A||phase===C)add("cancel_uncertain",(u,p)=>{u.q=u.q.filter(j=>j!==i);p[0]=mutant==="restore_after_commit"&&phase===C?R:F;p[3]=-1;p[6]=n;});
      if(phase===R)add("abort",(_,p)=>{p[0]=F;});
      if(phase===R&&c===2)add("finish",(_,p)=>{p[0]=D;});
      if((phase===D||phase===F)&&e<E)add("restart",u=>{u.p[i]=fresh(e+1);});
      for(let owner=0;owner<2;owner++)for(let ep=1;ep<=E;ep++)for(let id=0;id<=N;id++){
        const match=phase===C&&owner===i&&ep===e&&id===n;
        const allow=match||(phase===C&&id===n&&(mutant==="ignore_epoch"&&owner===i||mutant==="ignore_owner"&&ep===e));
        const receipt=[owner,ep,id];
        if(allow)add("reply",(_,p)=>{p[0]=R;p[1]=v;p[3]=-1;p[6]=n;},receipt);
        else emit("ignored",s,receipt);
      }
    }
    if(bad)return bad;
    if(states.length>250000)throw Error("state budget");
  }
  return {capacity,mutant,error:null,states:states.length,edges,ignored,accepted,cancels,restarts};
}
