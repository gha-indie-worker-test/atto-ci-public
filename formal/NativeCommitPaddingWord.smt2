; Granule normalization and padding on unsigned words.
; Euclidean quotient/remainder relation is a premise, not solver division.
; Low-word relation follows from exact mathematical division; no OS proof.
(set-logic QF_BV)
(set-option :timeout 10000)

; 32-bit size_t, 4096 byte alignment.
(push)
(declare-const raw32_12 (_ BitVec 32))
(declare-const end32_12 (_ BitVec 32))
(declare-const q32_12 (_ BitVec 32))
(declare-const rem32_12 (_ BitVec 32))
(define-fun floor32_12 () (_ BitVec 32) (bvand raw32_12 (_ bv4294963200 32)))
(define-fun g32_12 () (_ BitVec 32) (ite (bvult raw32_12 (_ bv4096 32)) (_ bv4096 32) floor32_12))
(define-fun pad32_12 () (_ BitVec 32) (ite (= rem32_12 (_ bv0 32)) (_ bv0 32) (bvsub g32_12 rem32_12)))
; Normalization: positive aligned granule, floor does not exceed raw.
(push)(assert (or (bvult g32_12 (_ bv4096 32)) (distinct ((_ extract 11 0) g32_12) (_ bv0 12)) (bvugt floor32_12 raw32_12)))(check-sat)(pop)
; On raw >= alignment the floor is within one page of raw.
(push)(assert (bvuge raw32_12 (_ bv4096 32)))(assert (bvuge (bvsub raw32_12 g32_12) (_ bv4096 32)))(check-sat)(pop)
(assert (and (bvult rem32_12 g32_12) (= end32_12 (bvadd (bvmul q32_12 g32_12) rem32_12))))
; Subtraction is safe and pad is strictly smaller than the granule.
(push)(assert (or (bvuge pad32_12 g32_12) (distinct (= pad32_12 (_ bv0 32)) (= rem32_12 (_ bv0 32)))))(check-sat)(pop)
; The rounded sum is aligned even as a word; actual no-wrap/clamp is #1057.
(push)(assert (distinct ((_ extract 11 0) (bvadd end32_12 pad32_12)) (_ bv0 12)))(check-sat)(pop)
; Mutation: adding remainder rather than complement is not alignment-safe.
(push)(assert (= raw32_12 (_ bv4096 32)))(assert (= end32_12 (_ bv1 32)))(assert (= q32_12 (_ bv0 32)))(assert (= rem32_12 (_ bv1 32)))
(assert (distinct ((_ extract 11 0) (bvadd end32_12 rem32_12)) (_ bv0 12)))(check-sat)(pop)
(pop)

; 32-bit size_t, 16384 byte alignment.
(push)
(declare-const raw32_14 (_ BitVec 32))
(declare-const end32_14 (_ BitVec 32))
(declare-const q32_14 (_ BitVec 32))
(declare-const rem32_14 (_ BitVec 32))
(define-fun floor32_14 () (_ BitVec 32) (bvand raw32_14 (_ bv4294950912 32)))
(define-fun g32_14 () (_ BitVec 32) (ite (bvult raw32_14 (_ bv16384 32)) (_ bv16384 32) floor32_14))
(define-fun pad32_14 () (_ BitVec 32) (ite (= rem32_14 (_ bv0 32)) (_ bv0 32) (bvsub g32_14 rem32_14)))
; Normalization: positive aligned granule, floor does not exceed raw.
(push)(assert (or (bvult g32_14 (_ bv16384 32)) (distinct ((_ extract 13 0) g32_14) (_ bv0 14)) (bvugt floor32_14 raw32_14)))(check-sat)(pop)
; On raw >= alignment the floor is within one page of raw.
(push)(assert (bvuge raw32_14 (_ bv16384 32)))(assert (bvuge (bvsub raw32_14 g32_14) (_ bv16384 32)))(check-sat)(pop)
(assert (and (bvult rem32_14 g32_14) (= end32_14 (bvadd (bvmul q32_14 g32_14) rem32_14))))
; Subtraction is safe and pad is strictly smaller than the granule.
(push)(assert (or (bvuge pad32_14 g32_14) (distinct (= pad32_14 (_ bv0 32)) (= rem32_14 (_ bv0 32)))))(check-sat)(pop)
; The rounded sum is aligned even as a word; actual no-wrap/clamp is #1057.
(push)(assert (distinct ((_ extract 13 0) (bvadd end32_14 pad32_14)) (_ bv0 14)))(check-sat)(pop)
; Mutation: adding remainder rather than complement is not alignment-safe.
(push)(assert (= raw32_14 (_ bv16384 32)))(assert (= end32_14 (_ bv1 32)))(assert (= q32_14 (_ bv0 32)))(assert (= rem32_14 (_ bv1 32)))
(assert (distinct ((_ extract 13 0) (bvadd end32_14 rem32_14)) (_ bv0 14)))(check-sat)(pop)
(pop)

