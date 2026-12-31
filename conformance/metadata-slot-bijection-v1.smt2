(set-logic QF_AUFBV)
; Abstract 16-slot planner insertion. Forward map is lexical source index ->
; canonical slot; reverse map witnesses injectivity. Inactive entries unspecified.
; This is an inductive model, not verification of a particular compiler binary.
(declare-const count (_ BitVec 5))
(declare-const seen (_ BitVec 16))
(declare-const domain (_ BitVec 16))
(declare-const required (_ BitVec 16))
(declare-const f (Array (_ BitVec 4) (_ BitVec 4)))
(declare-const r (Array (_ BitVec 4) (_ BitVec 4)))
(declare-const slot (_ BitVec 4))
(declare-const type-ok Bool)
(declare-const i (_ BitVec 4))
(declare-const j (_ BitVec 4))
(define-fun bit ((x (_ BitVec 4))) (_ BitVec 16) (bvshl #x0001 ((_ zero_extend 12) x)))
(define-fun present ((m (_ BitVec 16)) (x (_ BitVec 4))) Bool (distinct (bvand m (bit x)) #x0000))
(define-fun active ((n (_ BitVec 5)) (x (_ BitVec 4))) Bool (bvult ((_ zero_extend 1) x) n))
(define-fun valid-at ((n (_ BitVec 5)) (m (_ BitVec 16)) (a (Array (_ BitVec 4) (_ BitVec 4))) (b (Array (_ BitVec 4) (_ BitVec 4))) (x (_ BitVec 4))) Bool
  (and (=> (active n x) (and (present m (select a x)) (= (select b (select a x)) x)))
       (=> (present m x) (and (active n (select b x)) (= (select a (select b x)) x)))))
(define-fun inv ((n (_ BitVec 5)) (m (_ BitVec 16)) (a (Array (_ BitVec 4) (_ BitVec 4))) (b (Array (_ BitVec 4) (_ BitVec 4)))) Bool
  (and (bvule n #b10000) (= (bvand m (bvnot domain)) #x0000)
       (valid-at n m a b #x0) (valid-at n m a b #x1) (valid-at n m a b #x2) (valid-at n m a b #x3)
       (valid-at n m a b #x4) (valid-at n m a b #x5) (valid-at n m a b #x6) (valid-at n m a b #x7)
       (valid-at n m a b #x8) (valid-at n m a b #x9) (valid-at n m a b #xa) (valid-at n m a b #xb)
       (valid-at n m a b #xc) (valid-at n m a b #xd) (valid-at n m a b #xe) (valid-at n m a b #xf)))
(assert (inv count seen f r))
(assert (= (bvand required (bvnot domain)) #x0000))
(define-fun idx () (_ BitVec 4) ((_ extract 3 0) count))
(define-fun admit () Bool (and (bvult count #b10000) (present domain slot) (not (present seen slot)) type-ok))
(define-fun nn () (_ BitVec 5) (ite admit (bvadd count #b00001) count))
(define-fun ns () (_ BitVec 16) (ite admit (bvor seen (bit slot)) seen))
(define-fun nf () (Array (_ BitVec 4) (_ BitVec 4)) (ite admit (store f idx slot) f))
(define-fun nr () (Array (_ BitVec 4) (_ BitVec 4)) (ite admit (store r slot idx) r))
(define-fun defaults () (_ BitVec 16) (bvand domain (bvnot ns)))
(define-fun complete () Bool (= (bvand required defaults) #x0000))
; Expected UNSAT: preservation of bijection invariant.
(push) (assert (not (inv nn ns nf nr))) (check-sat) (pop)
; Expected UNSAT: no duplicate canonical slot in active source prefix.
(push) (assert (and (active nn i) (active nn j) (distinct i j) (= (select nf i) (select nf j)))) (check-sat) (pop)
; Expected UNSAT: existing source order preserved by insertion.
(push) (assert (and admit (active count i) (distinct (select f i) (select nf i)))) (check-sat) (pop)
; Expected UNSAT: denied insertion leaves entire state unchanged.
(push) (assert (and (not admit) (or (distinct nn count) (distinct ns seen) (distinct nf f) (distinct nr r)))) (check-sat) (pop)
; Expected UNSAT: accepted insertion has exact forward and reverse witness.
(push) (assert (and admit (or (distinct (select nf idx) slot) (distinct (select nr slot) idx)))) (check-sat) (pop)
; Expected UNSAT: default and supplied slots partition domain, required complete.
(push) (assert (or (distinct (bvand ns defaults) #x0000) (distinct (bvor ns defaults) domain) (and complete (distinct (bvand ns required) required)))) (check-sat) (pop)
; Expected SAT: sensitivity to duplicate admission, missing reverse update,
; and publication after rejection. These are witnesses, not production failures.
(push) (assert (and (bvult count #b10000) (present seen slot) type-ok)) (check-sat) (pop)
(push) (assert (and admit (distinct (select r slot) idx))) (check-sat) (pop)
(push) (assert (and (not admit) (not (present seen slot)) (distinct (bvor seen (bit slot)) seen))) (check-sat) (pop)
