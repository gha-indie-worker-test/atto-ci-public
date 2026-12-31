; Mathematical integers bounded to unsigned 64-bit endpoints.
; Trusted physical root metadata; no compiler, allocator or memory-order refinement.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const na Int)
(declare-const nb Int)
(declare-const oa Int)
(declare-const ob Int)
(declare-const la Int)
(declare-const lb Int)
(declare-const p Int)
(declare-const same Bool)
(declare-const wa Bool)
(declare-const wb Bool)
(define-fun max () Int 18446744073709551615)
(define-fun valid ((base Int) (length Int)) Bool
  (and (<= 0 base) (< 0 length) (<= (+ base length) max)))
(define-fun disjoint ((x Int) (nx Int) (y Int) (ny Int)) Bool
  (or (<= (+ x nx) y) (<= (+ y ny) x)))
(define-fun contained ((n Int) (o Int) (l Int)) Bool
  (and (<= 0 o) (< 0 l) (<= l (- n o))))
(define-fun inside ((v Int) (base Int) (n Int)) Bool
  (and (<= base v) (< v (+ base n))))
(define-fun roots () Bool
  (and (valid a na) (valid b nb)
       (ite same (and (= a b) (= na nb)) (disjoint a na b nb))))
(define-fun bounds () Bool (and (contained na oa la) (contained nb ob lb)))
(define-fun admit () Bool
  (or (and (not wa) (not wb)) (not same) (disjoint oa la ob lb)))
(define-fun shared-byte () Bool
  (and (inside p (+ a oa) la) (inside p (+ b ob) lb)))
; 1: checked logical ranges map inside their root allocation.
(push)(assert roots)(assert bounds)
(assert (or (not (valid (+ a oa) la)) (< (+ a oa) a)
            (< (+ a na) (+ a oa la))))(check-sat)(pop)
; 2: any admitted write conflict has no shared physical byte.
(push)(assert roots)(assert bounds)(assert admit)(assert (or wa wb))(assert shared-byte)(check-sat)(pop)
; 3: distinct verified roots cannot overlap, even with equal local offsets.
(push)(assert roots)(assert bounds)(assert (not same))(assert shared-byte)(check-sat)(pop)
; 4: accepted read/read alias is reachable.
(push)(assert roots)(assert bounds)(assert same)(assert (not wa))(assert (not wb))(assert admit)(assert shared-byte)(check-sat)(pop)
; 5: adjacent mutable slices of the same root are reachable.
(push)(assert roots)(assert bounds)(assert same)(assert wa)(assert wb)(assert (= (+ oa la) ob))(assert admit)(check-sat)(pop)
; 6: without identity validation, different claimed roots may alias physically.
(push)(assert (valid a na))(assert (valid b nb))(assert bounds)(assert (not same))(assert wa)(assert admit)(assert shared-byte)(check-sat)(pop)
; 7: without per-slice bounds, a slice can cross into a separate allocation.
(push)(assert roots)(assert (not same))(assert (valid (+ a oa) la))(assert (<= 0 oa))(assert (contained nb ob lb))(assert wa)(assert admit)(assert shared-byte)(check-sat)(pop)
; 8: naive modular endpoint check can admit a wrapped extent.
(push)(assert (<= 0 oa max))(assert (<= 1 la max))(assert (<= 0 na max))
(assert (> (+ oa la) max))(assert (<= (- (+ oa la) (+ max 1)) na))(check-sat)(pop)
