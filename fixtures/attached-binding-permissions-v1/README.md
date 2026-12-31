# Shared attached-value binding permissions corpus

Ten identical source programs. Six positive and four rejection cases executed through the independent JS compiler and adapted V8 guest bodies on the recorded JS head. Rust candidate 4c7b3cb4ea04b70383f5269970726144de9cf26d now implements replacement; all ten Rust expectations are authored, none executed. Other six backends remain unverified. Historical fixture IDs containing "gap" are retained to preserve identity; the target is success.

Run the Rust-compatible dual-emitter adapter from this checkout:
`ATTOC=/absolute/path/to/attoc node bin/verify-attached-binding-attoc.mjs`

It requires every fixture's exact Git blob, normal compiler exit, source-positioned diagnostic on rejection, no rejected artifact, actual guest return and panic state, and two calls per accepted guest. Prints a receipt only after all 20 lane/case outcomes succeed. The binary digest is not a source-head attestation: independently verify the build checkout and toolchain. No native AOT, general class ownership, or compiler-to-model refinement claim.
