; Typed Boolean scalar-locals storage contract for the bounded Wasm profile.
; Slots: selector 0 (i64), cells 1..n (i32), checked index n+1 (i64),
; Boolean swap scratch n+2 (i32). This is a logical payload model, not
; a physical stack layout or complete compiler refinement proof.
(set-logic ALL)
(declare-const n Int)
(declare-const j Int)
(declare-const pass Int)
(define-fun valid () Bool (and (<= 1 n) (<= n 16)))
(define-fun pair () Bool (and valid (<= 1 pass) (< pass n) (<= 0 j) (< j (- n pass))))
(define-fun left () Int (+ j 1))
(define-fun right () Int (+ j 2))
(define-fun index () Int (+ n 1))
(define-fun swap () Int (+ n 2))
; Every adjacent pair lies within the admitted Boolean cell domain.
(push)
(assert pair)
(assert (not (and (<= 1 left) (< left right) (<= right n))))
(check-sat)
(pop)
; Distinct typed scratch slots cannot overlap the selector or pair.
(push)
(assert pair)
(assert (not (distinct 0 left right index swap)))
(check-sat)
(pop)
; The highest local index is exactly the swap scratch, below local count.
(push)
(assert valid)
(assert (not (and (< n index) (< index swap) (< swap (+ n 3)))))
(check-sat)
(pop)
; Conservative logical admission budget remains valid for typed locals.
(push)
(assert valid)
(assert (> (+ 8 (* 4 n) 8 4) 144))
(check-sat)
(pop)
; Full-width signed index admission ensures lossless narrowing to i32.
(declare-const raw (_ BitVec 64))
(define-fun admitted () Bool (and (bvsge raw (_ bv0 64)) (bvslt raw (_ bv16 64))))
(push)
(assert admitted)
(assert (distinct ((_ zero_extend 32) ((_ extract 31 0) raw)) raw))
(check-sat)
(pop)
; Mutant: use the last cell as swap scratch, aliasing a real pair.
(push)
(assert pair)
(assert (= right n))
(check-sat)
(pop)
; Mutant: truncate before checking, accepting a non-admitted i64 index.
(push)
(assert (not admitted))
(assert (bvult ((_ extract 31 0) raw) (_ bv16 32)))
(check-sat)
(pop)
