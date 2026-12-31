// Conservative typed-subject ownership CFG reference validator; no backend evidence.
// Run: node tests/pipeline-ownership-cfg-validator-v1.mjs
function validateOwnershipCfg(cfg) {
  // Conservative exact-join checker, not a source parser or production MIR adapter.
  const die=(code,where)=>{throw Error(code+" "+where);};
  const validName=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_]*$/.test(x);
  if(!Array.isArray(cfg.slots)||!cfg.slots.length||cfg.slots.some(x=>!validName(x))||new Set(cfg.slots).size!==cfg.slots.length)die("E_SCHEMA","slots");
  if(!Array.isArray(cfg.blocks)||!cfg.blocks.length||cfg.blocks.some(b=>!validName(b.id)||!Array.isArray(b.ops))||new Set(cfg.blocks.map(b=>b.id)).size!==cfg.blocks.length)die("E_SCHEMA","blocks");
  const blocks=new Map(cfg.blocks.map(b=>[b.id,b]));
  if(!blocks.has(cfg.entry))die("E_SCHEMA","entry");
  const init={phase:"eval",cursor:0,slots:cfg.slots.map(()=> "U"),loans:[],selected:[]};
  const copy=s=>JSON.parse(JSON.stringify(s));
  const key=s=>JSON.stringify(s);
  const incoming=new Map([[cfg.entry,init]]),queue=[cfg.entry],terminals=[];
  const edges=[];
  const names=new Set(cfg.slots);
  const loanSites=new Map();
  for(const b of cfg.blocks){
    for(const [i,o] of b.ops.entries()){
      const loc=b.id+":"+i;
      if(!o||typeof o.kind!=="string")die("E_SCHEMA",loc);
      if(o.kind==="borrow"){
        if(!validName(o.loan)||loanSites.has(o.loan))die("E_LOAN_SITE",loc);
        loanSites.set(o.loan,loc);
      }
    }
    const t=b.term;
    if(!t||!["goto","branch","exit"].includes(t.kind))die("E_SCHEMA",b.id);
    const targets=t.kind==="goto"?[t.to]:t.kind==="branch"?[t.yes,t.no]:[];
    if(targets.some(x=>!blocks.has(x)))die("E_TARGET",b.id);
    if(t.kind==="exit"&&!["return","raise","cancel"].includes(t.mode))die("E_SCHEMA",b.id);
  }
  for(let at=0;at<queue.length;at++){
    const id=queue[at],b=blocks.get(id),s=copy(incoming.get(id));
    for(const [j,o] of b.ops.entries()){
      const loc=id+":"+j;
      if(!o||typeof o.kind!=="string")die("E_SCHEMA",loc);
      const ix=cfg.slots.indexOf(o.slot);
      const requireSlot=()=>{if(!names.has(o.slot))die("E_SLOT",loc);};
      const live=()=>{requireSlot();if(s.slots[ix]!=="L")die("E_NOT_LIVE",loc);};
      const unloaned=()=>{if(s.loans.some(l=>l.slot===o.slot))die("E_LIVE_LOAN",loc);};
      switch(o.kind){
        case "init":
          requireSlot();if(s.phase!=="eval"||ix!==s.cursor||s.slots[ix]!=="U")die("E_INIT",loc);
          s.slots[ix]="L";s.cursor++;break;
        case "dispatch":
          if(s.phase!=="eval"||s.cursor!==cfg.slots.length)die("E_DISPATCH",loc);
          s.phase="guard";break;
        case "borrow":
          live();if(!["guard","selected"].includes(s.phase)||!validName(o.loan)||s.loans.some(l=>l.id===o.loan))die("E_LOAN",loc);
          if(!["read","write"].includes(o.mode)||s.phase==="guard"&&o.mode!=="read")die("E_GUARD_WRITE",loc);
          if(s.loans.some(l=>l.slot===o.slot&&(l.mode==="write"||o.mode==="write")))die("E_ALIAS",loc);
          s.loans.push({id:o.loan,slot:o.slot,mode:o.mode});s.loans.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);break;
        case "end_loan":
          if(!s.loans.some(l=>l.id===o.loan))die("E_LOAN",loc);
          s.loans=s.loans.filter(l=>l.id!==o.loan);break;
        case "reject_guard":
          if(s.phase!=="guard"||s.loans.length)die("E_GUARD_LOAN",loc);break;
        case "select":
          if(s.phase!=="guard"||s.loans.length)die("E_GUARD_LOAN",loc);
          s.phase="selected";break;
        case "use":
          live();if(!["guard","selected"].includes(s.phase)||s.loans.some(l=>l.slot===o.slot&&l.mode==="write"))die("E_USE",loc);break;
        case "move":
          live();if(s.phase!=="selected")die("E_GUARD_MOVE",loc);unloaned();
          s.slots[ix]="M";s.selected.push(o.slot);break;
        case "cleanup":
          if(s.phase==="cleanup"||s.loans.length)die("E_CLEANUP",loc);
          s.phase="cleanup";break;
        case "drop":
          live();if(s.phase!=="cleanup")die("E_DROP_PHASE",loc);unloaned();
          if(s.slots.lastIndexOf("L")!==ix)die("E_DROP_ORDER",loc);
          s.slots[ix]="D";break;
        default:die("E_OPCODE",loc);
      }
    }
    const t=b.term;
    if(t.kind==="exit"){
      if(s.phase!=="cleanup"||s.loans.length||s.slots.includes("L"))die("E_EXIT_LIVE",id);
      if(!Array.isArray(t.transfers)||new Set(t.transfers).size!==t.transfers.length||t.transfers.some(x=>!names.has(x)))die("E_SCHEMA",id);
      if(key([...t.transfers].sort())!==key([...s.selected].sort())||t.mode!=="return"&&s.selected.length)die("E_EXIT_TRANSFER",id);
      terminals.push({id,mode:t.mode,slots:s.slots});continue;
    }
    const targets=t.kind==="goto"?[t.to]:[t.yes,t.no];
    for(const dst of targets){
      edges.push([id,dst]);
      if(incoming.has(dst)){if(key(incoming.get(dst))!==key(s))die("E_JOIN",dst);}
      else {incoming.set(dst,copy(s));queue.push(dst);}
    }
  }
  if(queue.length!==blocks.size)die("E_UNREACHABLE","block inventory");
  // Every reachable block must have a path to an exit; this does not prove eventual exit.
  const canExit=new Set(terminals.map(t=>t.id));
  let changed=true;while(changed){changed=false;for(const [a,b] of edges)if(canExit.has(b)&&!canExit.has(a)){canExit.add(a);changed=true;}}
  if(canExit.size!==blocks.size)die("E_NO_EXIT","closed component");
  return {blocks:queue.length,edges:edges.length,terminals};
}
function verifyOwnershipCfg(){
 const op=(kind,slot,extra={})=>({kind,...(slot?{slot}:{}),...extra});
 const exit=(mode,transfers=[])=>({kind:"exit",mode,transfers});
 const go=to=>({kind:"goto",to});
 const br=(yes,no)=>({kind:"branch",yes,no});
 const block=(id,ops,term)=>({id,ops,term});
 const mk=blocks=>({slots:["a","b"],entry:"entry",blocks});
 const I=[op("init","a"),op("init","b"),op("dispatch")];
 const read=[op("borrow","a",{loan:"g",mode:"read"}),op("end_loan",null,{loan:"g"})];
 const clean=[op("cleanup"),op("drop","b"),op("drop","a")];
 const cfg=mk([block("entry",I,go("guard")),block("guard",read,br("win","lose")),block("win",[op("select"),op("move","a"),op("cleanup"),op("drop","b")],exit("return",["a"])),block("lose",[op("reject_guard")],br("guard","fallback")),block("fallback",clean,exit("return"))]);
 const partial=mk([block("entry",[op("init","a")],br("fail","success")),block("fail",[op("cleanup"),op("drop","a")],exit("raise")),block("success",[op("init","b"),op("dispatch"),...clean],exit("return"))]);
 const join=mk([block("entry",I,br("left","right")),block("left",read,go("join")),block("right",[],go("join")),block("join",clean,exit("cancel"))]);
 const shared=mk([block("entry",[...I,op("borrow","a",{loan:"common",mode:"read"})],br("left","right")),block("left",[],go("join")),block("right",[],go("join")),block("join",[op("end_loan",null,{loan:"common"}),...clean],exit("return"))]);
 const positive=[cfg,partial,join,shared].map(validateOwnershipCfg);
 const edits=[
 ["guard move",c=>c.blocks[1].ops.unshift(op("move","a")),"E_GUARD_MOVE"],
 ["guard write",c=>c.blocks[1].ops[0].mode="write","E_GUARD_WRITE"],
 ["leaked guard loan",c=>c.blocks[1].ops.pop(),"E_GUARD_LOAN"],
 ["move twice",c=>c.blocks[2].ops.splice(2,0,op("move","a")),"E_NOT_LIVE"],
 ["use after move",c=>c.blocks[2].ops.splice(2,0,op("use","a")),"E_NOT_LIVE"],
 ["drop moved value",c=>c.blocks[2].ops.push(op("drop","a")),"E_NOT_LIVE"],
 ["skip drop",c=>c.blocks[2].ops.pop(),"E_EXIT_LIVE"],
 ["wrong drop order",c=>c.blocks[4].ops.splice(1,2,op("drop","a"),op("drop","b")),"E_DROP_ORDER"],
 ["omit transfer",c=>c.blocks[2].term.transfers=[],"E_EXIT_TRANSFER"],
 ["transfer on cancellation",c=>c.blocks[2].term.mode="cancel","E_EXIT_TRANSFER"],
 ["initialization order",c=>c.blocks[0].ops.reverse(),"E_DISPATCH"],
 ["unknown branch",c=>c.blocks[0].term.to="missing","E_TARGET"],
 ["inconsistent loop join",c=>c.blocks[3].ops.push(op("select")),"E_JOIN"],
 ["unknown opcode",c=>c.blocks[0].ops.push(op("mystery")),"E_OPCODE"],
 ["exclusive alias",c=>c.blocks[2].ops.splice(1,0,op("borrow","a",{loan:"r",mode:"read"}),op("borrow","a",{loan:"w",mode:"write"})),"E_ALIAS"],
 ["move with loan",c=>c.blocks[2].ops.splice(1,0,op("borrow","a",{loan:"r",mode:"read"})),"E_LIVE_LOAN"],
 ["unreachable block",c=>c.blocks.push(block("extra",[],exit("return"))),"E_UNREACHABLE"],
 ["duplicate lexical loan site",c=>c.blocks[2].ops.splice(1,0,op("borrow","b",{loan:"g",mode:"read"}),op("end_loan",null,{loan:"g"})),"E_LOAN_SITE"],
 ["duplicate loan in dead block",c=>c.blocks.push(block("extra",read,exit("return"))),"E_LOAN_SITE"]
 ];
 const negative=[];
 for(const [name,edit,expected] of edits){const c=JSON.parse(JSON.stringify(cfg));edit(c);let error;try{validateOwnershipCfg(c);}catch(e){error=e.message.split(" ")[0];}if(error!==expected)throw Error(name+" expected "+expected+" got "+error);negative.push(name);}
 return {positive,negative};
}
console.log(JSON.stringify(verifyOwnershipCfg(),null,2));
