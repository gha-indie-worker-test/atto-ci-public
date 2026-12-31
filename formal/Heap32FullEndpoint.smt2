; Candidate geometry refinement of StackHeap32PlacementV2.smt2.
; 32-bit object starts; 33-bit exclusive cursor/capacity admits 2^32.
; Fixed eight-byte alignment; offset zero is not assumed to be null.
; Geometry only: epoch, pins, loans, lifetime and ownership remain separate.
(set-logic QF_BV)
(define-fun limit () (_ BitVec 33) #b100000000000000000000000000000000)
(declare-const cursor (_ BitVec 33))
(declare-const capacity (_ BitVec 33))
(declare-const size (_ BitVec 33))
(assert (bvule cursor capacity))
(assert (bvule capacity limit))
(assert (bvule size limit))
(define-fun pad () (_ BitVec 33) (bvand (bvneg cursor) (_ bv7 33)))
(define-fun start () (_ BitVec 33) (bvadd cursor pad))
(define-fun end () (_ BitVec 33) (bvadd start size))
(define-fun ok () Bool (and (distinct size (_ bv0 33)) (bvule pad (bvsub capacity cursor)) (bvule size (bvsub capacity start))))
(define-fun next () (_ BitVec 33) (ite ok end cursor))
(define-fun wide ((v (_ BitVec 33))) (_ BitVec 64) ((_ zero_extend 31) v))
(define-fun ws () (_ BitVec 64) (bvand (bvadd (wide cursor) (_ bv7 64)) #xfffffffffffffff8))
(define-fun we () (_ BitVec 64) (bvadd ws (wide size)))
(define-fun offset () (_ BitVec 32) ((_ extract 31 0) start))
; Equivalence with widened mathematical arithmetic.
(push)(assert (distinct ok (and (distinct size (_ bv0 33)) (bvule we (wide capacity)))))(check-sat)(pop)
; Valid starts fit 32 bits and reconstruct losslessly.
(push)(assert ok)(assert (or (bvuge start limit) (distinct ((_ zero_extend 1) offset) start)))(check-sat)(pop)
; Exact start/end, alignment, positive extent and bounds.
(push)(assert ok)(assert (or (distinct (wide start) ws) (distinct (wide end) we) (bvult start cursor) (bvule end start) (bvugt end capacity) (distinct (bvand start (_ bv7 33)) (_ bv0 33))))(check-sat)(pop)
; Failed transitions preserve cursor.
(push)(assert (not ok))(assert (distinct next cursor))(check-sat)(pop)
; No successful allocation at full endpoint.
(push)(assert (= cursor limit))(assert ok)(check-sat)(pop)
; Exact end at 2^32 is representable; low 32 bits alone cannot represent it.
(push)(assert ok)(assert (= end limit))(assert (distinct ((_ extract 31 0) end) #x00000000))(check-sat)(pop)
; Zero extent denied.
(push)(assert (= size (_ bv0 33)))(assert ok)(check-sat)(pop)
; Positive allocation advances cursor.
(push)(assert ok)(assert (bvule next cursor))(check-sat)(pop)
; Feasible last aligned allocation and full-span allocation.
(push)(assert (= cursor (_ bv4294967288 33)))(assert (= size (_ bv8 33)))(assert (= capacity limit))(assert ok)(assert (= next limit))(assert (= offset #xfffffff8))(check-sat)(pop)
(push)(assert (= cursor (_ bv0 33)))(assert (= size limit))(assert (= capacity limit))(assert ok)(assert (= next limit))(check-sat)(pop)
; Mutant: truncating end to 32 bits loses full endpoint.
(push)(assert ok)(assert (= end limit))(assert (distinct ((_ zero_extend 1) ((_ extract 31 0) end)) end))(check-sat)(pop)
; Unaligned last byte cannot fit a positive aligned allocation.
(push)(assert (= cursor (_ bv4294967295 33)))(assert (= capacity limit))(assert (= size (_ bv1 33)))(assert (not ok))(check-sat)(pop)
; Nonempty ordinary allocation.
(push)(assert (= cursor (_ bv1 33)))(assert (= size (_ bv8 33)))(assert (= capacity (_ bv32 33)))(assert ok)(assert (= offset #x00000008))(check-sat)(pop)
