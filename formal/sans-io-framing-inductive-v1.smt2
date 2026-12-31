; Abstract single-byte framing transition; arbitrary positive maximum M.
; 0=open, 1=invalid, 2=cancelled, 3=closed, 4=truncated.
; need=0 means idle; held counts retained payload bytes, not output storage.
; event 0=byte, 1=cancel, 2=eof. Mathematical integers, not machine arithmetic.
(set-logic QF_LIA)
(declare-const M Int)
(declare-const p Int)
(declare-const need Int)
(declare-const held Int)
(declare-const event Int)
(declare-const b Int)
(define-fun inv ((q Int) (n Int) (h Int)) Bool
  (and (<= 0 q) (<= q 4) (<= 0 n) (<= n M) (<= 0 h)
       (ite (and (= q 0) (> n 0)) (< h n) (and (= n 0) (= h 0)))))
(assert (> M 0))
(assert (inv p need held))
(assert (and (<= 0 event) (<= event 2) (<= 0 b)))
(define-fun feed () Bool (and (= p 0) (= event 0)))
(define-fun header () Bool (and feed (= need 0)))
(define-fun payload () Bool (and feed (> need 0)))
(define-fun bad () Bool (and header (> b M)))
(define-fun done () Bool (and payload (= (+ held 1) need)))
(define-fun emit () Bool (or (and header (= b 0)) done))
(define-fun q2 () Int
  (ite (distinct p 0) p (ite (= event 1) 2 (ite (= event 2) (ite (= need 0) 3 4) (ite bad 1 0)))))
(define-fun n2 () Int
  (ite (distinct q2 0) 0 (ite header b (ite done 0 need))))
(define-fun h2 () Int
  (ite (and payload (not done)) (+ held 1) 0))
; Initialization and inductive safety, for arbitrary transition count.
(push)(assert (not (inv 0 0 0)))(check-sat)(pop)
(push)(assert (not (inv q2 n2 h2)))(check-sat)(pop)
(push)(assert (> h2 M))(check-sat)(pop)
; Terminal absorption and no output after terminal state.
(push)(assert (distinct p 0))(assert (or (distinct q2 p) (distinct n2 need) (distinct h2 held) emit))(check-sat)(pop)
; Cancellation and EOF clear partial storage; no frame is emitted.
(push)(assert (and (= p 0) (= event 1)))(assert (or (distinct q2 2) (distinct n2 0) (distinct h2 0) emit))(check-sat)(pop)
(push)(assert (and (= p 0) (= event 2)))(assert (or (distinct q2 (ite (= need 0) 3 4)) (distinct n2 0) (distinct h2 0) emit))(check-sat)(pop)
; Oversized header cannot admit payload or emit a frame.
(push)(assert bad)(assert (or (distinct q2 1) (distinct n2 0) (distinct h2 0) emit))(check-sat)(pop)
; A complete frame releases the retained bytes exactly once at its last byte.
(push)(assert done)(assert (or (not emit) (distinct q2 0) (distinct n2 0) (distinct h2 0)))(check-sat)(pop)
(push)(assert (and payload (not done)))(assert (or emit (distinct n2 need) (distinct h2 (+ held 1))))(check-sat)(pop)
; Nonvacuity: real positive and negative transitions are reachable in the abstraction.
(push)(assert header)(assert (= b 0))(assert emit)(check-sat)(pop)
(push)(assert done)(check-sat)(pop)
(push)(assert bad)(check-sat)(pop)
(push)(assert (= q2 4))(assert (= p 0))(check-sat)(pop)
; Mutation witnesses: removing the size guard and clearing rule would violate safety.
(push)(assert bad)(assert (not (inv 0 b 0)))(check-sat)(pop)
(push)(assert (and (= p 0) (= event 1) (> held 0)))(assert (not (inv 2 need held)))(check-sat)(pop)
