// Model only: finite call-planning abstraction; no compiler parser, runtime or MIR certification.
function verifyOwnershipBang() {
  const aliases = {
    read: ["borrow! x", "rt borrow x"],
    write: ["borrow! mut x", "mut borrow! x", "rt borrow mut x", "rt mut borrow x"],
    take: ["take! x", "rt take x", "move! x"]
  };
  const operations = Object.keys(aliases);
  const lookup = new Map(Object.entries(aliases).flatMap(([op, forms]) => forms.map(form => [form, op])));
  const invalid = ["borrow!x", "borrow!mut x", "mut borrow!x", "take!x", "borrow! mut mut x", "mut borrow! mut x", "borrow!=x", "borrow!eq x", "copy!! x", "borrow! mutfoo"];
  // This is a deliberately restricted lookup over literal fixture tokens,
  // not a general lexer: copy and immutable borrow of mutfoo are out of scope.
  const lower = (form, mutation) => {
    if (mutation === "alias-order" && form === "rt borrow mut x") return "read";
    return lookup.get(form) ?? null;
  };
  const plan = (authority, args, mutation = "") => {
    const moved = [false, false], readers = [0, 0], writer = [false, false];
    const staged = [];
    for (let i = 0; i < args.length; i++) {
      const {root, form} = args[i];
      const op = lower(form, mutation);
      const denied = !op || (moved[root] && mutation !== "use-after-take") ||
        (op === "take" && authority[root] !== "owner") ||
        (op === "write" && authority[root] === "read" && mutation !== "readonly-escalation") ||
        (mutation !== "conflicting-loans" && (writer[root] || (op !== "read" && readers[root] > 0)));
      if (denied) return {accepted:false, at:i, published:mutation === "partial-publication" ? staged : []};
      if (op === "take") moved[root] = true;
      else if (op === "read") readers[root]++;
      else writer[root] = true;
      staged.push([root, op, mutation === "duplicate-evaluation" ? 2 : 1]);
    }
    return {accepted:true, at:-1, published:staged};
  };
  // Independent pairwise relation: no state machine or alias table.
  const reference = (authority, semantic) => {
    for (let i=0; i<semantic.length; ++i) {
      const {root,op}=semantic[i];
      const incompatible=semantic.slice(0,i).some(a=>a.root===root &&
        (a.op!=="read" || op!=="read"));
      if (incompatible || (op==="take" && authority[root]!=="owner") ||
          (op==="write" && authority[root]==="read")) {
        return {accepted:false,at:i,published:[]};
      }
    }
    return {accepted:true,at:-1,published:semantic.map(({root,op})=>[root,op,1])};
  };
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const assert=(v,m)=>{if(!v)throw Error(m)};
  let sequences=0,checks=0,accepted=0,rejected=0,negative=0;
  const mutants=["alias-order","use-after-take","readonly-escalation","conflicting-loans","partial-publication","duplicate-evaluation"];
  const witnesses=Object.fromEntries(mutants.map(m=>[m,null]));
  function check(authority, semantic) {
    sequences++;
    const expected=reference(authority,semantic);
    expected.accepted?accepted++:rejected++;
    const canonical=semantic.map(({root,op})=>({root,form:aliases[op][0]}));
    const test=(args)=>{
      checks++;
      assert(same(plan(authority,args),expected),"reference mismatch");
      for(const mutation of mutants) if(!witnesses[mutation] && !same(plan(authority,args,mutation),expected)) {
        witnesses[mutation]={authority,args,expected,observed:plan(authority,args,mutation)};
      }
    };
    test(canonical);
    // For each semantic sequence, enumerate the full Cartesian product of
    // spellings, including mixed legacy/canonical arguments.
    const mixed=[];
    function enumerate(i) {
      if(i===semantic.length){test(mixed.slice());return;}
      const {root,op}=semantic[i];
      for(const form of aliases[op]){mixed.push({root,form});enumerate(i+1);mixed.pop();}
    }
    enumerate(0);
  }
  for(const a of ["owner","read","write"]) for(const b of ["owner","read","write"]) {
    const authority=[a,b], seq=[];
    function enumerate(n) {
      if(n===0){check(authority,seq.slice());return;}
      for(const root of [0,1]) for(const op of operations) {
        seq.push({root,op});enumerate(n-1);seq.pop();
      }
    }
    for(let len=0;len<=4;len++)enumerate(len);
    for(const form of invalid) {
      negative++;
      assert(same(plan(authority,[{root:0,form}]),{accepted:false,at:0,published:[]}),"unexpected restricted form");
    }
  }
  assert(mutants.every(m=>witnesses[m]),"undetected mutation");
  return {scope:"MODEL_ONLY_RESTRICTED_ORDERED_CALL_LOANS",maxArguments:4,roots:2,sequences,checks,accepted,rejected,negative,mutations:mutants.length,witnesses};
}
console.log(JSON.stringify(verifyOwnershipBang(), null, 2));
