# Immediate try-select mailbox/default probe (candidate refinement)

Status: **HOST_ONLY / PROPOSED**. The normative Future-first contract in chapter 06 already requires `try select` to perform one immediate probe, not install a pending registration. This model proposes a concrete refinement for one mailbox send versus an explicit default, without selecting a general multi-arm policy or new source syntax.

The historical LLVM #506 candidate submits a selectable asynchronous descriptor, reads its status, then if it observed PENDING attempts to commit default. An independent scheduler can settle the send after the observation and before the default CAS. The default then loses although the old path asserts it won. This counterexample requires the target-credit callback to be able to run concurrently; the model does not establish whether every native caller allows that schedule.

The model's single scheduler-linearized probe never installs a descriptor: it publishes exactly one payload on admission, chooses default on mailbox-full only, or returns exact terminal/setup failure. This is a proposed status-classification profile, not a new checked-error ABI. The existing scheduler try-send path is a candidate implementation for the single-send/default slice, with older queued producer priority preserved. General multi-arm try-select still needs a shared atomic arbitration protocol.

The executable model finds the legacy `submit → observe → credit → default` counterexample after 254 edges; the reference explores 30 states/240 edges with no modeled violation. Six deliberately defective variants are detected: STOP-as-default, resource-as-default, pending descriptor on miss, double enqueue, default after send, repeated probe.

This is an SC abstraction with one probe, boolean credit/resource/liveness and no competing producer queue. It does not prove scheduler memory ordering, guest semantics, fairness, queue ordering, multi-arm atomicity or hard-real-time bounds.
