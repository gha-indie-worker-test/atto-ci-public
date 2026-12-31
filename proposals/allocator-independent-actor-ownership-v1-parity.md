# Allocator-independent actor ownership: parity audit, wave 3

Status: TARGET / evidence inventory, not backend certification. Companion to [proposal](allocator-independent-actor-ownership-v1.md). Snapshot of inspected candidate heads, not a complete open-PR inventory. Revalidate head, approval, dependency and executable evidence before integration.

| Backend | Candidate and inspected head | Scope / remaining gate |
| --- | --- | --- |
| LLVM | [#2051](https://github.com/atto-lang/atto-source.llvm/pull/2051) 50bd35798382c719a693287696e1c0a8735cbe1c; [#2103](https://github.com/atto-lang/atto-source.llvm/pull/2103) 5e65bd38ecf4ec686182e2ade2f414d05d20fe02; [#2111](https://github.com/atto-lang/atto-source.llvm/pull/2111) 3f530a3c5386fb401584fe0fa2e4fa069e34846e | Native ledger and candidate proof/oracle; no actor-pool guest receipt. Three sampled failed LLVM runs returned no jobs, not code failures. |
| Forge | [#1059](https://github.com/atto-lang/atto-source.forge/pull/1059) 70d620e66edad3f8531cdafd966d2dc4793f09a1; [#1075](https://github.com/atto-lang/atto-source.forge/pull/1075) be3924ef9304744c56a2e8aa08411e6c6b9e5029 | Shared native arithmetic oracle, corrected empty-request semantics; independent Forge compiled guest not verified. |
| Cranelift | [#911](https://github.com/atto-lang/atto-source.cranelift/pull/911) 77849cf996cb2d4194e08a7ac164c44f17be55bb; [#918](https://github.com/atto-lang/atto-source.cranelift/pull/918) b385336189e486737e4e9fc3f06b8c12e800576a | Abstract fixed-width conservation and serialized commit recheck; real allocator refinement not verified. |
| Wasmtime | [#56](https://github.com/atto-lang/atto-source.wasmtime/pull/56) 29aa2308724f042f6f598c40a21689af87265a86 | Shared physical phase/rollback proof; own private-head execution not established. |
| JS | [#1032](https://github.com/atto-lang/atto-source.js/pull/1032) dc7355947b17ff00839b0bbce20121b61ec771e5; [#1034](https://github.com/atto-lang/atto-source.js/pull/1034) 8624ff1122bf51657cbe8eaca6da89d36d54d54d | PR-reported independent BigInt/typed-array host oracle, event-loop scope only; shared-worker and guest evidence absent. |
| Java | Relevant recent drafts exist; no exact retained-backing candidate independently qualified in this audit. | NOT_VERIFIED; unmanaged backing and host GC metrics required. |
| .NET | [#175](https://github.com/atto-lang/atto-source.net/pull/175) edd1b1df9340224fe45b0f4af54a46900bbdae45; [#143](https://github.com/atto-lang/atto-source.net/pull/143) f9e45c6026aa71cb748fcf97d58b02bdb4c8a58f | Existing stacked arena/compiler work, conflicts and missing current approvals; not a pooled backing implementation. |
| Rust/rs | Recent allocation/arena drafts identified, not qualified individually. | NOT_VERIFIED. |
| HDL | No relevant candidate in sampled open listing. | NOT_VERIFIED, not a claim of UNSUPPORTED. |
| Remaining targets | Wasm, mini, realtime, self-hosted and other targets not inventoried in this pass. | NOT_VERIFIED. |

## Shared acceptance gate

For each supported allocation profile, independently execute the same positive and negative guest cases. Compare owner-visible values, ownership outcomes, deterministic drop counts and ledger invariants rather than private layout. Measure physical allocator commit/release independently from logical ownership. Distinguish zero-byte selected request from empty request; a retained extent remains charged until actual release. Quota arithmetic uses checked subtraction before addition and tests maximum-capacity witnesses. Receiver admission and ownership publication must share a linearization point, not separate optimistic snapshots. Require explicit evidence for concurrent transfers, pin/STOP, frozen leases, hot-upgrade peak backing and refusal of cross-domain raw references. Do not count a shared host proof as execution on all targets.

## Integration status and blockers

The eight open LLVM allocator candidates inspected remain draft; #2037 is closed, not a new merge from this pass. Six older ready Forge/.NET candidates (#169/#166/#165/#139 and #175/#143 respectively) lacked authenticated independent approval, current-head workflow evidence and/or had merge conflicts. Stacked dependencies must be reconciled semantically, not merged merely because one leaf is clean. These are blockers for this pass, not permanent holds. No source exported; an alternate private carrier requires independent exact-tree/destination authorization and real runner capacity. Source-free reference tests can run without private export. Broad spec lint remains a separate failing gate; do not waive it.
