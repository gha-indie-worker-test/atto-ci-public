# Constructor refinement and ownership-aware matching

Draft for [issue 910](https://github.com/atto-lang/atto-spec/issues/910) under atto-lang/atto-spec#903. This proposal adds no syntax. Guest evidence remains NOT_EXECUTED.

## Existing matching rules

[Types and patterns](../spec/02-types-and-patterns.md) describes nominal variants and ordered matching. [Typed enum aliases](../spec/27-typed-enum-pattern-aliases.md) scopes a whole-variant borrow to the selected arm. The following example comes directly from chapter 02 and illustrates ordinary enum coverage.

```atto
define enum Status {
    Pending,
    Ready,
    Failed
}

fnc describe(status: Status): string {
    return match status over
        on Pending -> "pending"
        on Ready -> "ready"
        on Failed -> "failed"
    end;
}
```

Removing the last arm leaves a concrete witness, `Failed`. Adding a guard to that arm still leaves a gap. Even a guard that always returns true contributes no unconditional coverage under this rule. A guard that returns a Boolean for every input can still return false.

## Proposed extension for indexed constructors

A constructor may establish equations about the result type inside its arm. For example, an integer comparison can produce a Boolean expression while its operands remain integers. Refining the result to Boolean says nothing by itself about the operands. Obtain each payload type from its declaration.

Give each hidden type a fresh identity on unpacking. Two packages with identical visible interfaces may hide different types. An operation from one package cannot consume the other package's hidden value without evidence that the types agree. Keep local equations out of sibling arms, inferred public signatures and escaping closures.

| Review case | Expected reasoning |
| --- | --- |
| Constructor contradicts a known index | Exclude it from required coverage only after proving the contradiction. |
| Constraint reasoning exceeds its budget | Retain the possible case. Explain the unresolved constraint if coverage depends on it. |
| Earlier unguarded arm covers a later possible arm | Identify the earlier arm as the reason for redundancy. Still check both bodies. |
| A guard fails after destructuring | End tentative loans before trying the next arm. The guard cannot move a field. |
| One continuing arm moves a field | Reject an unconditional later read of that field. A terminating arm contributes its own cleanup obligations separately. |

## Review decisions

Decide which equations are admissible, whether hidden values can be repackaged, and what evidence diagnostics should expose. Coordinate with [Java issue 280](https://github.com/atto-lang/atto-source.java/issues/280) on protocol handles. Ordinary enum coverage alone gives no evidence of GADT support.
