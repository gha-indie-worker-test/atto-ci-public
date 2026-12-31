; Three local root slots, three backing identities, one lexical projection.
; Serialized abstract authority model; not a Rust implementation refinement.
(set-logic QF_AUFLIA)
(declare-const slots (Array Int Int))
(declare-const replaceable (Array Int Bool))
(declare-const mutable (Array Int Bool))
(declare-const payload (Array Int Int))
(declare-const target Int)
(declare-const pinned Int)
(declare-const fresh Int)
(declare-const value Int)
(declare-const op Int)
; -1 inactive slot; 0..2 backing identities. pinned=-1 means no projection.
(assert (and (<= 0 target 2) (<= -1 pinned 2) (<= 0 fresh 2) (<= 0 op 2)))
(assert (and (<= -1 (select slots 0) 2) (<= -1 (select slots 1) 2) (<= -1 (select slots 2) 2)))
(assert (=> (>= pinned 0) (>= (select slots pinned) 0)))
(define-fun count ((s (Array Int Int))(b Int)) Int
 (+ (ite (= (select s 0) b) 1 0) (ite (= (select s 1) b) 1 0) (ite (= (select s 2) b) 1 0)))
(define-fun old () Int (select slots target))
; op=0 write; op=1 replace with unused backing; op=2 drop.
(define-fun enabled () Bool
 (and (>= old 0) (distinct target pinned)
      (or (and (= op 0) (select mutable target) (= (count slots old) 1))
          (and (= op 1) (select replaceable target) (= (count slots fresh) 0))
          (= op 2))))
(define-fun sn () (Array Int Int)
 (ite enabled (ite (= op 1) (store slots target fresh) (ite (= op 2) (store slots target (- 1)) slots)) slots))
(define-fun pn () (Array Int Int)
 (ite enabled (ite (= op 0) (store payload old value) (ite (= op 1) (store payload fresh 0) payload)) payload))
; 1: live projection retains its backing identity.
(push) (assert (>= pinned 0)) (assert (distinct (select sn pinned) (select slots pinned))) (check-sat) (pop)
; 2: live projection retains its observed contents.
(push) (assert (>= pinned 0)) (assert (distinct (select pn (select sn pinned)) (select payload (select slots pinned)))) (check-sat) (pop)
; 3: rejected operations stutter.
(push) (assert (not enabled)) (assert (or (distinct sn slots) (distinct pn payload))) (check-sat) (pop)
; 4: shared backing cannot be written.
(push) (assert (= op 0)) (assert (> (count slots old) 1)) (assert enabled) (check-sat) (pop)
; 5: fixed slot cannot be replaced.
(push) (assert (= op 1)) (assert (not (select replaceable target))) (assert enabled) (check-sat) (pop)
; 6: immutable referent cannot be written.
(push) (assert (= op 0)) (assert (not (select mutable target))) (assert enabled) (check-sat) (pop)
; 7: detachment removes exactly one old alias.
(push) (assert (= op 1)) (assert enabled) (assert (distinct (count sn old) (- (count slots old) 1))) (check-sat) (pop)
; 8: detachment publishes one independent fresh backing.
(push) (assert (= op 1)) (assert enabled) (assert (or (distinct (count sn fresh) 1) (= fresh old))) (check-sat) (pop)
; 9: healthy detach of another alias while a projection remains live.
(push) (assert (>= pinned 0)) (assert (= old (select slots pinned))) (assert (= op 1)) (assert enabled) (check-sat) (pop)
; 10: mutant permits write to shared backing, changing projected contents.
(push) (assert (>= pinned 0)) (assert (distinct target pinned)) (assert (= old (select slots pinned))) (assert (= op 0)) (assert (select mutable target)) (assert (distinct value (select payload old))) (assert (distinct (select (store payload old value) (select slots pinned)) (select payload (select slots pinned)))) (check-sat) (pop)
; 11: mutant allows replacement with an existing backing, clobbering projection.
(push) (assert (>= pinned 0)) (assert (distinct target pinned)) (assert (= fresh (select slots pinned))) (assert (>= old 0)) (assert (select replaceable target)) (assert (distinct (select payload fresh) 0)) (assert (distinct (select (store payload fresh 0) (select slots pinned)) (select payload (select slots pinned)))) (check-sat) (pop)
