; Abstract packed-word layout for Rust-style Handle32.
; Positive capacity, 1..30 slot bits, 2..(32-slotbits) generation bits.
; Assumes authenticated allocator entry and serialized release; no physical allocation proof.
(set-logic QF_BV)
(declare-const bits (_ BitVec 32))
(declare-const gbits (_ BitVec 32))
(declare-const cap (_ BitVec 32))
(declare-const slot1 (_ BitVec 32))
(declare-const gen (_ BitVec 32))
(declare-const other (_ BitVec 32))
(define-fun mask () (_ BitVec 32) (bvsub (bvshl #x00000001 bits) #x00000001))
(define-fun maxgen () (_ BitVec 32) (bvsub (bvshl #x00000001 gbits) #x00000001))
(assert (and (bvule #x00000001 bits) (bvule bits #x0000001e)))
(assert (and (bvule #x00000002 gbits) (bvule gbits (bvsub #x00000020 bits))))
(assert (and (bvule (bvshl #x00000001 (bvsub bits #x00000001)) cap) (bvule cap mask)))
(assert (and (bvule #x00000001 slot1) (bvule slot1 cap)))
(assert (and (bvule #x00000001 gen) (bvule gen maxgen)))
(define-fun word () (_ BitVec 32) (bvor (bvshl gen bits) slot1))
(define-fun live () (_ BitVec 32) (bvor gen #x80000000))
(define-fun exhausted () Bool (= gen maxgen))
(define-fun next () (_ BitVec 32) (ite exhausted #x00000000 (bvadd gen #x00000001)))
; O1: word round trip; slot and generation fit disjoint fields.
(push)(assert (or (distinct (bvand word mask) slot1) (distinct (bvlshr word bits) gen) (= word #x00000000)))(check-sat)(pop)
; O2: live entry marker is disjoint from generation.
(push)(assert (or (distinct (bvand live #x7fffffff) gen) (distinct (bvand live #x80000000) #x80000000) (distinct (bvand gen #x80000000) #x00000000)))(check-sat)(pop)
; O3: nonterminal release increments, without wrapping or exceeding cap.
(push)(assert (not exhausted))(assert (or (bvule next gen) (bvugt next maxgen) (= next #x00000000)))(check-sat)(pop)
; O4: exhausted release records zero, never a new generation.
(push)(assert exhausted)(assert (distinct next #x00000000))(check-sat)(pop)
; O5: previous live token cannot identify a nonterminal reissue.
(push)(assert (not exhausted))(assert (bvule other gen))(assert (= other next))(check-sat)(pop)
; O6: capacity leaves no unused zero slot authorized.
(push)(assert (= (bvand word mask) #x00000000))(check-sat)(pop)
; C1: maximum generation with single slot (31 bits) is valid.
(push)(assert (= bits #x00000001))(assert (= gbits #x0000001f))(assert (= gen #x7fffffff))(assert (= word #xffffffff))(check-sat)(pop)
; C2: largest slot width and smallest generation width.
(push)(assert (= bits #x0000001e))(assert (= gbits #x00000002))(assert (= slot1 #x3fffffff))(assert (= gen #x00000003))(assert (= word #xffffffff))(check-sat)(pop)
; C3: exhausted release quarantine has a witness.
(push)(assert exhausted)(assert (= next #x00000000))(check-sat)(pop)
; C4: nonterminal reissue has a witness.
(push)(assert (not exhausted))(assert (bvugt next gen))(check-sat)(pop)
; C5: a mutant omitting generation field distinguishes live reissues.
(push)(assert (not exhausted))(assert (= (bvand (bvor (bvshl next bits) slot1) mask) (bvand word mask)))(assert (distinct word (bvor (bvshl next bits) slot1)))(check-sat)(pop)
