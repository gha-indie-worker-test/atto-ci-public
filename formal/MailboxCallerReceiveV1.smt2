; Serialized head-only caller-owned receive. Disjoint caller/backing storage.
; Abstract values and accounting, not concrete C# refinement or allocation theorem.
(set-logic QF_AUFLIA)
(declare-const kind Int)
(declare-const len Int)
(declare-const capacity Int)
(declare-const queued Int)
(declare-const count Int)
(declare-const closed Bool)
(declare-const src (Array Int Int))
(declare-const dst (Array Int Int))
(declare-const i Int)
; kind: empty FIFO=0, managed DATA=1, native DATA=2, CONTROL=3.
(assert (and (<= 0 kind 3) (<= 0 len 4096) (>= capacity 0)
             (>= queued len) (>= count 0) (= (= kind 0) (= count 0))
             (=> (or (= kind 0) (= kind 3)) (= len 0))))
(define-fun accept () Bool (and (not closed) (or (= kind 1) (= kind 2)) (<= len capacity)))
(define-fun written () Int (ite accept len 0))
(define-fun count-next () Int (- count (ite accept 1 0)))
(define-fun queued-next () Int (- queued written))
(define-fun byte-next ((j Int)) Int (ite (and accept (<= 0 j) (< j len)) (select src j) (select dst j)))
(define-fun refunds () Int (ite (and accept (= kind 2)) 1 0))
; 1: rejected receive preserves all caller bytes and accounting.
(push) (assert (not accept)) (assert (or (distinct (byte-next i) (select dst i)) (distinct count-next count) (distinct queued-next queued) (distinct refunds 0))) (check-sat) (pop)
; 2: caller tail is unchanged on success.
(push) (assert accept) (assert (>= i len)) (assert (distinct (byte-next i) (select dst i))) (check-sat) (pop)
; 3: accepted prefix equals the owned snapshot.
(push) (assert accept) (assert (<= 0 i)) (assert (< i len)) (assert (distinct (byte-next i) (select src i))) (check-sat) (pop)
; 4: short destinations cannot consume DATA.
(push) (assert (< capacity len)) (assert accept) (check-sat) (pop)
; 5: CONTROL cannot be consumed by this API.
(push) (assert (= kind 3)) (assert accept) (check-sat) (pop)
; 6: successful receive consumes exactly one entry and refunds exact bytes.
(push) (assert accept) (assert (or (distinct count-next (- count 1)) (distinct queued-next (- queued len)))) (check-sat) (pop)
; 7: accounting never underflows.
(push) (assert (or (< count-next 0) (< queued-next 0))) (check-sat) (pop)
; 8: native consumption releases exactly one lease, managed never does.
(push) (assert accept) (assert (distinct refunds (ite (= kind 2) 1 0))) (check-sat) (pop)
; 9: zero-byte DATA can be consumed; 10: short-buffer denial is feasible.
(push) (assert (= kind 1)) (assert (= len 0)) (assert (= capacity 0)) (assert accept) (check-sat) (pop)
(push) (assert (= kind 2)) (assert (> len capacity)) (assert (not accept)) (check-sat) (pop)
; 11: mutant consumes on short buffer; 12: mutant overwrites caller tail.
(push) (assert (= kind 2)) (assert (> len capacity)) (assert (not accept)) (assert (distinct (- count 1) count-next)) (check-sat) (pop)
(push) (assert accept) (assert (= i len)) (assert (< i capacity)) (assert (distinct (select src i) (byte-next i))) (check-sat) (pop)
