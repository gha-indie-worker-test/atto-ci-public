# ZCP data movement qualification

DRAFT / NOT_EXECUTED. Companion to atto-spec #962 and atto-roadmap #4. IDs provisional. These are fixture designs, not executable guest evidence.

| ID | Positive oracle | Negative oracle |
|---|---|---|
| ZCP-001 | Slice shares backing, zero payload copies | Hidden payload copy fails cost contract |
| ZCP-002 | Disjoint mutable ranges admitted | Overlap rejected |
| ZCP-003 | Adjacent ranges accepted | Overflow and overlap rejected |
| ZCP-004 | Loan survives suspension | Early reclaim rejected |
| ZCP-005 | Retirement after completion | Cancel request alone cannot release |
| ZCP-006 | Local move preserves payload | Sender use after move rejected |
| ZCP-007 | Shared immutable readers | Overlapping writer rejected |
| ZCP-008 | Deep copy independent | Nonduplicable resource rejected |
| ZCP-009 | Ordered vectored partial writes | Invalid segment bounds rejected |
| ZCP-010 | Pinned address stable | Premature unpin rejected |
| ZCP-011 | FFI retention explicit | Unknown retention fails strict admission |
| ZCP-012 | Elision preserves observable behavior | Identity-changing elision rejected |
| ZCP-013 | Declared budget met | Unknown transitive cost rejected |
| ZCP-014 | Isolation preserved | Cross-TenantVM unauthorized alias rejected |
| ZCP-015 | Equivalent guest safety | Host-only evidence not guest pass |
| ZCP-016 | Replay projection equivalent | Replay repeats external effect |
| ZCP-017 | Positional read into disjoint regions | Overlap, short read mishandling rejected |
| ZCP-018 | Single-thread guest parity | Hidden guest threading requirement |

Record backend, exact SHA, guest AOT artifact, actual runner steps, payload-copy bytes, allocation count/bytes, peak live bytes, and fallback capability. No tracing GC or interpreter. Legacy overlap candidates #629, #507, #611, #742, #504 and #725 in oreslang-platform-conformance require diff reconciliation before promotion. No claims of completed overlap audit.

AI attribution: OpenAI GPT-6.2 Sol.
