; Abstract bounded staged projection, not concrete compiler refinement.
(set-logic QF_AUFLIA)
(declare-const wanted (Array Int Int))
(declare-const stage (Array Int Int))
(declare-const valid (Array Int Bool))
(declare-const cursor Int)
(declare-const width Int)
(declare-const failed Bool)
(declare-const i Int)
(define-fun zero () (Array Int Int) ((as const (Array Int Int)) 0))
(assert (<= 1 width 16))
(assert (<= 0 cursor width))
; Inductive prefix invariant, instantiated at arbitrary observed index.
(assert (=> (and (<= 0 i) (< i cursor)) (= (select stage i) (select wanted i))))
(assert (=> (and (<= 0 i) (< i cursor) (not failed)) (select valid i)))
(define-fun advance () Bool (and (not failed) (< cursor width) (select valid cursor)))
(define-fun reject () Bool (and (not failed) (< cursor width) (not (select valid cursor))))
(define-fun cursor-next () Int (+ cursor (ite advance 1 0)))
(define-fun stage-next () (Array Int Int) (ite advance (store stage cursor (select wanted cursor)) stage))
(define-fun failed-next () Bool (or failed reject))
(define-fun published () Bool (and (not failed-next) (= cursor-next width)))
(define-fun result () (Array Int Int) (ite published stage-next zero))
; 1: prefix values preserved inductively.
(push) (assert (<= 0 i)) (assert (< i cursor-next)) (assert (distinct (select stage-next i) (select wanted i))) (check-sat) (pop)
; 2: prefix validity preserved while not failed.
(push) (assert (<= 0 i)) (assert (< i cursor-next)) (assert (not failed-next)) (assert (not (select valid i))) (check-sat) (pop)
; 3: rejecting any field cannot publish staged values.
(push) (assert reject) (assert (or published (distinct (select result i) 0))) (check-sat) (pop)
; 4: prior failure remains terminal and result zero.
(push) (assert failed) (assert (or (not failed-next) published (distinct (select result i) 0))) (check-sat) (pop)
; 5: incomplete projection cannot publish.
(push) (assert (< cursor-next width)) (assert (or published (distinct (select result i) 0))) (check-sat) (pop)
; 6: published field in required order equals expected value.
(push) (assert published) (assert (<= 0 i)) (assert (< i width)) (assert (distinct (select result i) (select wanted i))) (check-sat) (pop)
; 7: published required field has validated successfully.
(push) (assert published) (assert (<= 0 i)) (assert (< i width)) (assert (not (select valid i))) (check-sat) (pop)
; 8: rejected last field cannot change cursor or make partial success.
(push) (assert (= cursor (- width 1))) (assert reject) (assert (or (distinct cursor-next cursor) published)) (check-sat) (pop)
; 9: valid final field can publish full width.
(push) (assert (= width 16)) (assert (= cursor 15)) (assert advance) (assert published) (check-sat) (pop)
; 10: late rejection with staged nonzero data can occur.
(push) (assert (= width 16)) (assert (= cursor 15)) (assert reject) (assert (= i 0)) (assert (distinct (select stage i) 0)) (check-sat) (pop)
; 11: mutant returning stage on failure leaks earlier values.
(push) (assert (= width 16)) (assert (= cursor 15)) (assert reject) (assert (= i 0)) (assert (distinct (select stage-next i) (select result i))) (check-sat) (pop)
