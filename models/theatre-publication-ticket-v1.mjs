// Sequential abstract reference; no concurrent implementation or compiled-guest proof.
function explore(fault=""){
  // Fixed actor generation, two subscription epochs, three unique tickets per
  // epoch, capacity two. A ticket is (subscription epoch, ordinal).
  const initial={epoch:0,active:false,next:0,pending:[],queue:[],used:0};
  const key=s=>JSON.stringify(s), cp=s=>JSON.parse(key(s));
  const ops=[{kind:"subscribe",e:0,t:0}];
  for(let e=1;e<=2;e++){
    for(const kind of ["reserve","read","unsubscribe"])ops.push({kind,e,t:0});
    for(let t=1;t<=3;t++)for(const kind of ["commit","cancel"])ops.push({kind,e,t});
  }
  const id=(e,t)=>10*e+t;
  function step(s,o){
    const n=cp(s), match=s.active&&s.epoch===o.e, t=id(o.e,o.t);
    const idx=n.pending.indexOf(t);
    switch(o.kind){
      case "subscribe":
        if(!s.active&&s.epoch<2){n.active=true;n.epoch++;n.next=0;}break;
      case "reserve":
        if(match&&n.next<3&&n.used<2){n.next++;n.pending.push(id(n.epoch,n.next));n.used++;}break;
      case "commit":
        if(match&&idx>=0){n.pending.splice(idx,1);n.queue.push(t);}
        else if(match&&fault==="stale_commit"&&n.pending.length){n.queue.push(n.pending.shift());}
        else if(match&&fault==="duplicate_commit"&&n.queue.includes(t)&&n.used<2){n.queue.push(t);n.used++;}
        break;
      case "cancel":
        if(match&&idx>=0){n.pending.splice(idx,1);if(fault!=="credit_leak")n.used--;if(fault==="reuse_ticket")n.next--;}
        else if(match&&fault==="stale_cancel"&&n.pending.length){n.pending.shift();n.used--;}
        break;
      case "read":if(match&&n.queue.length){n.queue.shift();n.used--;}break;
      case "unsubscribe":
        if(match){n.active=false;n.pending=[];n.queue=[];n.used=0;}
        break;
    }
    return n;
  }
  const assert=(ok,msg,s,o,n)=>{if(!ok)throw Error(msg+" "+JSON.stringify({s,o,n}));};
  const visited=new Set([key(initial)]), todo=[initial], witnesses=new Set();let transitions=0;
  for(let i=0;i<todo.length;i++)for(const o of ops){
    const s=todo[i],n=step(s,o),match=s.active&&s.epoch===o.e,t=id(o.e,o.t),contains=s.pending.includes(t);
    transitions++;
    assert(n.used===n.pending.length+n.queue.length&&n.used>=0&&n.used<=2,"credit conservation",s,o,n);
    const tickets=[...n.pending,...n.queue];
    assert(new Set(tickets).size===tickets.length,"duplicate live ticket",s,o,n);
    assert(n.active?tickets.every(x=>Math.floor(x/10)===n.epoch&&x%10>=1&&x%10<=n.next):tickets.length===0,"ticket ownership",s,o,n);
    assert(n.epoch>=s.epoch&&(n.epoch!==s.epoch||n.next>=s.next),"ticket ordinal reused",s,o,n);
    if(o.kind==="commit"||o.kind==="cancel"){
      if(!match||!contains){
        assert(key(s)===key(n),"stale or settled ticket mutated state",s,o,n);
        if(match&&o.t<=s.next&&s.pending.length)witnesses.add("settled_"+o.kind+"_with_new_pending");
        if(s.active&&o.e<s.epoch&&s.pending.length)witnesses.add("prior_epoch_"+o.kind);
        if(match&&s.queue.includes(t))witnesses.add("duplicate_"+o.kind);
      }else{
        assert(n.pending.length===s.pending.length-1&&!n.pending.includes(t),"reservation not settled",s,o,n);
        if(o.kind==="commit"){assert(n.used===s.used&&key(n.queue)===key([...s.queue,t]),"commit changed credit or order",s,o,n);witnesses.add("commit");}
        else {assert(n.used===s.used-1&&key(n.queue)===key(s.queue),"cancel did not return credit",s,o,n);witnesses.add("cancel");}
      }
    }
    if(o.kind==="reserve"&&match&&s.used===2){assert(key(s)===key(n),"full queue mutated",s,o,n);witnesses.add("full");}
    if(o.kind==="unsubscribe"&&match&&s.pending.length&&s.queue.length){assert(!n.active&&!n.used,"retirement leak",s,o,n);witnesses.add("retire_mixed");}
    if(o.kind==="read"&&match&&s.queue.length){assert(key(n.queue)===key(s.queue.slice(1))&&n.used===s.used-1,"non FIFO read",s,o,n);if(s.queue.length===2)witnesses.add("fifo");}
    if(o.kind==="commit"&&match&&contains&&s.pending.length===2&&s.pending[1]===t)witnesses.add("out_of_order_completion");
    const k=key(n);if(!visited.has(k)){visited.add(k);todo.push(n);}
  }
  const expected=["settled_commit_with_new_pending","settled_cancel_with_new_pending","prior_epoch_commit","prior_epoch_cancel","duplicate_commit","duplicate_cancel","commit","cancel","full","retire_mixed","fifo","out_of_order_completion"];
  for(const w of expected)if(!witnesses.has(w))throw Error("missing witness "+w);
  return {states:todo.length,transitions,witnesses:[...witnesses].sort()};
}
function run(){
  const result=explore(),mutations={};
  for(const fault of ["stale_commit","stale_cancel","duplicate_commit","credit_leak","reuse_ticket"]){
    let caught=false;try{explore(fault);}catch(e){if(e.message.startsWith("missing witness"))throw e;caught=true;mutations[fault]=e.message.split(" {")[0];}if(!caught)throw Error("undetected "+fault);
  }
  return {...result,mutations,evidence:"BOUNDED_HOST_MODEL_ONLY"};
}
console.log(JSON.stringify(run(),null,2));
