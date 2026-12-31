; Actor runtime memory observation v1.
; QF_LIA abstraction: presence bits distinguish known zero from unavailable;
; all byte values are nonnegative signed-i64 decimal quantities.
; A summed total is legal only over declared, supported, pairwise-disjoint categories.
(set-logic QF_LIA)
(define-fun max-i64 () Int 9223372036854775807)

(declare-const process-id-matches Bool)
(declare-const process-generation Int)
(declare-const expected-generation Int)
(declare-const actor-generation Int)
(declare-const expected-actor-generation Int)
(declare-const actor-id-matches Bool)
(declare-const private-used-present Bool)
(declare-const private-limit-present Bool)
(declare-const private-used Int)
(declare-const private-limit Int)
(declare-const allocated-present Bool)
(declare-const freed-present Bool)
(declare-const allocated Int)
(declare-const freed Int)

; Category presence bits and byte values for the aggregate-eligible components.
; Use the same measurement for quota validation and aggregate attribution.
(define-fun private-heap-present () Bool private-used-present)
(define-fun private-heap () Int private-used)
(declare-const private-shard-present Bool)
(declare-const private-shard Int)
(declare-const stack-present Bool)
(declare-const stack-bytes Int)
(declare-const shared-shard-present Bool)
(declare-const shared-shard Int)
(declare-const mailbox-present Bool)
(declare-const mailbox Int)
(declare-const output-present Bool)
(declare-const output Int)
(declare-const native-present Bool)
(declare-const native-bytes Int)
(declare-const unattributed-present Bool)
(declare-const unattributed Int)
(declare-const include-private-heap Bool)
(declare-const include-private-shard Bool)
(declare-const include-stack Bool)
(declare-const include-shared-shard Bool)
(declare-const include-mailbox Bool)
(declare-const include-output Bool)
(declare-const include-native Bool)
(declare-const include-unattributed Bool)
(declare-const disjoint Bool)
(declare-const total-present Bool)
(declare-const total Int)

(define-fun category-sum () Int
  (+ (ite include-private-heap private-heap 0)
     (ite include-private-shard private-shard 0)
     (ite include-stack stack-bytes 0)
     (ite include-shared-shard shared-shard 0)
     (ite include-mailbox mailbox 0)
     (ite include-output output 0)
     (ite include-native native-bytes 0)
     (ite include-unattributed unattributed 0)))
(define-fun any-included () Bool
  (or include-private-heap include-private-shard include-stack include-shared-shard include-mailbox
      include-output include-native include-unattributed))
(define-fun included-are-present () Bool
  (and (=> include-private-heap private-heap-present)
       (=> include-private-shard private-shard-present)
       (=> include-stack stack-present)
       (=> include-shared-shard shared-shard-present)
       (=> include-mailbox mailbox-present)
       (=> include-output output-present)
       (=> include-native native-present)
       (=> include-unattributed unattributed-present)))
(define-fun bounded ((present Bool) (value Int)) Bool
  (=> present (and (<= 0 value) (<= value max-i64))))
(define-fun valid () Bool
  (and (> process-generation 0)
       (= process-generation expected-generation)
       process-id-matches
       (> actor-generation 0)
       (= actor-generation expected-actor-generation)
       actor-id-matches
       (= private-used-present private-limit-present)
       (bounded private-used-present private-used)
       (bounded private-limit-present private-limit)
       (=> private-used-present (<= private-used private-limit))
       (= allocated-present freed-present)
       (bounded allocated-present allocated)
       (bounded freed-present freed)
       (=> allocated-present (<= freed allocated))
       (bounded private-shard-present private-shard)
       (bounded stack-present stack-bytes)
       (bounded shared-shard-present shared-shard)
       (bounded mailbox-present mailbox)
       (bounded output-present output)
       (bounded native-present native-bytes)
       (bounded unattributed-present unattributed)
       (=> total-present
           (and disjoint any-included included-are-present
                (<= category-sum max-i64)
                (= total category-sum)))
       (=> (not disjoint) (not total-present))
       (=> total-present (bounded true total))))

