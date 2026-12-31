# Select generation entry fencing (candidate proof obligation)

Status: **HOST_ONLY / PROPOSED**, not a new runtime ABI. This is a sequentially consistent abstraction of a particular native admission/reset protocol, not a proof of the C11 implementation or weak-memory execution.

The inspected native [registration and rearm implementation](https://github.com/atto-lang/atto-source.llvm/blob/9b6835e825f2215f5a0d773d33a1beb24bad99c6/src/main/cpp/oreslang/runtime/NativeSelectArbiter.h) checks OPEN, reads generation and arm bounds, claims an EMPTY arm by CAS, then increments active_tokens. Rearm checks token/physical-loan counts before and after acquiring the REARMING sentinel. Those separate observations do not exclude a registrar that began earlier but has not yet incremented active_tokens.

The executable model produces three SC counterexamples:

- enter, snapshot, claim, seal, reset: a claimed but not accounted registration is overtaken by reset;
- enter, snapshot, seal, reset, claim: an old snapshot permits a stale CAS to claim the new generation's EMPTY arm;
- enter, snapshot, claim, seal, reset, account, finish: delayed cleanup changes the new generation's arm state.

A candidate solution is a generation-entry fence whose shared-entry and exclusive-reset authority are linearized in the **same** atomic admission word (or a proved equivalent). Acquire shared entry before reading generation/state, retain it until all generation-specific mutations and cleanup finish, and acquire exclusive reset only when no shared operation or physical/registration loan remains. Do not substitute an independently observed counter and flag without proving their combined arbitration. A stale operation that enters after reset must revalidate its capability before mutating any field.

The model explores one registration and one reset, under serialized atomic transitions, with no data or physical continuation loan. Legacy 34 states/272 edges: three witnesses. Guarded 25 states/200 edges: zero violations. The model abstracts exclusive acquisition plus reset as one action and has no claim about C11 memory ordering, carrier progress, multiple registrars, STOP, or operation pinning implementation. In particular, a production design must prove that failed entry cannot silently lose a mandatory release, that stale bind/detach/seal callbacks cannot mutate a new arm, and that no gate spins indefinitely on a carrier.

Do not ship a gate or relax retirement checks solely on the basis of this model. Extend the model to real multi-operation and C11/weak-memory interleavings, then use a deterministic interleaving harness and sanitizer tests against the actual runtime.
