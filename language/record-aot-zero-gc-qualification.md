# Record capture qualification: zero-GC and full AOT direction

Status: candidate verification requirements, not certification of any backend.

AttoLang targets zero tracing garbage collection in the native guest runtime and full ahead-of-time compilation. A feature must not depend on JIT, reflective code generation, host managed allocation or a tracing collector to implement its guest semantics. Compiler-host allocation is separate from guest runtime allocation; explicit allocator, region, arena, stack and deterministic ownership/drop are compatible with the direction, subject to proof of lifetime, isolation and cleanup. Zero-GC is not a blanket zero-allocation claim.

- Closed Record shapes and exact key domains resolve statically, before object emission. Capture reads preserve type, lexical identity and ownership; neither implicit heap boxing nor implicit copy/move is inferred from punctuation.
- Native guest qualification: compile actual Atto source into an object or executable, link and execute without a JIT, inspect undefined imports and relocations, and instrument relevant allocator/deallocator paths. Include invalid source controls requiring no artifact. Constant-only projections are a narrow scalar proof, not general aggregate layout or ownership evidence.
- Move-only construction: ownership of each live handle is unique. Partial initialization maintains initialized-slot state; failure deterministically cleans acquired fields exactly once; publish only after complete validation. The bounded cleanup model is an abstract reference, not a runtime refinement proof.
- JVM/GraalVM: Native Image execution required for native AOT claims; ordinary JVM execution is separate. .NET: NativeAOT execution required; CoreCLR is separate. JS/browser and Wasm evidence must distinguish guest ownership/linear memory from host GC or engine JIT; neither alone certifies a zero-GC native backend.
- No unverified dynamic spread, type erasure, hidden collector fallback or runtime reflection to make unsupported constructs appear to work. Reject before code emission until checked lowering exists.
- Record exact source revision/tree, compiler target, command, real execution, allocation scope, negative results, and independent review. A zero-step workflow is not evidence.
