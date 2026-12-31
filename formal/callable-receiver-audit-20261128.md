# Receiver and method grammar audit — 2026-11-28

Status: static source inspection only, no backend compilation claimed. Six spelling requirement is accepted; receiver-first prefix position is a candidate. Separate semantic admissibility from syntax recognition.

| Backend | Source snapshot | Finding |
|---|---|---|
| Java | 5d2ce6f8081e678e49500e5cfbdf56ff6276747b | Parser.java:1533 external actor parser has its own receiver-first/legacy name-first branch and suffix-only result. Parser.java:3018 inline method parser has return-first helper, self/mut self paths, static exclusion. #2103 angle changes free callable only. |
| Rust | ef705cf191245387647b7f49bb37e3b4ec4ee632 | src/parser.rs:1899 shared named callable header; parse_method at 1943 uses it but rejects explicit self and curried receiver lists. parse_receive separate. #847 not general receiver parity. |
| LLVM bundled frontend | 398fec0bc0d26d8f453aa7cd8296303b8f7e67dd | frontend/src/parser.rs:1288 separate suffix-only method parser, explicit self and generics rejected; receive separately parses ActorMail. |
| JS | 904411dae8d4b52d1b9631f134cf3977bf9f3d56 | src/program-v2.mjs:649 separate class method parser, self marker, suffix colon/arrow only; scalar free function merge does not cover this. |
| LLVM native / Forge / Cranelift / .NET / Wasm | prior narrow compiler PRs | No method parity inferred from scalar tests. Wasm delegates native LLVM frontend. Audit typed receiver lowering separately. |

Related Java open receiver PRs: #1690 ordinary local classes (receiver aliases, mutable loan, no actor injection), #1535 external actor receiver AST (fail-closed execution), #1581 explicit namespace actor ingress (private void init/receive; spawn/mailbox only). Do not infer implementation from old migrated reviews or source-only fixtures.

## Required compiler refinement matrix

For each of six spellings and legal callable context (free fnc/routine, inline instance mtd, inline static fnc, external class/struct receiver, actor-local method, private external actor hook), generate independent complete programs. Compare typed AST and semantic slot key, not pretty-printed source. Receiver mode, owner nominal ID, effects, visibility, explicit parameter types, result type, dispatch category and checked lifecycle metadata must match. Use nested generics and structural aliases; do not lower aliases as new nominal wrappers. Ensure header grammar never changes body family or result inference. Test actual returned field/value from compiled guest and compare native/wasm results; test missing/duplicate/confusable annotations, wrong owners, receiver shadow, readonly mutation, unsafe state escape and direct/self/super/first-class hook invocation. Constructors retain separate :self marker and cannot become return-valued methods by spelling. Do not accept a parser failure as proof of a type or ownership failure. Negative cases must emit no runnable artifact.

Proposed receiver placement: mtd (C self) <T> name(args); no alternative placement admitted by this bounded model. Inline method shorthand remains a separate compatible production; static methods have no instance receiver. For namespace lifecycle, external mtd (A a) <void> receive(ActorMail<int> mail) is a candidate spelling for the same private mailbox-only slot, not authority to invoke it. Runtime generation fencing, exactly-once activation and scheduler ownership require separate state-machine refinement.
