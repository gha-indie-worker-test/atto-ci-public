; Inductive scalar bump profile, arbitrary operation sequences.
; Metadata Int model; i64 index narrowing proved separately in #1107.
(set-logic QF_LIA)
(declare-const l Int)
(declare-const c Int)
(declare-const b Int)
(declare-const u Int)
(declare-const q Int)
(declare-const i Int)
(declare-const op Int)
(define-fun cap ((x Int)) Bool (or (= x 1) (= x 2) (= x 4) (= x 8) (= x 16)))
(define-fun inv ((ll Int)(cc Int)(bb Int)(uu Int)) Bool
 (and (cap cc) (<= 0 ll cc) (= bb (- cc 1)) (= uu (- (* 2 cc) 1)) (<= (* 8 uu) q) (<= 8 q 248)))
(assert (inv l c b u))
(assert (<= 0 op 3))
; 0 append, 1 get, 2 set, 3 size. Denial is unchanged metadata at operation boundary.
(define-fun grow () Bool (and (= op 0) (= l c)))
(define-fun grow-ok () Bool (and (< c 16) (<= (* 8 (+ u (* 2 c))) q)))
(define-fun admit () Bool (ite (= op 0) (or (< l c) grow-ok) (ite (= op 3) true (<= 0 i (- l 1)))))
(define-fun relocate () Bool (and grow grow-ok))
(define-fun nl () Int (ite (and (= op 0) admit) (+ l 1) l))
(define-fun nc () Int (ite relocate (* 2 c) c))
(define-fun nb () Int (ite relocate u b))
(define-fun nu () Int (ite relocate (+ u (* 2 c)) u))
; inductive preservation
(push)(assert (not (inv nl nc nb nu)))(check-sat)(pop)
; denial atomicity
(push)(assert (not admit))(assert (or (distinct nl l)(distinct nc c)(distinct nb b)(distinct nu u)))(check-sat)(pop)
; append slot in new allocation and backing
(push)(assert (and (= op 0) admit))(assert (not (and (<= nb (+ nb l)) (< (+ nb l) (+ nb nc)) (< (+ nb l) 31))))(check-sat)(pop)
; disjoint relocation, bounded old initialized cells
(push)(assert relocate)(assert (not (and (= (+ b c) nb) (<= (+ nb nc) 31) (= l c))))(check-sat)(pop)
; indexed access inside live range
(push)(assert (and (or (= op 1) (= op 2)) admit))(assert (not (and (<= b (+ b i)) (< (+ b i) (+ b l)) (< (+ b i) 31))))(check-sat)(pop)
; monotonic cumulative charge
(push)(assert (< nu u))(check-sat)(pop)
; exact budget boundary admitted
(push)(assert (and grow (= c 8) (= q 248) admit relocate))(check-sat)(pop)
; maximum denied
(push)(assert (and grow (= c 16) (not admit)))(check-sat)(pop)
; signed negative access denied
(push)(assert (and (= op 2) (= i -1) (not admit)))(check-sat)(pop)
; weakened old-cap refund violates new invariant
(push)(assert relocate)(assert (not (inv nl nc nb (- nu c))))(check-sat)(pop)
; weakened <= to < wrongly denies exact boundary
(push)(assert (and grow (< c 16) (= (* 8 (+ u (* 2 c))) q) admit))(check-sat)(pop)
; weakened index upper inclusive allows spare-slot access
(push)(assert (and (= op 2) (= i l) (< l c) (<= 0 i l) (not admit)))(check-sat)(pop)
