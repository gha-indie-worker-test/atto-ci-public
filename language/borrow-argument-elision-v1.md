# Borrow-aware argument elision — BAE-v1 (candidate)

**Status:** performance contract / draft. This does not change AttoLang
ownership semantics, authorize general pointer reuse, or certify any backend.
It applies to the versioned borrow-by-default profile defined in
[implicit-argument-borrow-v1.md](implicit-argument-borrow-v1.md).

## The semantic invariant

For a nonprimitive, nonconsuming parameter, `f(x)` and
`f(borrow! x)` issue the same readonly loan; `f(mut x)` and
`f(borrow! mut x)` issue the same exclusive loan when admitted. The
compiler must produce equivalent observable behavior for either spelling.
Neither spelling allocates an owned object, performs a deep or shallow copy,
implicitly shares a capability, or transfers ownership.

**Passing a handle physically is not a semantic object copy.** Ordinary
parameter passing may still require a register move or a stack write.
BAE does **not** demand that the compiler avoid these necessary ABI transfers.
In particular it must not replace one pointer-sized value with an extra
pointer-to-pointer dereference just to describe a no-copy optimization.

## Eligible zero-copy / no-wrapper lowering

Baseline: checker-only call-loan records, not runtime-class objects. An
ordinary borrow passes the existing guest object handle, preserving ownership,
origin, generation/domain information and lifetime in typed IR. Do not create
a heap borrow wrapper or extra owned class slot to model an implicit loan.

A backend MAY omit a redundant reference movement by register coalescing or
SSA propagation, or erase the whole boundary by inlining, when it proves
equivalent ordering, effects, exceptional cleanup and observability.
Wasm reference handles can remain i32 values even when the guest object itself
lives in linear memory; they are not publicly forgeable raw pointers.

### BAE-v1 candidate executable subset

A resolved, monomorphic **top-level** synchronous function may be inlined at
a borrow-by-default call only if all are true:

1. Exactly one class formal is explicitly tracked in typed IR as BorrowRead
   (not BorrowWrite, Take, Share, or an unversioned legacy owned formal).
2. The entire typed callee body is exactly a direct read of one **public
   ordinary** scalar `int`, `bool`, or `float` field on formal slot 0,
   returned immediately. No locals, second statement or control flow.
3. The read is ordinary FieldGet, not sealed actor state, a protected field,
   FFI, computed property, virtual call, interception hook, or an access with
   unproven authority.
4. Argument expression is evaluated **exactly once** and remains subject to
   the original borrow-checker call-loan and conflict checks, including
   argument order and live loans. The optimized read uses the same receiver
   and field offset as the original typed callee.
5. The implementation cannot bypass instrumented/observable tracing,
   cooperative-scheduler accounting, runtime safepoints, checked exceptions,
   profiler semantics where required by profile, or function hot-reload
   semantics. If any apply or cannot be proved equivalent, use the original
   call. Do not emit a new raw pointer or unverified lifetime.
6. Preserve the callable's normal function body and ABI for all other callers
   (including external/exported uses); the call-site optimization is optional.

This is deliberately narrower than general-purpose inlining. It is a
proof-gated optimization, not a new `borrow!` variant or new user keyword.

### BAE-FWD-v1: frame-free forwarding without inlining

An explicit formal `borrow! Data data` declares a readonly nonowning
parameter; `borrow! mut Data data` declares an exclusive loan. The bang
is contiguous with the keyword. The notation is contextual in formal
position and does not allocate a new runtime borrow object.

```atto
fnc calculate(borrow! Data data) -> int {
    return data.x + data.y;
}
fnc process(borrow! Data data) -> int {
    return calculate(data);
}
```

Forwarding an already borrowed formal to a resolved synchronous readonly
formal with compatible type and provenance is a checked reborrow.
`calculate(data)` and `calculate(borrow! data)` must preserve identical
owner identity, access rights, lexical argument evaluation and lifetime.
This explicit-formal forwarding rule is independent of the migration to
plain owner arguments. It grants no implicit mutable escalation, ownership
transfer, or longer lifetime. Ordinary ownership/type admission remains
authoritative.

In addition to the pure-getter inline subset above, a backend may retain
the call boundary and eliminate a reference move (e.g. through argument
register coalescing or a tail branch). For a frame-eliding forwarder it
must establish all of:

- The forwarded operand is the original incoming handle, with live,
  compatible loan authority and the same authenticated allocation domain.
  Shared borrows may alias; mutable forwarding needs exclusivity.
- The target is resolved, synchronous and ABI-compatible, including
  hidden heap/region arguments and return/effect convention.
