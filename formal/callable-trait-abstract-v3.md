# Trait and abstract-class return-first extension — proposal

User requested review of traits and abstract classes following optional mtd / return-first amendment. This document is a candidate, not a ratified new semantic policy or backend claim.

Existing sources: language/implements-receiver-conformance-v1.md; language/explicit-callable-return-types-v1.md; language/sealed-class-hierarchies-v1.md; Java AbstractAritySignatureTest and Parser.java (main at audit). Existing Java abstract class signature-only members are admitted for suffix syntax but prefixReturnType != null rejects abstract members. Java trait and interface share parseInterface then retain distinct InterfaceKind; audited function path consumes a semicolon and parses suffix result only. Interface fields are requirements, not storage allocation. Rust main src/parser.rs and LLVM bundled frontend/src/parser.rs explicitly reject define abstract class in the audited frontend path. Do not imply other LLVM paths or all backends were tested.

## Proposed declaration policy

- All five return-first variants with optional mtd and ordinary suffix forms apply to required trait and abstract-class methods as well as executable default/instance methods. The colon-result-body-arrow suffix still needs a real brace body. A semicolon denotes an abstract obligation in a trait or abstract class; an empty block is executable, not abstract.
- Interfaces contain requirements only; traits may contain requirements and defaults, but own no separate per-instance storage. Existing field/access requirements remain requirements, not allocated fields. Abstract classes may contain fields, constructors, implemented methods, and unresolved public instance requirements. Neither trait/interface nor abstract class is directly constructible; concrete construction remains subject to existing Newable/constructor checks.
- An explicit abstract method modifier is optional on bodyless abstract-class members; abstract plus executable body is invalid. Concrete classes may not carry unresolved obligations even if unused. Preserve existing public-only abstract-class requirement rule pending any deliberate protected-abstract policy change. Do not infer public visibility merely from the semicolon.
- Existing implements for interfaces/traits and extends for class inheritance. No implicit receiver mutation, actor isolation escape, new static dispatch, generic erasure or relaxed effects.
- Existing Java name + arity slot identity takes precedence over the previous v2 model's illustrative parameter-key check. Same owner/name/arity is a duplicate regardless of spelling, type, return, generic binder count or receiver mode in this profile. Parameter/result/receiver/effect/visibility checking happens after slot lookup. Keep existing override rules; fulfilling an abstract requirement need not introduce a new mandatory override keyword.
- Resolve the complete authenticated nominal graph before code generation: inherited requirements, local methods, and unique applicable trait defaults. Distinct same-slot defaults need explicit resolution; a diamond reaching the same original implementation does not create a second default. An abstract intermediate may defer missing requirements but must not silently select an ambiguous default. Do not silently strengthen required mutable receiver, suspension or failure effects. Full type variance and ownership compatibility follow existing contracts; bounded model uses exact types and Boolean effects only.
- No compiler-owned protocol may be forged by a trait declaration. Actor lifecycle and actor ingress rules unchanged.

~~~atto
define trait Calculation as
    pub <int> <- calculate(int x);
    pub <int> • twice(int x) { return self.calculate(x) * 2; }
end

define abstract class Base implements Calculation as
    pub abstract mtd <int> <- calculate(int x);
    pub int • answer() { return self.calculate(21); }
end

define class Concrete extends Base as
    pub <int> calculate(int x) { return x * 2; }
end
~~~

This is candidate source; actual constructor/Newable and dispatch tests must use verified backend syntax. The model does not parse this source, validate inheritance graphs, prove dynamic dispatch, constructors, fields or actor/runtime authority.

Executed bounded model: {"headerProfiles":256,"validProfiles":58,"invalidProfiles":198,"renderedAliases":70,"slotResolutionCases":20,"instantiationCases":16}. Header feature combinations are abstract policy inputs; rendered aliases are not parser tests. Slot cases exercise supplied resolved signatures, not an actual symbol table. Construction cases are only a Boolean admission invariant. Existing v2 recognizer remains historical bounded syntax evidence and lacks the abstract-class context; production grammar refinement is pending. No compiler change or merge claimed.
