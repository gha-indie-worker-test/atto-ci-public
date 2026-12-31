(set-logic QF_BV)
(declare-const sp (_ BitVec 64))
(declare-const after (_ BitVec 64))
(declare-const saved (_ BitVec 64))
(declare-const observed (_ BitVec 64))
(define-fun base () (_ BitVec 64) (bvsub sp (_ bv72 64)))
(assert (bvuge sp (_ bv80 64)))
(assert (= (bvand sp (_ bv15 64)) (_ bv8 64)))
; 6 pushes and 24 local bytes establish a 16-aligned call site.
(push)(assert (distinct (bvand base (_ bv15 64)) (_ bv0 64)))(check-sat)(pop)
; The inner call pushes an 8-byte return address: ABI entry residue is 8.
(push)(assert (distinct (bvand (bvsub base (_ bv8 64)) (_ bv15 64)) (_ bv8 64)))(check-sat)(pop)
; Assuming preservation of base and restoration of stack, wrapper epilogue restores entry.
(push)(assert (= after base))(assert (distinct (bvadd after (_ bv72 64)) sp))(check-sat)(pop)
; The result-pointer slot [base,base+8) is disjoint from saved GPR area [sp-48,sp).
(push)(assert (bvugt (bvadd base (_ bv8 64)) (bvsub sp (_ bv48 64))))(check-sat)(pop)
; A single corrupted compared value cannot pass its equality check.
(push)(assert (distinct observed saved))(assert (= observed saved))(check-sat)(pop)
; Negative control: omitted local stack adjustment makes call-site residue 8.
(push)(assert (distinct (bvand (bvsub sp (_ bv48 64)) (_ bv15 64)) (_ bv0 64)))(check-sat)(pop)
; Negative control: equal corruption of both compared registers can evade equality.
(push)(assert (distinct after base))(assert (= observed after))(check-sat)(pop)
