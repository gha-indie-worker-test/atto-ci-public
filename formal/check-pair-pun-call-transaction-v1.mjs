// HOST_ONLY finite model of the closed named-pun call transaction.
// A Pair projection is checked before evaluating any actual. This model admits
// Copy reads and ordinary shared borrows only; move/unique loan need a separate
// checked lowering. It deliberately does not model a production compiler.
const kinds=['copy','shared','noncopy','moved','exclusive','invalid-key','fault'];
const choices=kinds.flatMap(kind=>[0,1,2].map(slot=>({kind,slot})));
const legal=new Set(['copy','shared','fault']);
function checked(xs,mutation=''){
  const slots=new Set();
  for(const x of xs){
    if(x.slot<0||x.slot>=3||slots.has(x.slot))return false;
    if(!legal.has(x.kind)&&!(mutation==='implicit-move'&&x.kind==='noncopy'))return false;
    slots.add(x.slot);
  }
  return slots.size===3;
}
function execute(xs,mutation=''){
  if(!checked(xs,mutation))return {admitted:false,trace:[]};
  const trace=[],held=[];
  const order=mutation==='abi-first'?[...xs].sort((a,b)=>a.slot-b.slot):xs;
  let failed=false;
  for(const x of order){
    trace.push('eval:'+x.slot);
    if(x.kind==='fault'){failed=true;if(mutation!=='continue-after-fault')break;continue;}
    if(x.kind==='shared'){held.push(x.slot);trace.push('loan:'+x.slot);}
    else trace.push('copy:'+x.slot);
  }
  if(!failed||mutation==='call-after-fault')trace.push('call');
  if(mutation!=='leak-loan'){
    const release=mutation==='fifo-release'?held:[...held].reverse();
    for(const s of release)trace.push('release:'+s);
  }
  return {admitted:true,trace};
}
// Independent trace oracle: prefix cut at first failed operand, then derive
// loan obligations from that prefix. ABI slot order is not evaluation order.
function oracle(xs){
  if(xs.length!==3||new Set(xs.map(x=>x.slot)).size!==3||
     xs.some(x=>!legal.has(x.kind)))return {admitted:false,trace:[]};
  const fault=xs.findIndex(x=>x.kind==='fault');
  const evaluated=xs.slice(0,fault<0?3:fault+1);
  const trace=evaluated.flatMap(x=>x.kind==='fault'?['eval:'+x.slot]:
    ['eval:'+x.slot,(x.kind==='shared'?'loan:':'copy:')+x.slot]);
  if(fault<0)trace.push('call');
  const release=evaluated.filter(x=>x.kind==='shared').reverse().map(x=>'release:'+x.slot);
  return {admitted:true,trace:trace.concat(release)};
}
const mutations=['implicit-move','abi-first','continue-after-fault','call-after-fault','leak-loan','fifo-release'];
let cases=0,accepted=0,rejected=0,failedCalls=0;
const killed=new Set(),eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
for(const a of choices)for(const b of choices)for(const c of choices){
  const xs=[a,b,c],want=oracle(xs),got=execute(xs);
  if(!eq(want,got))throw Error('trace refinement mismatch '+JSON.stringify(xs));
  if(got.admitted){accepted++;if(!got.trace.includes('call'))failedCalls++;}
  else rejected++;
  for(const m of mutations)if(!eq(want,execute(xs,m)))killed.add(m);
  cases++;
}
if(killed.size!==mutations.length)throw Error('missing negative controls: '+[...killed]);
console.log(JSON.stringify({cases,accepted,rejected,failedCalls,mutantsKilled:[...killed].sort(),scope:'three required slots; abstract Copy and shared loan; first failing evaluation and reverse cleanup'}));
