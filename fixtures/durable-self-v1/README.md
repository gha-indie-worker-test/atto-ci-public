# Bounded self-checkpoint profile

From this directory run `ORESC=/absolute/path/to/oresc bash check.sh` with Rust, clang and GNU timeout. Use a trusted compiler built from atto-lang/atto-source.rs PR 2382. The probe links objects and executes them locally.

The addition and subtraction inputs use the same closed integer actor profile. Each emitter must request a checkpoint after a successful update, reject signed overflow without mutating the output, return the saved result on resume, and reject invalid program counters. The Rust oracle exercises 81 operand pairs and four program counter cases per pair. It verifies 324 calls per generated object. The two explicit negative sources and three scripted mutations must produce a checkpoint diagnostic, exit code 1 and no artifact.

The harness measures a bounded ABI through two emitters of one frontend. The generated component requests a checkpoint. The host supplies the decision to resume. No persistence, supervisor authorization, ownership proof, scheduler-worker release or independent compiler support is inferred. Rejection of an unsupported source shape alone cannot demonstrate general borrow checking.
