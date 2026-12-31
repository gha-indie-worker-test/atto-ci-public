# AI compiler feedback conformance matrix
AI attribution: OpenAI GPT-6.2 Sol. Proposed cases, not executed fixtures.
| Case | Required observation |
|---|---|
| Body-only edit | Unchanged interface dependents reusable; behavioral tests invalidated |
| New overload | Negative resolution dependencies invalidated |
| Ownership/effect change | Dependent checks rerun |
| Actor schema change | Sender/receiver compatibility checked |
| Generic/inline change | Affected specialization/codegen invalidated |
| Delete symbol | No stale resolution |
| Two overlays | No cross-branch leakage |
| Cancel query | No partial publication |
| Stale revision | Explicit rejection |
| Corrupt cache | Fail closed or recompute |
For each: compare normalized clean/incremental diagnostics and actual AOT guest results; rejected revisions produce no admitted artifact. Record exact compiler and fixture hashes, executed steps and statuses. Benchmark p50/p95 on pinned hardware for cold, warm, no-op and 1/10/50 concurrent agents. No reference-model result implies compiler parity.
