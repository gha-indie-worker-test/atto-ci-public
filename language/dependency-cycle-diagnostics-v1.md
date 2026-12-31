# Dependency cycle diagnostics v1

Draft target for chapter 9, chapter 13 and chapter 27. No compiler or runtime parity claim.

## Graphs and obligations

After resolution, key nodes by canonical identity, retaining the originating span on each directed edge. The importing file points to its dependency. Build separate projections for files (including type imports), modules, packages and actor implementations. Do not synthesize a module or package self-loop by contracting an internal file edge. Do not diagnose bidirectional messaging, stable references, mutually recursive functions or spawn-by-stable-identity as implementation cycles.

Link all peers in a legal strongly connected component before executing its initializers in recorded deterministic order. Diagnose a proven eager read-before-initialization as an error. Preserve runtime failure for dynamically discovered illegal reads. Alias resolution cycles, impossible inline layouts and supervision cycles are errors even under allow. The runtime also checks dynamic supervision changes before publication. No source attribute grants lifecycle authority.

A cycle alone cannot authorize or veto hot upgrade. Validate private dependency closure, protocol, effect, authority, state migration and physical quiescence separately. Reject unsafe live generation references even on acyclic graphs. Preserve actor-supervisor identity, child registry and pending CONTROL obligations across compatible upgrades. Children retain independent heaps and lifetimes. A failed candidate must not implicitly restart the subtree.

## Diagnostics

Default to warn for circular_imports, circular_modules, circular_packages, circular_type_dependencies and actor_dependency_cycles. Use the type-specific lint for type edges, including in mixed cycles. Emit a real closed path with source locations and a suggestion to extract contracts or use typed references. Do not enumerate all simple cycles. Sort by canonical identities, edge kind and span before iterative SCC analysis. Include self-loops. Deduplicate the same source edge across entry points.

Resolve policy from package [lints], file, individual import, then explicit command override. An enclosing forbid is sticky. Reject unknown dependency lint selectors and conflicting command overrides. Deny promotes a diagnostic to error. Forbid also prevents a nested override. Allow cuts only matching edges in the warning projection. Recompute components after suppression so unrelated cycles remain visible. A suppressed return edge must not conceal an effective deny or forbid on another edge. Expect suppresses an otherwise matching warning and reports W-UNFULFILLED-EXPECTATION if no matching cyclic edge exists in its scope. Apply --deny-warnings to remaining warnings. Never apply any suppression to mandatory validation.

```atto
#![warn(circular_imports)]
#[expect(circular_imports, reason = "Recursive syntax trees")]
import namespace syntax from "./syntax.atto";
@allow(circular_type_dependencies)
import type Node from "./node.atto";
```

```toml
[lints]
circular_packages = "forbid"
circular_imports = "warn"
```

Accept --allow, --warn, --deny and --forbid with comma-separated lint names. Expose --explain-dependencies and --dependency-graph=json or mermaid. Preserve compiler stdout protocols. Graph analysis is diagnostic evidence only.

## Qualification

Require identical diagnostics across traversal permutations, source aliases, clean and incremental builds. Invalidate affected edges on resolution, policy, path, type or deployment changes. Test graph splits and joins, stale expectations, nested scopes and mixed-edge cycles. Exercise positive and negative guest compilation separately from host graph fixtures on every supported backend. Restricted targets must state unavailable runtime features explicitly. Prove failed supervisor admission cannot publish a cycle and verify pending CONTROL delivery while replacing a supervisor with live children.
