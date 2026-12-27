; One serialized slot, trusted owner and one store. No cross-store, concurrency or EVP proof.
(set-logic QF_BV)
(declare-const generation (_ BitVec 64))
(declare-const handle_generation (_ BitVec 64))
(declare-const owner (_ BitVec 64))
(declare-const caller (_ BitVec 64))
(declare-const next_owner (_ BitVec 64))
(declare-const occupied Bool)
(define-fun max64 () (_ BitVec 64) #xffffffffffffffff)
(define-fun zero64 () (_ BitVec 64) #x0000000000000000)
(define-fun successor () (_ BitVec 64) (bvadd generation #x0000000000000001))
(define-fun alloc () Bool (and (not occupied) (distinct generation max64) (distinct next_owner zero64)))
(define-fun live ((g (_ BitVec 64)) (o (_ BitVec 64)) (present Bool)) Bool
 (and present (distinct caller zero64) (distinct handle_generation zero64) (= caller o) (= handle_generation g)))
; Wrong owner and empty slot reject.
(push)(assert (and (distinct caller owner) (live generation owner occupied)))(check-sat)(pop)
(push)(assert (live generation owner false))(check-sat)(pop)
; Exhausted slot cannot allocate and successful generation advancement cannot wrap.
(push)(assert (and (= generation max64) alloc))(check-sat)(pop)
(push)(assert (and alloc (not (bvugt successor generation))))(check-sat)(pop)
; Prior handle cannot become valid after one successful reuse, even by the same owner.
(push)(assert (and alloc (bvule handle_generation generation) (live successor next_owner true)))(check-sat)(pop)
; Null owner and zero handle cannot authorize access.
(push)(assert (and (= caller zero64) (live generation owner occupied)))(check-sat)(pop)
(push)(assert (and (= handle_generation zero64) (live generation owner occupied)))(check-sat)(pop)
; Non-vacuity and broken-definition witnesses.
(push)(assert (live generation owner occupied))(check-sat)(pop)
(push)(assert (and (= generation max64) (= successor zero64)))(check-sat)(pop)
(push)(assert (and occupied (distinct caller owner) (distinct caller zero64) (= handle_generation generation) (distinct generation zero64)))(check-sat)(pop)
