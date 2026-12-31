; MODEL_ONLY: serialized strong/weak lifetime for one allocated control block.
; Weak references may outlive State; backing allocator must outlive the block.
(set-logic QF_LIA)
(declare-const owner Bool)
(declare-const closed Bool)
(declare-const e Int)
(declare-const w Int)
(declare-const op Int)
(assert (and (>= e 0) (>= w 0) (=> (not owner) closed)))
(define-fun strong () Bool (or owner (> e 0)))
(define-fun allocated () Bool (or strong (> w 0)))
; 0 retain execution; 1 release execution; 2 STOP; 3 destroy owner;
; 4 copy a weak receipt; 5 drop a weak receipt; 6 issue a weak receipt.
(define-fun retain () Bool (and (= op 0) owner (not closed)))
(define-fun release () Bool (and (= op 1) (> e 0)))
(define-fun stop () Bool (and (= op 2) owner (not closed)))
(define-fun destroy () Bool (and (= op 3) owner))
(define-fun copy () Bool (and (= op 4) (> w 0)))
(define-fun drop () Bool (and (= op 5) (> w 0)))
(define-fun issue () Bool (and (= op 6) owner (not closed)))
(define-fun no () Bool (and owner (not destroy)))
(define-fun nc () Bool (or closed stop destroy))
(define-fun ne () Int (ite retain (+ e 1) (ite release (- e 1) e)))
(define-fun nw () Int (ite (or copy issue) (+ w 1) (ite drop (- w 1) w)))
(define-fun ns () Bool (or no (> ne 0)))
(define-fun na () Bool (or ns (> nw 0)))
; 1-8: inductive bounds, STOP/destroy preserve execution, live references pin,
; terminal reclamation cannot resurrect, release and weak drop are independent.
(push)(assert (or (< ne 0) (< nw 0) (and (not no) (not nc))))(check-sat)(pop)
(push)(assert (or stop destroy))(assert (distinct ne e))(check-sat)(pop)
(push)(assert (and (> ne 0) (not na)))(check-sat)(pop)
(push)(assert (and (> nw 0) (not na)))(check-sat)(pop)
(push)(assert (not allocated))(assert na)(check-sat)(pop)
(push)(assert release)(assert (distinct nw w))(check-sat)(pop)
(push)(assert drop)(assert (distinct ne e))(check-sat)(pop)
(push)(assert (and (not no) (= ne 0) (= nw 0) na))(check-sat)(pop)
; 9-12: last execution retires with weak refs live, last weak drop frees,
; owner destruction retains execution, copy of weak receipt after owner death.
(push)(assert (not owner))(assert (= e 1))(assert (> w 0))(assert release)(assert (and (not ns) na))(check-sat)(pop)
(push)(assert (not owner))(assert (= e 0))(assert (= w 1))(assert drop)(assert (not na))(check-sat)(pop)
(push)(assert destroy)(assert (> e 0))(assert (and (not no) ns na))(check-sat)(pop)
(push)(assert (not owner))(assert (= e 0))(assert copy)(assert (and (not ns) na))(check-sat)(pop)
