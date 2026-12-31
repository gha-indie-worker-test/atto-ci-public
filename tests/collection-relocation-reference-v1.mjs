// HOST_ONLY finite reference model; atomic commit is an assumption, not proof of native relocation.
function verifyRelocation(){
  const assert=(ok,label)=>{if(!ok)throw Error(label)};
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const faults=["none","reserve","prepare","cancel","move","after_publish"];
  const stats={cases:0,commits:0,rejections:0,rollbacks:0,postCommitRequests:0,mutants:0};
  // This finite model uses disjoint abstract allocation IDs, not actual memory.
  // Non-Copy transfer is represented by an indivisible, infallible commit.
  function transition(s,r,mutant=""){
    const before=JSON.stringify(s);
    const deny=(why)=>({status:"denied",why,state:JSON.parse(before),events:[]});
    if(s.loan && mutant!=="ignore_loan")return deny("loan");
    if(r.target<=s.cap)return {status:"unchanged",state:JSON.parse(before),events:[]};
    if(r.target>r.max)return deny("extent");
    if(s.gen===r.maxGen && mutant!=="wrap_generation")return deny("generation");
    if(s.cap+r.target>r.quota && mutant!=="net_quota")return deny("quota");
    if(r.fault==="reserve")return deny("reserve");
    const events=["reserve_new"];
    if(r.fault==="prepare"||r.fault==="cancel"||r.fault==="move"&&!r.copy){
      if(mutant!=="leak_reservation")events.push("release_new");
      return {status:"rollback",state:JSON.parse(before),events};
    }
    if(r.fault==="move"&&r.copy){
      events.push("release_new");
      return {status:"rollback",state:JSON.parse(before),events};
    }
    // No fallible callback or cancellation boundary after this point.
    events.push("commit_transfer_publish","release_old");
    const state={cap:r.target,gen:(s.gen+1)%(r.maxGen+1),loan:false,
      ids:s.ids.slice(),ledger:r.target,allocation:s.allocation+1};
    if(mutant==="drop_element")state.ids.pop();
    if(mutant==="double_release")events.push("release_old");
    if(mutant==="fail_after_publish"&&r.fault==="after_publish")
      return {status:"rollback",state,events};
    return {status:"committed",state,events};
  }
  function expected(s,r){
    if(s.loan)return "denied";
    if(r.target<=s.cap)return "unchanged";
    if(r.target>r.max||s.gen>=r.maxGen||r.quota<s.cap+r.target||r.fault==="reserve")return "denied";
    if(["prepare","cancel","move"].includes(r.fault))return "rollback";
    return "committed";
  }
  function validate(s,r,o){
    const status=expected(s,r);
    assert(o.status===status,"status");
    if(status!=="committed"){
      assert(same(o.state,s),"failure atomicity");
      assert(same(o.events,status==="rollback"?["reserve_new","release_new"]:[]),"rollback ledger");
    }else{
      assert(o.state.cap===r.target&&o.state.ledger===r.target,"new charge");
      assert(o.state.gen===s.gen+1&&o.state.allocation!==s.allocation,"fresh identity");
      assert(same(o.state.ids,s.ids),"exact ordered ownership");
      assert(new Set(o.state.ids).size===o.state.ids.length,"duplicate ownership");
      assert(!o.state.loan,"loan invalidation");
      assert(same(o.events,["reserve_new","commit_transfer_publish","release_old"]),"publish/reclaim order");
    }
  }
  for(let cap=0;cap<=4;cap++)for(let len=0;len<=cap;len++)
  for(let target=0;target<=7;target++)for(let quota=0;quota<=12;quota++)
  for(let gen=0;gen<=3;gen++)for(const loan of [false,true])
  for(const copy of [false,true])for(const fault of faults){
    const s={cap,gen,loan,ids:Array.from({length:len},(_,i)=>i+1),ledger:cap,allocation:1};
    const r={target,quota,max:6,maxGen:3,copy,fault};
    const before=JSON.stringify(s),o=transition(s,r);
    validate(s,r,o);assert(JSON.stringify(s)===before,"input mutated");
    stats.cases++;
    if(o.status==="committed"){stats.commits++;if(fault==="after_publish")stats.postCommitRequests++;}
    else if(o.status==="rollback")stats.rollbacks++;
    else if(o.status==="denied")stats.rejections++;
  }
  const s={cap:2,gen:1,loan:false,ids:[1,2],ledger:2,allocation:1};
  const r={target:4,quota:6,max:6,maxGen:3,copy:false,fault:"none"};
  const mutants=[
    ["ignore_loan",{...s,loan:true},r],
    ["wrap_generation",{...s,gen:3},r],
    ["net_quota",s,{...r,quota:4}],
    ["leak_reservation",s,{...r,fault:"cancel"}],
    ["drop_element",s,r],
    ["double_release",s,r],
    ["fail_after_publish",s,{...r,fault:"after_publish"}]
  ];
  for(const [m,a,b] of mutants){let caught=false;try{validate(a,b,transition(a,b,m))}catch{caught=true}assert(caught,m);stats.mutants++;}
  return stats;
}
console.log(JSON.stringify(verifyRelocation()));
