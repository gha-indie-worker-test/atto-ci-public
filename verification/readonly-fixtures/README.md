# Closed readonly shared fixture execution

Three pinned source fixtures return 42. Use the independent receipt oracle to compare payload and logical depth before executing the compiled artifact. For LLVM link the exact emitted IR-derived object as the process entry and assert exit status 42. For Forge and Cranelift link the exact emitted object to the ABI-specific result probe; it checks every call (1,000 invocations). On ARM64 execute the linked AArch64 artifact under a user-mode emulator if physical hardware is not available, explicitly distinguishing emulated execution from native hardware qualification.

Record source, text artifact, object, linked executable and compiler executable SHA-256 digests alongside compiler/spec commit and tree. A digest record is not proof of semantic equivalence; neither the probe nor the fixture oracle is a general certification mechanism. No performance comparison across emulated and native targets is valid.
