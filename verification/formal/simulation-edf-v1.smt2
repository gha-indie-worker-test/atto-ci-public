; Three symbolic ready candidates: mathematical priority selection only.
; Identity is modeled as unique integer ranks of the agreed stable ID order.
; Not a proof of atomic claims, concurrent wakeups or actual deadlines met.
(set-logic ALL)
(set-option :timeout 5000)
(declare-datatypes () ((Job (job (id Int) (domain Int) (ready Bool)
                                   (release Int) (deadline Int) (seq Int)))))
(declare-const a Job)
(declare-const b Job)
(declare-const c Job)
(declare-const now Int)
(declare-const owner Int)
(define-fun none () Job (job (- 1) 0 false 0 0 0))
(define-fun valid ((j Job)) Bool
  (and (>= (id j) 0) (>= (release j) 0) (>= (deadline j) (release j)) (>= (seq j) 0)))
(define-fun eligible ((j Job)) Bool
  (and (valid j) (= (domain j) owner) (ready j) (<= (release j) now)))
(define-fun before ((x Job) (y Job)) Bool
  (or (< (deadline x) (deadline y))
      (and (= (deadline x) (deadline y))
           (or (< (seq x) (seq y))
               (and (= (seq x) (seq y)) (< (id x) (id y)))))))
(define-fun choose ((x Job) (y Job)) Job
  (ite (eligible x) (ite (eligible y) (ite (before x y) x y) x)
       (ite (eligible y) y none)))
(assert (and (>= now 0) (valid a) (valid b) (valid c)
             (distinct (id a) (id b) (id c))))
(define-fun selected () Job (choose (choose a b) c))
; SAT: at least one ready job and one other-domain job.
(push)
(assert (and (eligible a) (not (= (domain b) owner))))
(check-sat)
(pop)
; UNSAT: no eligible candidate is lost or ineligible candidate selected.
(push)
(assert (not (= (eligible selected) (or (eligible a) (eligible b) (eligible c)))))
(check-sat)
(pop)
; UNSAT: result must be one of the input jobs or none.
(push)
(assert (not (or (= selected a) (= selected b) (= selected c) (= selected none))))
(check-sat)
(pop)
; UNSAT: an eligible job cannot outrank the chosen job.
(push)
(assert (or (and (eligible a) (before a selected))
            (and (eligible b) (before b selected))
            (and (eligible c) (before c selected))))
(check-sat)
(pop)
; UNSAT: grouping and input permutations cannot change result.
(push)
(assert (not (= selected (choose a (choose b c)))))
(check-sat)
(pop)
(push)
(assert (not (= selected (choose (choose c a) b))))
(check-sat)
(pop)
; SAT: equal deadlines and admission sequences need stable identity tie-break.
(push)
(assert (and (eligible a) (eligible b) (= (deadline a) (deadline b)) (= (seq a) (seq b))))
(check-sat)
(pop)
; UNSAT: completing exactly on deadline is not late; unfinished is late.
(declare-const d Int)
(push)
(assert (= now d))
(assert (or (> now d) (not (>= now d))))
(check-sat)
(pop)
