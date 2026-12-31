// Actor cache-locality admission reference, v1 (proposal, not normative).
// Run: node tests/actor-cache-locality-admission-v1.mjs
// Cache allocation is abstract accounting, not physical residency or a security boundary.
// Core domains are trusted host metadata. Actual topology discovery, revocation, lease identity,
// actor migration quiescence and starvation bounds require separate refinement evidence.
// All compiler/runtime backends remain NOT_EXECUTED for this contract.
function check_locality_contract() {
  const U64 = (1n << 64n) - 1n;
  function require_test(ok, message) { if (!ok) throw new Error(message); }
  function select_core(cores, host_mask, actor_mask, domain, required, preferred) {
    const eligible = cores.filter(c => c.domain === domain &&
      (host_mask & (1 << c.id)) !== 0 && (actor_mask & (1 << c.id)) !== 0 &&
      (required === null || c.id === required));
    if (!eligible.length) return null;
    return eligible.find(c => c.id === preferred)?.id ?? eligible[0].id;
  }
  function admit_cache(policy, supported, limit, used, request) {
    if ([limit, used, request].some(x => typeof x !== "bigint" || x < 0n || x > U64) || used > limit)
      return { kind: "invalid", used };
    if (policy === "prefer") return { kind: "advisory", used };
    if (policy !== "require_partition") return { kind: "invalid", used };
    if (!supported || request === 0n || request > limit - used)
      return { kind: "denied", used };
    return { kind: "admitted", used: used + request };
  }
  function release_cache(limit, used, amount) {
    if ([limit, used, amount].some(x => typeof x !== "bigint" || x < 0n || x > U64) ||
        used > limit || amount === 0n || amount > used) return null;
    return used - amount;
  }
  const cores = [{id:0,domain:0},{id:1,domain:0},{id:2,domain:1},{id:3,domain:1}];
  let scheduling_cases = 0, accounting_cases = 0, mutations = 0;
  for (let host=0;host<16;host++) for (let actor=0;actor<16;actor++)
    for (let domain=0;domain<2;domain++)
      for (const required of [null,0,1,2,3,4])
        for (const preferred of [null,0,1,2,3,4]) {
          const chosen=select_core(cores,host,actor,domain,required,preferred);
          // Independent oracle: enumerate integer IDs rather than using selector/filter.
          const valid=[];
          for(let id=0;id<4;id++) {
            if (Math.floor(host / 2**id)%2 && Math.floor(actor / 2**id)%2 &&
                Math.floor(id/2)===domain && (required===null || required===id)) valid.push(id);
          }
          const expected=valid.includes(preferred)?preferred:(valid.length?valid[0]:null);
          require_test(chosen===expected,"core eligibility/preference");
          scheduling_cases++;
        }
  const values=[-1n,0n,1n,2n,3n,4n,U64-1n,U64,U64+1n];
  for(const limit of values) for(const used of values) for(const request of values)
    for(const supported of [false,true]) for(const policy of ["prefer","require_partition","unknown"]) {
      const r=admit_cache(policy,supported,limit,used,request);
      const valid=limit>=0n&&limit<=U64&&used>=0n&&used<=limit&&request>=0n&&request<=U64;
      const total=used+request; // mathematical, unbounded oracle arithmetic
      const expected=!valid?"invalid":policy==="prefer"?"advisory":
        policy!=="require_partition"?"invalid":supported&&request>0n&&total<=limit?"admitted":"denied";
      require_test(r.kind===expected,"cache admission classification");
      require_test(r.used===(expected==="admitted"?total:used),"transactional accounting");
      const released=release_cache(limit,used,request);
      const expected_release=valid&&request>0n&&request<=used?used-request:null;
      require_test(released===expected_release,"release conservation");
      if(expected==="admitted") require_test(release_cache(limit,r.used,request)===used,"round-trip conservation");
      accounting_cases++;
    }
  // Concrete counterexamples to common incorrect policies. These are witnesses,
  // not an assertion that a production allocator or all mutations were tested.
  const witnesses=[
    select_core(cores,1,15,1,null,0)===null, // cannot cross domain
    select_core(cores,1,15,0,1,0)===null, // cannot violate hard affinity
    select_core(cores,0,15,0,null,0)===null, // no eligible CPU
    select_core(cores,3,1,0,null,1)===0, // preference cannot widen cpuset
    admit_cache("require_partition",false,4n,0n,1n).kind==="denied",
    admit_cache("require_partition",true,U64,U64,1n).kind==="denied",
    admit_cache("prefer",false,4n,4n,1n).used===4n,
    release_cache(4n,0n,1n)===null,
    admit_cache("require_partition",true,4n,5n,1n).kind==="invalid"
  ];
  for(const w of witnesses){require_test(w,"negative control");mutations++;}
  return {scheduling_cases,accounting_cases,negative_controls:mutations,
    scope:"bounded abstract policy; no production backend execution, physical cache residency, allocator lease identity, or liveness proof"};
}
console.log(JSON.stringify(check_locality_contract()));
