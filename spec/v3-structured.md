# Experimental v3 structured modules

The v3 validator builds a bounded plan for LLVM and Cranelift. The standalone Rust arithmetic codec covers v0 through v2. This profile is provisional and does not license loading arbitrary native objects into TenantVM.

## Wire format

All fields are single bytes unless otherwise specified. Opcode numbers below are hexadecimal. The header is ASCII ATAB, version 03, then a count of 1 to 16 functions. Functions follow in index order. The last is the parameterless entry. Reject trailing bytes and modules over 65,536 bytes.

Each function starts with parameter count P and additional local count L. P + L must be at most 16. Read P parameter tags, L local tags and one result tag. Every tag must be 01 (i32). The next byte must be 00, declaring synchronous execution without suspension, blocking or host calls. Each function may trap and access invocation-private memory.

The operand stack starts empty and holds up to 256 i32 values. Parameters occupy the first P mutable slots in declaration order. Additional slots are zeroed at every call. The body ends with FF at the outermost level with exactly one result. All functions, including unused ones, must validate.

| Opcode | Effect |
| --- | --- |
| 01–1A | Inherit v2 constants and binary operators |
| 20 n | Push slot n |
| 21 n | Pop into slot n |
| 22 f | Call an earlier function by zero-based index. Its arguments must occupy the entire stack, last argument on top. Replace them with its result |
| 23 | Pop the sole condition and execute the first arm for nonzero |
| 24 | Mandatory else. Both arms must finish empty |
| 25 | End the nearest conditional or repeat with an empty stack |
| 26 n | Repeat a nonempty body 1–32 times. Enter and leave each iteration empty |
| 30 | Pop a byte offset and push an unaligned little-endian i32 load |
| 31 | Pop a value then a byte offset and store four little-endian bytes |
| FF | End the function |

Reject unknown opcodes, invalid slots, recursion, forward calls, unmatched delimiters and more than 32 lexical block levels per function. Calls inline earlier plans and repeats expand at compilation. Each function has a 4,096-step limit after expansion. Count one set per parameter, one zero constant plus set per extra local, one per conditional marker, one per ordinary operation, and the expanded body for calls and repeats. Repeat markers and FF cost no steps.

## Memory and ABI

On little-endian hosts each invocation has a new zeroed 256-byte region shared by its internal calls. There is no growth, external mapping, pointer conversion or access to host resources. Interpret offsets as unsigned i32. Check offset ≤ 252 before forming an address. Failure returns status 3. Memory is discarded on return or trap.

v0 and v1 export `int32_t atto_entry(void)`. v2 and v3 export `int32_t atto_entry_checked(uint32_t *out)`. The caller supplies a valid writable four-byte aligned slot. Only status 0 writes the result. Status 1 means zero divisor, 2 means signed division overflow, and 3 means bounds failure. The first executed trap wins. Untaken arms cannot trap.

The [bounds model](https://github.com/atto-lang/atto-assembly-verification/blob/main/smt/access.smt2) checks the unsigned predicate. The [native tests](https://github.com/atto-lang/atto-assembly-conformance/actions/runs/52557741798) exercise both backends. Neither establishes general sandbox isolation, speculative safety or correctness of all emitted machine code.
