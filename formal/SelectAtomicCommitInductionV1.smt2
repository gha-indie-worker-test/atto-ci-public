; Inductive safety of two serialized reservation slots, arbitrary 64-bit masks.
; Model one epoch (restart excluded); authorization means current token matches.
; No refinement of concurrent scheduler or liveness claimed.
(set-logic QF_BV)
(define-sort Mask () (_ BitVec 64))
(define-fun zero () Mask #x0000000000000000)
(declare-const stock Mask)
(declare-const h0 Mask)
(declare-const h1 Mask)
(declare-const credit Bool)
(declare-const won0 Bool)
(declare-const won1 Bool)
(declare-const slot Bool)
(declare-const op (_ BitVec 2)) ; 0 reserve, 1 abort/cancel, 2 commit, 3 refill
(declare-const request Mask)
(declare-const authorized Bool)
(define-fun inv ((s Mask) (a Mask) (b Mask) (c Bool) (w0 Bool) (w1 Bool)) Bool
  (and (= (bvand a b) zero)
       (= (bvand a s) a) (= (bvand b s) b)
       (not (and w0 w1)) (= c (not (or w0 w1)))
       (=> w0 (= a zero)) (=> w1 (= b zero))))
(define-fun held () Mask (ite slot h1 h0))
(define-fun sibling () Mask (ite slot h0 h1))
(define-fun won () Bool (ite slot won1 won0))
(define-fun reserve () Bool
  (and (= op #b00) (not won) (= held zero) (not (= request zero))
       (= (bvand request stock) request) (= (bvand request sibling) zero)))
(define-fun abort () Bool (and (= op #b01) (not won)))
(define-fun commit () Bool
  (and (= op #b10) authorized credit (not won) (not (= held zero))))
(define-fun next-hold () Mask
  (ite reserve request (ite (or abort commit) zero held)))
(define-fun ns () Mask
  (ite commit (bvand stock (bvnot held)) (ite (= op #b11) (bvor stock request) stock)))
(define-fun na () Mask (ite slot h0 next-hold))
(define-fun nb () Mask (ite slot next-hold h1))
(define-fun nc () Bool (and credit (not commit)))
(define-fun nw0 () Bool (or won0 (and commit (not slot))))
(define-fun nw1 () Bool (or won1 (and commit slot)))
; Base: any initial stock, no holds and one credit.
(push) (assert (not (inv stock zero zero true false false))) (check-sat) (pop)
(assert (inv stock h0 h1 credit won0 won1))
; Inductive step: all possible actions and arbitrary masks, no depth cutoff.
(push) (assert (not (inv ns na nb nc nw0 nw1))) (check-sat) (pop)
; Exact consumption, not a partial mask.
(push) (assert (and commit (not (= (bvxor stock ns) held)))) (check-sat) (pop)
; No authorization, no commit or stock/credit mutation.
(push) (assert (and (= op #b10) (not authorized)
  (or commit (not (= ns stock)) (not (= nc credit)) (not (= na h0)) (not (= nb h1))))) (check-sat) (pop)
; Reservation and cancellation do not consume stock or credit.
(push) (assert (and (or (= op #b00) (= op #b01))
  (or (not (= ns stock)) (not (= nc credit))))) (check-sat) (pop)
; Refill cannot resurrect credit, change reservations, or consume stock.
(push) (assert (and (= op #b11)
  (or (not (= (bvand ns stock) stock)) (not (= nc credit)) (not (= na h0)) (not (= nb h1))))) (check-sat) (pop)
; Mutant controls: skip disjointness, ignore authorization, ignore spent credit.
(push) (assert (and (= held zero) (not won) (not (= request zero))
  (= (bvand request stock) request) (not (= (bvand request sibling) zero)))) (check-sat) (pop)
(push) (assert (and (= op #b10) (not authorized) credit (not won) (not (= held zero)))) (check-sat) (pop)
(push) (assert (and (= op #b10) authorized (not credit) (not won) (not (= held zero)))) (check-sat) (pop)
