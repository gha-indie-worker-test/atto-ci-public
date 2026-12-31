(set-logic QF_BV)
(declare-const off (_ BitVec 32))
(declare-const rt (_ BitVec 5))
(define-fun imm8 () (_ BitVec 12) ((_ extract 11 0) off))
(define-fun imm64 () (_ BitVec 12) ((_ extract 14 3) off))
(define-fun encode ((imm (_ BitVec 12))) (_ BitVec 32)
 (bvor #xf94003e0 (bvor (bvshl ((_ zero_extend 20) imm) #x0000000a) ((_ zero_extend 27) rt))))
; Byte unsigned immediate preserves admitted offset.
(push)(assert (bvule off #x00000fff))(assert (distinct off ((_ zero_extend 20) imm8)))(check-sat)(pop)
; Scaled immediate preserves admitted aligned 64-bit offset.
(push)(assert (= (bvand off #x00000007) #x00000000))(assert (bvule off #x00007ff8))(assert (distinct off (bvshl ((_ zero_extend 20) imm64) #x00000003)))(check-sat)(pop)
; Fields remain disjoint from base opcode and SP base register.
(push)(assert (distinct ((_ extract 21 10) (encode imm64)) imm64))(check-sat)(pop)
(push)(assert (distinct ((_ extract 4 0) (encode imm64)) rt))(check-sat)(pop)
(push)(assert (distinct ((_ extract 9 5) (encode imm64)) #b11111))(check-sat)(pop)
(push)(assert (distinct ((_ extract 31 22) (encode imm64)) ((_ extract 31 22) #xf94003e0)))(check-sat)(pop)
; Negative controls for unchecked truncation and alignment.
(push)(assert (= off #x00001000))(assert (distinct off ((_ zero_extend 20) imm8)))(check-sat)(pop)
(push)(assert (= off #x00000001))(assert (distinct off (bvshl ((_ zero_extend 20) imm64) #x00000003)))(check-sat)(pop)
