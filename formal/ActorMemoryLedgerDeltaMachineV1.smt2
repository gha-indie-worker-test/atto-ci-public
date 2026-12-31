; Machine-width refinement of checked ledger subtraction (not allocator proof).
(set-logic QF_BV)
(define-fun max () (_ BitVec 64) #x7fffffffffffffff)
(declare-const a0 (_ BitVec 64))
(declare-const f0 (_ BitVec 64))
(declare-const a1 (_ BitVec 64))
(declare-const f1 (_ BitVec 64))
(define-fun valid () Bool (and (bvule a0 max) (bvule a1 max) (bvule f0 a0) (bvule f1 a1) (bvule a0 a1) (bvule f0 f1)))
(define-fun da () (_ BitVec 64) (bvsub a1 a0))
(define-fun df () (_ BitVec 64) (bvsub f1 f0))
(define-fun net () (_ BitVec 64) (bvsub da df))
(define-fun wide-net () (_ BitVec 65) (bvsub ((_ zero_extend 1) da) ((_ zero_extend 1) df)))
; Gross deltas fit positive signed 64-bit.
(push)(assert valid)(assert (bvugt da max))(check-sat)(pop)
(push)(assert valid)(assert (bvugt df max))(check-sat)(pop)
; Signed machine subtraction exactly refines widened arithmetic.
(push)(assert valid)(assert (distinct ((_ sign_extend 1) net) wide-net))(check-sat)(pop)
; INT64_MIN cannot be produced by valid ledger deltas.
(push)(assert valid)(assert (= net #x8000000000000000))(check-sat)(pop)
; Machine net equals change in outstanding balance, even for negative changes.
(push)(assert valid)(assert (distinct net (bvsub (bvsub a1 f1) (bvsub a0 f0))))(check-sat)(pop)
; Boundary witnesses, including cancellation.
(push)(assert valid)(assert (= net max))(check-sat)(pop)
(push)(assert valid)(assert (= net #x8000000000000001))(check-sat)(pop)
(push)(assert valid)(assert (= net #x0000000000000000))(assert (distinct da #x0000000000000000))(check-sat)(pop)
; Negative control: interpreting negative result as an unsigned quantity is wrong.
(push)(assert valid)(assert (bvslt net #x0000000000000000))(assert (distinct ((_ zero_extend 1) net) wide-net))(check-sat)(pop)
; Negative control: narrower signed 32-bit net cannot preserve all legal changes.
(push)(assert valid)(assert (distinct ((_ sign_extend 32) ((_ extract 31 0) net)) net))(check-sat)(pop)
