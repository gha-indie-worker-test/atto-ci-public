(set-logic QF_BV)
; Model of the native inline differential's span arithmetic, not allocator authority.
(declare-const start32 (_ BitVec 32))
(declare-const len32 (_ BitVec 32))
(declare-const cap (_ BitVec 64))
(declare-const idx (_ BitVec 64))
(declare-const other (_ BitVec 64))
(define-fun start () (_ BitVec 64) ((_ zero_extend 32) start32))
(define-fun len () (_ BitVec 64) ((_ zero_extend 32) len32))
(define-fun size () (_ BitVec 64) (bvshl len (_ bv3 64)))
(define-fun extent () Bool (and (bvule cap (_ bv4294967295 64)) (distinct start (_ bv0 64)) (= (bvand start (_ bv7 64)) (_ bv0 64)) (bvult start cap) (distinct len (_ bv0 64)) (bvule size (bvsub cap start))))
(define-fun index_ok ((i (_ BitVec 64))) Bool (and (bvsge i (_ bv0 64)) (bvult i len)))
(define-fun off ((i (_ BitVec 64))) (_ BitVec 64) (bvadd start (bvshl i (_ bv3 64))))
; Accepted cell is wholly inside the bound and its logical collection.
(push) (assert extent) (assert (index_ok idx)) (assert (or (bvult (off idx) start) (bvugt (bvadd (off idx) (_ bv8 64)) cap))) (check-sat) (pop)
(push) (assert extent) (assert (index_ok idx)) (assert (bvugt (bvadd (off idx) (_ bv8 64)) (bvadd start size))) (check-sat) (pop)
; Lossless Offset32 conversion.
(push) (assert extent) (assert (index_ok idx)) (assert (distinct ((_ zero_extend 32) ((_ extract 31 0) (off idx))) (off idx))) (check-sat) (pop)
; Distinct admitted indices do not alias or overlap cells.
(push) (assert extent) (assert (index_ok idx)) (assert (index_ok other)) (assert (bvult idx other)) (assert (bvugt (bvadd (off idx) (_ bv8 64)) (off other))) (check-sat) (pop)
; Cell stays aligned.
(push) (assert extent) (assert (index_ok idx)) (assert (distinct (bvand (off idx) (_ bv7 64)) (_ bv0 64))) (check-sat) (pop)
; Reachability and a weakened low-word-only index admission control.
(push) (assert extent) (assert (index_ok idx)) (check-sat) (pop)
(push) (assert extent) (assert (= idx (_ bv4294967296 64))) (assert (bvult ((_ zero_extend 32) ((_ extract 31 0) idx)) len)) (assert (not (index_ok idx))) (check-sat) (pop)
