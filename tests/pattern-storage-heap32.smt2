; Proposed descriptor storage arithmetic, mathematical integers; no allocator refinement.
(set-logic QF_LIA)
(declare-const b Int)
(declare-const extent Int)
(declare-const n Int)
(declare-const i Int)
(declare-const j Int)
(declare-const budget Int)
(declare-const charged Int)
(declare-const frame Int)
(declare-const word Int)
; Model a candidate fixed 16-byte inline descriptor slot; not a frozen ABI.
(define-fun cap () Int 4294967296)
(define-fun slot ((k Int)) Int (+ b (* 16 k)))
(define-fun valid () Bool (and (<= 0 b) (= (mod b 8) 0) (<= 0 n) (= extent (* 16 n)) (<= (+ b extent) cap)))
(define-fun in-range ((k Int)) Bool (and (<= 0 k) (< k n)))
; A checked element lies wholly within its backing extent and byte domain.
(push)(assert valid)(assert (in-range i))(assert (or (< (slot i) b) (> (+ (slot i) 16) (+ b extent)) (>= (slot i) cap)))(check-sat)(pop)
; Distinct indices are nonoverlapping.
(push)(assert valid)(assert (in-range i))(assert (in-range j))(assert (< i j))(assert (> (+ (slot i) 16) (slot j)))(check-sat)(pop)
; Every admitted aligned slot start round trips via Offset32, nonzero and fitting u32.
(push)(assert valid)(assert (in-range i))(assert (= word (+ (div (slot i) 8) 1)))(assert (or (< word 1) (> word 4294967295) (not (= (* (- word 1) 8) (slot i)))))(check-sat)(pop)
; Empty backing never admits an index.
(push)(assert valid)(assert (= n 0))(assert (in-range i))(check-sat)(pop)
; Exact upper boundary: exclusive end may equal 2^32 but the start must fit u32.
(push)(assert valid)(assert (in-range i))(assert (> (slot i) 4294967295))(check-sat)(pop)
; Checked reservation, including suspended frames, preserves aggregate budget.
(push)(assert (and (<= 0 charged budget cap) (<= 0 frame) (<= frame (- budget charged))))(assert (or (< (+ charged frame) 0) (> (+ charged frame) budget)))(check-sat)(pop)
; Refund of one already charged reservation preserves bounds.
(push)(assert (and (<= 0 charged budget cap) (<= 0 frame charged)))(assert (or (< (- charged frame) 0) (> (- charged frame) budget)))(check-sat)(pop)
; Weakened controls: no index check; no alignment; narrow exclusive end; omit parked bytes.
(push)(assert valid)(assert (= i n))(assert (> (+ (slot i) 16) (+ b extent)))(check-sat)(pop)
(push)(assert (and (<= 0 b) (< b cap) (not (= (mod b 8) 0))))(assert (not (= (* (div b 8) 8) b)))(check-sat)(pop)
(push)(assert valid)(assert (> n 0))(assert (= (+ b extent) cap))(check-sat)(pop)
(push)(assert (and (<= 0 charged budget cap) (< 0 frame) (<= frame charged) (<= frame (- budget (- charged frame)))))(assert (> (+ charged frame) budget))(check-sat)(pop)
