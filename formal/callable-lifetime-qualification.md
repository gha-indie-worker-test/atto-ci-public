# Callable lifecycle reference model and backend qualification contract

Run `node formal/callable-lifetime-model.mjs` (no dependencies).
This is an independent finite-state model, not a compiler implementation.
The two modeled capture slots represent initialized environment obligations:
cleanup of a borrowed capture retires its slot/loan, not the borrowed referent.
The model is exhaustive only for its finite abstract state space; it abstracts
capture registration order, mutable loans, nested environments, concurrency,
arena reclamation and allocator failure. The model's conservative suspension
and transfer guards are candidate restrictions, not new language syntax or
a ruling that every safe borrowed suspension must be rejected.

## Required executable backend witnesses

| ID | Scenario | Observable obligation |
| --- | --- | --- |
| C01 | Capture-free direct invocation | correct result; zero environment allocation |
| C02 | Immutable scalar capture, nonescaping | result preserved; zero heap environment allocations |
| C03 | Borrowed stack closure | valid invocation while owner live |
| C04 | Borrowed stack closure escapes scope | compile-time lifetime rejection; no emitted artifact |
| C05 | Move owned callable | exactly one active owner; moved-from use rejected |
| C06 | Two captures, second initialization fails | only initialized owned captures cleaned; no leaked environment |
| C07 | Normal destruction | each initialized owned capture dropped exactly once |
| C08 | Context arena closure | invocation within context; no use after context retirement |
| C09 | Suspend/resume owning callable | environment live throughout suspension; no premature drop |
| C10 | Cancellation while suspended | cleanup exactly once after continuation retirement |
| C11 | Outstanding loan at destruction | reject or defer destruction according to checked semantics |
| C12 | Borrowed cross-actor transfer | reject unless independently justified by the language's transfer rules |
| C13 | Native AOT indirect invocation | correct result via precompiled target; no runtime compilation |
| C14 | Static ReturnOf | exact result carrier and qualifiers preserved; no evaluation |
| C15 | Nullary vs Unit parameter | different signatures and arity checks |
| C16 | Equivalent result annotations | same typed signature; equivalent runtime behavior |

## Qualification lanes

Track independently for atto-source.java, .llvm, .rs, .net, .forge,
.cranelift, .wasm, .js, and .hdl. Every cell is NOT_EXECUTED in this PR.
HDL requires an independently defined synthesizable profile; unsupported
cells are not passes. JS semantic qualification does not imply host-engine
zero-GC. JVM/native-image execution does not by itself certify zero-GC.
Wasm guest execution is not evidence of native machine-code AOT.

Evidence for each applicable cell must bind the source commit and tree,
compiler artifact digest, target/ABI/optimization profile, fixture digest,
actual compiler and executable exit, expected output/diagnostic, and
allocation/destruction observations when applicable. A missing receipt,
unsupported capability, cancelled run or model-only result cannot mark a
compiler cell passed. No allocation inference from absence of Wasm imports.
Native AOT must additionally demonstrate linked executable execution and
absence of runtime code generation for the admitted profile.

Source stays within approved repository/runner boundaries. No private source
mirroring without an authorized destination and repository-policy admission.

## Ordered retirement model (v2)

Run `node formal/callable-ordered-retirement-model.mjs`. Independently
explores three initialized slots in all registration orders, two shared loans,
one exclusive loan, one ownership move and the interleavings of invocation,
suspension, resume, cancellation request and retirement. Assumes reverse
registration-order cleanup as a proposed profile contract pending language
specification confirmation. This is an abstract sequential interleaving
model, not a proof of atomics, memory ordering, thread scheduling, fairness
or unbounded progress.

Executed in a JavaScript environment before commit: 231 reachable states,
320 legal and 4300 rejected action attempts, 9/9 single-rule mutations
detected, 12/12 fixed abstract trace expectations matched. The model treats
cancellation as a cleanup request, not proof that a running or parked
continuation has retired. The replay harness is tested only against synthetic
traces; no compiler emits or consumes these events yet.

Java companion: atto-source.java#2141 adds a non-vacuous Task carrier
projection test with direct typed controls and bidirectional use of the
projected type. Actual JUnit and native AOT execution remain pending.

## Next proof work

Add ordered cleanup traces, distinct immutable/exclusive loans, nested captures,
actor transfer ownership identity, cancellation/retirement interleavings and
a refinement map from emitted compiler lifecycle events to model transitions.
A mutation detection receipt measures sensitivity to modeled defects; it is not
a proof that all implementation defects are detected.

