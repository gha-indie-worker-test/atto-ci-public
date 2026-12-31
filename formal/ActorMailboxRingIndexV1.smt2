; MODEL_ONLY: fixed-capacity ring mapping over arbitrary bounded slot counts.
(set-logic QF_LIA)
(declare-const s Int)
(declare-const h Int)
(declare-const c Int)
(declare-const i Int)
(declare-const j Int)
(define-fun idx ((head Int) (offset Int)) Int
  (ite (>= (+ head offset) s) (- (+ head offset) s) (+ head offset)))
(define-fun valid () Bool (and (<= 1 s 4096) (<= 0 h) (< h s) (<= 0 c s)))
(define-fun live ((k Int)) Bool (and (<= 0 k) (< k c)))
(define-fun push () Bool (< c s))
(define-fun pop () Bool (> c 0))
(define-fun h2 () Int (idx h 1))
(assert valid)
; Base state is within bounds (empty, head zero).
(push)(assert (not (and (<= 0 0) (< 0 s) (<= 0 0 s))))(check-sat)(pop)
; Every live index is in bounds and distinct for different offsets.
(push)(assert (live i))(assert (not (and (<= 0 (idx h i)) (< (idx h i) s))))(check-sat)(pop)
(push)(assert (live i))(assert (live j))(assert (distinct i j))(assert (= (idx h i) (idx h j)))(check-sat)(pop)
; Push has a free valid tail index and preserves all previous indices.
(push)(assert push)(assert (not (and (<= 0 (idx h c)) (< (idx h c) s) (<= (+ c 1) s))))(check-sat)(pop)
(push)(assert push)(assert (live i))(assert (= (idx h c) (idx h i)))(check-sat)(pop)
; Pop keeps the new head and count in bounds. Remaining order is unchanged.
(push)(assert pop)(assert (not (and (<= 0 h2) (< h2 s) (<= 0 (- c 1) s))))(check-sat)(pop)
(push)(assert pop)(assert (<= 0 i))(assert (< i (- c 1)))(assert (distinct (idx h2 i) (idx h (+ i 1))))(check-sat)(pop)
; Clearing the old head cannot clear any retained element.
(push)(assert pop)(assert (<= 0 i))(assert (< i (- c 1)))(assert (= h (idx h2 i)))(check-sat)(pop)
; Maximum intermediate index fits even signed 32-bit arithmetic.
(push)(assert (<= 0 i s))(assert (> (+ h i) 8191))(check-sat)(pop)
; Full ring has tail at head; push guard is therefore necessary.
(push)(assert (= c s))(assert (distinct (idx h c) h))(check-sat)(pop)
; Witnesses for singleton, odd capacity, maximum wrap and negative controls.
(push)(assert (= s 1))(assert pop)(assert (= h2 0))(check-sat)(pop)
(push)(assert (= s 3))(assert (= h 2))(assert (= c 2))(assert (= (idx h c) 1))(check-sat)(pop)
(push)(assert (= s 4096))(assert (= h 4095))(assert (= c 4096))(assert (= h2 0))(check-sat)(pop)
(push)(assert (= c s))(assert (= (idx h c) h))(check-sat)(pop)
(push)(assert push)(assert (>= (+ h c) s))(assert (>= (+ h c) s))(check-sat)(pop)
(push)(assert pop)(assert (> c 1))(assert (= (idx h 0) h))(assert (distinct (idx h 0) (idx h 1)))(check-sat)(pop)
