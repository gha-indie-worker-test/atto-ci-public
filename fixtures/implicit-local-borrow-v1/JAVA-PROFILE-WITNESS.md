# Java opt-in implicit local loan corpus witness

This adapter uses the production parser, opt-in `parseAndTypeCheckImplicitLocalLoansV1`, and real JVM guest execution via the existing one-shot checked-AST lease. It leaves the unversioned legacy adapter intact. Negative checks require semantic ownership diagnostics, not parser failures; they are checked before guest execution, not an independent native codegen/no-artifact proof. All 19 canonical sources and expected values/categories are unchanged. This is an opt-in profile, not general CLI, native AOT or cross-backend qualification.

Host engine logs go to the host logger, not the captured guest stderr. The first replay emitted a GraalVM version compatibility warning (25.0.4 versus polyglot 25.3.4.1) and executed in interpreter fallback; no native JIT or AOT result is asserted. Do not disable version checks.
