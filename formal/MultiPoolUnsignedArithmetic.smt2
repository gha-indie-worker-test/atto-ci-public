; Unsigned arithmetic refinement of the Java/LLVM trusted multi-pool ledger.
; One serialized reserve/refund; stored charge and live receipt assumed.
(set-logic QF_BV)
(declare-const c0 (_ BitVec 64))
(declare-const c1 (_ BitVec 64))
(declare-const u0 (_ BitVec 64))
(declare-const u1 (_ BitVec 64))
(declare-const a0 (_ BitVec 64))
(declare-const a1 (_ BitVec 64))
(declare-const r0 (_ BitVec 64))
(declare-const r1 (_ BitVec 64))
(declare-const s0 Bool)
(declare-const s1 Bool)
(declare-const free Bool)
(declare-const valid Bool)
(define-fun z () (_ BitVec 64) (_ bv0 64))
(define-fun wide ((x (_ BitVec 64))) (_ BitVec 65) ((_ zero_extend 1) x))
(define-fun d0 () (_ BitVec 64) (ite s0 a0 z))
(define-fun d1 () (_ BitVec 64) (ite s1 a1 z))
(assert (and (bvule u0 c0) (bvule u1 c1) (bvule r0 u0) (bvule r1 u1)))
(define-fun ok () Bool (and free (or s0 s1) (bvule d0 (bvsub c0 u0)) (bvule d1 (bvsub c1 u1))))
(define-fun exact () Bool (and free (or s0 s1) (bvule (bvadd (wide u0) (wide d0)) (wide c0)) (bvule (bvadd (wide u1) (wide d1)) (wide c1))))
(define-fun n0 () (_ BitVec 64) (ite ok (bvadd u0 d0) u0))
(define-fun n1 () (_ BitVec 64) (ite ok (bvadd u1 d1) u1))
(define-fun f0 () (_ BitVec 64) (ite valid (bvsub u0 r0) u0))
(define-fun f1 () (_ BitVec 64) (ite valid (bvsub u1 r1) u1))
; 1 exact admission equivalence with widened addition.
(push)(assert (xor ok exact))(check-sat)(pop)
; 2 no wrap and both caps preserved.
(push)(assert ok)(assert (or (distinct (wide n0) (bvadd (wide u0) (wide d0))) (distinct (wide n1) (bvadd (wide u1) (wide d1))) (bvugt n0 c0) (bvugt n1 c1)))(check-sat)(pop)
; 3 denial preserves all counts.
(push)(assert (not ok))(assert (or (distinct n0 u0) (distinct n1 u1)))(check-sat)(pop)
; 4 absent selections remain unchanged.
(push)(assert (or (and (not s0) (distinct n0 u0)) (and (not s1) (distinct n1 u1))))(check-sat)(pop)
; 5 exact refund, no underflow.
(push)(assert valid)(assert (or (distinct (bvadd (wide f0) (wide r0)) (wide u0)) (distinct (bvadd (wide f1) (wide r1)) (wide u1)) (bvugt f0 c0) (bvugt f1 c1)))(check-sat)(pop)
; 6 invalid refund stutters.
(push)(assert (not valid))(assert (or (distinct f0 u0) (distinct f1 u1)))(check-sat)(pop)
; 7 mutant signed comparison.
(push)(assert free)(assert s0)(assert (not s1))(assert (bvsle d0 (bvsub c0 u0)))(assert (not ok))(check-sat)(pop)
; 8 mutant modular sum admission.
(push)(assert free)(assert s0)(assert (not s1))(assert (bvule (bvadd u0 d0) c0))(assert (not ok))(check-sat)(pop)
; 9 mutant ignoring second pool.
(push)(assert free)(assert s0)(assert s1)(assert (bvule d0 (bvsub c0 u0)))(assert (not ok))(check-sat)(pop)
; 10 positive exact full-width capacity admission.
(push)(assert ok)(assert (= c0 #xffffffffffffffff))(assert (= n0 c0))(assert s0)(assert (distinct d0 z))(check-sat)(pop)
; 11 selected zero amount is valid with a free slot.
(push)(assert ok)(assert s0)(assert (not s1))(assert (= d0 z))(assert (= n0 u0))(check-sat)(pop)
