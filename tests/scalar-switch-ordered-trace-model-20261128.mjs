// HOST_ONLY: finite abstract guard-result and evaluation-trace model; not compiler or effect proof.
function verifyOrderedEffects(){
 const values=[-2,-1,0,1,2]; const atoms=[...values.map(v=>({kind:'eq',v})),{kind:'p',id:0},{kind:'p',id:1}];
 let sequences=0,checks=0,mutants=0;
 for(const a of atoms)for(const b of atoms)for(const c of atoms)for(const d of atoms){
  const arms=[a,b,c,d];sequences++;
  const plan=[];for(let i=0;i<arms.length;){if(arms[i].kind==='p'){plan.push({guard:arms[i].id,i});i++;}else{const table=new Map();while(i<arms.length&&arms[i].kind==='eq'){if(!table.has(arms[i].v))table.set(arms[i].v,i);i++;}plan.push({table});}}
  for(const x of values)for(let bits=0;bits<4;bits++){
   const traceRef=[],traceOpt=[];let ref=-1,opt=-1;
   for(let i=0;i<arms.length;i++){const a=arms[i];let hit;if(a.kind==='p'){traceRef.push(i);hit=Boolean(bits&(1<<a.id));}else hit=x===a.v;if(hit){ref=i;break;}}
   for(const op of plan){if(op.table){if(op.table.has(x)){opt=op.table.get(x);break;}}else{traceOpt.push(op.i);if(bits&(1<<op.guard)){opt=op.i;break;}}}
   if(ref!==opt||traceRef.join(',')!==traceOpt.join(','))throw Error('ordered trace differs');
   const firstLiteral=arms.findIndex(a=>a.kind==='eq'&&a.v===x);
   if(firstLiteral>=0&&(firstLiteral!==ref||traceRef.length!==0))mutants++;
   checks++;
  }
 }
 if(!mutants)throw Error('unsafe literal-hoist mutation survived');
 return {sequences,checks,mutants};
}
console.log(JSON.stringify(verifyOrderedEffects()));
