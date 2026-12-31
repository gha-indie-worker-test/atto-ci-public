(set-logic QF_LIA)
; Abstract exact product p, signed wrapped product r, and wrap count k.
(declare-const p Int)
(declare-const r Int)
(declare-const k Int)
(declare-const magnitude Int)
(assert (<= (- 9223372036854775808) r))
(assert (<= r 9223372036854775807))
(assert (= (- r p) (* k 18446744073709551616)))
(assert (<= 1 magnitude))
(assert (<= magnitude 9223372036854775808))
; If trunc(r/a)=b, remainder r-a*b has magnitude < |a|.
; With p=a*b this rules out any nonzero wrap count.
(push)(assert (< (- magnitude) (- r p)))(assert (< (- r p) magnitude))(assert (distinct r p))(check-sat)(pop)
; Representable exact product cannot differ from its signed residue.
(push)(assert (<= (- 9223372036854775808) p))(assert (<= p 9223372036854775807))(assert (distinct r p))(check-sat)(pop)
; Negative control: ignoring the quotient comparison admits overflow.
(push)(assert (= p 9223372036854775808))(assert (distinct r p))(check-sat)(pop)
(reset)
(set-logic QF_AUFBV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const m (Array (_ BitVec 8) (_ BitVec 64)))
(declare-const dst (_ BitVec 8))
(declare-const probe (_ BitVec 8))
(declare-const mul_bad Bool)
(declare-const is_div Bool)
(define-fun div_bad () Bool (or (= b (_ bv0 64)) (and (= a #x8000000000000000) (= b #xffffffffffffffff))))
(define-fun bad () Bool (ite is_div div_bad mul_bad))
(define-fun value () (_ BitVec 64) (ite is_div (bvsdiv a b) (bvmul a b)))
(define-fun out () (Array (_ BitVec 8) (_ BitVec 64)) (ite bad m (store m dst value)))
; No division by zero or MIN/-1 reaches the commit path.
(push)(assert is_div)(assert (not bad))(assert (= b (_ bv0 64)))(check-sat)(pop)
(push)(assert is_div)(assert (not bad))(assert (= a #x8000000000000000))(assert (= b #xffffffffffffffff))(check-sat)(pop)
; Abstract rejected operation preserves all memory; successful commit preserves neighbors.
(push)(assert bad)(assert (distinct out m))(check-sat)(pop)
(push)(assert (distinct probe dst))(assert (distinct (select out probe) (select m probe)))(check-sat)(pop)
(push)(assert (not bad))(assert (distinct (select out dst) value))(check-sat)(pop)
; Negative control: omitting MIN/-1 check permits exceptional signed division.
(push)(assert (= a #x8000000000000000))(assert (= b #xffffffffffffffff))(assert (distinct b (_ bv0 64)))(check-sat)(pop)
; Clearing the destination on rejection can be observable.
(push)(assert bad)(assert (distinct (select m dst) (_ bv0 64)))(assert (distinct (store m dst (_ bv0 64)) m))(check-sat)(pop)
