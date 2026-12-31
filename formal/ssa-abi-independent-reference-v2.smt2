(set-logic QF_BV)
(declare-const expected (_ BitVec 64))
(declare-const sp (_ BitVec 64))
(declare-const r15 (_ BitVec 64))
(declare-const reference (_ BitVec 64))
(declare-const c0 (_ BitVec 64))
(declare-const c1 (_ BitVec 64))
(declare-const c2 (_ BitVec 64))
(define-fun guard () Bool (and (= sp reference) (= r15 #x0000000076543210) (= c0 #x0000000017283940) (= c1 #x0000000031415926) (= c2 #x0000000027182818)))
; Independent reference remains intact: any incorrect post-call SP is rejected.
(push)(assert (= reference expected))(assert (distinct sp expected))(assert guard)(check-sat)(pop)
; Correlated old-style SP/R15 change still cannot pass with intact reference.
(push)(assert (= reference expected))(assert (= r15 sp))(assert (distinct sp expected))(assert guard)(check-sat)(pop)
; Each of the three caller-frame canaries is checked.
(push)(assert (distinct c0 #x0000000017283940))(assert guard)(check-sat)(pop)
(push)(assert (distinct c1 #x0000000031415926))(assert guard)(check-sat)(pop)
(push)(assert (distinct c2 #x0000000027182818))(assert guard)(check-sat)(pop)
; A good state is admitted.
(push)(assert (= reference expected))(assert (= sp expected))(assert guard)(check-sat)(pop)
; Negative control: if reference itself can be corrupted, a wrong SP can pass.
(push)(assert (distinct sp expected))(assert guard)(check-sat)(pop)
