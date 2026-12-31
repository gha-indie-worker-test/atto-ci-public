; Abstract fixed-width digest fields of the v2 receipt frame.
; Hex encoding is assumed canonical, and levels are encoded distinctly.
; No assertion of SHA-256 injectivity or receipt authenticity.
(set-logic QF_BV)
(declare-const a (_ BitVec 2304))
(declare-const b (_ BitVec 2304))
(declare-const la (_ BitVec 2))
(declare-const lb (_ BitVec 2))
; literal,payload,metadata,schema,options,provider,engine,engine_version,policy
(define-fun metadata ((v (_ BitVec 2304))) (_ BitVec 256) ((_ extract 1791 1536) v))
(define-fun omit_metadata ((v (_ BitVec 2304))) (_ BitVec 2048)
  (concat ((_ extract 2303 1792) v) ((_ extract 1535 0) v)))
(define-fun v2 ((v (_ BitVec 2304)) (l (_ BitVec 2))) (_ BitVec 2307)
  (concat #b1 (concat v l)))
; V1 is represented in the same comparison space by zero-padding; the
; version discriminator remains different regardless of padding contents.
(define-fun v1 ((v (_ BitVec 2304)) (l (_ BitVec 2))) (_ BitVec 2307)
  (concat #b0 (concat ((_ zero_extend 256) (omit_metadata v)) l)))
(push)
(assert (= (v2 a la) (v2 b lb)))
(assert (not (= a b)))
(check-sat)
(pop)
(push)
(assert (= (v2 a la) (v2 b lb)))
(assert (not (= la lb)))
(check-sat)
(pop)
(push)
(assert (= (v2 a la) (v1 b lb)))
(check-sat)
(pop)
; Mutant: omission of metadata permits stale context with otherwise equal fields.
(push)
(assert (= (omit_metadata a) (omit_metadata b)))
(assert (= la lb))
(assert (not (= (metadata a) (metadata b))))
(check-sat)
(pop)
; Mutant: omitting level admits distinct obligations.
(push)
(assert (= a b))
(assert (not (= la lb)))
(check-sat)
(pop)
; Mutant: dropping version distinction and padding metadata with zeros
; conflates an older obligation with a v2 context.
(push)
(assert (= a ((_ zero_extend 256) (omit_metadata b))))
(assert (= la lb))
(check-sat)
(pop)
