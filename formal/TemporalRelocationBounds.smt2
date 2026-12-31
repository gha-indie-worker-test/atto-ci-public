; Exact integer reference for slab growth and lease-relative byte ranges.
; Assumes exclusive allocator ownership, stable logical object offset,
; preserved contents and synchronization through each resolve+copy.
; Not proof of physical allocator relocation, pointer provenance or CPU ordering.
(set-logic QF_LIA)
(declare-const old_base Int)
(declare-const new_base Int)
(declare-const old_region Int)
(declare-const new_region Int)
(declare-const object Int)
(declare-const usable Int)
(declare-const extent Int)
(declare-const off Int)
(declare-const len Int)
(define-fun address_limit () Int 18446744073709551616)
(define-fun header () Bool
 (and (<= 0 old_base) (<= 0 new_base)
      (<= 1 old_region new_region 4294967296)
      (<= (+ old_base old_region) address_limit)
      (<= (+ new_base new_region) address_limit)
      (<= 0 object) (<= 1 extent usable)
      (<= (+ object usable) old_region)))
(assert header)
(define-fun guarded () Bool (and (<= 0 off extent) (<= 0 len (- extent off))))
(define-fun exact () Bool (and (<= 0 off) (<= 0 len) (<= (+ off len) extent)))
(define-fun old_start () Int (+ old_base object off))
(define-fun new_start () Int (+ new_base object off))
(define-fun new_end () Int (+ new_start len))
(define-fun disjoint () Bool (or (<= (+ old_base old_region) new_base)
                                (<= (+ new_base new_region) old_base)))
; 1. Subtraction guard is equivalent to the exact requested span.
(push)(assert (xor guarded exact))(check-sat)(pop)
; 2. Admitted span lies wholly inside both old and grown logical regions.
(push)(assert guarded)(assert (or (< (+ object off) object)
  (> (+ object off len) old_region) (> (+ object off len) new_region)))(check-sat)(pop)
; 3. No nonempty byte access begins outside the current unsigned address space.
(push)(assert guarded)(assert (> len 0))
(assert (or (< new_start 0) (>= new_start address_limit) (> new_end address_limit) (<= new_end new_start)))(check-sat)(pop)
; 4. No nonempty access starts at the requested object's exclusive end.
(push)(assert guarded)(assert (> len 0))(assert (>= off extent))(check-sat)(pop)
; 5. A stale cached pointer from a disjoint retired backing cannot identify
;    any byte of the current mapping.
(push)(assert guarded)(assert (> len 0))(assert disjoint)
(assert (and (<= new_base old_start) (< old_start (+ new_base new_region))))(check-sat)(pop)
; 6. Fresh resolve preserves the logical byte displacement.
(push)(assert guarded)(assert (distinct (- new_start new_base) (- old_start old_base)))(check-sat)(pop)
; 7. Requested-size guard cannot admit padding or negative arguments.
(push)(assert guarded)(assert (or (> (+ off len) extent) (< off 0) (< len 0)))(check-sat)(pop)
; 8. If growth moves the base, a cached absolute address is not the fresh address.
(push)(assert guarded)(assert (distinct old_base new_base))(assert (= old_start new_start))(check-sat)(pop)
; C1: checking slab usable size rather than requested extent admits padding.
(push)(assert (<= 0 off usable))(assert (> len 0))(assert (<= len (- usable off)))
(assert (not guarded))(check-sat)(pop)
; C2: a one-past-end nonempty access passes an inclusive-start-only mutant.
(push)(assert (= off extent))(assert (= len 1))(assert (not guarded))(check-sat)(pop)
; C3: valid last byte may have an exclusive endpoint equal to 2^64.
(push)(assert guarded)(assert (= len 1))(assert (= new_end address_limit))(check-sat)(pop)
; C4: relocation can change the numeric address while preserving logical offset.
(push)(assert guarded)(assert (> len 0))(assert disjoint)(assert (distinct old_start new_start))(check-sat)(pop)
; C5: zero-length endpoint is valid but must not be dereferenced.
(push)(assert guarded)(assert (= off extent))(assert (= len 0))(check-sat)(pop)
