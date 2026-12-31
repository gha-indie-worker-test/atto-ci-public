# Reversible computation from state transition to independent checking

Draft extension of [inverse contracts](foundations-reversible-computation-v1.md).
Only the host experiments below have local evidence. No new guest spelling,
effect, CLI option, proof level or backend support is ratified here.

## Profile RIR1

A program maps four initialized, distinct, exclusively owned u64 slots to four
slots in the same order. Each slot ranges over Z/(2^64). All inputs are legal.
No I/O, shared memory, branches, traps, allocations, user callbacks, implicit
rounding or nondeterminism are available inside a region. Its state is 32 bytes.
Instruction storage and temporaries are separate from retained execution history.
A certificate is per program and independent of the input.

Binary grammar uses literal ASCII and LF only, with no trailing data. Source
starts with RIR1 LF, certificate with INV1 LF. Each has 1 through 256 rows of
exactly four bytes, opcode, destination digit, source digit, LF. Digits range
from 0 through 3 and must differ. Invalid rows reject the complete region before
publication. No fallback, normalization, unchecked narrowing or prefix acceptance.

| Row | Transition | Cancellation rule |
| --- | --- | --- |
| aij | Add slot j into i modulo 2^64 | sij |
| sij | Subtract j from i modulo 2^64 | aij |
| xij | XOR j into i | xij |
| wij | Exchange i and j | wij |

Only exchange changes j. All unnamed slots are preserved. Inverse rows appear in
reverse order with identical operand positions. Cancellation follows for each
row by the group law or exchange involution, then for any program by removing
the adjacent final row and its inverse until the list is empty. This establishes
both compositions. A compiler cannot silently replace checked integers with
this modular profile. In particular a checked debit requires its own error
semantics and cannot rely on wraparound.

The validator receives independently selected source bytes, certificate and
both complete emitted sources. Any mismatch, unknown operation, unconsumed
input, resource exhaustion or failed check denies validation. This includes
a coherent pair for a different program. Admit only immutable checked bytes.
An exact source comparison assumes the declared language ABI and a trusted
host toolchain. Never infer native executable equivalence from a source check.

## Implementation and release obligations

| Work | Current boundary and next acceptance test |
| --- | --- |
| 1. Inverse contracts | RIR1 total. For partial domains check forward and inverse preconditions and prove image closure. |
| 2. Numeric profiles | Modular u64 only. Reject implicit float, checked or saturating conversions. Qualify deterministic reductions, fixed point, exact and bounded-error profiles separately. |
| 3. Effects | Route reversible, logged, checkpointed, replayable, compensatable and deterministic requests through the typed annotation registry. Reject contradictory or unsupported effects before code generation. |
| 4. Oracle | Independent host evaluator in qualification only. Never dispatch guest execution to an interpreter. |
| 5. IR | Three standalone emitters. Require typed HIR and MIR origin spans, numeric profile and exact operation mapping for production. |
| 6. Information loss | Reject erased values, ambiguous control paths and missing branch witnesses. Require explicit bounded logging outside the exact profile. |
| 7. Ownership | Prove disjoint exclusive lifetime across the whole region. Reject overlap through slices, captured aliases, shared backing, suspension or invalidated borrows. |
| 8. Inverses | Reverse and dualize the rows. Require typed callable reference and ordinary call tests for any eventual inverse intrinsic. |
| 9. Certificates | INV1 covers inverse rows only. Bind future build receipts to the selected source, flags, target ABI, toolchain and exact artifact. |
| 10. Kernel | Implement independent typed derivation replay for transformations, including negative premise, quota and unsupported-rule tests. Keep RUP evidence separately scoped. |
| 11. C validation | Current standalone C checker compares both complete source artifacts. Wasm validation below is restricted to canonical modules. Native checks cover only the RIR1 SysV code section below. |
| 12. Parity | Test identical vectors across JS, LLVM, Forge, Java, .NET, WASM, Cranelift, Rust, embedded, GPU and HDL. Record unsupported lanes explicitly. |
| 13. Storage | Start with allocation-free core permutations. For alloc collections bound history before writes and verify exact destruction on failures. Keep OS services in std and extended tooling out of Mini by default. |
| 14. Actors | JS and native tests use existing logged scalar turns. Verify sealed write admission, incarnation fencing, idempotency, quota and cancellation before exposing guest recovery. |
| 15. Debugger | Reconstruct an isolated branch from a stable checkpoint plus ordered events. Suppress publication and demonstrate that live actor state and messages remain unchanged. |
| 16. Transactions | Undo only private tentative changes. Test simultaneous failures, durable decisions, fenced recovery, duplicate outbox delivery and crash boundaries under existing Theatre and consensus protocols. |
| 17. Simulation | Test 10,000-step restoration independently of accuracy, conservation, dimensional consistency and error bounds against trusted data. |
| 18. AD | Reconstruct coupling activations from preserved state and pinned parameters. Compare gradients to an independent baseline and account separately for activations, parameters, scratch, checkpoints, RNG and recomputation. |
| 19. Devices | Validate static kernels against the host oracle and actual device execution. Require netlist simulation, ancilla cleanup and target resource bounds. |
| 20. Specialist targets | Optional only. Require declared numerical tolerance for approximate encrypted inference and circuit-level resource and simulator checks for quantum targets. Neither inherits bit-exact certification. |