; 32-bit size_t, 65536 byte alignment.
(push)
(declare-const raw32_16 (_ BitVec 32))
(declare-const end32_16 (_ BitVec 32))
(declare-const q32_16 (_ BitVec 32))
(declare-const rem32_16 (_ BitVec 32))
(define-fun floor32_16 () (_ BitVec 32) (bvand raw32_16 (_ bv4294901760 32)))
(define-fun g32_16 () (_ BitVec 32) (ite (bvult raw32_16 (_ bv65536 32)) (_ bv65536 32) floor32_16))
(define-fun pad32_16 () (_ BitVec 32) (ite (= rem32_16 (_ bv0 32)) (_ bv0 32) (bvsub g32_16 rem32_16)))
; Normalization: positive aligned granule, floor does not exceed raw.
(push)(assert (or (bvult g32_16 (_ bv65536 32)) (distinct ((_ extract 15 0) g32_16) (_ bv0 16)) (bvugt floor32_16 raw32_16)))(check-sat)(pop)
; On raw >= alignment the floor is within one page of raw.
(push)(assert (bvuge raw32_16 (_ bv65536 32)))(assert (bvuge (bvsub raw32_16 g32_16) (_ bv65536 32)))(check-sat)(pop)
(assert (and (bvult rem32_16 g32_16) (= end32_16 (bvadd (bvmul q32_16 g32_16) rem32_16))))
; Subtraction is safe and pad is strictly smaller than the granule.
(push)(assert (or (bvuge pad32_16 g32_16) (distinct (= pad32_16 (_ bv0 32)) (= rem32_16 (_ bv0 32)))))(check-sat)(pop)
; The rounded sum is aligned even as a word; actual no-wrap/clamp is #1057.
(push)(assert (distinct ((_ extract 15 0) (bvadd end32_16 pad32_16)) (_ bv0 16)))(check-sat)(pop)
; Mutation: adding remainder rather than complement is not alignment-safe.
(push)(assert (= raw32_16 (_ bv65536 32)))(assert (= end32_16 (_ bv1 32)))(assert (= q32_16 (_ bv0 32)))(assert (= rem32_16 (_ bv1 32)))
(assert (distinct ((_ extract 15 0) (bvadd end32_16 rem32_16)) (_ bv0 16)))(check-sat)(pop)
(pop)

; 64-bit size_t, 4096 byte alignment.
(push)
(declare-const raw64_12 (_ BitVec 64))
(declare-const end64_12 (_ BitVec 64))
(declare-const q64_12 (_ BitVec 64))
(declare-const rem64_12 (_ BitVec 64))
(define-fun floor64_12 () (_ BitVec 64) (bvand raw64_12 (_ bv18446744073709547520 64)))
(define-fun g64_12 () (_ BitVec 64) (ite (bvult raw64_12 (_ bv4096 64)) (_ bv4096 64) floor64_12))
(define-fun pad64_12 () (_ BitVec 64) (ite (= rem64_12 (_ bv0 64)) (_ bv0 64) (bvsub g64_12 rem64_12)))
; Normalization: positive aligned granule, floor does not exceed raw.
(push)(assert (or (bvult g64_12 (_ bv4096 64)) (distinct ((_ extract 11 0) g64_12) (_ bv0 12)) (bvugt floor64_12 raw64_12)))(check-sat)(pop)
; On raw >= alignment the floor is within one page of raw.
(push)(assert (bvuge raw64_12 (_ bv4096 64)))(assert (bvuge (bvsub raw64_12 g64_12) (_ bv4096 64)))(check-sat)(pop)
(assert (and (bvult rem64_12 g64_12) (= end64_12 (bvadd (bvmul q64_12 g64_12) rem64_12))))
; Subtraction is safe and pad is strictly smaller than the granule.
(push)(assert (or (bvuge pad64_12 g64_12) (distinct (= pad64_12 (_ bv0 64)) (= rem64_12 (_ bv0 64)))))(check-sat)(pop)
; The rounded sum is aligned even as a word; actual no-wrap/clamp is #1057.
(push)(assert (distinct ((_ extract 11 0) (bvadd end64_12 pad64_12)) (_ bv0 12)))(check-sat)(pop)
; Mutation: adding remainder rather than complement is not alignment-safe.
(push)(assert (= raw64_12 (_ bv4096 64)))(assert (= end64_12 (_ bv1 64)))(assert (= q64_12 (_ bv0 64)))(assert (= rem64_12 (_ bv1 64)))
(assert (distinct ((_ extract 11 0) (bvadd end64_12 rem64_12)) (_ bv0 12)))(check-sat)(pop)
(pop)

