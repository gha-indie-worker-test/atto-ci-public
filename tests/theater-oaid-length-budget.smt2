; OAID v1: bounded field prefix inversion and compound byte-budget arithmetic.
(set-logic QF_BV)
(declare-const len (_ BitVec 16))
; The two big-endian header bytes recover any 16-bit length exactly.
(push)
(assert (distinct (concat ((_ extract 15 8) len) ((_ extract 7 0) len)) len))
(check-sat)
(pop)
; Reversing byte order is observably incorrect for permitted field lengths.
(push)
(assert (bvuge len #x0001))
(assert (bvule len #x0100))
(assert (distinct (concat ((_ extract 7 0) len) ((_ extract 15 8) len)) len))
(check-sat)
(pop)
; Maximum atomic child wire length = tag + u16 length + 256 bytes.
; The fixed identity prefix (header plus three length-prefixed fields) <= 395.
; Compound prefix is two bytes. At most eight positive child lengths.
(declare-const prefix (_ BitVec 32))
(declare-const child (_ BitVec 32))
(declare-const pos (_ BitVec 32))
(assert (and (bvuge prefix (_ bv14 32)) (bvule prefix (_ bv395 32))))
(assert (and (bvuge child (_ bv4 32)) (bvule child (_ bv259 32))))
(assert (and (bvuge pos (bvadd prefix (_ bv2 32))) (bvule pos (_ bv1024 32))))
; The per-child remaining-capacity guard preserves the invariant and progress.
(push)
(assert (bvule child (bvsub (_ bv1024 32) pos)))
(assert (or (bvule (bvadd pos child) pos) (bvugt (bvadd pos child) (_ bv1024 32))))
(check-sat)
(pop)
; Bounding child count and each child separately is insufficient for the whole ID.
(push)
(assert (bvugt (bvadd (bvadd prefix (_ bv2 32)) (bvmul child (_ bv8 32))) (_ bv1024 32)))
(check-sat)
(pop)
; For eight equal-size children, total-fit implies first-child fit and no wrap.
(push)
(assert (bvule (bvadd (bvadd prefix (_ bv2 32)) (bvmul child (_ bv8 32))) (_ bv1024 32)))
(assert (or (bvugt (bvadd (bvadd prefix (_ bv2 32)) child) (_ bv1024 32))
            (bvult (bvadd (bvadd prefix (_ bv2 32)) (bvmul child (_ bv8 32))) prefix)))
(check-sat)
(pop)
