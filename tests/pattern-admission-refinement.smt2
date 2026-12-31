; Abstract pointwise may/must proof; not a compiler or guest refinement proof.
(set-logic QF_UF)
(declare-const prior-may Bool)
(declare-const prior-must Bool)
(declare-const prior-actual Bool)
(declare-const may Bool)
(declare-const must Bool)
(declare-const actual Bool)
(declare-const prior-may2 Bool)
(declare-const prior-must2 Bool)
(declare-const prior-actual2 Bool)
(define-fun valid () Bool (and (=> prior-must prior-actual) (=> prior-actual prior-may) (=> must actual) (=> actual may)))
(define-fun next-may () Bool (or prior-may may))
(define-fun next-must () Bool (or prior-must must))
(define-fun next-actual () Bool (or prior-actual actual))
; Base: empty prefix has all three flags false.
(push)(assert (not (and (=> false false) (=> false false))))(check-sat)(pop)
; Inductive step: union of admitted arms preserves must => actual => may.
(push)(assert valid)(assert (not (and (=> next-must next-actual) (=> next-actual next-may))))(check-sat)(pop)
; No may-overlap implies no concrete overlap with any prior arm.
(push)(assert valid)(assert (not (and prior-may may)))(assert (and prior-actual actual))(check-sat)(pop)
; Proven coverage by must entails concrete coverage.
(push)(assert valid)(assert next-must)(assert (not next-actual))(check-sat)(pop)
; Proven dead when all possible current matches have prior definite coverage.
(push)(assert valid)(assert (=> may prior-must))(assert (and actual (not prior-actual)))(check-sat)(pop)
; A definite live witness is not covered by any possible prior match.
(push)(assert valid)(assert must)(assert (not prior-may))(assert (not (and actual (not prior-actual))))(check-sat)(pop)
; Guard abstraction: unknown guard may succeed, but need not succeed.
(declare-const p Bool)(declare-const g Bool)
(declare-const p-may Bool)(declare-const p-must Bool)
(declare-const g-may Bool)(declare-const g-must Bool)
(define-fun pg-valid () Bool (and (=> p-must p) (=> p p-may) (=> g-must g) (=> g g-may)))
(push)(assert pg-valid)(assert (not (and (=> (and p-must g-must) (and p g)) (=> (and p g) (and p-may g-may)))))(check-sat)(pop)
; Mutants: may is not coverage; must is not disjointness; may is not prior coverage.
(push)(assert valid)(assert next-may)(assert (not next-actual))(check-sat)(pop)
(push)(assert valid)(assert (not (and prior-must must)))(assert (and prior-actual actual))(check-sat)(pop)
(push)(assert valid)(assert (=> may prior-may))(assert (and actual (not prior-actual)))(check-sat)(pop)
; Mutant: unknown guard considered definitely true.
(push)(assert pg-valid)(assert p-must)(assert g-may)(assert (not g-must))(assert (not (and p g)))(check-sat)(pop)
