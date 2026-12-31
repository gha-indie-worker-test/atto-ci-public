// Bounded reference model, not runtime refinement. Two slots, three fields, at most two reservations per slot and two generations.
// Constructive drain bound assumes cleanup is scheduled and completes; no scheduler fairness proof.
function verifyContextIdentityV2() {
  const initial={mode:"open",generation:0,cap:null,slots:[0,1].map(()=>({phase:"empty",ticket:0,init:[],drop:[],released:0}))};
  const actions=["bind","drop_cap","close","start_retire","finish_retire","reopen"];
  for(let slot=0;slot<2;slot++) {
    for(const op of ["reserve","placement","init","publish","cancel","destroy","release","foreign","stale","wrong_layout"]) actions.push({op,slot});
    for(let field=0;field<3;field++)actions.push({op:"drop",slot,field});
  }
  const invariant=s=>{
    if(s.mode==="closed"&&s.slots.some(q=>q.phase!=="empty")) return false;
    if(s.generation<0||s.generation>2||s.cap!==null&&(s.cap<0||s.cap>s.generation))return false;
    return s.slots.every(q=>{
      if(q.ticket<0||q.ticket>2||q.released!==q.ticket-(q.phase==="empty"?0:1))return false;
      if(q.init.length>3||q.drop.length>q.init.length)return false;
      if(q.init.some((v,i)=>v!==i)||q.drop.some((v,i)=>v!==q.init[q.init.length-1-i]))return false;
      if(q.phase==="empty")return q.init.length===0&&q.drop.length===0;
      if(q.phase==="reserved")return q.init.length===0&&q.drop.length===0;
      if(q.phase==="building")return q.drop.length===0;
      if(q.phase==="live")return q.init.length===3&&q.drop.length===0;
      return q.phase==="cleanup";
    });
  };
  function transition(s,a) {
    const n={...s,slots:s.slots.slice()};
    if(typeof a==="string"){
      if(a==="bind"){if(s.mode!=="open"||s.cap!==null)return null;n.cap=s.generation;}
      else if(a==="drop_cap"){if(s.cap===null)return null;n.cap=null;}
      else if(a==="close"){if(s.mode!=="open"||s.cap!==null||s.slots.some(q=>q.phase!=="empty")||s.generation===2)return null;n.mode="closed";n.generation++;}
      else if(a==="start_retire"){if(s.mode!=="open"||s.generation===2)return null;n.mode="draining";}
      else if(a==="finish_retire"){if(s.mode!=="draining"||s.slots.some(q=>q.phase!=="empty"))return null;n.mode="closed";n.generation++;}
      else if(a==="reopen"){if(s.mode!=="closed"||s.generation!==1)return null;n.mode="open";}
      else throw Error(a);
      return n;
    }
    const q=s.slots[a.slot], p={...q}; n.slots[a.slot]=p;
    switch(a.op){
      case "reserve": if(s.mode!=="open"||s.cap!==s.generation||q.phase!=="empty"||q.ticket===2)return null;p.ticket++;p.phase="reserved";break;
      case "placement": if(s.mode!=="open"||q.phase!=="reserved")return null;p.phase="building";break;
      case "init":if(s.mode!=="open"||q.phase!=="building"||q.init.length===3)return null;p.init=[...q.init,q.init.length];break;
      case "publish":if(s.mode!=="open"||q.phase!=="building"||q.init.length!==3)return null;p.phase="live";break;
      case "cancel":if(!["reserved","building"].includes(q.phase))return null;p.phase="cleanup";break;
      case "destroy":if(q.phase!=="live")return null;p.phase="cleanup";break;
      case "drop":if(q.phase!=="cleanup"||q.drop.length===q.init.length||a.field!==q.init[q.init.length-1-q.drop.length])return null;p.drop=[...q.drop,a.field];break;
      case "release":if(q.phase!=="cleanup"||q.drop.length!==q.init.length)return null;p.phase="empty";p.released++;p.init=[];p.drop=[];break;
      case "foreign":case "stale":case "wrong_layout":return null;
      default:throw Error(a.op);
    }
    return n;
  }
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  // Independently derive the complete expected state, including denied actions.
  // Do not call transition() here: missing transitions and no-op substitutions
  // must fail just as unauthorized admissions and unrelated mutations do.
  function expected(s,a){
    const t=JSON.parse(JSON.stringify(s));
    const empty=s.slots.every(q=>q.phase==="empty");
    if(typeof a==="string"){
      const rules={
        bind:[s.mode==="open"&&s.cap===null,{cap:s.generation}],
        drop_cap:[s.cap!==null,{cap:null}],
        close:[s.mode==="open"&&s.cap===null&&empty&&s.generation<2,{mode:"closed",generation:s.generation+1}],
        start_retire:[s.mode==="open"&&s.generation<2,{mode:"draining"}],
        finish_retire:[s.mode==="draining"&&empty,{mode:"closed",generation:s.generation+1}],
        reopen:[s.mode==="closed"&&s.generation===1,{mode:"open"}]
      };
      if(!Object.hasOwn(rules,a)||!rules[a][0])return null;
      return Object.assign(t,rules[a][1]);
    }
    const q=s.slots[a.slot];
    if(!q)return null;
    const open=s.mode==="open", remaining=q.init.length-q.drop.length;
    const rules={
      reserve:[open&&s.cap===s.generation&&q.phase==="empty"&&q.ticket<2,{phase:"reserved",ticket:q.ticket+1}],
      placement:[open&&q.phase==="reserved",{phase:"building"}],
      init:[open&&q.phase==="building"&&q.init.length<3,{init:[...q.init,q.init.length]}],
      publish:[open&&q.phase==="building"&&q.init.length===3,{phase:"live"}],
      cancel:[q.phase==="reserved"||q.phase==="building",{phase:"cleanup"}],
      destroy:[q.phase==="live",{phase:"cleanup"}],
      drop:[q.phase==="cleanup"&&remaining>0&&a.field===q.init[remaining-1],{drop:[...q.drop,a.field]}],
      release:[q.phase==="cleanup"&&remaining===0,{phase:"empty",released:q.released+1,init:[],drop:[]}]
    };
    if(!Object.hasOwn(rules,a.op)||!rules[a.op][0])return null;
    Object.assign(t.slots[a.slot],rules[a.op][1]);return t;
  }
  function edge(s,a,n){
    if(!same(expected(s,a),n))return false;
    if(n===null)return true;
    if(!invariant(n))return false;
    if(typeof a==="string"){
      if(!same(s.slots,n.slots))return false;
      if(a==="finish_retire"&&(s.mode!=="draining"||s.slots.some(q=>q.phase!=="empty")||n.generation!==s.generation+1||n.mode!=="closed"))return false;
      if(a==="close"&&(s.cap!==null||s.slots.some(q=>q.phase!=="empty")))return false;
      if(a==="bind"&&(s.mode!=="open"||s.cap!==null||n.cap!==s.generation||n.generation!==s.generation))return false;
      return true;
    }
    const q=s.slots[a.slot],p=n.slots[a.slot];
    if(n.mode!==s.mode||n.cap!==s.cap||n.generation!==s.generation||!same(s.slots[1-a.slot],n.slots[1-a.slot]))return false;
    if(p.ticket-q.ticket!==(a.op==="reserve"?1:0)||p.released-q.released!==(a.op==="release"?1:0))return false;
    if(["foreign","stale","wrong_layout"].includes(a.op))return false;
    if(a.op==="reserve"&&(s.mode!=="open"||s.cap!==s.generation||q.phase!=="empty"||p.phase!=="reserved"))return false;
    if(["placement","init","publish"].includes(a.op)&&s.mode!=="open")return false;
    if(a.op==="publish"&&(q.phase!=="building"||q.init.length!==3||p.phase!=="live"))return false;
    if(a.op==="drop"&&(q.phase!=="cleanup"||a.field!==q.init[q.init.length-1-q.drop.length]||p.drop.length!==q.drop.length+1||p.drop.at(-1)!==a.field))return false;
    if(a.op==="release"&&(q.phase!=="cleanup"||q.init.length!==q.drop.length||p.phase!=="empty"))return false;
    return true;
  }
  const states=[initial], seen=new Set([JSON.stringify(initial)]), witness=new Set();let accepted=0,denied=0,drains=0;
  for(let i=0;i<states.length;i++){
    const s=states[i];
    if(!invariant(s))throw Error("state invariant");
    if(s.mode==="draining"){
      // Constructive finite drain under the explicit assumption that cleanup steps are scheduled.
      let d=s, count=0;
      for(let k=0;k<2;k++){
        const q=d.slots[k];
        if(["reserved","building"].includes(q.phase)){d=transition(d,{op:"cancel",slot:k});count++;}
        else if(q.phase==="live"){d=transition(d,{op:"destroy",slot:k});count++;}
        while(d.slots[k].phase==="cleanup"&&d.slots[k].drop.length<d.slots[k].init.length){const p=d.slots[k];d=transition(d,{op:"drop",slot:k,field:p.init[p.init.length-1-p.drop.length]});count++;}
        if(d.slots[k].phase==="cleanup"){d=transition(d,{op:"release",slot:k});count++;}
      }
      d=transition(d,"finish_retire");count++;
      if(!d||d.mode!=="closed"||count>11)throw Error("drain bound");
      drains++;
    }
    for(const a of actions){
      const n=transition(s,a);
      if(!edge(s,a,n))throw Error("admission/effect mismatch "+JSON.stringify(a));
      if(!n){denied++;if(typeof a!=="string"&&a.op==="reserve"&&s.mode==="open"&&s.cap!==null&&s.cap!==s.generation&&s.slots[a.slot].phase==="empty"&&s.slots[a.slot].ticket<2)witness.add("stale_cap_denied");continue;}
      accepted++;
      if(typeof a!=="string"&&a.op==="cancel")witness.add("cancel_"+s.slots[a.slot].init.length);
      if(n.slots.every(q=>q.phase!=="empty"))witness.add("two_live_reservations");
      if(typeof a!=="string"&&a.op==="reserve"&&n.slots[a.slot].ticket===2)witness.add("reuse");
      if(a==="finish_retire"&&s.cap!==null)witness.add("retire_bound");
      const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);states.push(n);}
    }
  }
  for(const w of ["cancel_0","cancel_1","cancel_2","cancel_3","two_live_reservations","reuse","retire_bound","stale_cap_denied"])if(!witness.has(w))throw Error("unreached "+w);
  const bound=transition(initial,"bind"), reserved=transition(bound,{op:"reserve",slot:0}), build=transition(reserved,{op:"placement",slot:0});
  const one=transition(build,{op:"init",slot:0}), two=transition(one,{op:"init",slot:0}), cleaning=transition(two,{op:"cancel",slot:0}), retiring=transition(reserved,"start_retire");
  const mutate=(s,k,patch)=>({...s,slots:s.slots.map((q,i)=>i===k?{...q,...patch}:q)});
  const bad=[
    [initial,"bind",{...reserved,cap:0}],
    [cleaning,{op:"drop",slot:0,field:0},mutate(cleaning,0,{drop:[0]})],
    [cleaning,{op:"release",slot:0},mutate(cleaning,0,{phase:"empty",released:1,init:[],drop:[]})],
    [one,{op:"publish",slot:0},mutate(one,0,{phase:"live"})],
    [retiring,"finish_retire",{...retiring,mode:"closed",generation:1}],
    [retiring,{op:"reserve",slot:1},mutate(retiring,1,{phase:"reserved",ticket:1})],
    [bound,{op:"foreign",slot:0},reserved],
    [bound,{op:"wrong_layout",slot:0},reserved],
    [cleaning,{op:"drop",slot:0,field:1},mutate(mutate(cleaning,0,{drop:[1]}),1,{phase:"reserved",ticket:1})]
  ];
  bad.push(
    [build,{op:"init",slot:0},build],
    [reserved,{op:"placement",slot:0},reserved],
    [reserved,{op:"cancel",slot:0},reserved],
    [initial,"reopen",initial],
    [initial,"start_retire",initial],
    [initial,"bind",null],
    [bound,{op:"reserve",slot:0},null],
    [reserved,{op:"placement",slot:0},null],
    [build,{op:"init",slot:0},null],
    [reserved,{op:"cancel",slot:0},null],
    [initial,"start_retire",null]
  );
  for(const [s,a,n] of bad)if(edge(s,a,n))throw Error("negative control survived "+JSON.stringify(a));
  return {states:states.length,accepted,denied,drain_witnesses:drains,required_witnesses:witness.size,negative_controls:bad.length};
}
console.log(JSON.stringify(verifyContextIdentityV2()));
