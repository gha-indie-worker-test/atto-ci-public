(set-logic QF_AUFBV)
(declare-const m (Array (_ BitVec 8) (_ BitVec 8)))
(declare-const src (_ BitVec 8))
(declare-const dst (_ BitVec 8))
(declare-const probe (_ BitVec 8))
(define-fun addr ((base (_ BitVec 8)) (i (_ BitVec 8))) (_ BitVec 8) (bvadd base i))
(define-fun read64 ((a (Array (_ BitVec 8) (_ BitVec 8))) (b (_ BitVec 8))) (_ BitVec 64)
  (concat (select a (addr b #x07)) (select a (addr b #x06)) (select a (addr b #x05)) (select a (addr b #x04)) (select a (addr b #x03)) (select a (addr b #x02)) (select a (addr b #x01)) (select a b)))
(define-fun write64 ((a (Array (_ BitVec 8) (_ BitVec 8))) (b (_ BitVec 8)) (v (_ BitVec 64))) (Array (_ BitVec 8) (_ BitVec 8))
  (store (store (store (store (store (store (store (store a b ((_ extract 7 0) v)) (addr b #x01) ((_ extract 15 8) v)) (addr b #x02) ((_ extract 23 16) v)) (addr b #x03) ((_ extract 31 24) v)) (addr b #x04) ((_ extract 39 32) v)) (addr b #x05) ((_ extract 47 40) v)) (addr b #x06) ((_ extract 55 48) v)) (addr b #x07) ((_ extract 63 56) v)))
; Aligned disjoint eight-byte regions in the bounded byte-address model.
(assert (= (bvand src #x07) #x00))
(assert (= (bvand dst #x07) #x00))
(assert (distinct src dst))
(define-fun tmp64 () (_ BitVec 64) (read64 m src))
(define-fun result64 () (Array (_ BitVec 8) (_ BitVec 8)) (write64 m dst tmp64))
(define-fun result8 () (Array (_ BitVec 8) (_ BitVec 8)) (store m dst (select m src)))
; 1: full-width transfer preserves all 64 bits.
(push)(assert (distinct (read64 result64 dst) tmp64))(check-sat)(pop)
; 2: disjoint source is unchanged.
(push)(assert (distinct (read64 result64 src) tmp64))(check-sat)(pop)
; 3: any byte outside destination region is unchanged.
(push)(assert (distinct (bvand probe #xf8) dst))(assert (distinct (select result64 probe) (select m probe)))(check-sat)(pop)
; 4: byte-width transfer preserves the payload.
(push)(assert (distinct (select result8 dst) (select m src)))(check-sat)(pop)
; 5: byte-width transfer preserves every other byte.
(push)(assert (distinct probe dst))(assert (distinct (select result8 probe) (select m probe)))(check-sat)(pop)
; 6: negative control, full-width write for a byte can corrupt adjacent data.
(push)(assert (= probe (addr dst #x01)))(assert (distinct (select result64 probe) (select result8 probe)))(check-sat)(pop)
; 7: negative control, byte-width write for a full word can lose data.
(push)(assert (distinct (read64 result8 dst) tmp64))(check-sat)(pop)
