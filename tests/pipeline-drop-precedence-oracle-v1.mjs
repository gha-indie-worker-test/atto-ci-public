// Source-free finite reference oracle, not a production drop planner proof.
function verifyDropPrecedence(){
 const perm=(xs)=>xs.length===0?[[]]:xs.flatMap((x,i)=>perm(xs.filter((_,j)=>j!==i)).map(rest=>[x,...rest]));
 const orders=perm([1,2,3,4]), paths=[];
 for(let m=0;m<16;m++)paths.push(...perm([1,2,3,4].filter((_,i)=>m&(1<<i))));
 function solve(ps){
  const nodes=[...new Set(ps.flat())],edges=new Map(nodes.map(x=>[x,new Set()])),degree=new Map(nodes.map(x=>[x,0]));
  for(const p of ps)for(let i=1;i<p.length;i++){let a=p[i],b=p[i-1];if(!edges.get(a).has(b)){edges.get(a).add(b);degree.set(b,degree.get(b)+1);}}
  const out=[];
  while(out.length<nodes.length){const n=nodes.filter(x=>degree.get(x)===0&&!out.includes(x)).sort((a,b)=>b-a)[0];if(n===undefined)return null;out.push(n);for(const d of edges.get(n))degree.set(d,degree.get(d)-1);}
  return out;
 }
 const valid=(order,ps)=>ps.every(p=>JSON.stringify(order.filter(x=>p.includes(x)))===JSON.stringify([...p].reverse()));
 let checked=0,unsat=0,sat=0;
 for(const a of paths)for(const b of paths){
  const ps=[a,b],expected=orders.some(o=>valid(o,ps)),result=solve(ps);
  if(Boolean(result)!==expected||(result&&!valid(result,ps)))throw Error(JSON.stringify(ps));
  checked++;if(expected)sat++;else unsat++;
 }
 return {pathInventories:paths.length,checked,sat,unsat};
}
console.log(JSON.stringify(verifyDropPrecedence(),null,2));
