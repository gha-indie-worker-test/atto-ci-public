# Shared compiler reference models

Imported byte-for-byte from public atto-source.java commit 4e89ab4163e16be28e155ad8c7ebf070c4296654. These are abstract contracts, not proof of production compiler correspondence. SequenceIndexFrameReference uses a signed 32-bit storage index as a Java-profile implementation assumption; other backends must reject out-of-bounds full-width indices, not necessarily use the same representation error. No mandate for a 32-bit index ABI. See #903 for actual guest corpus.

| Model | Scope | Expected receipt |
|---|---|---|
| GenericChannelMultiSlotReference.mjs | Bounded two-slot width agreement | 117025 cases, 5 mutation classes |
| GenericChannelArbitraryPrefix.smt2 | Inductive prefix and independent slot frame | 6 UNSAT, 8 SAT |
| StrictImportTransactionReference.mjs | Two-unit serial atomic cache model | 1632 transitions, 156672 histories, 6 mutation classes |
| LexicalDispatchFamilyReference.mjs | Bounded lexical name resolution | 288 cases, 5 mutation classes |
| SequenceIndexFrameReference.smt2 | Java-profile serial index/write frame | 7 UNSAT, 4 SAT |
| JointBudgetMachineWidth.smt2 | Signed i64 joint resource charging | 6 UNSAT, 3 SAT |

All eight compiler backends remain NOT_EXECUTED for this shared contract until exact fixture, compiler and guest receipts exist. JavaScript reference execution is not atto-source.js execution. No private source export or alternate-org carrier is involved.
