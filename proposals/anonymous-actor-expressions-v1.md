# Anonymous actor expressions v1

Status: owner-directed design target; NOT_EXECUTED. No parser or backend support is claimed. AI-authored proposal (ChatGPT).

## Grammar

```atto
pub fnc run_custom_actor(): ActorRef<string> {
    return spawn actor receives string as
        susp receive(ActorMail<string> mail): void {
            stdio.println(mail.value);
        }
    end;
}
```

Illustrative signature: enclosing function must declare all actual spawn effects and use the canonical typed failure path (including trap spawn where applicable). ActorRef generic spelling is subject to existing protocol ABI. Extend spawn with an anonymous actor operand: existing ordered domain/storage/concurrency/transport modifiers, actor, existing protocol/effect clauses, optional capture clause, as ActorBody end. No visibility or nominal name in the expression. Reuse named actor body grammar and validation, including sealed state and private runtime-only ingress. Concurrent by default; serial explicitly selected. Do not infer color or silently suspend. Actor.create({...}) is a deferred alternative intrinsic syntax, not a general runtime code construction API.

## Captures and isolation

Proposed capture(take! config, copy!! template) syntax; take! follows canonical ownership operation (not a new move! keyword). Require explicit capture of nonconstant lexical values in v1. Evaluate captures once in source order; reject duplicate/conflicting ownership operations. Captures become private actor-owned fields; all reads/writes obey existing critical-state rules, including suspension and escape restrictions. No borrowed parent stack/heap pointers, arbitrary closures, native handles, or implicit self capture. copy! may cross only when the existing verified frozen sharing/lifetime contract permits; otherwise reject. ActorRefs transfer only under existing capability and tenant admission rules. Cross-tenant data requires brokered wire admission, never direct pointers. Separate actor heap does not alone establish hostile sandbox security.

## AOT lowering

Parse expression -> synthesize private actor definition and typed capture layout -> resolve protocol and effects -> ownership MIR -> verify -> backend AOT descriptor and initialization/destruction entry points -> normal spawn operation. One compiled implementation per specialization, separate state/mailbox per instance. No runtime source evaluation, interpreter, runtime code generation or arbitrary executable callback transport. Generic specializations must be sealed or separately admitted precompiled modules. Unsupported cases fail closed before executable IR. No guest tracing GC; managed host GC is separately classified.

## Lifecycle transaction

Authenticate supervisor, principal and artifact; reserve bounded resources; stage captures with ownership ledger; initialize unpublished actor; atomically commit supervisor registration, incarnation and ownership settlement before publishing reference or accepting DATA. On failure/cancellation before commit, restore pending transfers according to existing transfer contract and destroy staged allocations exactly once. After commit, supervisor owns lifecycle even if caller cancels before observing result; no orphan or duplicate actor. Initialization side effects require explicit effect and failure contracts; do not promise rollback of external effects. Restart policy must specify whether initialization captures are replayable, reconstructible or consumed; reject restart contracts that duplicate affine resources. No guest native threads or trust-floor escalation. Named and anonymous actors share runtime ABI and retirement paths.

## Durability and upgrades

Initial executable slice is ephemeral. Durable/persistent anonymous actors require explicit stable definition identity (proposed identified clause, grammar deferred), independent instance/incarnation IDs, code digest, protocol/state/capture schema, versioned migration and authenticated artifact admission. No source-line identity for restoration. Reject duplicate stable IDs, nonserializable captures, unavailable code and incompatible upgrades. Checkpoint/fork/migrate and hibernation use existing fenced protocols; no copying affine capabilities on fork. Hot replacement is authenticated precompiled AOT only, with in-flight frame compatibility or quiescence. Anonymous supervisors are a follow-up using the same capture and lifecycle model, not a new supervision authority.

## Incremental compilation

Private actor semantic unit keyed by package/namespace, stable lexical identity, specialization, compiler/profile, protocol/effects, capture types and dependency proof receipts. Body-only edits may invalidate only the actor unit if interface and dependencies unchanged; do not promise cache reuse across layout/effect or optimization dependency changes. Cache provenance is authenticated.

## Acceptance matrix (all NOT_EXECUTED)

| ID | Stage | Obligation |
|---|---|---|
| AA01 | parser | anonymous spawn and named actor regression |
| AA02 | parser | modifier order, duplicate/conflicting modifiers rejected |
| AA03 | type | typed receives protocol, wrong message rejected |
| AA04 | type | explicit execution/effect coloring and typed spawn failure |
| AA05 | type | private ingress cannot be called directly |
| AA06 | ownership | take capture consumes source; use-after-take rejected |
| AA07 | ownership | copy!! creates independent state |
| AA08 | ownership | reject escaping borrow and implicit mutable capture |
| AA09 | ownership | reject arbitrary closure/foreign pointer capture |
| AA10 | ownership | critical state loan cannot escape or span forbidden suspension |
| AA11 | runtime | two instances share code, not private state |
| AA12 | runtime | serial one-live-DATA gate; concurrent checked state arbitration |
| AA13 | runtime | cancellation at each spawn phase, no leak/double drop |
| AA14 | runtime | quota/init failure and pending transfer settlement |
| AA15 | runtime | supervisor stop/restart and stale incarnation fencing |
| AA16 | runtime | TenantVM trust floor and broker admission |
| AA17 | artifact | sealed AOT dispatch, no interpreter fallback |
| AA18 | runtime | single-thread guest and multithread guest parity |
| AA19 | artifact | body-only cache invalidation and dependency invalidation |
| AA20 | runtime | allocator stress and zero guest tracing GC |
| AA21 | runtime | durable restore identity/schema mismatch rejected |
| AA22 | runtime | affine restart/fork rejected without reconstruction contract |
| AA23 | runtime | authenticated upgrade, stale frame fencing |
| AA24 | parser | format/parse equivalence and idempotence |

## Implementation order

P0 common AST/grammar and diagnostics; typed protocol and capture analysis; ownership MIR and normal spawn lowering; transactional activation and retirement; actual Rust reference guest and Java behavioral reference. P1 LLVM, .NET, Cranelift, JS, Forge and Wasmtime parity; single/multi-thread profiles; cache; generic/nested actors. P2 durability, hot upgrades and anonymous supervisors. All Tier-1 profiles must eventually qualify using identical source fixtures, exact compiler/tree/artifact digests, nonzero executed guest steps, and independent review. Parser-only and host models are not guest parity.

## Integration

Reuse [actor execution classes](../language/actor-execution-classes-v1.md), [scheduling policy](../language/actor-scheduling-policy-v1.md), [retirement](actor-incarnation-retirement-v1.md), and [incremental compilation](incremental-compilation-unit-boundaries-v1.md). Related Java work [#1584](https://github.com/atto-lang/atto-source.java/pull/1584) and [#1669](https://github.com/atto-lang/atto-source.java/pull/1669) concerns named/namespace actor ingress and critical state; reuse these contracts rather than creating an independent runtime. Full overlap and legacy audit required before merge.
