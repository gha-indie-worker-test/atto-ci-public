# Compiler independence and advisory tools v1

Applies to every Atto compiler, including incremental, cross and offline builds.
This is an architectural requirement. Backend qualification is separate.

## Reproduction inputs

Pin source bytes, declared generated inputs, dependency closure, compiler and
toolchain identities, target and CPU features, flags, declared environment,
profiles, seeds, and any reproducibility path mappings. A clean build and an
incremental build with those inputs must agree on acceptance, semantics and
stable diagnostic identities. A reproducible artifact profile additionally
requires identical artifact bytes. Record raw differences before applying
any documented presentation normalization.

## Authority

No phase from parsing through linking may invoke a model, require model
weights, credentials or an inference service, or consult advisory state.
This includes compiler plugins, macros, build-time code generation, diagnostic
selection, caches and optimization decisions. A cache miss must have an
independent deterministic path. AI-generated source, tests or static profiles
may enter as explicit, versioned inputs subject to ordinary validation.
Runtime inference is an application effect. Compiling an application that
calls an inference provider must not contact that provider.

A client may retrieve pinned rules, propose source, request ordinary checks
and explain diagnostics. Keep the original diagnostic intact. Bind each
observation to source identity, producer revision, profile and actual phase.
Keep specification status distinct from implementation status. Follow the
[tooling identity contract](atto-tooling-identity-v1.md) for compiler facts.
Reject missing, stale or malformed evidence. A timeout, process failure or
unknown diagnostic cannot satisfy an expected rejection. A successful check
does not establish execution, semantic correctness or another target's support.

## Qualification

1. In a network-denied environment without credentials, models, agents or
   advisory packages, compile pinned positive and negative fixtures.
2. Repeat in fresh roots with advisory configuration changed and unavailable
   endpoints. Compare exit status, diagnostics, artifacts and guest outcomes.
   Check that rejection produces no runnable artifact.
3. Repeat with warm caches, different scheduling, and declared build modes.
   Record actual dependency, file and network access independently. Equal
   outputs alone cannot establish absence of inference or network access.
4. Include controls that detect changed output, missing evidence and an
   unexpected service access. Protect test oracles from candidate edits.

Report the exercised subset and unexecuted conditions. Never infer whole
compiler independence from a finite fixture suite.
