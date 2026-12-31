; Packed 32-bit generation / 32-bit one-based slot index, scoped to a registry.
(set-logic QF_BV)
(define-fun zero () (_ BitVec 32) #x00000000)
(define-fun one () (_ BitVec 32) #x00000001)
(define-fun max-gen () (_ BitVec 32) #xffffffff)
(define-fun valid ((g (_ BitVec 32)) (i (_ BitVec 32))) Bool
  (and (distinct g zero) (bvult i #x00010000)))
(define-fun pack ((g (_ BitVec 32)) (i (_ BitVec 32))) (_ BitVec 64)
  (concat g (bvadd i one)))
(declare-const g (_ BitVec 32))
(declare-const h (_ BitVec 32))
(declare-const i (_ BitVec 32))
(declare-const j (_ BitVec 32))
; Seven counterexample queries.
(push)(assert (and (valid g i) (= (pack g i) #x0000000000000000)))(check-sat)(pop)
(push)(assert (and (valid g i) (distinct ((_ extract 63 32) (pack g i)) g)))(check-sat)(pop)
(push)(assert (and (valid g i) (distinct (bvsub ((_ extract 31 0) (pack g i)) one) i)))(check-sat)(pop)
(push)(assert (and (valid g i) (valid h j) (= (pack g i) (pack h j)) (or (distinct g h) (distinct i j))))(check-sat)(pop)
(push)(assert (and (valid g i) (distinct g max-gen) (= (pack g i) (pack (bvadd g one) i))))(check-sat)(pop)
(push)(assert (and (valid g i) (= ((_ extract 31 0) (pack g i)) zero)))(check-sat)(pop)
(push)(assert (and (valid g i) (distinct g max-gen) (= (bvadd g one) zero)))(check-sat)(pop)
; Four controls: maximal generation/slot, signed boundary, zero-index omission,
; and wrap when the exhaustion guard is removed.
(push)(assert (and (valid max-gen #x0000ffff) (= (pack max-gen #x0000ffff) #xffffffff00010000)))(check-sat)(pop)
(push)(assert (and (valid #x80000000 zero) (= (pack #x80000000 zero) #x8000000000000001)))(check-sat)(pop)
(push)(assert (and (valid g zero) (= (concat g zero) (bvand (pack g zero) #xffffffff00000000))))(check-sat)(pop)
(push)(assert (= (bvadd max-gen one) zero))(check-sat)(pop)
