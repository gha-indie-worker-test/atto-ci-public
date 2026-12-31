# Rattle-inspired direction: semantics-anchored IR, contract-carrying unsafe, explicit trusted base (research RFC)

Status DRAFT / NOT_EXECUTED. Inspiration: [Rattle](https://github.com/anthropics/rattle) (Anthropic, research preview, single commit published 2026-12-17, Apache-2.0). Advances the [correct-by-construction agent-native RFC](../proposals/correct-by-construction-agent-native-v1.md) initiatives CBC02, CBC03, CBC06, CBC09, CBC19 and CBC20, and complements the [Vow research note](vow-inspired-direction-v1.md) and the [agent-native landscape survey](agent-native-language-landscape-20261210.md). No imported implementation, no new proof assistant, no new syntax ratified here.

## What Rattle is (observed, not certified)

Source basis: the repository README, read in full on 2026-12-18, and four secondary write-ups ([HackerNoon](https://hackernoon.com/rattle-vs-rust-anthropics-new-programming-language-proves-code-correct-down-to-the-x86-bytes), [Pillitteri](https://pasqualepillitteri.it/en/news/44054/anthropic-rattle-verified-language-x86), [CellCog](https://cellcog.ai/blog/anthropic-rattle-language/), [OfficeChai](https://officechai.com/ai/anthropic-releases-rattle-a-rust-like-language-built-to-prove-ai-written-code-is-correct/)). `rattle/docs/GUIDE.md`, `rattle/docs/THREAT_MODEL.md` and `antt/README.md` were **not read**; any claim that only those files back is marked *(secondary)*.

- A Rust-like language whose syntax, type system, MIR and standard library follow Rust. The borrow checker follows Polonius. Values are linear by default *(secondary)*. There are no runtime bounds checks, and arithmetic produces proof obligations *(secondary)*.
- Functions carry `requires`/`ensures` contracts written in AnTT, Anthropic's dependent type theory and proof assistant (Cartesian cubical type theory with higher inductive types; the README calls it unverified). The README's main example is an indexer with no bounds check inside `unsafe`: it is sound because every caller must prove `index < length`.
- Pipeline: source → MIR, a **trusted** step because the surface language "does not currently have defined semantics". MIR has a full formal semantics drawing on MiniRust and Miri. Each backend must prove it preserves MIR semantics to an x86-64 Linux executable, after CompCert. The compiler is self-hosted and bootstrapped from AnTT.
- The x86-64 and Linux model is written in Lean and AnTT, is executable, and is complete enough to boot Linux. Its match with real hardware is tested, not proved.
- Trusted base listed explicitly: the AnTT kernel and elaborator, the source→MIR frontend, the x86 and Linux model, the bootstrap Rust toolchain, Bazel and its caches, and FFI contracts (taken as axioms). The shipped `rattle` binary is not itself verified.
- Agent workflow: Agent Skills for Rattle and AnTT, `AGENTS.md` and `CLAUDE.md` in the repository. The intent is that humans write and review contracts, agents write proofs, and the checker decides.
- Deliberately narrow scope: x86-64 Linux without glibc, one userspace process, a Bazel monorepo, no package registry. Open questions in the README include effects, contract legibility, abort-freedom under stack and heap overflow, FFI composition, more targets, and distributed systems.
- Agents attacked and audited most of the repository. No miscompilation was found in the verified backend for programs without foreign code, but dozens of bugs were found in the frontend, foreign-code support and contracts *(secondary)*.

Inclusion here does not certify Rattle's verification. Its README says AnTT and Rattle "both have known holes".

## Direction

### D1. One core IR with defined semantics as the cross-backend oracle (CBC19)
Rattle's leverage comes from fixing semantics at one IR and making every backend answer to it. AttoLang has many backends (LLVM, Cranelift, Java, JS, .NET, Wasm, HDL, Forge) and today anchors behaviour to a [temporary Java behavioral reference](../language/java-reference-baseline-v1.md). Direction:
- Name one typed core IR, downstream of name resolution, desugaring and ownership checking, as the normative semantic level for observable behaviour, checked traps, effects and ownership transfer.
- Give it a deterministic, executable reference interpreter (Miri-like): slow and complete, not optimized.
- Route cross-backend parity through differential execution of each backend against the interpreter on the same pinned IR hash, instead of pairwise comparison between backends or against Java.
- Keep the source→core-IR step explicitly trusted until it has its own semantics, as Rattle does. Do not claim end-to-end source guarantees from IR-level evidence.
- Proof-based translation validation for a backend is a later, separately gated tier. Differential evidence is never relabelled as proof.

### D2. `unsafe` carries its obligation (CBC02, CBC06)
[Unsafe blocks v1](../language/unsafe-blocks-v1.md) already defines `unsafe` as a lexical proof-obligation boundary that grants no permission, but the obligation is not written down. Following Rattle, an `unsafe fnc` should declare its caller obligation with the CBC02 contract surface (`requires`/`ensures`; spelling as decided there, not here). Each call site inside an `unsafe { ... }` must discharge that obligation by one of:
- (a) a static proof, CBC06 `PROVEN`;
- (b) a declared runtime guard, in profiles where gradual checking is allowed;
- (c) rejection.

An undischarged obligation never turns into silent acceptance. A raw operation's contract is part of its host-intrinsic declaration, so the trusted assumption sits in a reviewed, named place rather than scattered across call sites. This keeps the existing rule that the body of an `unsafe fnc` is not implicitly unsafe.

### D3. Contracts and effects designed as one system (CBC03)
Rattle leaves effects as an open question: syscalls, panics and non-termination each have their own mechanism. AttoLang already has effect declarations (`susp`, `spawns`, `throws`) plus [effects and lifetimes](../spec/23-effects-and-lifetimes.md) and [pipeline effect proofs](../language/pipeline-effect-proof-v1.md). A contract should be able to refer to the declared effect row, and an effect should be dischargeable as an obligation, so that "may suspend", "may trap", "may allocate" and "terminates" are one kind of claim with one checker path. Do not add a second, contract-local effect vocabulary.

### D4. A single trusted-base statement per release (CBC09)
AttoLang marks evidence status thoroughly, but spreads it across hundreds of per-document labels. Following Rattle's README, each release gate (starting with the [AttoIndex release gate](../architecture/atto-index-release-v1.md) and the 1.0 acceptance) should publish one machine-readable trusted-base manifest. It lists every component whose correctness is assumed rather than checked, for example:
- the frontend up to the core IR;
- solver and checker versions;
- host intrinsics and FFI contracts;
- the runtime scheduler;
- the build driver and caches;
- the target hardware/OS model, or its absence.

Each entry links its evidence or says `ASSUMED`. A claim whose dependencies include an unlisted component is not admissible.

### D5. Humans own specs, agents own proofs, a deterministic checker decides (CBC06, CBC20)
Rattle's split matches the AttoLang agent workflow, but AttoLang's arbiter is often a conformance JSON status, not a mechanical check. For each obligation:
- the accepted contract is human-reviewed and immutable to the agent (CBC10 rules apply);
- agents may produce proofs, guards or repairs;
- acceptance needs a deterministic checker verdict pinned to the IR hash and the toolchain.

Agent skills for the contract surface and the checker belong next to the existing [agent-native toolchain](agent-native-toolchain-20261210.md) work. Contract legibility, which Rattle also leaves open, is a review criterion: a contract that reviewers cannot read is not accepted, even if it is proved.

### D6. Depth on one target before breadth
Rattle's results come from one ISA, one OS, one libc and one process. Nominate one Tier 1 path (proposed: the LLVM backend on one x86-64 or aarch64 Linux profile) as the place where D1–D5 are first executed end to end. Mark the other backends and platform profiles experimental for verification claims until they pass the same D1 differential suite. This narrows where claims are made, not what is built.

### D7. Adversarial self-audit aimed at the unverified parts
Rattle reports *(secondary)* that the bugs found by adversarial agent audits clustered in the unverified layers: frontend, FFI and contracts. Point [adversarial sequence conformance](../language/seq-adversarial-conformance-v1.md) and similar campaigns first at the components D4 lists as `ASSUMED`, and record findings against those entries.

## Non-goals
- Building or adopting a new proof assistant, or reproducing an ISA/OS model. AttoLang reuses the CBC06 solver/adapter framework and its existing TLA+/SMT models.
- End-to-end machine-code guarantees, or any claim that IR-level evidence covers the frontend, runtime or hardware.
- Copying Rattle's research-preview posture: AttoLang components stay maintained, with bounded build times.
- New syntax. Contract spelling stays with CBC02; `unsafe` spelling stays with unsafe blocks v1.

## Acceptance
- **RA01** Core-IR reference interpreter runs a pinned fixture set deterministically, with identical output on repeat.
- **RA02** Each Tier 1 backend's results equal the interpreter's on the same IR hash, for normal returns, checked traps and effect traces.
- **RA03** A deliberately wrong lowering in one backend is caught by RA02 and reported against that backend only.
- **RA04** An `unsafe fnc` with a `requires` clause, called with a proven argument, is accepted with a `PROVEN` provenance record.
- **RA05** The same call with an unprovable argument is rejected under a strict profile.
- **RA06** The same call under a gradual profile emits a declared runtime guard, and the guard traps on violation.
- **RA07** A raw host operation without a declared contract cannot be called from guest code.
- **RA08** A contract that refers to a `susp` effect is rejected on a non-suspending callee and accepted on a suspending one, through the same checker path.
- **RA09** The release trusted-base manifest validates against a schema, and a claim depending on an unlisted component fails admission.
- **RA10** An agent-produced proof is accepted only with a checker verdict pinned to the IR and toolchain digests. Changing the contract invalidates it.
- **RA11** An agent edit that weakens an accepted contract is rejected (CBC10).
- **RA12** The adversarial campaign's findings are recorded against D4 manifest entries.

All unexecuted. Route evidence through the canonical CBC schema, not a new registry. No timing, performance or proof claim is made in this note.