## Incarnation and native ABI witnesses (v3)

Run `node formal/callable-incarnation-retirement-model.mjs`. The finite
model covers two independent callable slots with up to two incarnations
per slot. Only previously issued completion tickets may be replayed.
Executed result: 289 reachable states, 578 legal transitions, 4624 rejected
action attempts and five out of five injected rule violations detected.
Stale-generation mutation requires actual slot reuse; wrong-slot mutation
requires two issued tickets. This is sequential interleaving safety, not a
proof of memory ordering, unbounded progress or production runtime code.

Native companion atto-source.llvm#1195 supplies handwritten LLVM IR and a
C harness with a reproducible Linux x86_64 runner. Five local configurations
passed, each with 30001 invocations and zero wrapped allocator calls during
the invocation phase, plus a positive allocation-interception control.
This is HOST_REFERENCE_ONLY, not Atto compiler lowering evidence. No
backend qualification cell changes status. The next refinement obligation
is a compiler-produced native guest plus allocation and lifecycle receipts.

## Closed scalar callable refinement (v4)

Run `node formal/closed-scalar-callable-refinement.mjs`.
The independent reference compares recursive checked signed-i64 semantics
with a postorder stack instruction model for literals, negation, addition,
subtraction and multiplication. Exhaustive over expression trees of height
at most two and nine chosen boundary literals: 204633 expressions, 78455
value outcomes, 126178 overflow outcomes; three of three single-rule
mutations detected (reversed subtraction, wrapping, discarded return).
This is neither an unbounded arithmetic theorem nor production codegen.

LLVM candidate atto-source.llvm#1198 lowers a bounded closed immediate
nullary expression to a private checked Function/Call helper, with 26
intended native execution targets and nine no-IR rejection cases. It is
unexecuted; syntax admission, helper identity and emitted IR remain subject
to actual compiler qualification. Formatter #116 merged with exact-head
5/5 lambda source-fidelity tests; this does not promote any compiler cell.

## Full-width arithmetic SMT obligations (v5)

Run `z3 formal/checked-callable-i64.smt2`. Six counterexample queries must
return UNSAT, followed by three mutation controls returning SAT. UNKNOWN,
timeouts, missing results or extra results do not qualify. Executed locally
using the installed Z3 shared library with the exact committed SMT-LIB blob.
Addition, subtraction and unary negation use a signed 65-bit exact reference
and 64-bit sign-based overflow checks. This is full operand-width coverage,
not a proof of production compiler translation or unbounded expressions.
Multiplication is covered only by the earlier bounded expression model.

The same seven varied-result closed scalar cases are authored in LLVM #1198,
Rust #895 and Java #2142: outputs 0, 17, 29, 65, 19, 31 and 11. LLVM uses
immediate invocation and Rust/Java use local direct callable bindings. These
are aligned semantic witnesses, not identical source or binary receipts.
Compiler execution remains NOT_EXECUTED until exact-head guest logs exist.
Java #2142 is a non-destructive restack of #2141 on updated #2134.

## Full-width multiply and restricted LLVM translation validation (v6)

Run `z3 formal/checked-mul-i64.smt2`. Three UNSAT proof obligations and
three SAT mutation controls were executed locally against the exact Git
blob. The low 64 bits of a sign-extended 128-bit product equal modular
64-bit multiplication; the signed fit predicate on an arbitrary 128-bit
product is equivalent to the signed i64 range and ensures exact result
preservation. Signed i64 times signed i64 fits in signed i128 since its
absolute product is at most 2^126. This establishes the decomposition,
not a proof of an independently implemented multiplication algorithm.

Run `node formal/closed-scalar-llvm-translation-validator.mjs` for three
accepted handwritten reference helpers, eleven rejected mutations and
 two resource-limit controls (source AST depth and expanded SSA DAG).
With arguments module.ll, helper name, and expected AST JSON, the validator
requires one private/internal nullary i64 helper, an exact checked-intrinsic
postorder expression sequence, matching extractvalue operands, overflow
branches to llvm.trap/unreachable, and the correct full-width return term.
Unsupported formatting, optimizations, attributes on instructions,
additional instructions or CFG shapes fail closed. It assumes well-formed
LLVM IR; Clang/LLVM validation is still required. This is not a full IR
parser, entrypoint/callsite verifier, module integrity check, or proof of
machine code or arbitrary optimization. The exact source AST is supplied
by the fixture rather than extracted from compiler HIR.

