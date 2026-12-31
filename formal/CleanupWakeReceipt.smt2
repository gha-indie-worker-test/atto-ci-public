; Process-local managed cleanup receipt identity, exact bit widths.
; Trusted serial driver; no wire, scheduler, memory-order or refinement proof.
(set-logic QF_BV)
(declare-const owner (_ BitVec 64))
(declare-const gen (_ BitVec 32))
(declare-const seq (_ BitVec 32))
(declare-const gotOwner (_ BitVec 64))
(declare-const gotGen (_ BitVec 32))
(declare-const gotSeq (_ BitVec 32))
(declare-const pending Bool)
(declare-const repark Bool)
(declare-const nextOwner (_ BitVec 64))
(define-fun maxSeq () (_ BitVec 32) #xffffffff)
(define-fun valid () Bool (and pending (= owner gotOwner) (= gen gotGen) (= seq gotSeq)))
(define-fun exhausted () Bool (and valid repark (= seq maxSeq)))
(define-fun nextPending () Bool (ite valid (and repark (not exhausted)) pending))
(define-fun nextSeq () (_ BitVec 32) (ite (and valid repark (not exhausted)) (bvadd seq #x00000001) seq))
(define-fun quarantine () Bool exhausted)
(define-fun nextValid () Bool (and nextPending (= owner gotOwner) (= gen gotGen) (= nextSeq gotSeq)))
(assert (and (distinct owner #x0000000000000000) (distinct gen #x00000000)))
(assert (=> pending (distinct seq #x00000000)))
; Foreign context, old generation, stale or future sequence cannot authorize.
(push) (assert (distinct owner gotOwner)) (assert valid) (check-sat) (pop)
(push) (assert (distinct gen gotGen)) (assert valid) (check-sat) (pop)
(push) (assert (distinct seq gotSeq)) (assert valid) (check-sat) (pop)
; A rejected receipt preserves pending identity.
(push) (assert (not valid)) (assert (or (distinct nextPending pending) (distinct nextSeq seq) quarantine)) (check-sat) (pop)
; Accepted receipt cannot authorize another callback after consume, even repark.
(push) (assert valid) (assert nextValid) (check-sat) (pop)
; Repark increments sequence strictly without wrap.
(push) (assert (and valid repark (not exhausted))) (assert (not (bvugt nextSeq seq))) (check-sat) (pop)
; Exhaustion quarantines and leaves no pending authority or wrapped sequence.
(push) (assert exhausted) (assert (or nextPending (distinct nextSeq seq) (not quarantine))) (check-sat) (pop)
; Context ID allocation fetch_update: never emit zero or wrap.
(push) (assert (distinct nextOwner #x0000000000000000)) (assert (distinct nextOwner #xffffffffffffffff))
(assert (not (bvugt (bvadd nextOwner #x0000000000000001) nextOwner))) (check-sat) (pop)
; Generation reuse cannot accept old generation when increment is representable.
(push) (assert valid) (assert (distinct gen #xffffffff))
(assert (= (bvadd gen #x00000001) gotGen)) (check-sat) (pop)
; Nonvacuity and mutation witnesses.
(push) (assert valid) (assert repark) (assert (not exhausted)) (assert nextPending) (check-sat) (pop)
(push) (assert valid) (assert repark) (assert (= seq maxSeq)) (assert quarantine) (check-sat) (pop)
; Omitting owner check would admit a foreign receipt with equal gen/seq.
(push) (assert pending) (assert (= gen gotGen)) (assert (= seq gotSeq)) (assert (distinct owner gotOwner)) (assert (not valid)) (check-sat) (pop)
; Omitting sequence check would admit stale receipt.
(push) (assert pending) (assert (= owner gotOwner)) (assert (= gen gotGen)) (assert (bvult gotSeq seq)) (assert (not valid)) (check-sat) (pop)
; Valid completion consumes pending without new receipt.
(push) (assert valid) (assert (not repark)) (assert (not nextPending)) (check-sat) (pop)
