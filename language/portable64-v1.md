# Checked 64-bit portability v1

Design target. No guest support or hardware timing certification is implied.
This extends [numeric semantics](numeric-semantics-v1.md) and
[hybrid actor memory](hybrid-actor-memory-v1.md) without changing syntax or ABI.

## Required behavior

* Preserve signed i64 (int) and unsigned u64 (uint) through typing, folding,
  MIR and execution. Reject invalid constants. Dynamic addition and subtraction
  outside the mathematical range signal ArithmeticOverflowError before publishing
  a destination, actor state update or message. Evaluate operands once.
* Native instructions, fixed-size limbs and freestanding helpers must agree.
  For two 32-bit words, propagate carry or borrow into the high word. Unsigned
  overflow includes both high-word arithmetic and its carry adjustment.
  Signed addition overflows when equal-sign inputs change sign. Subtraction
  overflows when unlike-sign operands give a sign different from the left.
  Intermediate unsigned wrap is internal. No heap allocation is needed.
* Keep address bits, general register width, instruction size range, supported
  arithmetic and atomic capabilities independent. Instruction sizes in the
  portable64 profile are inclusive byte ranges. Null denotes an inapplicable
  physical-machine property for the VM. The profile describes test targets.
  Unknown capabilities confer no authority.
* Check wire lengths, products and spans before narrowing. For an accessible
  region of size N require offset <= N and length <= N - offset in a type
  representing all operands. Apply allocation and authority limits separately.
  Keep Ref32 actor-relative. Reconstruct isolated actor data independently.
  Never send native pointers. Limb order in tests is internal to the harness.
* A pair of word stores cannot publish a shared 64-bit value atomically.
  Require qualified atomic support for the exact operation, alignment, ABI,
  memory order and deployment, or explicit synchronization covering all
  accesses. Publish payload before release and consume after matching acquire.
  Reject when required progress or timing bounds cannot be proved. Neither
  lock freedom nor emulation establishes worst-case timing.

## Qualification

Run atto-platform-conformance/tests/portable64/verify.py with the
atto-target-profiles/architectures/portable64-v1.json path as its argument.
Distinguish SMT model, compiled C reference, guest, emulator and physical
hardware results. A guest receipt needs the source and compiler revisions,
target, flags, program identity, execution mode and observed values or typed
errors. Require independent tests for constant rejection, trap handling,
unchanged destinations, threaded publication and mixed-width transport.
No reference result upgrades a guest outcome.

## Multiplication, division and remainder

Compute the mathematical product before deciding representability. Implementations
may instead prove overflow early from unsigned magnitudes. For truncating division
apply the quotient sign after magnitude division. A nonzero remainder carries the
dividend sign and has magnitude below that of the divisor. Test zero divisors
before any native divide or remainder instruction. Both operations signal
DivisionByZeroError in this case. For signed minimum and negative one, division
signals ArithmeticOverflowError and Integer.rem succeeds with zero. Do not
execute a trapping machine divide to obtain this remainder.

Use the same range and error rules in constant evaluation, scalar native code,
software helpers and each vector lane. Preserve the first observable failing
operation in source order. The executable reference uses two unsigned 32-bit
limbs. Its internal status numbers are local to the test.

## Synchronization and target admission

Within an execution agent, sequenced-before contributes to happens-before.
A release publishing a slot synchronizes with an acquire observing that
publication. Happens-before includes the transitive closure of these edges.
Each atomic location has a single modification order consistent with
happens-before. Relaxed counter increments alone do not publish payload bytes.
Sequentially consistent operations additionally participate in a common
total order consistent with these edges. A successful mutex acquisition
observes writes preceding the previous release of that mutex.

Before slot reuse require a reverse edge from completion of the last read
to the next overwrite, or equivalent exclusion. Compare the full generation
before accepting a stale ticket and retire on exhaustion. A failed CAS does
not publish data. Never mix synchronized accesses with racing plain accesses.
Suspending or migrating an actor must preserve these edges. Isolated actors
reconstruct independent guest storage even for immutable messages.

Qualify the target triple, feature set, alignment, memory region and operation
together. A lock-based fallback requires one synchronization domain for every
access, including FFI calls. Reject an unsupported lock-free requirement.
Unbounded retry loops require separate progress analysis before hard real-time
use. Host atomics in a WebAssembly engine do not qualify guest shared memory.

## Native byte counts and checked offsets

Fixed-width scalar values keep their declared range on every target. Source
`int` and `uint` remain 64 bits. A backend ABI byte count is unsigned and
uses the width of its declared field. A host pointer width cannot determine
a guest field width. No implicit conversion between an integer and a nominal
`Pointer<T>` is permitted. See [pointer safety](pointer-aot-safety-v1.md).

For the portable64 native-count fixture, the count field has the target
pointer width W. Inputs are the nonnegative element index, positive byte
stride, nonnegative access width and nonnegative region capacity. Reject a
negative input before converting to unsigned. Require capacity < 2^W.
Calculate offset = index × stride exactly, or reject overflow before using
the product. Require offset ≤ capacity and width ≤ capacity − offset.
Only then may the backend narrow the offset. On failure leave the output
unchanged. Failure must precede forming or dereferencing any native address.

A zero-width span can sit exactly at the end. This confers no permission to
dereference it. Element access still requires a valid element index, correct
alignment, a live region and permission to access it. A wider memory-limit
field can describe a whole 2^32-byte WASM32 memory. Keep that limit wide
when checking addresses. It cannot be encoded in this fixture's u32 count.

For example, a 32-bit count accepts index 536870911 with stride 8, width 7
and capacity 4294967295. Width 8 fails. Index 536870912 must fail even with
width zero because its byte offset is 4294967296. Truncation to zero would
incorrectly redirect the access to the beginning of the region.
