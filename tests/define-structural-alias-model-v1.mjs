// Independent bounded structural identity and cycle reference; not parser evidence.
import assert from 'node:assert/strict';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function cycle(edges, ignoreSelf=false) {
  for(let root=0;root<edges.length;root++) {
    const seen=new Set(), pending=edges[root].filter(v=>!ignoreSelf||v!==root);
    while(pending.length) {
      const at=pending.pop();
      if(at===root) return true;
      if(seen.has(at)) continue;
      seen.add(at); pending.push(...edges[at].filter(v=>!ignoreSelf||v!==at));
    }
  }
  return false;
}
function kahn(edges) {
  const indegree=edges.map(()=>0);
  for(const row of edges)for(const v of row)indegree[v]++;
  const ready=indegree.flatMap((d,i)=>d===0?[i]:[]);
  let removed=0;
  while(ready.length) {
    const u=ready.pop();removed++;
    for(const v of edges[u])if(--indegree[v]===0)ready.push(v);
  }
  return removed!==edges.length;
}
let graphs=0,cyclic=0,cycleMutants=0;
for(let mask=0;mask<512;mask++) {
  const edges=Array.from({length:3},(_,i)=>Array.from({length:3},(_,j)=>j).filter(j=>mask&(1<<(3*i+j))));
  const expected=kahn(edges);
  assert.equal(cycle(edges),expected);
  if(expected)cyclic++;
  if(cycle(edges,true)!==expected)cycleMutants++;
  graphs++;
}
assert.ok(cycleMutants>0);
const fields=['a','b','c'], types=['pkg.a.N','pkg.b.N'];
const shape=[];
for(let code=0;code<27;code++) {
  let n=code; const entries=[];
  for(const label of fields){const d=n%3;n=Math.floor(n/3);if(d)entries.push([label,types[d-1]]);}
  shape.push(entries);
}
const record=e=>['record',[...e].sort(([a],[b])=>a<b?-1:a>b?1:0)];
const tuple=e=>['tuple',e];
const map=(k,v)=>['map',k,v];
function permutations(e){if(!e.length)return [[]];return e.flatMap((v,i)=>permutations(e.filter((_,j)=>i!==j)).map(rest=>[v,...rest]));}
let recordPairs=0,perms=0,orderDefects=0,typeDefects=0;
for(const a of shape){
 for(const p of permutations(a)){
  assert.ok(equal(record(a),record(p)));
  if(!equal(a,p))orderDefects++;
  perms++;
 }
 for(const b of shape){
  const expected=a.length===b.length&&a.every(([k,t])=>b.some(([j,u])=>k===j&&t===u));
  assert.equal(equal(record(a),record(b)),expected);
  if(equal(record(a.map(([k])=>[k,'erased'])),record(b.map(([k])=>[k,'erased'])))&&!expected)typeDefects++;
  recordPairs++;
 }
}
assert.ok(orderDefects>0&&typeDefects>0);
assert.notDeepEqual(tuple(types),tuple([...types].reverse()));
assert.notDeepEqual(tuple([]),tuple([types[0]]));
assert.notDeepEqual(map(...types),map(...[...types].reverse()));
assert.notDeepEqual(map(...types),tuple(types));
assert.notDeepEqual(['nominal',types[0]],['nominal',types[1]]);
console.log(JSON.stringify({graphs,cyclic,acyclic:graphs-cyclic,cycleMutants,recordPairs,perms,orderDefects,typeDefects,kindOrderChecks:5}));