Identical validator blob is integrated into the LLVM #1198 candidate
native guest harness for seven shared varied-result cases before O0/O2
native linkage. Node is now an explicit prerequisite for this dedicated
candidate test. Actual compiler-generated IR has not yet been validated;
helper symbol spelling, constant folding and metadata compatibility are
pending qualification. The LLVM PR also has a merge conflict at the
previously inspected head. No compiler status is promoted by this work.

## Scalar call chain and native process status (v7)

Run `z3 formal/native-exit-status-i64.smt2`: four UNSAT obligations and
three SAT mutation controls executed locally, exact Git blob verified.
For every i64 value, an unsigned <=255 test is equivalent to signed
membership in [0,255]. Invalid values map to process status 1 before
OS truncation; valid values retain identity. This covers only a scalar
entrypoint without runtime cleanup failure, not arbitrary guest semantics.
Run `python3 formal/native-exit-status-reference.py` with Clang on Linux
x86_64: nine handwritten IR cases at O0/O2, 18/18 native host executions
passed. Exact tested script blob verified; HOST_REFERENCE_ONLY.

Run `node formal/closed-scalar-llvm-call-boundary-validator.mjs`:
three accepted synthetic call chains and eleven rejected mutations.
The separate helper validator is still required. The caller validator
requires the selected guest to invoke exactly the selected nullary helper
and return its i64 value, and the scalar C entrypoint to invoke that guest,
check its full-width range, truncate and select the correct status. It
assumes well-formed LLVM IR; unsupported shape fails closed. It neither
verifies all module definitions nor proves optimized machine code.
Identical validator blob integrated in LLVM #1198 for seven shared cases;
six more native boundary fixtures added (12 intended O0/O2 executions).
Rust #895 adds six matching full-width guest i64 results, NOT OS exit
statuses. Actual backend execution remains pending. No private source
export or new backend admission is implied.

## Quotient multiplication guard (v8)

The signed-width w-bit algorithm handles a=0 separately and a=-1 with
an explicit minimum-value check. For all remaining a, division of the
wrapped signed product r by a is defined. Let p=a*b be the exact product,
and M=2^w. Then r-p is a multiple of M. If truncating r/a equals b,
Euclidean-style signed division gives r=a*b+rem with |rem|<|a|<M.
Consequently rem=r-p is a multiple of M with magnitude below M, so rem=0.
Thus the quotient check accepts exactly representable products; conversely
an in-range exact product has quotient b. The special cases avoid divide
by zero and minimum/-1 overflow. This argument assumes mathematical signed
truncating division and correct modular multiplication, not verified
translation of compiler-emitted Wasm instructions.

Run `node formal/checked-mul-quotient-reference.mjs`: 349520 exhaustive
reduced-width operand pairs (width 2 through 9), 60225 deterministic i64
samples, including 40100 overflowing and 20125 valid i64 products; all
three mutation controls detected. Full-width sampling is not exhaustive.

Independent freestanding C/Wasm reference, executed locally:
```sh
for o in 0 2; do
  clang --target=wasm32 -O"$o" -nostdlib -Wall -Wextra -Werror \\
    -Wl,--no-entry -Wl,--export=checked_mul -Wl,--export=read_failure \\
    formal/checked_mul_quotient_reference.c -o "/tmp/atto-mul-O$o.wasm"
done
node formal/checked_mul_quotient_wasm.mjs /tmp/atto-mul-O0.wasm /tmp/atto-mul-O2.wasm
```
Both configurations passed 60225 executions, 40100 expected traps and
20125 exact values each, with no imports. Initial optimized build required
an unavailable compiler-rt __multi3; volatile modular product prevents
that optimization in this reference only. Initial repeated-trap harness
exposed Clang's linear-memory C stack not unwinding; corrected harness
retires each trapped instance. Neither issue is established in Atto's
compiler/runtime. No zero-GC, memoryless or native AOT certification.
Both committed C/JS blobs match exact locally tested bytes.

Rust #895 and Forge #413 share sixteen operand pairs (nine values and
seven overflow cases). Rust typed direct lambdas use panic_code=1 and
Wasm RuntimeError. Forge named callable host and native effect ABI uses
65537 with zero payload; no lambda syntax parity is claimed. Actual
compiler guest qualification remains NOT_EXECUTED.
