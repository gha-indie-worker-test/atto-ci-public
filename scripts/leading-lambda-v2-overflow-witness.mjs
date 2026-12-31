// Conservative scalar IR witness: every reachable trap must be on the
// true edge of a signed-i64 overflow intrinsic's extracted flag.
// This is not a general LLVM verifier. Unknown IR fails closed.
export function assertScalarOverflowWitness(ir,entry) {
  if(typeof ir!=='string'||ir.length>2*1024*1024)throw Error('invalid IR envelope');
  const defs=new Map();
  const symbol=String.raw`(?:"[^"\n]+"|[-a-zA-Z$._0-9]+)`;
  const definition=new RegExp('^define\\b[^\\n@]*@('+symbol+')\\([^\\n]*\\)[^\\n{]*\\{[^\\n]*\\n([\\s\\S]*?)^\\}', 'gm');
  for(const m of ir.matchAll(definition)){
    if(defs.has(m[1]))throw Error('duplicate function');
    defs.set(m[1],m[2]);
  }
  const id=String.raw`%[-a-zA-Z$._0-9]+`;
  const checked=new RegExp('^\\s*('+id+')\\s*=\\s*call\\s+\\{\\s*i64,\\s*i1\\s*\\}\\s+@llvm\\.(sadd|ssub|smul)\\.with\\.overflow\\.i64\\(', 'gm');
  const flag=new RegExp('^\\s*('+id+')\\s*=\\s*extractvalue\\s+\\{\\s*i64,\\s*i1\\s*\\}\\s+('+id+'),\\s*1\\b','gm');
  const guard=new RegExp('^\\s*br\\s+i1\\s+('+id+'),\\s*label\\s+('+id+'),\\s*label\\s+('+id+')\\s*(?:;[^\\n]*)?$','gm');
  const trap=/^\s*(?:tail\s+)?call\s+void\s+@llvm\.trap\(\s*\)[^\n]*$/gm;
  // Count only call opcodes, not %call SSA names, labels or comments.
  const instructionPrefix='^[ \\t]*(?:'+id+'[ \\t]*=[ \\t]*)?';
  const callOpcode=instructionPrefix+'(?:(?:tail|musttail|notail)[ \\t]+)?call[ \\t]+';
  const call=new RegExp(callOpcode+'[^\\n@(]*@('+symbol+')\\(', 'gm');
  const anyCall=new RegExp(callOpcode,'gm');
  const seen=new Set();let checkedTraps=0;
  function visit(name){
    if(seen.has(name))return;
    seen.add(name);
    const raw=defs.get(name);
    if(raw===undefined)throw Error('unknown scalar callee '+name);
    // Preserve quoted symbol names while dropping actual IR comments.
    const body=raw.replace(/"(?:\\.|[^"\\\n])*"|;[^\n]*/g,m=>m.startsWith(';')?'':m);
    if(new RegExp(instructionPrefix+'(?:invoke|callbr|indirectbr|switch|sdiv|udiv|srem|urem)[ \\t]+','m').test(body)||/\basm[ \t]+/.test(body))
      throw Error('unreviewed scalar operation '+name);
    // Branch targets are function-local; cross-function label references
    // cannot be accepted as evidence even if a later LLVM verifier rejects.
    const labels=new Set([...body.matchAll(/^\s*([-a-zA-Z$._0-9]+):/gm)].map(m=>'%'+m[1]));
    for(const m of body.matchAll(/\blabel\s+(%[-a-zA-Z$._0-9]+)/g))
      if(!labels.has(m[1]))throw Error('unknown local branch target '+name);
    const pairs=new Set([...body.matchAll(checked)].map(m=>m[1]));
    const flags=new Set([...body.matchAll(flag)].filter(m=>pairs.has(m[2])).map(m=>m[1]));
    const guards=[...body.matchAll(guard)];
    const trapBlocks=[...body.matchAll(/^(?:\s*)([-a-zA-Z$._0-9]+):[^\n]*\n\s*(?:tail\s+)?call\s+void\s+@llvm\.trap\(\s*\)[^\n]*\n\s*unreachable\b/gm)];
    const targets=new Set(trapBlocks.map(m=>'%'+m[1]));
    const traps=[...body.matchAll(trap)].length;
    const unreachable=[...body.matchAll(/^\s*unreachable\b/gm)].length;
    if(traps!==targets.size||unreachable!==traps)throw Error('unclassified trap '+name);
    for(const target of targets){
      const incoming=[...body.matchAll(new RegExp('\\blabel\\s+'+target.replace(/[.*+?^$\x24{}()|[\]\\]/g,'\\$&')+'(?=\\s|,|$)','g'))];
      const matches=guards.filter(g=>g[2]===target&&flags.has(g[1])&&g[3]!==target);
      if(incoming.length!==1||matches.length!==1)throw Error('trap not exclusively flag-guarded '+name);
    }
    checkedTraps+=traps;
    for(const m of body.matchAll(call)){
      if(/^llvm\.(?:sadd|ssub|smul)\.with\.overflow\.i64$/.test(m[1])||m[1]==='llvm.trap')continue;
      visit(m[1]);
    }
    // Indirect calls cannot be hidden from the reachable callee inventory.
    if([...body.matchAll(anyCall)].length!==[...body.matchAll(call)].length)
      throw Error('unclassified call '+name);
  }
  visit(entry);
  if(!checkedTraps)throw Error('no reachable checked overflow witness');
  return {functions:seen.size,checkedTraps};
}
