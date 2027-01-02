# Canonical .NET AttoIndex declarations

The single public `oresnet --index-facts-v1 SOURCE.atto LOGICAL_UNIT` entry point uses `IndexDeclarationsV1.Emit`: checked structured parser plus verified CFG module lowering, including supported root helper functions and ordered parameters. The narrower `StaticFactsV0Exporter.IndexFactsV1` remains a host-side verified scalar reference for the single-main subset. Tests compare the declaration records on the overlap. The two paths have different admitted profiles; neither claims body/ownership/control-flow parity, NativeAOT guest execution, or proof of completeness. UTF-8 logical identities preserve Unicode without a required extension; source files have .atto extension. No reflection-based serialization or guest runtime additions. Consolidates the unique producer and regression changes from #449 and #451 on current main; rerun exact combined candidate before merge. Previous separate host suite evidence does not qualify this new head.

## Experimental verified CFG SSA evidence
`oresnet --ssa-evidence-v1 SOURCE.atto LOGICAL_UNIT` emits a separate
`atto-ssa-evidence-v1` compact JSON sidecar from the same frozen
VerifiedCfgModule used by structured CIL compilation. Entry Argument
definitions map to ordered formal parameters; CFG edge arguments become
phi inputs indexed by predecessor block and destination parameter slot.
Normal jump/branch/return terminators, int/bool values, constants,
equality/less-than/not and typed positional calls are supported. Checked
arithmetic is preserved as checked_add/checked_sub/checked_mul, distinct
from generic add/sub/mul; this is not a proof of overflow behavior.
Explicit exceptional edges, unsupported opcodes, parallel edges and
non-scalar types reject the whole document. The declaration-profile lexer
gate remains in force (in particular, not all comparison spellings are
admitted). Budgets: 1 MiB source/output, 128 total blocks, 4096 definitions,
16384 operand uses, 1024 UTF-8 bytes for a canonical .atto unit.
No guest instrumentation or runtime dependency is added. The shared
AttoIndex verifier is independent; structural agreement is not producer
attestation, CIL/native translation proof or G8 certification.
Tests are included in StaticFactsV0Tests.Run; native execution remains
required before qualifying the producer.
