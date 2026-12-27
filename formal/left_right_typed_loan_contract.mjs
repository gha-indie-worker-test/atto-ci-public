// Proposed compiler-facing reference oracle. Input is a trusted abstract CFG, not Atto source.
// One loan per invocation; loops may use the loan but cannot mint another. No general type solver,
// interprocedural effects, exceptional edge derivation, runtime/guest proof or backend qualification.
// Run: node formal/left_right_typed_loan_contract.mjs
function check(program, mutant="none") {
  // Each block is an array of instructions followed by explicit successor IDs.
  // Finite abstract state: exactly one loan, aliases are register names, no implicit drops.
  // A production checker must derive this IR from the typed CFG, not trust guest annotations.
  const queue=[{b:"entry",live:false,aliases:[],issued:false}], seen=new Set(); let visits=0;
  const deny=(code,block)=>({ok:false,code,block,visits});
  for(const [id,block] of Object.entries(program)){
    if(!Array.isArray(block.ops)||!Array.isArray(block.next)||block.next.some(n=>!Object.hasOwn(program,n)))return deny("INVALID_CFG",id);
    for(let i=0;i<block.ops.length;i++){
      const op=block.ops[i][0];
      if((op==="return"||op==="throw")&&mutant!=="ignore_terminator"&&(i!==block.ops.length-1||block.next.length))return deny("INVALID_TERMINATOR",id);
    }
  }
  while(queue.length){
    const s=queue.shift(), key=JSON.stringify(s);
    if(seen.has(key))continue;seen.add(key);visits++;
    if(visits>10000)throw Error("oracle state budget");
    const block=program[s.b];if(!block)return deny("INVALID_CFG",s.b);
    let live=s.live,aliases=new Set(s.aliases),issued=s.issued;
    for(const ins of block.ops){
      const [op,a,b]=ins;
      switch(op){
        case "begin":
          if(live||issued)return deny("NESTED_OR_REUSED_LOAN",s.b);
          live=true;issued=true;aliases.add(a);break;
        case "alias":
          if(!live||!aliases.has(a)||aliases.has(b))return deny("INVALID_LOAN_ALIAS",s.b);
          if(mutant!=="forget_alias")aliases.add(b);break;
        case "copy_scalar":
          if(!live||!aliases.has(a))return deny("INVALID_LOAN_USE",s.b);break;
        case "use":
          if(!live||!aliases.has(a))return deny("INVALID_LOAN_USE",s.b);break;
        case "escape":
          if(aliases.has(a)&&mutant!=="allow_escape")return deny("LOAN_ESCAPE",s.b);break;
        case "mutate":
          if(aliases.has(a))return deny("READ_ONLY_LOAN",s.b);break;
        case "await":case "yield":case "select":
          if(live&&mutant!=="allow_suspend")return deny("LIVE_LOAN_SUSPENSION",s.b);break;
        case "end":
          if(!live)return deny("INVALID_LOAN_END",s.b);
          live=false; // retain alias provenance for later invalid uses
          break;
        case "return":case "throw":
          if(live&&mutant!=="allow_exit")return deny("UNRETIRED_LOAN",s.b);
          break;
        default:return deny("UNKNOWN_EFFECT",s.b);
      }
    }
    if(!block.next.length&&live&&mutant!=="allow_exit")return deny("UNRETIRED_LOAN",s.b);
    for(const b of block.next)queue.push({b,live,issued,aliases:[...aliases].sort()});
  }
  return {ok:true,visits};
}
function cases(){
 const B=(ops,next=[])=>({ops,next});
 const beg=["begin","r"],end=["end"],ret=["return"],alias=["alias","r","a"];
 return [
 ["scalar_copy",{entry:B([beg,["copy_scalar","r"],end,["await"],ret])},null],
 ["alias_escape",{entry:B([beg,alias,["escape","a"],end,ret])},"LOAN_ESCAPE"],
 ["direct_escape",{entry:B([beg,["escape","r"],end,ret])},"LOAN_ESCAPE"],
 ["read_only",{entry:B([beg,["mutate","r"],end,ret])},"READ_ONLY_LOAN"],
 ["await_live",{entry:B([beg,["await"],end,ret])},"LIVE_LOAN_SUSPENSION"],
 ["yield_live",{entry:B([beg,["yield"],end,ret])},"LIVE_LOAN_SUSPENSION"],
 ["select_live",{entry:B([beg,["select"],end,ret])},"LIVE_LOAN_SUSPENSION"],
 ["use_after_end",{entry:B([beg,end,["use","r"],ret])},"INVALID_LOAN_USE"],
 ["alias_after_end",{entry:B([beg,alias,end,["use","a"],ret])},"INVALID_LOAN_USE"],
 ["nested",{entry:B([beg,["begin","s"],end,ret])},"NESTED_OR_REUSED_LOAN"],
 ["unwind_cleanup",{entry:B([beg],["normal","exception"]),normal:B([end,ret]),exception:B([end,["throw"]])},null],
 ["unwind_missing_cleanup",{entry:B([beg],["normal","exception"]),normal:B([end,ret]),exception:B([["throw"]])},"UNRETIRED_LOAN"],
 ["join_live_path",{entry:B([beg],["left","right"]),left:B([end],["join"]),right:B([],["join"]),join:B([["await"],ret])},"LIVE_LOAN_SUSPENSION"],
 ["join_all_retired",{entry:B([beg],["left","right"]),left:B([end],["join"]),right:B([end],["join"]),join:B([["await"],ret])},null],
 ["loop_live_exit",{entry:B([beg],["loop"]),loop:B([["use","r"]],["loop","exit"]),exit:B([end,ret])},null],
 ["loop_suspension",{entry:B([beg],["loop"]),loop:B([["await"]],["loop","exit"]),exit:B([end,ret])},"LIVE_LOAN_SUSPENSION"],
 ["opaque_effect",{entry:B([beg,["unknown_call"],end,ret])},"UNKNOWN_EFFECT"],
 ["fallthrough_live",{entry:B([beg])},"UNRETIRED_LOAN"],
 ["return_mid_block",{entry:B([ret,beg,end,ret])},"INVALID_TERMINATOR"],
 ["throw_with_successor",{entry:B([["throw"]],["after"]),after:B([ret])},"INVALID_TERMINATOR"],
 ["missing_successor",{entry:B([],["missing"])},"INVALID_CFG"]
 ];
}
function run(){
 const results=cases().map(([id,p,want])=>{const r=check(p);if(r.ok!==(want===null)||(!r.ok&&r.code!==want))throw Error(JSON.stringify({id,want,r}));return {id,...r};});
 const mutations=[["forget_alias","alias_escape"],["allow_escape","direct_escape"],["allow_suspend","await_live"],["allow_exit","unwind_missing_cleanup"],["ignore_terminator","return_mid_block"]].map(([m,id])=>{const c=cases().find(x=>x[0]===id);const r=check(c[1],m);if(!r.ok)throw Error("mutant survived or wrong control "+m);return {mutant:m,case:id,detected:true};});
 return {results,mutations};
}
console.log(JSON.stringify(run(),null,2));
