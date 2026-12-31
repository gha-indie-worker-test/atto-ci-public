; Abstract positive signed-i64 allocator, no wrap, sentinel MAX.
; The atomic CAS linearization is assumed, not proved by this arithmetic model.
(set-logic QF_LIA)
(define-fun MAX () Int 9223372036854775807)
(declare-const next Int)
(declare-const prior Int)
(declare-const later Int)
(declare-const valid-request Bool)
(assert (and (<= 2 next) (<= next MAX)))
(define-fun mint () Bool (and valid-request (< next MAX)))
(define-fun next-after () Int (ite mint (+ next 1) next))
; Successful allocation preserves range and advances strictly.
(push)(assert mint)(assert (not (and (<= 2 next) (< next next-after) (<= next-after MAX))))(check-sat)(pop)
; Every previously allocated ID is strictly below the next fresh ID.
(push)(assert mint)(assert (and (<= 2 prior) (< prior next)))(assert (= prior next))(check-sat)(pop)
; Any later legal allocation, including interleaved ordinary attach, differs.
(push)(assert mint)(assert (and (<= next-after later) (< later MAX)))(assert (= next later))(check-sat)(pop)
; Sentinel never allocates or moves.
(push)(assert (= next MAX))(assert (or mint (distinct next-after MAX)))(check-sat)(pop)
; Failed preflight cannot burn an identity.
(push)(assert (not valid-request))(assert (or mint (distinct next-after next)))(check-sat)(pop)
; Nonvacuity for last legal identity and exhaustion.
(push)(assert valid-request)(assert (= next (- MAX 1)))(assert mint)(check-sat)(pop)
(push)(assert (= next MAX))(assert (not mint))(check-sat)(pop)
; Mutant controls: sentinel allocation, reset-on-discard, stale CAS reuse.
(push)(assert valid-request)(assert (= next MAX))(assert (> (+ next 1) MAX))(check-sat)(pop)
(push)(assert mint)(assert (< next next-after))(assert (= prior next))(assert (< prior next-after))(check-sat)(pop)
(push)(assert mint)(assert (= later next))(assert (< later next-after))(check-sat)(pop)
