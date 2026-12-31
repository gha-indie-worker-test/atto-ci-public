(set-logic QF_BV)
; Abstract 32-bit byte-addressed rest carrier, 8-byte elements.
; Model permits the exclusive end to be 2^32; not an actual backend ABI.
(declare-const base (_ BitVec 32))
(declare-const count (_ BitVec 32))
(declare-const i (_ BitVec 32))
(declare-const j (_ BitVec 32))
(define-fun wide ((x (_ BitVec 32))) (_ BitVec 64) ((_ zero_extend 32) x))
(define-fun addr ((k (_ BitVec 32))) (_ BitVec 64) (bvadd (wide base) (bvmul (wide k) #x0000000000000008)))
(define-fun end () (_ BitVec 64) (addr count))
(define-fun valid () Bool (and (= (bvand base #x00000007) #x00000000) (bvule end #x0000000100000000)))
(define-fun inrange ((k (_ BitVec 32))) Bool (bvult k count))
; All accessed element bytes fit the validated rest extent and 32-bit space.
(push)
(assert (and valid (inrange i) (or (bvult (addr i) (wide base)) (bvugt (bvadd (addr i) #x0000000000000008) end) (bvugt (addr i) #x00000000fffffff8))))
(check-sat)
(pop)
; Narrowed physical start address is lossless for admitted element accesses.
(push)
(assert (and valid (inrange i) (distinct (wide ((_ extract 31 0) (addr i))) (addr i))))
(check-sat)
(pop)
; Distinct ordered elements do not overlap, even at the address boundary.
(push)
(assert (and valid (inrange i) (inrange j) (bvult i j) (bvugt (bvadd (addr i) #x0000000000000008) (addr j))))
(check-sat)
(pop)
; Shifted indexing (inserting metadata as a first rest item) leaves the extent
; on the final original element. Expected UNSAT for a purported valid access.
(push)
(assert (and valid (distinct count #x00000000) (= i (bvsub count #x00000001)) (bvule (bvadd (addr (bvadd i #x00000001)) #x0000000000000008) end)))
(check-sat)
(pop)
; Sensitivity: omit extent check, or allow a shifted final element address.
(push)
(assert (and (= (bvand base #x00000007) #x00000000) (inrange i) (bvugt (addr i) #x00000000fffffff8)))
(check-sat)
(pop)
(push)
(assert (and valid (distinct count #x00000000) (= i (bvsub count #x00000001)) (bvugt (bvadd (addr (bvadd i #x00000001)) #x0000000000000008) end)))
(check-sat)
(pop)
