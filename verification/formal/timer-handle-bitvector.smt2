; Exact unsigned widths of the native handle encoding. Not a C memory proof.
(set-logic QF_BV)
(declare-const g (_ BitVec 32))
(declare-const h (_ BitVec 32))
(declare-const i (_ BitVec 32))
(declare-const j (_ BitVec 32))
(define-fun valid ((G (_ BitVec 32)) (I (_ BitVec 32))) Bool
 (and (distinct G #x00000000) (bvult I #x7fffffff)))
(define-fun encode ((G (_ BitVec 32)) (I (_ BitVec 32))) (_ BitVec 64)
 (concat G (bvadd I #x00000001)))
(assert (valid g i))
; Valid indices cannot wrap to zero or leave the admitted slot domain.
(push) (assert (or (= ((_ extract 31 0) (encode g i)) #x00000000)
                   (bvugt ((_ extract 31 0) (encode g i)) #x7fffffff))) (check-sat) (pop)
; The 64-bit handle is nonzero, and extraction recovers its two components.
(push) (assert (or (= (encode g i) #x0000000000000000)
                   (distinct ((_ extract 63 32) (encode g i)) g)
                   (distinct (bvsub ((_ extract 31 0) (encode g i)) #x00000001) i))) (check-sat) (pop)
; Distinct valid identity pairs cannot encode the same handle.
(push) (assert (valid h j)) (assert (= (encode g i) (encode h j)))
(assert (or (distinct g h) (distinct i j))) (check-sat) (pop)
; Recycling before exhaustion strictly increases the unsigned generation.
(push) (assert (distinct g #xffffffff))
(assert (or (bvule (bvadd g #x00000001) g) (= (bvadd g #x00000001) #x00000000))) (check-sat) (pop)
; A recycled slot cannot retain its old identity.
(push) (assert (distinct g #xffffffff))
(assert (= (encode g i) (encode (bvadd g #x00000001) i))) (check-sat) (pop)
; Every older nonzero generation is distinct from the next generation.
(push) (assert (distinct g #xffffffff)) (assert (valid h i)) (assert (bvule h g))
(assert (= (encode h i) (encode (bvadd g #x00000001) i))) (check-sat) (pop)
; At the maximum generation the retirement value is invalid, not reusable.
(push) (assert (= g #xffffffff)) (assert (valid #x00000000 i)) (check-sat) (pop)
; Nonvacuity: last valid index and generation have a nonzero encoding.
(push) (assert (= i #x7ffffffe)) (assert (= g #xffffffff))
(assert (= (encode g i) #xffffffff7fffffff)) (check-sat) (pop)
; Nonvacuity: the last permitted recycling step reaches the maximum generation.
(push) (assert (= g #xfffffffe)) (assert (= (bvadd g #x00000001) #xffffffff)) (check-sat) (pop)
