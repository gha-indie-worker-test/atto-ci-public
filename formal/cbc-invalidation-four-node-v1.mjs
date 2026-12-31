// Emit a finite symbolic SMT model (4 nodes), not a proof of the JS implementation.
const n=[0,1,2,3], lines=['(set-logic QF_UF)'];
const or=xs=>xs.length===0?'false':xs.length===1?xs[0]:`(or ${xs.join(' ')})`;
const and=xs=>xs.length===0?'true':xs.length===1?xs[0]:`(and ${xs.join(' ')})`;
for(const i of n) {
  lines.push(`(declare-const s${i} Bool)`);
  for(const j of n) if(i!==j) for(const prefix of ['old','new']) lines.push(`(declare-const ${prefix}${i}${j} Bool)`);
}
const edge=(i,j)=>i===j?'false':`(or old${i}${j} new${i}${j})`;
for(const i of n) lines.push(`(define-fun r0${i} () Bool s${i})`);
for(let k=1;k<=4;k++)for(const i of n) {
  lines.push(`(define-fun r${k}${i} () Bool ${or([`r${k-1}${i}`,...n.filter(j=>j!==i).map(j=>and([edge(i,j),`r${k-1}${j}`]))])})`);
}
function simplePaths(i,visited) {
  return or([`s${i}`,...n.filter(j=>!visited.includes(j)).map(j=>and([edge(i,j),simplePaths(j,[...visited,j])]))]);
}
for(const i of n) lines.push(`(define-fun p${i} () Bool ${simplePaths(i,[i])})`);
function query(expr){lines.push('(push)',`(assert ${expr})`,'(check-sat)','(pop)');}
query(or(n.map(i=>`s${i}`))); // nonempty seeds possible: sat
query(or(n.map(i=>and([`s${i}`,`(not r3${i})`])))); // no omitted seed: unsat
query(or(n.map(i=>and([`p${i}`,`(not r3${i})`])))); // no omitted reachable node: unsat
query(or(n.map(i=>and([`r3${i}`,`(not p${i})`])))); // no overinvalidation wrt union: unsat
query(or(n.map(i=>`(not (= r3${i} r4${i}))`))); // fixed point: unsat
query(or(n.map(i=>and([`p${i}`,`(not r1${i})`])))); // one-pass mutation: sat
console.log(lines.join('\n'));
