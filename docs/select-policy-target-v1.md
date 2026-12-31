# Select policy target conformance v1

Owner-directed specification: [atto-spec #782](https://github.com/atto-lang/atto-spec/pull/782).
This contract is a backend-neutral target registry, not executed guest evidence.
The 20 source fragments (8 target accepts, 12 rejects) in
[contracts/select-policy-target-v1.json](../contracts/select-policy-target-v1.json)
must be embedded in typed source harnesses and pinned as immutable .atto fixtures
before real compiler admission. All eleven backend cells remain NOT_EXECUTED.

The [bounded reservation model](../tests/select-policy-commit-model-v1.test.mjs)
explores two competing invocations, four channel slots, two reservation stamps
per invocation, two actor generations, and one shared commit credit. At depth 12
the model checked 820 distinct states and 16,220 transitions (9 states at the
unexpanded frontier). Four deliberately broken transition rules each yield a
counterexample: partial all reservation, cancelled reservation leak, stale
reservation callback, and missing policy revalidation on disjoint reservations.
The last failure requires two disjoint reservations before either commit;
a test universe of only three channels masked this defect, so it was expanded
to four. This is HOST_ONLY; no actual thread synchronization, channel memory
ordering, fair progress, timer, parser, runtime ownership, or AOT proof.

Run: node --test tests/select-policy-commit-model-v1.test.mjs.
To promote a backend, execute the corresponding real compiler/guest fixtures,
record exact source/head/tree, output and negative no-artifact evidence, and
verify cancellation and resource retirement. Do not promote from a host
model or from missing runner steps.
