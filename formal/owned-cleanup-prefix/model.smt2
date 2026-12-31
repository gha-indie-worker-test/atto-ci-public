; Bounded ownership snapshot, eight registration slots; higher index = newer.
; No registration, move, concurrency or failing destructor during unwind.
; Invariant: exactly one of pending or released for every locally owned slot;
; moved/unregistered slots are never released; released slots are newer than pending.
(set-logic QF_BV)
(declare-const registered (_ BitVec 8))
(declare-const moved (_ BitVec 8))
(declare-const pending (_ BitVec 8))
(declare-const released (_ BitVec 8))
(assert (= (bvand moved (bvnot registered)) #x00))
(define-fun owned () (_ BitVec 8) (bvand registered (bvnot moved)))
(define-fun newest ((p (_ BitVec 8))) (_ BitVec 8)
  (ite (distinct (bvand p #x80) #x00) #x80
  (ite (distinct (bvand p #x40) #x00) #x40
  (ite (distinct (bvand p #x20) #x00) #x20
  (ite (distinct (bvand p #x10) #x00) #x10
  (ite (distinct (bvand p #x08) #x00) #x08
  (ite (distinct (bvand p #x04) #x00) #x04
  (ite (distinct (bvand p #x02) #x00) #x02 (bvand p #x01)))))))))
(define-fun ordered ((p (_ BitVec 8)) (r (_ BitVec 8))) Bool
  (or (= r #x00) (bvult p (bvand r (bvneg r)))))
(define-fun inv ((p (_ BitVec 8)) (r (_ BitVec 8))) Bool
  (and (= (bvor p r) owned) (= (bvand p r) #x00) (ordered p r)))
(define-fun selected () (_ BitVec 8) (newest pending))
(define-fun next-p () (_ BitVec 8) (bvand pending (bvnot selected)))
(define-fun next-r () (_ BitVec 8) (bvor released selected))
; Initialization, step preserves invariant, selected resource is exactly one owned pending bit.
(push) (assert (not (inv owned #x00))) (check-sat) (pop)
(assert (inv pending released))
(push) (assert (distinct pending #x00)) (assert (not (inv next-p next-r))) (check-sat) (pop)
(push) (assert (distinct pending #x00))
 (assert (or (= selected #x00) (distinct (bvand selected (bvsub selected #x01)) #x00)
  (distinct (bvand selected pending) selected) (distinct (bvand selected released) #x00)
  (distinct (bvand selected moved) #x00))) (check-sat) (pop)
; Strict progress and maximal selection: every remaining pending bit is older.
(push) (assert (distinct pending #x00)) (assert (not (bvult next-p selected))) (check-sat) (pop)
(push) (assert (distinct pending #x00)) (assert (not (bvult next-p pending))) (check-sat) (pop)
; Terminal partition, and identity at empty state.
(push) (assert (= pending #x00)) (assert (distinct released owned)) (check-sat) (pop)
(push) (assert (= pending #x00)) (assert (or (distinct next-p pending) (distinct next-r released))) (check-sat) (pop)
; Mutation witnesses: oldest-first, skip bookkeeping, release moved, duplicate release.
(push) (assert (distinct pending #x00))
 (define-fun oldest () (_ BitVec 8) (bvand pending (bvneg pending)))
 (assert (not (inv (bvand pending (bvnot oldest)) (bvor released oldest)))) (check-sat) (pop)
(push) (assert (distinct pending #x00)) (assert (not (inv next-p released))) (check-sat) (pop)
(push) (assert (distinct moved #x00)) (assert (not (inv pending (bvor released (newest moved))))) (check-sat) (pop)
(push) (assert (distinct released #x00)) (assert (distinct (bvand (newest released) released) #x00)) (check-sat) (pop)
