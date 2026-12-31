// Non-normative typed-CFG loan contract witness. No source parser or production verifier.
// Exact-state joins deliberately reject unsupported flow; cancellation never retires.
function suite(){
  const requireOk=(v,m)=>{if(!v)throw Error(m)};
  function check(program){
    const fail=(code,block)=>({ok:false,code,block});
    const id=x=>typeof x==="string"&&/^[A-Za-z][A-Za-z0-9_]*$/.test(x);
    if(!program||!id(program.entry)||!Array.isArray(program.blocks)||program.blocks.length===0||program.blocks.length>64)return fail("BAD_CFG","entry");
    const blocks=new Map();
    for(const b of program.blocks){
      if(!b||!id(b.id)||blocks.has(b.id)||!Array.isArray(b.ops)||b.ops.length>64||!Array.isArray(b.next)||b.next.length>8||new Set(b.next).size!==b.next.length||b.next.some(x=>!id(x)))return fail("BAD_CFG","entry");
      blocks.set(b.id,b);
    }
    if(!blocks.has(program.entry))return fail("BAD_CFG","entry");
    for(const b of blocks.values())if(b.next.some(x=>!blocks.has(x)))return fail("BAD_CFG",b.id);
    const incoming=new Map([[program.entry,new Map()]]),queue=[program.entry];
    const key=s=>JSON.stringify([...s].sort(([a],[b])=>a.localeCompare(b)));
    const isLive=v=>v&&v.phase==="live";
    const live=s=>[...s.values()].some(isLive);
    for(let i=0;i<queue.length;i++){
      const name=queue[i],b=blocks.get(name),state=new Map(incoming.get(name));
      for(const op of b.ops){
        if(!op||typeof op.kind!=="string")return fail("BAD_OP",name);
        const k=op.kind;
        if(k==="suspend"){if(live(state))return fail("LIVE_GUARD_SUSPEND",name);continue;}
        if(!["acquire","use","cancel","retire","escape","copy"].includes(k)||!id(op.loan))return fail("BAD_OP",name);
        const prev=state.get(op.loan);
        if(k==="acquire"){
          if(!id(op.owner)||!id(op.generation))return fail("BAD_OP",name);
          if(prev)return fail("LOAN_ID_REUSE",name);
          state.set(op.loan,{owner:op.owner,generation:op.generation,phase:"live"});
          continue;
        }
        if(!isLive(prev))return fail("LOAN_NOT_LIVE",name);
        if(k==="use"){
          if(op.owner!==prev.owner||op.generation!==prev.generation)return fail("SNAPSHOT_IDENTITY",name);
        }else if(k==="escape"||k==="copy"){
          return fail(k==="escape"?"GUARD_ESCAPE":"GUARD_COPY",name);
        }else if(k==="retire"){
          state.set(op.loan,{...prev,phase:"retired"});
        }
        // cancel is intentionally not a physical release.
      }
      if(b.next.length===0&&live(state))return fail("LIVE_GUARD_EXIT",name);
      for(const n of b.next){
        if(incoming.has(n)){
          if(key(incoming.get(n))!==key(state))return fail("LOAN_JOIN_MISMATCH",n);
        }else{incoming.set(n,new Map(state));queue.push(n);}
      }
    }
    if(queue.length!==blocks.size)return fail("UNREACHABLE_BLOCK","entry");
    return {ok:true,blocks:queue.length};
  }
  const a=(loan="L",owner="O",generation="G")=>({kind:"acquire",loan,owner,generation});
  const u=(loan="L",owner="O",generation="G")=>({kind:"use",loan,owner,generation});
  const op=(kind,loan="L")=>({kind,loan});
  const b=(id,ops,next=[])=>({id,ops,next});
  const p=(...blocks)=>({entry:"entry",blocks});
  const linear=(...ops)=>p(b("entry",ops));
  const cases=[
    ["VB09-lexical",linear(a(),u(),op("retire")),true],
    ["VB05-cancel-is-not-retirement",linear(a(),op("cancel"),u(),op("retire")),true],
    ["VB05-double-retirement",linear(a(),op("retire"),op("retire")),"LOAN_NOT_LIVE"],
    ["VB05-use-after-retirement",linear(a(),op("retire"),u()),"LOAN_NOT_LIVE"],
    ["VB05-cancel-exit",linear(a(),op("cancel")),"LIVE_GUARD_EXIT"],
    ["VB09-return-escape",linear(a(),op("escape")),"GUARD_ESCAPE"],
    ["VB09-capture-escape",linear(a(),{...op("escape"),via:"capture"}),"GUARD_ESCAPE"],
    ["VB09-copy",linear(a(),op("copy")),"GUARD_COPY"],
    ["VB10-suspend-live",linear(a(),{kind:"suspend"}),"LIVE_GUARD_SUSPEND"],
    ["VB10-suspend-after-retire",linear(a(),op("retire"),{kind:"suspend"}),true],
    ["VB10-suspend-after-cancel",linear(a(),op("cancel"),{kind:"suspend"}),"LIVE_GUARD_SUSPEND"],
    ["VB04-wrong-generation",linear(a(),u("L","O","G2")),"SNAPSHOT_IDENTITY"],
    ["VB04-wrong-owner",linear(a(),u("L","O2","G")),"SNAPSHOT_IDENTITY"],
    ["VB04-reuse-loan-id",linear(a(),op("retire"),a()),"LOAN_ID_REUSE"],
    ["VB09-use-without-acquire",linear(u()),"LOAN_NOT_LIVE"],
    ["VB05-two-distinct-loans",linear(a(),a("M"),op("retire"),u("M"),op("retire","M")),true],
    ["VB05-branch-balanced",p(b("entry",[a()],["left","right"]),b("left",[u(),op("retire")],["join"]),b("right",[op("retire")],["join"]),b("join",[])),true],
    ["VB05-branch-mismatch",p(b("entry",[a()],["left","right"]),b("left",[op("retire")],["join"]),b("right",[],["join"]),b("join",[])),"LOAN_JOIN_MISMATCH"],
    ["VB05-exceptional-cleanup",p(b("entry",[a()],["normal","exception"]),b("normal",[op("retire")]),b("exception",[op("retire")])),true],
    ["VB05-exceptional-leak",p(b("entry",[a()],["normal","exception"]),b("normal",[op("retire")]),b("exception",[])),"LIVE_GUARD_EXIT"],
    ["VB09-unknown-op",linear({kind:"pretend_release",loan:"L"}),"BAD_OP"],
    ["VB09-unknown-edge",p(b("entry",[],["missing"])),"BAD_CFG"],
    ["VB09-unreachable",p(b("entry",[]),b("dead",[])),"UNREACHABLE_BLOCK"],
    ["VB10-loop-stable",p(b("entry",[a()],["loop"]),b("loop",[u()],["loop","exit"]),b("exit",[op("retire")])),true],
    ["VB10-loop-mismatch",p(b("entry",[a()],["loop"]),b("loop",[op("retire")],["loop"])),"LOAN_JOIN_MISMATCH"]
  ];
  let positive=0,negative=0;
  for(const [name,program,want] of cases){const got=check(program);requireOk(want===true?got.ok:!got.ok&&got.code===want,JSON.stringify({name,want,got}));if(want===true)positive++;else negative++;}
  return {cases:cases.length,positive,negative};
}
console.log(JSON.stringify(suite()));
