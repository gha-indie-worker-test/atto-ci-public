// Portable guest target generator; not a compiler or a pass receipt.
// Run node conformance/named-binding-refinement-v1.mjs > targets.json
function* permutations(items) {
  if (!items.length) { yield []; return; }
  for (let i=0; i<items.length; i++)
    for (const tail of permutations(items.filter((_,j)=>j!==i)))
      yield [items[i], ...tail];
}
const targets=[];
for(let n=1;n<=5;n++){
  const names=['a','b','c','d','e'].slice(0,n);
  const declaration='fnc f('+names.map(k=>'int '+k).join(',')+'):int{return '+
    names.map((k,i)=>k+'*'+(10**(n-i-1))).join('+')+';} ';
  // A small scalar witness is checked separately from the expected slot plan.
  // Return a Boolean comparison to keep the process exit status portable.
  const expected=Number(names.map((_,i)=>i+1).join(''));
  for(let k=0;k<=n;k++){
    const fixed=names.slice(0,k).map((_,i)=>i);
    const remaining=names.slice(k).map((_,i)=>k+i);
    for(const suffix of permutations(remaining)){
      const sourceOrder=[...fixed,...suffix];
      const args=[...fixed.map(i=>String(i+1)),...suffix.map((i,j)=>names[i]+(j%2?'=':':')+(i+1))];
      const call='f('+args.join(',')+')';
      const id='arity-'+n+'-prefix-'+k+'-plan-'+sourceOrder.join('');
      targets.push({id,kind:'guest',source:declaration+'pub fnc main():int{return '+call+' == '+expected+' ? 0 : 1;}',exitCode:0,sourceOrder,expectedScalar:expected,status:'NOT_EXECUTED'});
    }
  }
}
const pre='fnc f(int a,int b):int{return a*10+b;} ';
for(const [id,call] of [
  ['duplicate-named','f(a=4,a:2)'],
  ['duplicate-positional','f(4,a=2)'],
  ['unknown-name','f(z=4,b:2)'],
  ['positional-after-named','f(a=4,2)'],
  ['missing-slot','f(a=4)'],
  ['excess-slot','f(a=4,b=2,c=3)'],
]){
  targets.push({id,kind:'reject',source:pre+'pub fnc main():int{return '+call+';}',status:'NOT_EXECUTED'});
}
if(targets.length!==210||new Set(targets.map(t=>t.id)).size!==210)throw Error('target inventory');
for(const target of targets.filter(t=>t.kind==='guest')){
  const p=target.sourceOrder;
  if([...p].sort((a,b)=>a-b).some((v,i)=>v!==i))throw Error('invalid generated permutation');
}
console.log(JSON.stringify({version:1,scope:'named-call scalar binding; no Pair/callable runtime ABI',targets},null,2));
