# Immutable capture and computed callable qualification

Evidence classes must not be combined into a compiler pass.

* `node formal/immutable-capture-escape-refinement.mjs`: 4,096 four-node directed graphs (excluding self edges), all 16 sink masks, three sink categories and all four roots. 786,432 comparisons against Floyd-Warshall reachability: 671,232 escaping/conservatively ineligible and 115,200 local; four mutations detected. Graph construction, lifetime facts and alias completeness are assumed, not proved.
* Native host reference `formal/immutable_capture_reference.c`: tested with Clang/GCC at O0/O2 and Clang O1 ASan/UBSan on Linux x86-64, all five passed. Each run compares scalar lifting and a const stack capture environment against an independent widened arithmetic reference over 1,000 input triples; 520 overflow outcomes, 2,000 calls, zero wrapped malloc/calloc/realloc in the armed region. A non-elidable positive allocator control is required. Exact source blob 1e48f2f3c18226b448a39ec97163852ea6954339. HOST_REFERENCE_ONLY, not production compiler or complete heap observation. Example command:
  
      clang -std=gnu11 -O2 -Wall -Wextra -Werror -fno-builtin formal/immutable_capture_reference.c -Wl,--wrap=malloc,--wrap=calloc,--wrap=realloc -o /tmp/atto-capture-reference
      /tmp/atto-capture-reference

* LLVM #1205 stacks on typed #1203 and admits only bounded closed positional checked i64 expressions. Existing backend lowers arguments in source order. Six new source fixtures at O0/O2; corresponding Rust #895 and Java #2142 guest cases authored. All actual compiler runs remain NOT_EXECUTED. Computed caller IR translation validation and actual first-trap invocation behavior remain pending.

Production immutable-capture admission must establish the exact lexical binding, immutable scalar value, initialization before capture, correct evaluation time, absence of escape and suspension, and disjoint ownership/borrow requirements before scalar lifting. Do not infer any of these from the host reference. No private source export is authorized by this qualification.

## Production scalar-lifting candidate

LLVM #1207 (stacked on #1205) admits a restricted whole terminal immediate
call in a straight-line scalar main. Prior initialized locals must all be
immutable scalar i64, with bounded pure arithmetic initializer trees and
no ownership or suspension effects. Explicit parameter names shadow outer
bindings. Only actually read captures become hidden value parameters, in
first-use order, before the ordinary positional arguments. Maximum eight
total ABI slots. No environment pointer, stored callable or escaping
closure is admitted by this slice. The normal type/ownership/codegen passes
remain required. Eight positive fixtures x O0/O2 and eight rejections are
authored; exact compiler head execution remains NOT_EXECUTED. Signature
checks and allocation-symbol scanning do not prove physical heap behavior.
Java #2142 has eight analogous JVM result witnesses; Rust #895 retains the
existing E_CAPTURE denial and is not yet capture-capable in this profile.

`node formal/immutable-capture-binding-refinement.mjs` enumerates 983040
four-name, four-read cases, varying parameter masks, eligible outer capture
masks and initialized masks. 301440 admitted, 681600 denied. Four mutations
(first-use sorting, duplicate captures, ignoring shadowing, ignoring
initialization) detected. The model does not establish production lexical
scope extraction or native machine-code behavior.

Native reference source blob 1e48f2f3c18226b448a39ec97163852ea6954339 was
recompiled and rerun in all five local configurations; 1000 triples and
2000 invocations per configuration, 520 overflow outcomes per configuration,
zero wrapped allocations, positive allocator control passed. HOST_REFERENCE_ONLY.

## Capture layout and terminal scalar lifting (2026-11-29)

`node formal/scalar-capture-layout-refinement.mjs` enumerates 1,396,736
bounded lexical reference/layout cases: 439,256 admitted, 957,480 denied,
six mutation controls. It checks first-use capture order, deduplication,
parameter shadowing, initialization and immutability against an independent
lookup oracle. This is per-reference eligibility, not the stricter
whole-function profile or general closure proof.

LLVM #1207 is the stacked production candidate, with captures preceding
explicit arguments in the private helper ABI. The hardened parser requires
a straight-line terminal scalar call and eligible already-initialized locals;
capture initializer traversal is bounded across all locals. No new stored,
escaping, mutable or borrowed closure semantics are qualified. The native
harness checks the helper signature and caller's capture-slot provenance
in addition to execution. Handwritten two-capture IR accepted by the
isolated textual checker, six local mutations rejected (swapped/duplicate
capture, missing/double store, wrong slot, discarded result); Clang O0/O2
reference returned 17. This does not establish CFG dominance, checked
arithmetic lowering or actual production IR shape. The production script
and actual compiler guest runs remain NOT_EXECUTED.

Repeated exact-blob native immutable-capture C reference: Clang/GCC O0/O2
and Clang ASan/UBSan all pass, 10,000 calls total, zero wrapped allocations
in the armed regions. HOST_REFERENCE_ONLY.

Cross-backend status: LLVM #1207 candidate implements the restricted
terminal scalar lift; Java #2142 latest head has eight corresponding
source/guest witnesses but no executed qualification; Rust #895 adds
explicit E_CAPTURE rejection witnesses while its closed-callable profile
does not yet admit capture lowering. Do not treat a rejection as positive
semantic parity. Other backend cells remain NOT_EXECUTED. No source
export approval or runner evidence is inferred.

## Immutable capture translation gate

LLVM #1207 repaired a corrupted test heredoc and now uses the exact
`formal/immutable-capture-llvm-verifier.mjs` blob
3804af3262cd92352744725520e3ff8b485df686. Independent self-test:
one accepted handwritten reference and twelve rejected injected defects.
The verifier compares the complete restricted guest/helper trace against
fixture-owned expected initializers, ordered source slot reads, argument
binding, checked intrinsics and overflow successors, slot lifetimes, and
returns. It requires explicit known slot names, lifetime intrinsic spellings,
unoptimized CFG shape, and well-formed LLVM IR verified separately. It is
not a whole-module or machine-code proof. All eight positive compiler
fixtures are wired to this verifier, but actual compiler IR execution remains
NOT_EXECUTED. Unexpected valid compiler output must be reviewed, not silently
accepted or skipped.

Rust #902 extends existing scalar capture source provenance for val
callables while const and explicitly typed closed callables remain capture-free.
Independent provenance model: 69888 comparisons, 1272 admitted, 68616 denied,
four mutation controls and two resource checks. Actual Rust build and guest
execution remain unobserved. No private source export authorization granted.

## Rust definition-time snapshot and computed argument slice

`node formal/scalar-capture-snapshot-refinement.mjs`: 411771 bounded traces
through nested name shadowing, scope exit and repeated calls, 117900 invalid
scope traces, 293871 valid traces with 746451 modeled invocation results.
Three mutation controls detected (call-time lookup, shadow-driven snapshot
change, consumption on first call). This is a model of immutable scalar
snapshots only; no production borrow or runtime closure proof.

Rust #902 restores/extends the existing inferred val direct-call capture
profile, including initialized const source values and checked computed
integer expressions. Const callable declarations and explicitly typed closed
callables retain their existing no-capture gate. The candidate additionally
infers capturing-val argument types from bounded closed arithmetic without
evaluation, and adds four actual compiler guest targets. The guest gate
rejects all memory/table sections, including unexported ones. A local Node
reference test accepted a handwritten memoryless module returning 42n and
rejected valid modules with unexported memory or table. This verifies the
section restriction only, not the actual compiler artifacts. Rust build and
actual guest execution are still NOT_EXECUTED. No private export authorized.
