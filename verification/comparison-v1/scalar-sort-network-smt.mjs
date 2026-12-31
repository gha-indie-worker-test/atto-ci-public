// Generate symbolic zero-one obligations for the fixed bubble network used
// by bounded JS and Forge emitters. No compiler or guest verification here.
const lines=['(set-logic ALL)'];
function check(assertions){lines.push('(push)',...assertions.map(x=>`(assert ${x})`),'(check-sat)','(pop)');}
lines.push('(declare-const a (_ BitVec 64))','(declare-const b (_ BitVec 64))','(declare-const t (_ BitVec 64))');
lines.push('(define-fun minimum () (_ BitVec 64) (ite (bvsle a b) a b))','(define-fun maximum () (_ BitVec 64) (ite (bvsle a b) b a))');
// Threshold maps signed min/max to Boolean and/or, respectively.
check(['(or (distinct (bvsge minimum t) (and (bvsge a t) (bvsge b t))) (distinct (bvsge maximum t) (or (bvsge a t) (bvsge b t))))']);
lines.push('(declare-const n Int)','(declare-const pass Int)','(declare-const j Int)');
// Fixed frame is rounded up to a 16-byte boundary, selector lives at -8.
check(['(and (<= 2 n) (<= n 16) (<= 1 pass) (< pass n) (<= 0 j) (< j (- n pass)))','(not (and (<= 16 (* 8 (+ j 2))) (< (* 8 (+ j 2)) (* 8 (+ j 3))) (<= (* 8 (+ j 3)) (* 8 (+ n 1))) (<= (* 8 (+ n 1)) (* 16 (div (+ (* 8 (+ n 1)) 15) 16)))))']);
// Equal values are not swapped by either strict signed predicate.
check(['(= a b)','(or (bvsgt a b) (bvslt a b))']);
function network(n,desc,mutant=false){
 const stem=`${mutant?'bad':'net'}_${n}_${desc?'d':'a'}`;
 const v=Array.from({length:n},(_,i)=>`${stem}_in${i}`);
 for(const x of v)lines.push(`(declare-const ${x} Bool)`);
 let k=0;
 for(let pass=1;pass<n;pass++)for(let j=0;j<n-pass;j++){
  if(mutant&&pass===n-1)continue;
  const left=`${stem}_${k}_l`,right=`${stem}_${k}_r`;k++;
  lines.push(`(define-fun ${left} () Bool (${desc?'or':'and'} ${v[j]} ${v[j+1]}))`,`(define-fun ${right} () Bool (${desc?'and':'or'} ${v[j]} ${v[j+1]}))`);
  v[j]=left;v[j+1]=right;
 }
 check([`(or ${v.slice(0,-1).map((x,i)=>desc?`(and (not ${x}) ${v[i+1]})`:`(and ${x} (not ${v[i+1]}))`).join(' ')})`]);
}
for(let n=2;n<=16;n++){network(n,false);network(n,true);}
network(3,false,true);network(3,true,true);
console.log(lines.join('\n'));
