(set-logic QF_BV)
; Scan index and current PC in a bounded forward-only CFG.
(declare-const n (_ BitVec 8))
(declare-const scan (_ BitVec 8))
(declare-const pc (_ BitVec 8))
(declare-const yes (_ BitVec 8))
(declare-const no (_ BitVec 8))
(declare-const cond (_ BitVec 32))
(assert (bvugt n #x00))
(assert (bvule n #x80))
(assert (bvult scan n))
(assert (bvuge pc scan))
(assert (bvult pc n))
(define-fun chosen () (_ BitVec 8) (ite (= cond #x00000000) no yes))
(define-fun nextpc () (_ BitVec 8) (ite (= scan pc) chosen pc))
; Nonterminal step: both targets strictly forward and inside the CFG.
(push)
(assert (bvugt yes scan))(assert (bvult yes n))
(assert (bvugt no scan))(assert (bvult no n))
(assert (distinct yes no))
(assert (or (= cond #x00000000) (= cond #x00000001)))
; Induction: after scanning a nonterminal block, PC cannot be behind scan+1.
(push)(assert (bvult nextpc (bvadd scan #x01)))(check-sat)(pop)
; PC remains in the graph.
(push)(assert (bvuge nextpc n))(check-sat)(pop)
; Skipped block has no PC effect.
(push)(assert (distinct scan pc))(assert (distinct nextpc pc))(check-sat)(pop)
; Canonical true edge and false edge.
(push)(assert (= scan pc))(assert (= cond #x00000001))(assert (distinct nextpc yes))(check-sat)(pop)
(push)(assert (= scan pc))(assert (= cond #x00000000))(assert (distinct nextpc no))(check-sat)(pop)
; Wrong branch mutation can be observed when targets differ.
(push)(assert (= scan pc))(assert (= cond #x00000001))(assert (distinct nextpc no))(check-sat)(pop)
(pop)
; The last valid scan index cannot have a forward in-graph successor.
(push)(assert (= scan (bvsub n #x01)))(assert (bvugt yes scan))(assert (bvult yes n))(check-sat)(pop)
; Without strict progress, a self-edge leaves the PC behind the next scan.
(push)(assert (= scan pc))(assert (= yes scan))(assert (= cond #x00000001))(assert (bvult nextpc (bvadd scan #x01)))(check-sat)(pop)
