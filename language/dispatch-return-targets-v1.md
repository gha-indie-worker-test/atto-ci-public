# Dispatch return targets v1 — December 1, 2026

Status: owner-approved procedural policy as amended on December 14 (detached select has an independent boundary); mixed nesting below is a proposed explicit resolution; implementation and guest execution independently gated. Issue #433.

| Form | Static result | Explicit return in direct arm |
| --- | --- | --- |
| do match / do switch | statement | enclosing callable in an ordinary callable body |
| do select | supervised non-suspending statement | local arm exit only; no transfer to initiating callable |
| await select (discarded result) | completion | selected arm boundary; preserve faults and cleanup |
| match / switch | common T | construct's result join |
| select | Future<T> | selected result; block-return syntax separately gated |
| await select | T | selected result; may suspend in admitted context |

The November 23 arm-local void policy is superseded for procedural dispatch. Preserve legacy fixtures as historical evidence; old code that uses a void return solely to leave an arm must be reviewed/migrated. Ordinary arm fallthrough reaches the statement after the dispatch. A procedural return uses the surrounding return type (including ordinary void rules); never discard a nonvoid result. Use the same return target for caret and return. Preserve canonical case/default and on/on _ (and approved type-test introducers), no implicit fallthrough, guard order, subject once-only and exactly one selected arm. Existing brace/colon imperative profiles are not reclassified by this amendment.

## Proposed precise nesting rule (requires review)

Give each callable, task, and value-result region an explicit typed return target. Synchronous do match and do switch create no new return target; detached do select has its own execution boundary. A return resolves to the nearest enclosing return-bearing region, not to the nearest syntactic arm. Thus a nested value match in a do arm returns to its own result join, and a nested do inside a value arm is transparent to that value arm's result target. An actual lambda/task has its own boundary; a detached Future arm must never jump to a completed caller. This mixed-nesting choice is a proposed refinement, not a separate historical owner decision. Reject unresolved cases until implemented; do not let an interpreter catch signal types by accident.

A return expression is checked against the selected target's static type. Nonvoid value regions need all normal paths to supply a compatible value; true divergence is distinct from arm result. Procedural statements can fall through or transfer according to ordinary lexical control rules. A value arm cannot use a loop transfer across its result boundary without a separately approved rule. Synchronous procedural break/continue use existing lexical loop rules; detached select cannot transfer to the caller's loop. Never synthesize implicit return from an arbitrary statement. Do not alter guard, propagation, or finally restrictions.

## Lowering and cleanup

Resolve a stable target ID in typed AST/HIR; lower edges to explicit result joins or callable exit blocks, preserving scope cleanup and ownership. Each exited lexical scope runs its cleanup exactly once, innermost first, and non-exited scopes are retained. A value join must not run caller cleanup. Callables and actor continuations retain typed destination IDs over suspension; no cross-invocation or stale generation resume. No mandatory GC, synthetic heap closure or exception allocation is required. Actual suspension/cancellation safety must be proven separately.

## Select boundary

Chapter 06 controls select: eager select<T> returns Future<T>, explicit await yields T, unused await waits and discards only the successful value, and do select starts supervised procedural work without suspending the caller. All nb select spellings are retired. Bare accidental Future discard is rejected. A detached arm cannot return or transfer to the initiating callable, even if already ready. Preserve the separately gated value-block return syntax, one atomic commit, losing operations without channel effects, and exactly-once retirement; no implicit Future flattening. Counted/dynamic plans are outside this amendment.

## Acceptance

Independent source positives and relevant negative diagnostics/no artifact per backend; compare assigned value 42 against procedural exit 7 and normal continuation 42. Test distinct callable versus arm result types, bare return in a void callable, invalid value in void callable, nested boundaries, cleanup order, lazy arms, select ready and delayed paths, cancellation, and formatter round-trip. Exact source and compiler tree + toolchain + executed runner/guest receipts required; source-only or abstract models never establish compiler parity. All unexecuted profiles remain NOT_EXECUTED.
