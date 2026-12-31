; Abstract scalar ABI v1 framing. No implementation or SHA-256 proof.
; A valid record has 11 header bytes, n name bytes, one arity byte,
; k parameter bytes and one result byte. Prefix equality necessarily
; includes the name-length byte and, once names have equal length, arity.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const k Int)
(declare-const m Int)
(declare-const j Int)
(declare-const i Int)
(assert (and (<= 1 n 64) (<= 0 k 2) (<= 1 m 64) (<= 0 j 2)))
(define-fun L () Int (+ 13 n k))
(define-fun R () Int (+ 13 m j))
(define-fun regions () Int
  (+ (ite (and (<= 0 i) (< i 11)) 1 0)
     (ite (and (<= 11 i) (< i (+ 11 n))) 1 0)
     (ite (= i (+ 11 n)) 1 0)
     (ite (and (<= (+ 12 n) i) (< i (+ 12 n k))) 1 0)
     (ite (= i (- L 1)) 1 0)))
; Every in-bounds byte belongs to exactly one region.
(push)
(assert (and (<= 0 i) (< i L)))
(assert (distinct regions 1))
(check-sat)
(pop)
; No outside byte belongs to any region.
(push)
(assert (or (< i 0) (>= i L)))
(assert (distinct regions 0))
(check-sat)
(pop)
; If the smaller record is a prefix, header equality is observable and
; equality of its name-length byte locates the arity in both records.
(push)
(assert (<= L R))
(assert (= n m))
(assert (or (>= 10 L) (>= 10 R) (>= (+ 11 n) L) (>= (+ 11 n) R)))
(check-sat)
(pop)
; Prefix equality at those two positions implies n=m and k=j.
; No proper prefix can satisfy both exact total-length equations.
(push)
(assert (< L R))
(assert (= n m))
(assert (= k j))
(check-sat)
(pop)
; Weakened-premise controls: ignoring either length byte makes the
; abstract proper-prefix contradiction disappear. These are witnesses
; for the weakened model, not accepted byte strings or decoder exploits.
(push)
(assert (< L R))
(assert (= n m))
(assert (distinct k j))
(check-sat)
(pop)
(push)
(assert (< L R))
(assert (= k j))
(assert (distinct n m))
(check-sat)
(pop)
