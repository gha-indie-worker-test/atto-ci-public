# Atto Fabric — Live fleet actor deployment acceptance matrix

Status: DRAFT / NOT_EXECUTED. Design extension only; reconcile linked existing work before implementation.

Extend existing multi-process Theater matrix (#2341) and deployment parity registry (#1569), not a competing runner. Candidate cases: F01 new actor type absent from initial host image, independently AOT-built artifact; F02 unchanged host PID and unrelated actor progress; F03 digest cache hit and tampered artifact rejection; F04 incompatible ABI and revoked capability rejection; F05 placement CPU/GPU/quota/failure-domain constraints; F06 stable logical reference across migration; F07 partition and stale epoch reject duplicate durable owner; F08 lost response idempotent reconciliation; F09 mixed-version directional protocol rejection; F10 tenant isolation and bounded memory under repeated deploy/retire; F11 rollback preserves acknowledged writes; F12 3-node real network then 50-machine qualification. Distinguish native and WASM profiles, single/multithread guest modes and supported backend lanes. Capture exact source/tree/artifact/compiler/runtime digests, actual runner steps, process IDs, network topology, receipts and negative controls. Host simulation is not guest execution; every case initially NOT_EXECUTED. No invented syntax or evidence.

Authoring model: OpenAI GPT-6.2 Sol.


Canonical product name: **Atto Fabric**, the distributed network of cooperating Atto Theatres. Theatre, Director and Ensemble retain their existing responsibilities. This naming change introduces no new execution semantics.
