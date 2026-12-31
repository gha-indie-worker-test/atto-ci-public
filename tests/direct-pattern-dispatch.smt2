; Abstract dispatch transition: 0 scanning, 1 selected, 2 failed, 3 exhausted.
; One step represents one reached arm; subject evaluation precedes this machine.
(set-logic QF_LIA)
(declare-const state Int)
(declare-const i Int)
(declare-const n Int)
(declare-const index-ok Bool)
(declare-const family-ok Bool)
(declare-const tag-ok Bool)
(declare-const needs-payload Bool)
(declare-const payload-ok Bool)
(declare-const guard-ok Bool)
(declare-const prefix-clear Bool)
(define-fun running () Bool (= state 0))
(define-fun reached () Bool (and running (< i n)))
(define-fun project () Bool (and reached index-ok family-ok tag-ok needs-payload))
(define-fun matched () Bool (and reached index-ok family-ok tag-ok (or (not needs-payload) payload-ok)))
(define-fun guard-called () Bool matched)
(define-fun selected () Bool (and guard-called guard-ok))
(define-fun failed () Bool (and reached (not index-ok)))
(define-fun next-state () Int (ite (not running) state (ite (= i n) 3 (ite failed 2 (ite selected 1 0)))))
(define-fun next-i () Int (ite (and reached (not failed) (not selected)) (+ i 1) i))
(define-fun next-prefix-clear () Bool (and prefix-clear (or (not reached) (and (not failed) (not selected)))))
(assert (and (<= 0 state) (<= state 3) (<= 0 i) (<= i n) (=> running prefix-clear)))
; No projection before nominal family/tag validation.
(push)(assert (and project (or (not family-ok) (not tag-ok))))(check-sat)(pop)
; A discard never projects.
(push)(assert (and project (not needs-payload)))(check-sat)(pop)
; No guard on a nonmatch.
(push)(assert (and guard-called (or (not index-ok) (not family-ok) (not tag-ok) (and needs-payload (not payload-ok)))))(check-sat)(pop)
; Index failure is terminal and cannot select or advance.
(push)(assert (and failed (or (not (= next-state 2)) selected (not (= next-i i)))))(check-sat)(pop)
; Terminal states stutter, perform no work.
(push)(assert (and (not running) (or reached project guard-called selected (not (= next-state state)) (not (= next-i i)))))(check-sat)(pop)
; Selection implies all preceding arms were unsuccessful and error-free.
(push)(assert (and selected (or (not prefix-clear) (not (= next-state 1)) (not (= next-i i)))))(check-sat)(pop)
; Continue preserves index range and prefix invariant (inductive step).
(push)(assert (and (= next-state 0) (or (not next-prefix-clear) (< next-i 0) (> next-i n) (not (= next-i (+ i 1))))))(check-sat)(pop)
; Exhaustion only after all prior arms are unsuccessful and error-free.
(push)(assert (and running (= next-state 3) (or (not (= i n)) (not prefix-clear))))(check-sat)(pop)
; Progress measure decreases on every continuing step.
(push)(assert (and running (= next-state 0) (not (< (- n next-i) (- n i)))))(check-sat)(pop)
; Counterexamples to weakened gates.
(push)(assert (and reached index-ok tag-ok needs-payload (not family-ok)))(check-sat)(pop)
(push)(assert (and reached index-ok family-ok tag-ok (not needs-payload)))(check-sat)(pop)
(push)(assert (and reached (not index-ok) (= (+ i 1) n)))(check-sat)(pop)
(push)(assert (and reached index-ok family-ok tag-ok needs-payload (not payload-ok) guard-ok))(check-sat)(pop)
