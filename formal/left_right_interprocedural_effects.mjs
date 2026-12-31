// Restricted reference oracle, not an Atto compiler pass. Inputs are trusted typed CFG/effect graphs.
// Effects are coarse, transitive may-effects, assume conservative lowering and explicit exceptional successors.
// No argument-position precision, dynamic dispatch, termination proof, general closure analysis, or guest execution.
function analyze(functions, mutant="none") {
  const known=new Set(["read","scalar","suspend","retain","mutate","throw","opaque"]);
  const names=Object.keys(functions).sort();
  if(names.length>128)throw Error("function budget");
  const summary=new Map();
  for(const name of names){
    const f=functions[name];
    if(!Array.isArray(f.effects)||!Array.isArray(f.calls)||f.effects.some(e=>!known.has(e)))throw Error("invalid trusted effect graph");
    summary.set(name,new Set(f.effects));
  }
  // Finite monotone union, conservative for all resolved calls including recursive SCCs.
  let rounds=0,changed=true;
  while(changed){
    changed=false;rounds++;
    if(rounds>names.length*known.size+1)throw Error("effect convergence");
    for(const name of names){
      const s=summary.get(name);
      for(const callee of functions[name].calls){
        const effects=summary.get(callee)??new Set(["opaque"]);
        for(const e of effects)if(!s.has(e)&&mutant!=="local_only"){s.add(e);changed=true;}
      }
    }
  }
  return {summary,rounds};
}
function decide(program,functions,mutant="none"){
  const {summary,rounds}=analyze(functions,mutant);
  const queue=[{id:"entry",live:false,issued:false,aliases:[]}],seen=new Set();
  const deny=(code,id)=>({ok:false,code,id,visits:seen.size,rounds});
  // Structural validation includes unreachable blocks; terminators must be final.
  for(const [id,block] of Object.entries(program)){
    if(!Array.isArray(block.ops)||!Array.isArray(block.next)||block.next.some(n=>!Object.hasOwn(program,n)))return deny("INVALID_CFG",id);
    for(let j=0;j<block.ops.length;j++){
      const op=block.ops[j][0];
      if(["return","throw","invoke"].includes(op)&&mutant!=="unchecked_terminator"&&(j!==block.ops.length-1||(["return","throw"].includes(op)&&block.next.length)))return deny("INVALID_TERMINATOR",id);
    }
  }
  while(queue.length){
    const state=queue.shift(),key=JSON.stringify(state);
    if(seen.has(key))continue;seen.add(key);if(seen.size>10000)throw Error("CFG state budget");
    const block=Object.hasOwn(program,state.id)?program[state.id]:null;
    if(!block)return deny("INVALID_CFG",state.id);
    let live=state.live,issued=state.issued;const aliases=new Set(state.aliases);
    for(const [op,a,b] of block.ops){
      if(op==="begin"){
        if(live||issued||typeof a!=="string")return deny("INVALID_BEGIN",state.id);
        live=true;issued=true;aliases.add(a);
      }else if(op==="alias"){
        if(!live||!aliases.has(a)||aliases.has(b))return deny("INVALID_ALIAS",state.id);
        aliases.add(b);
      }else if(op==="end"){
        if(!live)return deny("INVALID_END",state.id);live=false;
      }else if(op==="use"){
        if(!live||!aliases.has(a))return deny("INVALID_USE",state.id);
      }else if(op==="capture"){
        if(aliases.has(a)&&mutant!=="allow_capture")return deny("LOAN_CAPTURE",state.id);
      }else if(op==="call"||op==="invoke"){
        const effects=summary.get(a)??new Set(["opaque"]);
        const loanArg=b!==undefined&&aliases.has(b);
        if(loanArg&&!live)return deny("INVALID_USE",state.id);
        if(effects.has("opaque"))return deny("UNKNOWN_EFFECT",state.id);
        if(live&&effects.has("suspend"))return deny("LIVE_LOAN_SUSPENSION",state.id);
        if(loanArg&&effects.has("retain"))return deny("LOAN_ESCAPE",state.id);
        if(loanArg&&effects.has("mutate"))return deny("READ_ONLY_LOAN",state.id);
        if(effects.has("throw")&&live&&op!=="invoke"&&mutant!=="implicit_unwind")return deny("MISSING_EXCEPTION_EDGE",state.id);
        if(op==="invoke"&&(block.next.length!==2||block.next[0]===block.next[1]))return deny("INVALID_EXCEPTION_EDGES",state.id);
      }else if(op==="return"||op==="throw"){
        if(live)return deny("UNRETIRED_LOAN",state.id);
      }else return deny("UNKNOWN_EFFECT",state.id);
    }
    if(!block.next.length&&live)return deny("UNRETIRED_LOAN",state.id);
    for(const id of block.next)queue.push({id,live,issued,aliases:[...aliases].sort()});
  }
  return {ok:true,visits:seen.size,rounds};
}
function cases(){
  const f=(effects=[],calls=[])=>({effects,calls});
  const funcs={pure:f(["read"]),park:f(["suspend"]),retain:f(["retain"]),mutate:f(["mutate"]),throws:f(["throw"]),a:f([],["b"]),b:f([],["c"]),c:f(["suspend"],["a"]),unknown:f([],["missing"]),relay:f([],["retain"]),relayThrow:f([],["throws"]),safeRecursive:f(["read"],["safeRecursive"])};
  const B=(ops,next=[])=>({ops,next}),beg=["begin","r"],end=["end"],ret=["return"],seq=(...ops)=>({entry:B([beg,...ops,end,ret])});
  const invoke=(cleanup)=>({entry:B([beg,["invoke","relayThrow","r"]],["normal","exception"]),normal:B([end,ret]),exception:B(cleanup?[end,["throw"]]:[["throw"]])});
  return {funcs,tests:[
    ["pure_borrow",seq(["call","pure","r"]),null],
    ["safe_recursive_borrow",seq(["call","safeRecursive","r"]),null],
    ["transitive_suspend",seq(["call","a"]), "LIVE_LOAN_SUSPENSION"],
    ["direct_suspend",seq(["call","park"]), "LIVE_LOAN_SUSPENSION"],
    ["transitive_retain",seq(["alias","r","x"],["call","relay","x"]), "LOAN_ESCAPE"],
    ["direct_mutate",seq(["call","mutate","r"]), "READ_ONLY_LOAN"],
    ["unresolved_call",seq(["call","unknown"]), "UNKNOWN_EFFECT"],
    ["direct_capture",seq(["capture","r"]), "LOAN_CAPTURE"],
    ["alias_capture",seq(["alias","r","x"],["capture","x"]), "LOAN_CAPTURE"],
    ["implicit_unwind",seq(["call","relayThrow","r"]), "MISSING_EXCEPTION_EDGE"],
    ["explicit_unwind_cleanup",invoke(true),null],
    ["exception_leaks",invoke(false),"UNRETIRED_LOAN"],
    ["suspension_after_retire",{entry:B([beg,end,["call","a"],ret])},null],
    ["stale_borrow_argument",{entry:B([beg,end,["call","pure","r"],ret])},"INVALID_USE"],
    ["invalid_return_successor",{entry:B([ret],["after"]),after:B([ret])},"INVALID_TERMINATOR"],
    ["invalid_exception_successor",{entry:B([beg,["invoke","throws","r"]],["normal"]),normal:B([end,ret])},"INVALID_EXCEPTION_EDGES"],
    ["missing_cfg_target",{entry:B([],["missing"])},"INVALID_CFG"],
    ["return_mid_block",{entry:B([ret,beg,end,ret])},"INVALID_TERMINATOR"]
  ]};
}
function run(){
 const {funcs,tests}=cases();
 const results=tests.map(([id,p,want])=>{const r=decide(p,funcs);if(r.ok!==(want===null)||(!r.ok&&r.code!==want))throw Error(JSON.stringify({id,want,r}));return {case_id:id,...r};});
 if(new Set(results.map(x=>x.case_id)).size!==tests.length)throw Error("duplicate case ids");
 const controls=[["local_only","transitive_suspend"],["allow_capture","alias_capture"],["implicit_unwind","implicit_unwind"],["unchecked_terminator","return_mid_block"]].map(([m,id])=>{const p=tests.find(x=>x[0]===id)[1];const r=decide(p,funcs,m);if(!r.ok)throw Error("negative control not admitted by "+m);return {mutant:m,case:id,detected:true};});
 return {results,controls};
}
console.log(JSON.stringify(run(),null,2));