; 64-bit size_t, 16384 byte alignment.
(push)
(declare-const raw64_14 (_ BitVec 64))
(declare-const end64_14 (_ BitVec 64))
(declare-const q64_14 (_ BitVec 64))
(declare-const rem64_14 (_ BitVec 64))
(define-fun floor64_14 () (_ BitVec 64) (bvand raw64_14 (_ bv18446744073709535232 64)))
(define-fun g64_14 () (_ BitVec 64) (ite (bvult raw64_14 (_ bv16384 64)) (_ bv16384 64) floor64_14))
(define-fun pad64_14 () (_ BitVec 64) (ite (= rem64_14 (_ bv0 64)) (_ bv0 64) (bvsub g64_14 rem64_14)))
; Normalization: positive aligned granule, floor does not exceed raw.
(push)(assert (or (bvult g64_14 (_ bv16384 64)) (distinct ((_ extract 13 0) g64_14) (_ bv0 14)) (bvugt floor64_14 raw64_14)))(check-sat)(pop)
; On raw >= alignment the floor is within one page of raw.
(push)(assert (bvuge raw64_14 (_ bv16384 64)))(assert (bvuge (bvsub raw64_14 g64_14) (_ bv16384 64)))(check-sat)(pop)
(assert (and (bvult rem64_14 g64_14) (= end64_14 (bvadd (bvmul q64_14 g64_14) rem64_14))))
; Subtraction is safe and pad is strictly smaller than the granule.
(push)(assert (or (bvuge pad64_14 g64_14) (distinct (= pad64_14 (_ bv0 64)) (= rem64_14 (_ bv0 64)))))(check-sat)(pop)
; The rounded sum is aligned even as a word; actual no-wrap/clamp is #1057.
(push)(assert (distinct ((_ extract 13 0) (bvadd end64_14 pad64_14)) (_ bv0 14)))(check-sat)(pop)
; Mutation: adding remainder rather than complement is not alignment-safe.
(push)(assert (= raw64_14 (_ bv16384 64)))(assert (= end64_14 (_ bv1 64)))(assert (= q64_14 (_ bv0 64)))(assert (= rem64_14 (_ bv1 64)))
(assert (distinct ((_ extract 13 0) (bvadd end64_14 rem64_14)) (_ bv0 14)))(check-sat)(pop)
(pop)

; 64-bit size_t, 65536 byte alignment.
(push)
(declare-const raw64_16 (_ BitVec 64))
(declare-const end64_16 (_ BitVec 64))
(declare-const q64_16 (_ BitVec 64))
(declare-const rem64_16 (_ BitVec 64))
(define-fun floor64_16 () (_ BitVec 64) (bvand raw64_16 (_ bv18446744073709486080 64)))
(define-fun g64_16 () (_ BitVec 64) (ite (bvult raw64_16 (_ bv65536 64)) (_ bv65536 64) floor64_16))
(define-fun pad64_16 () (_ BitVec 64) (ite (= rem64_16 (_ bv0 64)) (_ bv0 64) (bvsub g64_16 rem64_16)))
; Normalization: positive aligned granule, floor does not exceed raw.
(push)(assert (or (bvult g64_16 (_ bv65536 64)) (distinct ((_ extract 15 0) g64_16) (_ bv0 16)) (bvugt floor64_16 raw64_16)))(check-sat)(pop)
; On raw >= alignment the floor is within one page of raw.
(push)(assert (bvuge raw64_16 (_ bv65536 64)))(assert (bvuge (bvsub raw64_16 g64_16) (_ bv65536 64)))(check-sat)(pop)
(assert (and (bvult rem64_16 g64_16) (= end64_16 (bvadd (bvmul q64_16 g64_16) rem64_16))))
; Subtraction is safe and pad is strictly smaller than the granule.
(push)(assert (or (bvuge pad64_16 g64_16) (distinct (= pad64_16 (_ bv0 64)) (= rem64_16 (_ bv0 64)))))(check-sat)(pop)
; The rounded sum is aligned even as a word; actual no-wrap/clamp is #1057.
(push)(assert (distinct ((_ extract 15 0) (bvadd end64_16 pad64_16)) (_ bv0 16)))(check-sat)(pop)
; Mutation: adding remainder rather than complement is not alignment-safe.
(push)(assert (= raw64_16 (_ bv65536 64)))(assert (= end64_16 (_ bv1 64)))(assert (= q64_16 (_ bv0 64)))(assert (= rem64_16 (_ bv1 64)))
(assert (distinct ((_ extract 15 0) (bvadd end64_16 rem64_16)) (_ bv0 16)))(check-sat)(pop)
(pop)
