; Abstract compile-time descriptor table, for one fixed validated subject.
; A descriptor identity and its predicate are distinct from the flattened union.
(set-logic QF_AUFLIA)
(declare-const n Int)
(declare-const k Int)
(declare-const i Int)
(declare-const source (Array Int Int))
(declare-const ordered (Array Int Int))
(declare-fun matches (Int) Bool)
(declare-const aggregate Bool)
(declare-const expected-prefix Bool)
(define-fun valid-index () Bool (and (<= 0 i) (< i n)))
(assert (and (<= 1 n) (<= n 64) (<= 0 k) (< k n)))
; Incremental append preserves the new slot and every earlier slot.
(define-fun next-table () (Array Int Int) (store ordered k (select source k)))
(push)(assert (not (= (select next-table k) (select source k))))(check-sat)(pop)
(push)(assert (and (<= 0 i) (< i k) (= (select ordered i) (select source i))))
(assert (not (= (select next-table i) (select source i))))(check-sat)(pop)
; Pointwise membership reduction maintains the union at each append.
(define-fun next-aggregate () Bool (or aggregate (matches (select source k))))
(push)(assert (= aggregate expected-prefix))
(assert (not (= next-aggregate (or expected-prefix (matches (select next-table k))))))(check-sat)(pop)
; Literal access needs an in-range index; successful admission cannot address n or -1.
(push)(assert valid-index)(assert (or (= i n) (< i 0)))(check-sat)(pop)
; If indexed source identity is preserved, predicate behavior is preserved too.
(push)(assert valid-index)(assert (= (select ordered i) (select source i)))
(assert (not (= (matches (select ordered i)) (matches (select source i)))))(check-sat)(pop)
; Witness: permutation of two descriptors preserves union but changes index 0.
(declare-const a Int)(declare-const b Int)
(push)(assert (distinct a b))(assert (matches a))(assert (not (matches b)))
(assert (= (or (matches a) (matches b)) (or (matches b) (matches a))))
(assert (not (= (matches a) (matches b))))(check-sat)(pop)
; Witness: inclusive upper bound admits the first invalid index.
(push)(assert (= i n))(assert (<= i n))(assert (not valid-index))(check-sat)(pop)
; Witness: a nested descriptor's predicate is not equivalent to arbitrary member.
(push)(assert (matches a))(assert (not (matches b)))
(assert (not (= (or (matches a) (matches b)) (matches b))))(check-sat)(pop)
