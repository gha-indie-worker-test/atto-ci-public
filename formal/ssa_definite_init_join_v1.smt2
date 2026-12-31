(set-logic QF_BV)
; 128 value IDs, abstract initialization sets at two incoming predecessors.
(declare-const a (_ BitVec 128))
(declare-const b (_ BitVec 128))
(declare-const use (_ BitVec 128))
(declare-const phi (_ BitVec 128))
(declare-const chooseA Bool)
(define-fun meet () (_ BitVec 128) (bvand a b))
(define-fun actual () (_ BitVec 128) (ite chooseA a b))
(define-fun subset ((x (_ BitVec 128)) (y (_ BitVec 128))) Bool (= (bvand x y) x))
; Any use admitted by the meet is present on either selected predecessor.
(push)(assert (subset use meet))(assert (not (subset use actual)))(check-sat)(pop)
; If a use is definitely present on both predecessors, meet admits it.
(push)(assert (subset use a))(assert (subset use b))(assert (not (subset use meet)))(check-sat)(pop)
; With separately validated phi incoming values, phi definitions extend the meet.
(push)(assert (subset use (bvor meet phi)))(assert (not (subset use (bvor actual phi))))(check-sat)(pop)
; A skipped phi write may leave a new definition uninitialized.
(push)(assert (not (subset phi actual)))(assert (subset use (bvor meet phi)))(assert (not (subset use actual)))(check-sat)(pop)
; Union of predecessor availability is unsound as a definite-init join.
(push)(assert (subset use (bvor a b)))(assert (not (subset use actual)))(check-sat)(pop)
; Adding a third predecessor cannot increase the meet.
(declare-const c (_ BitVec 128))
(push)(assert (not (subset (bvand meet c) meet)))(check-sat)(pop)
