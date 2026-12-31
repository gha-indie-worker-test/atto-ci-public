// Source-free reverse dependency reference; never authorizes cache reuse by itself.
const id=x=>typeof x==='string' && x.length<=96 && x.trim()===x && /^[A-Za-z][A-Za-z0-9_.:-]*$/.test(x);
const digest=x=>typeof x==='string' && x.length===64 && /^[0-9a-f]+$/.test(x);
function snapshot(rows) {
  if(!Array.isArray(rows) || rows.length>256) throw Error('SNAPSHOT');
  const map=new Map();
  for(const row of rows) {
    if(!Array.isArray(row)||row.length!==3||!id(row[0])||!digest(row[1])||!Array.isArray(row[2])||row[2].length>256||map.has(row[0])) throw Error('ROW');
    const deps=row[2];
    for(let i=0;i<deps.length;i++) if(!id(deps[i])||(i>0&&deps[i-1]>=deps[i])) throw Error('DEPENDENCIES');
    map.set(row[0],{hash:row[1],deps});
  }
  for(const {deps} of map.values()) for(const d of deps) if(!map.has(d)) throw Error('MISSING_DEPENDENCY');
  return map;
}
export function invalidatedProofs(before,after) {
  const old=snapshot(before),next=snapshot(after),ids=new Set([...old.keys(),...next.keys()]);
  const reverse=new Map([...ids].map(k=>[k,new Set()]));
  for(const m of [old,next]) for(const [k,v] of m) for(const d of v.deps) reverse.get(d).add(k);
  const affected=new Set();
  for(const k of ids) {
    const a=old.get(k),b=next.get(k);
    if(!a||!b||a.hash!==b.hash||a.deps.length!==b.deps.length||a.deps.some((d,i)=>d!==b.deps[i])) affected.add(k);
  }
  const queue=[...affected];
  for(let i=0;i<queue.length;i++) for(const k of reverse.get(queue[i])) if(!affected.has(k)){affected.add(k);queue.push(k);}
  return [...affected].sort();
}
