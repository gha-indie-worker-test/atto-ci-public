# Six named callable return spellings — formal contract candidate

Status: user-confirmed six spellings for fnc/routine/mtd; receiver-first placement is a proposed extension, not ratified compiler grammar. Model checks executed; compiler refinement and guest execution NOT EXECUTED.

For a complete braced callable, after its kind and optional receiver group:

~~~ebnf
header = name params ":" type
       | name params "->" type
       | name params ":" type "->"
       | type "<-" name params
       | type "•" name params
       | "<" type ">" name params ;
external_method = modifiers "mtd" receiver header brace_body ;
inline_method = modifiers "mtd" header brace_body ;
~~~

The receiver group immediately follows mtd. Existing shorthand inline methods and legacy bare return-first forms, effects and end-delimited bodies retain their independent grammar; this model neither removes nor proves them. Do not admit angle-before-receiver, missing/duplicate annotations, confusable bullets or split arrows by accident. Angle return is not a post-name generic binder. The type grammar must consume nested > tokens in type context, not lex them as stream or shift operators.

Normalize to one typed signature preserving nominal owner, receiver loan mode, name, typed explicit parameters, result, effects, visibility, lifecycle marker and checked dispatch category. Return type or spelling alone never selects an overload. Inline and out-of-line methods with the same owner and slot conflict. Constructor :self is a separate construction marker; not a seventh return spelling.

Class and struct ordinary instance calls require the existing receiver loan and owner checks. Actor-local methods must retain actor-context authority; ActorRef cannot synchronously call a method or capture ingress as a function. Namespace lifecycle external init must be private zero-arg void; receive private one ActorMail<T> void. Only compiler-owned spawn/mailbox permits authorize respective ingress; legacy inline receive rules remain versioned. No syntax alias grants a permit, state lease, or mutable receiver. The SMT hook model assumes a checked ActorMail payload and abstracts runtime ingress, not actual scheduler proof.

## Executed model evidence

- SMT abstract header-token sequence partition and duplicate suffix/arrow exclusion; semantic payload identity by construction (not parser correctness); distinct nominal owners preserved; lifecycle admission invariants. Eight UNSAT counterexample queries and two SAT nonvacuity witnesses locally executed with libz3.
- Bounded reference recognizer: 378 header parses across nine receiver/kind contexts and seven type spellings; 120 rejected malformed/duplicate/confusable cases; 3 receiver controls. Header-only empty body placeholder does not imply valid nonvoid return; not a real compiler or complete lexer.
- Future refinement must prove each compiler maps exact source tokens/AST to this model; actual type/borrow checks, duplicate slot resolution, effects, generics, native and Wasm execution, and actor runtime permit/generation fencing remain separate obligations.

References: explicit-callable-return-types-v1, return-first-and-begin-callables-v1, out-of-line-receivers-constructors-and-state-v1, actor-attached-state-and-lifecycle-v1; Java #1690, #1535, #1581 and #2103; spec #327/#328.

## Amendment

See [return-first callable amendment](callable-return-first-v2.md) for the newer user direction. The v1 model remains historical evidence, not the strict target grammar.