- No address into a retiring caller frame, pending cleanup, cancellation
  obligation, suspension, required tracing, scheduler event or hot-load
  boundary is elided. Preserve callee checked arithmetic and exceptions.
- Zero physical movements additionally require register/location identity
  and no intervening clobber. SSA identity or a tail-call hint alone is
  insufficient evidence.

Use the original checked ABI if any condition is unknown. A normal
non-tail reborrow can still be legal when frame elision is not. Do not
make optimization eligibility a source-language rejection.

### Executed evidence (bounded native slice)

LLVM [#1370](https://github.com/atto-lang/atto-source.llvm/pull/1370)
implemented canonical explicit class formals and direct incoming-class
readonly reborrowing. Actual compiler execution at O0/O2 and explicit /
implicit LLVM IR equality passed in
[run 47202215554](https://github.com/athlet-o/athleto-e2e/actions/runs/47202215554).
LLVM [#1373](https://github.com/atto-lang/atto-source.llvm/pull/1373)
adds a non-inlined x86-64 Linux machine-code gate; the
[executed job](https://github.com/athlet-o/athleto-e2e/actions/runs/47204226110/job/144603850900)
observed three source forwarding symbols consisting of a single direct
jump, zero moves/spills and two successful linked guest executions.
This does not certify arbitrary method/struct/closure forwarding, actor
heap offsets, Java speedup, other targets or independent backend parity.
The bounded model in [atto-index.rs #126](https://github.com/atto-lang/atto-index.rs/pull/126)
is an independent abstract check, not machine proof.

## Distinguish read and write authority

- Two BorrowRead references **may alias**. Do not mark readonly loans
  `noalias` merely because they are borrowed. Readonly does not itself
  establish immutability across mutable aliases, threads, FFI or callbacks.
- BorrowWrite requires proven exclusivity over its whole region; only then
  may a backend exploit suitable alias metadata, and it must preserve
  trap/exception/unwind behavior and all reborrows.
- Take transfers authority; it cannot be turned into a readonly loan.
- `copy! x` makes a new shallow root (with proved sharing of child
  references); `copy!! x` makes an independent mutable graph where proved.
  BAE cannot simply reuse `x` for either observable copy operation.
- Actor state, cross-domain messages, async suspensions, pinning, generation
  fencing, closure escape and FFI all require their own checked boundaries.

## Compiler conformance and acceptance

1. For the candidate pure getter, compile `inspect(x)`,
   `inspect(borrow! x)`, and direct `x.value` with the **same**
   definitions. When the optimizer is enabled, the caller function machine
   instructions should be equal (Wasm may be compared byte-for-byte if the
   deterministic module still contains the unchanged callee body).
2. Prove exactly one owner class local in the caller; no synthetic guest
   borrow-wrapper local, allocation, refcount or memcpy. Preserve the
   borrowed formal in typed IR and metadata.
3. Reject elision for a mutable formal or a callee with a side effect,
   additional statements, protected state, unknown effects, dynamic dispatch,
   unsupported lifetime or unknown actor/FFI boundary. Execute relevant
   positive guests and verify no artifacts for invalid ownership programs.
4. Separately measure generated code and benchmark before claiming a speedup.
   Elision may be neutral or worse in the face of code size, register
   pressure, instruction cache or missed runtime optimization.
5. Pin compiler source commit/tree and actual guest output; a zero-step
   GitHub Actions run or a source-only oracle is NOT_EXECUTED, not PASS.

## Backend staging

- **Rust/browser/Wasm:** candidate codegen slice in
  [atto-source.rs borrow-getter-elision-v1 branch](https://github.com/atto-lang/atto-source.rs/tree/feat/borrow-getter-elision-v1-20261122),
  stacked on borrow-default and mutable-borrow drafts; requires executed
  compiler and guest verification before promotion.
- **LLVM:** the explicit-class-formal forwarding slice and x86-64 gate described above are implemented; the full borrow-default and getter-inlining profile is not certified.
- **Java/GraalVM, Forge, .NET Native AOT, independent Wasm and other
  atto-source.* targets:** audit existing optimization and alias metadata;
  preserve the common semantic contract and add equivalent guarded tests.
  Their implementations are NOT asserted by this document.

BAE has no mandatory user-visible syntax and must never change the
versioned compatibility profile. Fallback to ordinary checked calling
conventions is always correct when proof is unavailable.

## Reference checks
Run `node tests/borrow-elision-reference.mjs` for fail-closed abstract eligibility, single-evaluation and alias-metadata checks. This oracle does not inspect a compiler's IR, machine code or performance. The opt-in source-profile and all backend acceptance gates remain unchanged.
