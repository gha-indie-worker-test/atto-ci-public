; Mathematical same-allocation, same-stride byte geometry; not a borrow-authority proof.
(set-logic QF_NIA)
(set-option :timeout 10000)
(declare-const b Int)(declare-const n Int)(declare-const s Int)
(declare-const o Int)(declare-const w Int)(declare-const p Int)(declare-const q Int)
(declare-const lo Int)(declare-const hi Int)(declare-const l Int)(declare-const h Int)
(declare-const i Int)(declare-const j Int)(declare-const x Int)(declare-const y Int)
(define-fun cap () Int 4294967296)
(assert (and (<= 0 b) (> n 0) (> s 0) (<= (+ b (* n s)) cap)
             (<= 0 o) (> w 0) (<= (+ o w) s)
             (<= 0 p) (> q 0) (<= (+ p q) s)
             (<= 0 lo) (< lo hi) (<= hi n)
             (<= 0 l) (< l h) (<= h n)))
(define-fun disjoint () Bool (or (<= hi l) (<= h lo) (<= (+ o w) p) (<= (+ p q) o)))
(define-fun addr ((k Int)(offset Int)) Int (+ b (* k s) offset))
(define-fun shared-index () Int (ite (>= lo l) lo l))
(define-fun shared-byte () Int (ite (>= o p) o p))
; Soundness: no two covered bytes can coincide when the formula says disjoint.
(push)(assert disjoint)(assert (and (<= lo i) (< i hi) (<= l j) (< j h) (<= o x) (< x (+ o w)) (<= p y) (< y (+ p q))))(assert (= (addr i x) (addr j y)))(check-sat)(pop)
; Completeness: when non-disjoint, constructive shared index and byte are in both.
(push)(assert (not disjoint))(assert (not (and (<= lo shared-index) (< shared-index hi) (<= l shared-index) (< shared-index h) (<= o shared-byte) (< shared-byte (+ o w)) (<= p shared-byte) (< shared-byte (+ p q)))))(check-sat)(pop)
; Accepted geometry bounds every byte to the 4 GiB allocation cap.
(push)(assert (and (<= lo i) (< i hi) (<= o x) (< x (+ o w))))(assert (or (< (addr i x) b) (>= (addr i x) cap)))(check-sat)(pop)
; Nonvacuity controls: both classes of geometry are possible.
(push)(assert disjoint)(check-sat)(pop)
(push)(assert (not disjoint))(check-sat)(pop)
; Mutation: falsely treat overlapping index ranges as disjoint when field starts differ.
(push)(assert (distinct o p))(assert (not disjoint))(check-sat)(pop)
