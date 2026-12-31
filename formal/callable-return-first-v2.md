# Return-first callable amendment — 2026-11-28

User direction: left-side return annotations need no fnc keyword. Optional mtd is the explicit spelling; accept T <- name, T • name, <T> name, <T> <- name, <T> • name. Never combine the two separators. This supersedes the return-first explicit-fnc/routine portion of the earlier six-spelling proposal in the strict target profile; do not silently remove established legacy spellings in deployed compilers. Migration/compatibility diagnostics require a separate decision. Name-first fnc/routine/mtd and existing shorthand are unchanged.

~~~ebnf
left_result = type ("<-" | "•") | "<" type ">" ["<-" | "•"] ;
left_header = left_result name [generic_parameters] params ;
left_callable = modifiers ["mtd"] left_header existing_body ;
external_left_method = modifiers "mtd" receiver left_header existing_body ;
required_member = member_modifiers ["mtd"] left_header ";" ;
trait_default = member_modifiers ["mtd"] left_header existing_body ;
~~~

Grammar is declaration-context only, not an expression or assignment production. Receiverless namespace mtd is proposed as a surface alias, not an instance method or implicit self. Class/struct/actor/trait methods use the enclosing receiver; interface requirements and trait requirements have no executable body. Trait defaults undergo normal body checks. Explicit receiver groups continue to require mtd pending a separate ambiguity audit; static fnc and lifecycle external mtd retain their separate rules. Do not infer a different dispatch category from a punctuation choice. Existing suffix name-first forms remain separate: colon/arrow return; colon + body arrow only with braced body, not semicolon. Existing effects and body styles stay unchanged.

Angle wrappers enclose exactly one type. Nested generic closings are consumed in type context. A generic parameter binder follows the callable name, not the result: <T> identity<T>(T value). Type resolution must bind the full header before resolving the prefix result. Structural aliases are ordinary type refs; full anonymous structural types, generic bounds/defaults, effects, static and body grammar remain production refinement obligations. No new * delimiter is specified: user examples use U+2022 BULLET, not ASCII *. No confusable bullets or split <-. Reject multiple annotations and separators. Bodyless infer requires an independently resolved contract; this model conservatively rejects it.

Registration must normalize to a single owner/dispatch/name/generic-binder/parameter slot using existing overload rules. Return type, receiver borrow mode, and surface syntax must not create a new overload. Full signature conformance separately checks result, receiver, visibility, ownership and effects. Duplicate declarations such as two bar() entries in the same interface remain errors even if notation differs. Interface and trait required slots have no executable code and cannot grant actor access. Namespace entrypoint discovery must use normalized receiverless identity, not a literal fnc token. Lifecycle external mtd guards and constructor grammar are unchanged; no direct invocation is granted.

Executed bounded reference results: {"positive":665,"negative":144,"semanticControls":14,"abstractSequences":9331,"accepted":5}. Empty braces are header placeholders, not valid nonvoid implementations. Exhaustive enumeration covers abstract punctuation sequences of length 0–5, not arbitrary Atto source. Model controls are not actual registration, runtime authorization, or parser refinement. Existing v1 SMT remains evidence only for its historical abstract profile; new checks complement it and do not prove production lexer or compiler behavior.

Acceptance gate: shared parser/AST normalization, actual symbol registration and entrypoint tests, duplicate overload and contract slot rejection, interface/trait implementation/default dispatch, generic/structural type resolution, lexical conflicts with expressions and move assignment, formatter round trips, effects and actor ingress preservation. Run positive compiled guests and negative no-artifact tests on Java, LLVM, Rust, .NET, JS, Wasm, Forge, Cranelift; exact commit/tree and real steps required. No compiler support or merge is claimed.
