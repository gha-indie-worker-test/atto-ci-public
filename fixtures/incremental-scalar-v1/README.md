# Scalar incremental guest checks

Companions atto-lang/atto-common-source#492, atto-lang/atto-spec#1064 and
atto-lang/atto-formal-verification#142. This suite extends the existing
array fixture coverage with a freestanding single-key profile. No changes
to its pinned batch corpus. AI attribution OpenAI Codex.

## Reproduction

Use a clean temporary directory with cases.atto and generate.rs from here.
Copy stdlib/core/incremental_scalar.atto from common-source commit
080eea7296c88ebcd8a18259269c76f44d1bd9d1 as core.atto. Set C to the absolute
Rust attoc binary and D to the absolute attoc-cranelift binary on Linux x86-64.

```bash
set -eu
rustc --edition=2021 generate.rs -o generate
./generate
test "$(ls sample*.atto | wc -l)" -eq 69
sha256sum "$C" "$D" core.atto cases.atto
cat > host.c <<'EOF'
#include <stdint.h>
extern int32_t oreslang_scalar_entry(int64_t,int64_t,int64_t,int64_t,int64_t*);
int main(void){
  int64_t result=0;
  return oreslang_scalar_entry(0,0,0,0,&result) || result!=42;
}
EOF
for f in cases.atto sample*.atto; do
  cat core.atto "$f" > combined.atto
  "$C" combined.atto -o combined.wasm
  node -e "WebAssembly.instantiate(require('fs').readFileSync('combined.wasm')).then(({instance:i})=>{if(i.exports.main()!==42n)process.exit(1)})"
  "$D" emit-object combined.atto > combined.o
  gcc host.c combined.o -o native
  ./native
  echo "PASS $f"
done
```

## Local evidence

Both binaries returned 42 for the guest with 16 fixed assertions and all
69 generated guests containing 825 checks (625 joins, 125 merge decisions,
75 sums). Removing the cross term caused the fixed guest to return 8 on
Wasm and the native host to reject the result. The initial native harness
used an incorrect entry ABI and crashed. The corrected host above checks
both status and the output pointer value. The 12-check grouping avoids
a token limit seen with 50 checks per guest.

The local vectors were produced independently with Node. The Rust generator
ports the same enumeration and awaits rustc verification. Compare
`LC_ALL=C sha256sum sample*.atto | sha256sum` under C shell collation
with 64b34bf29b60e120edd6be71e5203f84230a088ea84f808911dd1c661b830755.

| Input | SHA-256 |
| --- | --- |
| core.atto | 597f12e77b7730e578ecaf1483997058b183afee508f34ebea2eefafd74e1de7 |
| cases.atto | 54ff9bfef4f56c44e313d21a51807f97b4d38a6a22e485dd399450829c203b7b |
| Rust attoc | 88626215b467d4ba3c20eb163a758ebf2fdf8e999b775022cd6b68a9e46b801b |
| Cranelift | 041b78846b60484562e08846449a08c27503a4b2d97690b445825d6a50303975 |

Local binary evidence only. Cranelift checkout had modifications. Rust
emitted Wasm executed by Node. Cranelift emitted a native object linked
with GCC. Concatenation exercises actual scalar bodies without registry
imports. Neither compiler accepted the incremental revenue declaration or
the array batch fixture in the direct probes. Compiler source provenance,
full guest AOT parity, allocation, persistent branch isolation, compiler
delta synthesis and distributed reconciliation remain unverified.
