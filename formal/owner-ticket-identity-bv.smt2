; HOST_ONLY: 64-bit identity arithmetic and serialized ticket matching.
; Trusted scalar provenance, distinct allocated owner IDs and physical return are assumptions.
(set-logic QF_BV)
(define-sort U () (_ BitVec 64))
(define-fun zero () U #x0000000000000000)
(define-fun one () U #x0000000000000001)
(define-fun max () U #xffffffffffffffff)
(define-fun inc ((x U)) U (bvadd x one))
(define-fun match-work ((o U)(g U)(i (_ BitVec 1))(s U)
                        (to U)(tg U)(ti (_ BitVec 1))(ts U)) Bool
  (and (distinct s zero) (= o to) (= g tg) (= i ti) (= s ts)))
(define-fun match-retire ((o U)(g U)(p (_ BitVec 2))(to U)(tg U)) Bool
  (and (= p #b10) (= o to) (= g tg)))
(declare-const o U)
(declare-const g U)
(declare-const s U)
(declare-const i (_ BitVec 1))
(declare-const other U)
(declare-const prior U)
(assert (distinct o zero))
(assert (distinct g zero))
(assert (distinct s zero))
; Nonwrapping successor is strictly greater and nonzero, even across signed boundary.
(push)(assert (distinct g max))(assert (not (and (bvugt (inc g) g) (distinct (inc g) zero))))(check-sat)(pop)
(push)(assert (distinct s max))(assert (not (and (bvugt (inc s) s) (distinct (inc s) zero))))(check-sat)(pop)
(push)(assert (distinct o max))(assert (not (and (bvugt (inc o) o) (distinct (inc o) zero))))(check-sat)(pop)
; Older serials and earlier incarnations cannot match current active work.
(push)(assert (bvult prior s))(assert (match-work o g i s o g i prior))(check-sat)(pop)
(push)(assert (bvult prior g))(assert (match-work o g i s o prior i s))(check-sat)(pop)
; Distinct owner and slot identity must be checked independently.
(push)(assert (distinct other o))(assert (match-work o g i s other g i s))(check-sat)(pop)
(push)(assert (match-work o g i s o g (bvnot i) s))(check-sat)(pop)
; Returned/inactive slot has no accepting work token, including zero.
(push)(assert (match-work o g i zero o g i zero))(check-sat)(pop)
; Exactly-once publication: phase 3 cannot publish, even with same ticket.
(push)(assert (match-retire o g #b11 o g))(check-sat)(pop)
(push)(assert (distinct other o))(assert (match-retire o g #b10 other g))(check-sat)(pop)
(push)(assert (bvult prior g))(assert (match-retire o g #b10 o prior))(check-sat)(pop)
; Exhausted owner, incarnation or serial must refuse successor.
(define-fun advance-enabled ((x U)) Bool (distinct x max))
(push)(assert (advance-enabled max))(check-sat)(pop)
; Reset serial on next generation does not revive old ticket.
(push)(assert (distinct g max))(assert (match-work o (inc g) i one o g i one))(check-sat)(pop)
; Controls: missing owner, generation or serial check; wrap and duplicate publication.
(define-fun omit-owner ((g1 U)(s1 U)(g2 U)(s2 U)) Bool
  (and (distinct s1 zero) (= g1 g2) (= s1 s2)))
(define-fun omit-generation ((o1 U)(s1 U)(o2 U)(s2 U)) Bool
  (and (distinct s1 zero) (= o1 o2) (= s1 s2)))
(define-fun omit-serial ((o1 U)(g1 U)(s1 U)(o2 U)(g2 U)) Bool
  (and (distinct s1 zero) (= o1 o2) (= g1 g2)))
(define-fun omit-phase ((o1 U)(g1 U)(o2 U)(g2 U)) Bool
  (and (= o1 o2) (= g1 g2)))
(push)(assert (distinct other o))(assert (omit-owner g s g s))(assert (not (match-work o g i s other g i s)))(check-sat)(pop)
(push)(assert (bvult prior g))(assert (omit-generation o s o s))(assert (not (match-work o g i s o prior i s)))(check-sat)(pop)
(push)(assert (bvult prior s))(assert (distinct prior zero))(assert (omit-serial o g s o g))(assert (not (match-work o g i s o g i prior)))(check-sat)(pop)
(push)(assert (= (inc max) zero))(check-sat)(pop)
(push)(assert (omit-phase o g o g))(assert (not (match-retire o g #b11 o g)))(check-sat)(pop)
