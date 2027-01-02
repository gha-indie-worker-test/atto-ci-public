; Abstract token-category/body-depth transition; not lexer refinement.
(set-logic QF_LIA)
(declare-const kind Int)
(declare-const value Int)
(declare-const depth Int)
; kinds: 0 identifier, 1 punctuation, 2 symbol, 3 quoted, 4 EOF.
; values: 0 open brace, 1 close brace, 2 keyword, 3 other.
(define-fun valid () Bool (and (<= 0 kind) (<= kind 4) (<= 0 value) (<= value 3) (<= 1 depth) (<= depth 128)))
(define-fun keyword () Bool (and (= kind 0) (= value 2)))
(define-fun open () Bool (and (= kind 1) (= value 0)))
(define-fun close () Bool (and (= kind 1) (= value 1)))
(define-fun admitted () Bool (and valid (distinct kind 4) (not (and open (= depth 128)))))
(define-fun nextDepth () Int (+ depth (ite open 1 (ite close (- 1) 0))))
; Non-identifiers cannot impersonate keywords.
(push) (assert valid) (assert keyword) (assert (distinct kind 0)) (check-sat) (pop)
; Quoted or symbolic values cannot change brace depth.
(push) (assert admitted) (assert (or (= kind 2) (= kind 3))) (assert (distinct nextDepth depth)) (check-sat) (pop)
; Only an actual close punctuation at depth one can complete a body.
(push) (assert admitted) (assert (= nextDepth 0)) (assert (not (and close (= depth 1)))) (check-sat) (pop)
; Accepted step preserves the bounded nonnegative depth range.
(push) (assert admitted) (assert (or (< nextDepth 0) (> nextDepth 128))) (check-sat) (pop)
; EOF cannot complete the body.
(push) (assert admitted) (assert (= kind 4)) (check-sat) (pop)
; Positive real closing delimiter.
(push) (assert admitted) (assert close) (assert (= depth 1)) (assert (= nextDepth 0)) (check-sat) (pop)
; Mutation: value-only keyword matcher accepts a Symbol.
(push) (assert valid) (assert (= kind 2)) (assert (= value 2)) (assert (not keyword)) (check-sat) (pop)
; Mutation: value-only closing brace would prematurely finish on a quote.
(push) (assert admitted) (assert (= kind 3)) (assert (= value 1)) (assert (= depth 1)) (assert (= (- depth 1) 0)) (assert (distinct nextDepth 0)) (check-sat) (pop)
; Mutation: missing nesting guard permits depth 129.
(push) (assert valid) (assert open) (assert (= depth 128)) (assert (= nextDepth 129)) (assert (not admitted)) (check-sat) (pop)