; P1: a stale process incarnation can never be a valid observation.
(push)
(assert valid)
(assert (distinct process-generation expected-generation))
(check-sat)
(pop)

; P2: private heap use cannot exceed the actor's private heap limit.
(push)
(assert valid)
(assert private-used-present)
(assert (> private-used private-limit))
(check-sat)
(pop)

; P3: freed cumulative bytes cannot exceed allocated cumulative bytes.
(push)
(assert valid)
(assert allocated-present)
(assert (> freed allocated))
(check-sat)
(pop)

; P4: an aggregate cannot include a metric whose value is unavailable.
(push)
(assert valid)
(assert total-present)
(assert include-mailbox)
(assert (not mailbox-present))
(check-sat)
(pop)

; P5: overlapping categories cannot be emitted as an attributed total.
(push)
(assert valid)
(assert total-present)
(assert (not disjoint))
(check-sat)
(pop)

; P6: the attributed total cannot differ from its exact checked sum.
(push)
(assert valid)
(assert total-present)
(assert (distinct total category-sum))
(check-sat)
(pop)

; P7: a category sum above signed-i64 cannot be represented as a total.
(push)
(assert valid)
(assert total-present)
(assert (> category-sum max-i64))
(check-sat)
(pop)

; P8: a known zero and an unavailable metric are distinct representable states.
; SAT is expected: private heap is supported with value zero while shared shard is absent.
(push)
(assert valid)
(assert private-heap-present)
(assert (= private-heap 0))
(assert (not shared-shard-present))
(check-sat)
(pop)

; P9: a supported zero differs from an unavailable metric with no value.
; Only the availability bit exists for the absent metric; SAT is expected.
(declare-const comparison-present Bool)
(push)
(assert valid)
(assert private-heap-present)
(assert (= private-heap 0))
(assert (not comparison-present))
(assert (distinct private-heap-present comparison-present))
(check-sat)
(pop)

; P10: a disjoint, supported, in-range category sum is representable.
; SAT is expected and acts as a non-vacuity control.
(push)
(assert valid)
(assert disjoint)
(assert include-private-heap)
(assert private-heap-present)
(assert (= private-heap 0))
(assert total-present)
(check-sat)
(pop)

; P11: a positive but stale actor generation cannot be accepted.
(push)
(assert valid)
(assert (distinct actor-generation expected-actor-generation))
(check-sat)
(pop)

; P12: matching actor generation cannot compensate for a different actor ID.
(push)
(assert valid)
(assert (not actor-id-matches))
(check-sat)
(pop)

; P13: a matching process generation cannot compensate for a different process ID.
(push)
(assert valid)
(assert (not process-id-matches))
(check-sat)
(pop)

; P14: an unsupported private shard cannot contribute to an attributed total.
(push)
(assert valid)
(assert total-present)
(assert include-private-shard)
(assert (not private-shard-present))
(check-sat)
(pop)

; P15: an unsupported stack cannot contribute to an attributed total.
(push)
(assert valid)
(assert total-present)
(assert include-stack)
(assert (not stack-present))
(check-sat)
(pop)

; P16: included private heap is the same measurement as the quota-checked value.
(push)
(assert valid)
(assert total-present)
(assert include-private-heap)
(assert (or (not private-used-present) (> private-heap private-limit)))
(check-sat)
(pop)

; P17: overflow from the two newly modeled categories is rejected.
(push)
(assert valid)
(assert total-present)
(assert include-private-shard)
(assert include-stack)
(assert (> (+ private-shard stack-bytes) max-i64))
(check-sat)
(pop)

; P18: all eight supported categories can contribute exactly once.
(push)
(assert valid)
(assert total-present)
(assert include-private-heap)
(assert include-private-shard)
(assert include-stack)
(assert include-shared-shard)
(assert include-mailbox)
(assert include-output)
(assert include-native)
(assert include-unattributed)
(assert (= private-heap 1))
(assert (= private-shard 2))
(assert (= shared-shard 3))
(assert (= mailbox 4))
(assert (= output 5))
(assert (= native-bytes 6))
(assert (= stack-bytes 7))
(assert (= unattributed 8))
(assert (= total 36))
(check-sat)
(pop)
