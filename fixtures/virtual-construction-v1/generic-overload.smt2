; Generic overload overlap and call precedence. Run z3 generic-overload.smt2
; Expected in order: unsat, sat, unsat, unsat, sat, unsat.
; Two equal-arity signatures use slots from int, bool, T, U.
; Variables are local to each declaration. Every aligned slot imposes one
; equality. Repeated equalities are idempotent, so the 16-bit edge set
; represents every finite pair, including zero arity. A set bit at 4*i+j
; aligns token i of the left declaration with token j of the right.
; This bounded type universe excludes nested constructors, subtyping,
; constraints, effects, ownership and conversion ranking.
(set-logic QF_BV)
(declare-const edges (_ BitVec 16))
; Vertex order: int, bool, left.T, left.U, right.T, right.U.
; Independent oracle: list all 16 assignments of four Boolean type choices.
; A mask contains exactly the equal pairs for that assignment.
(define-fun subset ((mask (_ BitVec 16))) Bool
  (= (bvand edges mask) edges))
(define-fun enumerated () Bool
  (or
    (subset #xdd2d) ; left 00, right 00
    (subset #x55a5) ; left 00, right 01
    (subset #x9969) ; left 00, right 10
    (subset #x11e1) ; left 00, right 11
    (subset #x2d2d) ; left 01, right 00
    (subset #xa5a5) ; left 01, right 01
    (subset #x6969) ; left 01, right 10
    (subset #xe1e1) ; left 01, right 11
    (subset #xd22d) ; left 10, right 00
    (subset #x5aa5) ; left 10, right 01
    (subset #x9669) ; left 10, right 10
    (subset #x1ee1) ; left 10, right 11
    (subset #x222d) ; left 11, right 00
    (subset #xaaa5) ; left 11, right 01
    (subset #x6669) ; left 11, right 10
    (subset #xeee1) ; left 11, right 11
  ))
; Equality closure: union reachable neighbors into the component of int.
; Consistent iff bool is outside this component. Any free component can
; independently take either concrete type. Six vertices require <= 5 hops.
(define-fun hop ((seen (_ BitVec 6))) (_ BitVec 6)
  (bvor seen
    (ite (and (= ((_ extract 1 1) edges) #b1) (distinct (bvand seen #b000011) #b000000)) #b000011 #b000000)
    (ite (and (= ((_ extract 2 2) edges) #b1) (distinct (bvand seen #b010001) #b000000)) #b010001 #b000000)
    (ite (and (= ((_ extract 3 3) edges) #b1) (distinct (bvand seen #b100001) #b000000)) #b100001 #b000000)
    (ite (and (= ((_ extract 4 4) edges) #b1) (distinct (bvand seen #b000011) #b000000)) #b000011 #b000000)
    (ite (and (= ((_ extract 6 6) edges) #b1) (distinct (bvand seen #b010010) #b000000)) #b010010 #b000000)
    (ite (and (= ((_ extract 7 7) edges) #b1) (distinct (bvand seen #b100010) #b000000)) #b100010 #b000000)
    (ite (and (= ((_ extract 8 8) edges) #b1) (distinct (bvand seen #b000101) #b000000)) #b000101 #b000000)
    (ite (and (= ((_ extract 9 9) edges) #b1) (distinct (bvand seen #b000110) #b000000)) #b000110 #b000000)
    (ite (and (= ((_ extract 10 10) edges) #b1) (distinct (bvand seen #b010100) #b000000)) #b010100 #b000000)
    (ite (and (= ((_ extract 11 11) edges) #b1) (distinct (bvand seen #b100100) #b000000)) #b100100 #b000000)
    (ite (and (= ((_ extract 12 12) edges) #b1) (distinct (bvand seen #b001001) #b000000)) #b001001 #b000000)
    (ite (and (= ((_ extract 13 13) edges) #b1) (distinct (bvand seen #b001010) #b000000)) #b001010 #b000000)
    (ite (and (= ((_ extract 14 14) edges) #b1) (distinct (bvand seen #b011000) #b000000)) #b011000 #b000000)
    (ite (and (= ((_ extract 15 15) edges) #b1) (distinct (bvand seen #b101000) #b000000)) #b101000 #b000000)
  ))
(define-fun reachable () (_ BitVec 6)
  (hop (hop (hop (hop (hop #b000001))))))
(define-fun consistent () Bool (= ((_ extract 1 1) reachable) #b0))
; Counterexample to agreement over all 65536 edge sets.
(push)
(assert (distinct consistent enumerated))
(check-sat)
(pop)
; Independent T bindings: (T, int) overlaps (bool, T).
(push)
(assert (= edges #x0204))
(assert (and consistent enumerated))
(check-sat)
(pop)
; A repeated T cannot be int and bool: (T, T) vs (int, bool).
(push)
(assert (= edges #x0300))
(assert consistent)
(check-sat)
(pop)

; Candidate states after slot binding and static type checks:
; 00 incompatible, 01 omission-dependent, 10 complete. 11 invalid.
; Result codes: 0 no match, 1..3 target, 7 ambiguity.
(declare-const a (_ BitVec 2))
(declare-const b (_ BitVec 2))
(declare-const c (_ BitVec 2))
(assert (and (distinct a #b11) (distinct b #b11) (distinct c #b11)))
; Declarative rule: pick the unique compatible candidate whose tier is
; strictly higher than all others. Equal maximal tiers are ambiguous.
(define-fun reference () (_ BitVec 3)
  (ite (= (bvor a b c) #b00) #b000
  (ite (and (bvugt a b) (bvugt a c)) #b001
  (ite (and (bvugt b a) (bvugt b c)) #b010
  (ite (and (bvugt c a) (bvugt c b)) #b011 #b111)))))
; Operational rule: probe complete bucket first, then omission bucket.
(define-fun bucket ((tier (_ BitVec 2))) (_ BitVec 3)
  (ite (= a tier) (ite (or (= b tier) (= c tier)) #b111 #b001)
  (ite (= b tier) (ite (= c tier) #b111 #b010)
  (ite (= c tier) #b011 #b000))))
(define-fun selected () (_ BitVec 3)
  (ite (= (bucket #b10) #b000) (bucket #b01) (bucket #b10)))
(push)
(assert (distinct selected reference))
(check-sat)
(pop)
; Positive control: one complete candidate defeats two omission matches.
(push)
(assert (and (= a #b01) (= b #b10) (= c #b01) (= selected #b010)))
(check-sat)
(pop)
; A pair of omission-dependent matches with no exact winner must reject.
(push)
(assert (and (= a #b01) (= b #b00) (= c #b01) (distinct selected #b111)))
(check-sat)
(pop)
(exit)