## Durable boundary

Follow [event sourcing](../architecture/event-sourced-actors-v1.md). Replay is
side-effect free. A local inverse may discard an unpublished candidate. A
published event remains in the journal. Model compensation as a separate
authorized event. Never rewind a Proxy observer, committed transaction,
supervisor epoch, lease, idempotency receipt or delivered message by restoring
local bytes. A debugger works from a private copy. Never grant write authority
through a proof certificate.

## Reproduction

Use [JS #1388](https://github.com/atto-lang/atto-source.js/pull/1388),
[native #2544](https://github.com/atto-lang/atto-source.llvm/pull/2544) and
[formal #166](https://github.com/atto-lang/atto-formal-verification/pull/166).
The formal experiment README pins the inputs. Run both backend tests and the
differential harness. Local evidence covers C, ESM and canonical Wasm on the host.
Full Atto execution, distributed deployments and device execution remain uncertified.

### Typed frontend example

The JS worker extraction test uses existing int locals. The worker computes
the signed projection while the validator sees unsigned bit patterns. With
initial slots (7, INT64_MIN, 5, 3), the three assignments below lower to x01,
x20 and x32 in that order.

    a ^^= b;
    c ^^= a;
    d = d ^^ c;

XOR commutes with projection to 64 bits and the signed result remains in range.
The expected returned d is -9223372036854775807. The inverse restores all slots,
including a, b and c that the return operation would discard. This is why the
certificate covers the mutation region and excludes both initialization and
return. The typed extractor refuses self-XOR, effects, other arithmetic and
computed operands. The ordinary worker still compiles valid irreversible code.

Reproduce with guest.sh at formal revision
ec78ed78137c66ddafb2a96378124741caa7226d. This checks an independently
specified RIR and four complete native and Wasm states for one source example. A general
Atto-to-RIR proof is still outstanding.

### Canonical Wasm artifact profile

A build-time emitter in the JS repository generates an executable Wasm module
directly from RIR1. Its only sections are type, function, export and code, in
that order. Both functions have the sole type (i64 x 4) to (i64 x 4), export
names forward and inverse in that order, and indices zero and one. There are
no locals beyond the parameters. All lengths use minimal unsigned LEB128.
Reject extra bytes, noncanonical encodings, metadata, imports and ambient effects.

For each row push the old destination and old source using local.get in that
order. For arithmetic apply i64.add, i64.sub or i64.xor and local.set the
destination. Exchange instead pops to the destination and then the source.
The row leaves no temporary on the operand stack. Finish with local.get for
slots zero through three followed by end. The inverse body uses the reverse
dual sequence. JS callers interpret i64 results as signed BigInt and project
to unsigned 64-bit words for cross-target comparison.

This target validates executable Wasm bytes against the selected input RIR.
It does not establish the correctness of the engine, machine code, arbitrary
Wasm modules, Atto runtime integration, or source extraction in general.
The separate C and ESM comparison still ends at source bytes. For all targets
reject partial read errors and malformed, overflowing or signed decimal u64
vectors at the qualification boundary.

### RIR2 bounded modular profile

This is a distinct draft profile. Preserve RIR1 byte-for-byte. The RIR2
header is ASCII RIR2 WW NN followed by LF, with one space between fields.
WW is 08, 16, 32 or 64. NN is 02 through 16. One through 256 rows follow.
Each row consists of the RIR1 opcode, two decimal digits for the destination,
two for the source, then LF. Indices are distinct and below NN. No other
bytes are allowed. Every operation uses the same unsigned modular width.
The certificate changes RIR2 to INV2, preserves both fields and emits the
reverse dual rows. Exact canonical ESM is independently checked as well.

The experimental typed lowerer accepts only trusted compiler records for
initialized owned slots of one explicit modular type. Physical IDs must be
a permutation of the slot indices. Names are unique. Require mutable
destinations and two mutable slots for exchange. Copy primitive values
to fresh private storage. This is a local disjointness check. It does not
prove arbitrary pointers, nested borrows or lifetimes across suspension.
No guest syntax change follows from the names used in the host records.

### RIR1 native and replay extensions

On Linux x86-64 SysV, forward and inverse take a private four-word buffer
in RDI. Only RAX, RCX, flags and designated slots may change within a row.
Use the shortest displacement, no padding and a single near return per body.
The validator derives the inverse offset from the forward byte length. Verify
the raw text and the final linked code section separately. The rest of the
executable remains outside the proof. Offline artifacts use the externally
selected profile and independently supplied IR documented in the formal
experiment. A matching source identity and build provenance still need
separate verification.

Host scalar replay uses a fresh branch at a selected accepted version.
Reapply each successful command with its original ID, expected version and
arguments, checking every receipt. Preserve prior deduplication, undo/redo
and quota behavior. Never publish a branch as the live actor. Reject invalid
versions. This does not model external observations or remote rollback.

### Typed RIR2 worker extraction

Atto worker extraction accepts a straight-line block of two through sixteen
distinct signed int locals initialized by representable integer literals.
Only local XOR updates of the destination by a different local qualify.
The final return selects one local. The reversible interval excludes all
initialization and the return. Preserve mutability checks and the signed
64-bit projection. In particular do not lower checked add or subtract to
modular instructions. The host-only mod8/16/32 profiles confer no implicit
source narrowing. The five-slot guest fixture expects x0001, x0200, x0402
and x0304, with signed return 9223372036854775806 in slot three.

### RIR1 little-endian AArch64 and RV64I profiles

Require a private, initialized, eight-byte-aligned four-word buffer. AArch64
uses x0 for the base and x1, x2 for temporaries. RV64I uses a0 and t0, t1
respectively, with compressed instructions disabled. Load the destination
then source. Exchange writes the second temporary to the destination, then
the first to the source. Other operations combine the temporaries in the
first register and write that result to the destination. Each row is four
32-bit instructions. After the last row append exactly one return per
function. Forward starts at zero and inverse starts at 16 times the row
count plus four bytes. No extra padding, imports or branch targets.

Validation covers raw text bytes. It excludes loading, ABI caller behavior,
hardware execution and the complete object. The profile is independently
selected by the caller. Reject mixed targets even if both are well formed.

### Composite layout and bounded control flow

The typed-record experiment flattens an owned record tree in declaration
order, with fixed arrays in ascending index order. A record must have unique
field names. Array elements must have the same structural signature. Reject
shared nodes, cycles, accessors, duplicate physical locations, non-scalar
operands and writes through immutable ancestors. Each fixed path resolves
to one of 2 through 16 distinct primitive slots. Limit nesting to eight.
The existing uniform modular width and independent storage requirements apply.

Unroll only nonempty static repeats. Charge each iteration against the
remaining 256-row budget before expansion, including nested repeats.
Inversion acts on the fully expanded row sequence. A single zero/nonzero
choice may select two independently checked regions using an immutable
scalar slot. Both arms must pass admission even when the initial tag is
known. The inverse evaluates the same guard because neither arm can modify
it, including by exchange. Require uninterrupted private ownership across
the forward and inverse interval or independently restore the exact tag.
The 256-row limit applies per arm. No arbitrary predicates, dynamic array
indices, guest syntax additions or unbounded loops are implied.

### Direct RIR2 LLVM IR

Use a private initialized packed array of width-sized unsigned words, with
native byte order and alignment one. The caller owns the array and supplies
at least slot count times width divided by eight bytes. Both functions take
one pointer and return void. Load both operands before writes. Use plain
width-specific arithmetic without overflow promises. Validate the canonical
LLVM IR against the independently supplied row sequence before compilation.
The LLVM optimizer and emitted machine code remain outside this certificate.

The composite and native host tests are pinned in the formal experiment
README at revision 77eae7bfbfca5c96d27560ed37c1cffbad92cb5f.
