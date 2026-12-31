// SMT-LIB refinement: finite direct calls with no spread or default slots.
// This is a symbolic specification, not production compiler translation validation.
const perms = xs => xs.length ? xs.flatMap((x,i) => perms(xs.filter((_,j)=>i!==j)).map(p=>[x,...p])) : [[]];
const and = xs => xs.length ? `(and ${xs.join(' ')})` : 'true';
const or = xs => xs.length ? `(or ${xs.join(' ')})` : 'false';
const eq = (a,b) => `(= ${a} ${b})`;
const n=4, ids=Array.from({length:n},(_,i)=>i), labels=ids.map(i=>`l${i}`), targets=ids.map(i=>`t${i}`);
const lines=['(set-logic QF_LIA)',...labels.map(x=>`(declare-const ${x} Int)`),...targets.map((x,i)=>`(define-fun ${x} () Int (ite (= ${labels[i]} (- 1)) ${i} ${labels[i]}))`)];
const ordered=and(ids.flatMap(i=>ids.slice(i+1).map(j=>`(=> (not (= ${labels[i]} (- 1))) (not (= ${labels[j]} (- 1))))`)));
const inRange=and(targets.map(x=>`(and (<= 0 ${x}) (< ${x} ${n}))`));
const distinct=`(distinct ${targets.join(' ')})`;
const admitted=and([ordered,inRange,distinct]);
const oracle=and([ordered,or(perms(ids).map(p=>and(p.map((slot,i)=>or([eq(labels[i],slot),...(slot===i?[eq(labels[i],'(- 1)')]:[])]))))) ]);
function query(name, formula){lines.push(`(echo "${name}")`,'(push 1)',`(assert ${formula})`,'(check-sat)','(pop 1)');}
query('planner_vs_independent_permutation_oracle_UNSAT',`(xor ${admitted} ${oracle})`);
query('accepted_plan_missing_formal_UNSAT',and([admitted,or(ids.map(k=>and(targets.map(t=>`(not (= ${t} ${k}))`))))]));
query('accepted_plan_duplicate_formal_UNSAT',and([admitted,`(not ${distinct})`]));
query('drop_duplicate_gate_mutant_SAT',and([ordered,inRange,`(not ${distinct})`]));
query('drop_order_gate_mutant_SAT',and([inRange,distinct,`(not ${ordered})`]));
query('reordering_witness_SAT',and([admitted,or(targets.map((t,i)=>`(not (= ${t} ${i}))`))]));
console.log(lines.join('\n'));
