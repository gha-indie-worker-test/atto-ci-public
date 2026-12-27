; Fixed positive OS page profiles, unbounded mathematical integer amounts.
; Deliberately QF_LIA: no symbolic divisor or product of two variables.
; Not a proof for arbitrary page sizes, finite-width implementation or RSS.
(set-logic QF_LIA)
(declare-const reserve Int)
(declare-const cap Int)
(declare-const end Int)
(declare-const old Int)
(assert (and (>= reserve cap 0) (>= end 0)))

; page 4096
(define-fun cap4096 () Int (* (div cap 4096) 4096))
(define-fun reserve4096 () Int (* (div reserve 4096) 4096))
(define-fun end4096 () Int (* (div (+ end 4095) 4096) 4096))
(push)(assert (distinct (<= end cap4096) (<= end4096 cap)))(check-sat)(pop)
(push)(assert (<= end cap4096))(assert (or (> end4096 reserve4096) (> end4096 cap) (< end4096 end)))(check-sat)(pop)
(push)(assert (<= end cap4096))(assert (distinct (mod end4096 4096) 0))(check-sat)(pop)
(push)(assert (and (>= old 0) (<= old end4096) (= (mod old 4096) 0) (<= end cap4096)))
(assert (or (< (- end4096 old) 0) (distinct (mod (- end4096 old) 4096) 0)))(check-sat)(pop)
; Mutation controls: raw byte cap accepts an unwritable partial page; subpage old boundary.
(push)(assert (= cap 4097))(assert (= end 4097))(assert (<= end cap))(assert (> end4096 cap))(check-sat)(pop)
(push)(assert (= old 1024))(assert (distinct (mod old 4096) 0))(check-sat)(pop)

; page 16384
(define-fun cap16384 () Int (* (div cap 16384) 16384))
(define-fun reserve16384 () Int (* (div reserve 16384) 16384))
(define-fun end16384 () Int (* (div (+ end 16383) 16384) 16384))
(push)(assert (distinct (<= end cap16384) (<= end16384 cap)))(check-sat)(pop)
(push)(assert (<= end cap16384))(assert (or (> end16384 reserve16384) (> end16384 cap) (< end16384 end)))(check-sat)(pop)
(push)(assert (<= end cap16384))(assert (distinct (mod end16384 16384) 0))(check-sat)(pop)
(push)(assert (and (>= old 0) (<= old end16384) (= (mod old 16384) 0) (<= end cap16384)))
(assert (or (< (- end16384 old) 0) (distinct (mod (- end16384 old) 16384) 0)))(check-sat)(pop)
; Mutation controls: raw byte cap accepts an unwritable partial page; subpage old boundary.
(push)(assert (= cap 16385))(assert (= end 16385))(assert (<= end cap))(assert (> end16384 cap))(check-sat)(pop)
(push)(assert (= old 4096))(assert (distinct (mod old 16384) 0))(check-sat)(pop)

; page 65536
(define-fun cap65536 () Int (* (div cap 65536) 65536))
(define-fun reserve65536 () Int (* (div reserve 65536) 65536))
(define-fun end65536 () Int (* (div (+ end 65535) 65536) 65536))
(push)(assert (distinct (<= end cap65536) (<= end65536 cap)))(check-sat)(pop)
(push)(assert (<= end cap65536))(assert (or (> end65536 reserve65536) (> end65536 cap) (< end65536 end)))(check-sat)(pop)
(push)(assert (<= end cap65536))(assert (distinct (mod end65536 65536) 0))(check-sat)(pop)
(push)(assert (and (>= old 0) (<= old end65536) (= (mod old 65536) 0) (<= end cap65536)))
(assert (or (< (- end65536 old) 0) (distinct (mod (- end65536 old) 65536) 0)))(check-sat)(pop)
; Mutation controls: raw byte cap accepts an unwritable partial page; subpage old boundary.
(push)(assert (= cap 65537))(assert (= end 65537))(assert (<= end cap))(assert (> end65536 cap))(check-sat)(pop)
(push)(assert (= old 16384))(assert (distinct (mod old 65536) 0))(check-sat)(pop)
