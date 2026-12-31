; Abstract normalized rotation and global victim mapping, not scheduler refinement.
; Rotation normalization assumes Euclidean remainder 0 <= r < n.
; n = number of eligible peers; bound matches at most 512 lanes.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const r Int)
(declare-const a Int)
(declare-const b Int)
(declare-const t Int)
(declare-const v Int)
(define-fun wrap ((k Int)) Int (ite (>= (+ r k) n) (- (+ r k) n) (+ r k)))
(define-fun peer ((k Int)) Int (ite (>= k t) (+ k 1) k))
(define-fun invwrap ((k Int)) Int (ite (< k r) (+ (- k r) n) (- k r)))
(define-fun invpeer ((k Int)) Int (ite (> k t) (- k 1) k))
(assert (and (<= 1 n 511) (<= 0 r) (< r n) (<= 0 a) (< a n) (<= 0 b) (< b n) (<= 0 t n)))
; Safety: range, injectivity, surjectivity and exclusion of thief.
(push)(assert (or (< (wrap a) 0) (>= (wrap a) n)))(check-sat)(pop)
(push)(assert (distinct a b))(assert (= (wrap a) (wrap b)))(check-sat)(pop)
(push)(assert (or (< (invwrap a) 0) (>= (invwrap a) n) (distinct (wrap (invwrap a)) a)))(check-sat)(pop)
(push)(assert (or (< (peer (wrap a)) 0) (> (peer (wrap a)) n) (= (peer (wrap a)) t)))(check-sat)(pop)
(push)(assert (distinct a b))(assert (= (peer (wrap a)) (peer (wrap b))))(check-sat)(pop)
(push)(assert (<= 0 v n))(assert (distinct v t))(assert (or (< (invpeer v) 0) (>= (invpeer v) n) (distinct (peer (wrap (invwrap (invpeer v)))) v)))(check-sat)(pop)
; Widen before addition: a signed int32 rotation plus rank fits int64.
(declare-const raw Int)
(push)(assert (<= (- 2147483648) raw 2147483647))(assert (or (< (+ raw a) (- 9223372036854775808)) (> (+ raw a) 9223372036854775807)))(check-sat)(pop)
; Non-vacuity: wrap, thief skip and one-peer boundary.
(push)(assert (= n 511))(assert (= r 510))(assert (= a 510))(assert (= (wrap a) 509))(check-sat)(pop)
(push)(assert (= n 2))(assert (= t 1))(assert (= (peer (wrap a)) 2))(check-sat)(pop)
(push)(assert (= n 1))(assert (= t 0))(assert (= (peer (wrap a)) 1))(check-sat)(pop)
