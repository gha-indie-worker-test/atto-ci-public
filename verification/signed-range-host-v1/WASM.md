# Freestanding compiled Wasm range reference

Stacked on #1068; no Atto compiler production changes. Independent local replay of the exact four parent source blobs reproduced all four host results. Corpus SHA256 724b34e7d6d80e0003f47e9da1f8c4877eba1772289d8f01ec9b33702c1bc39f; 14,096 rows.

Local executed Wasm reference, Clang 17.0.0 (10999b6d034fe318f3d56c83bddb6572593a8bb0), Node 22.16.0:
```sh
node generate.mjs > cases.txt
for opt in 0 2; do
  clang --target=wasm32-unknown-unknown -std=c11 -O$opt -Wall -Wextra -Werror -nostdlib -Wl,--no-entry -Wl,--export=range_flags range-wasm.c -o range-O$opt.wasm
  node range-wasm.mjs range-O$opt.wasm < cases.txt
done
```
Both executions: cases=14096 mutation_missing_guard=4717 mutation_exclusive=136 mutation_unsigned=3732.
Wasm output SHA256 O0 99987b92e99c47f9bbc0c7341f977d6ea11f71c2e2ef110652b83fdc3835db5a; O2 a75a5446a0f257ef627406dd8e47a9b13a13e2cb05d53fe832e6cf5cc8e5e72c.
Reference source blobs cd60b1d57ae5c17994df2b1e528d16d564275936 and 837ebaadd001309e8627d4e8d1813762be4c0ac1.
28,192 Wasm case executions, 56,384 positive comparisons, no mismatches. Three mutation categories detected at both optimization levels. This is C-to-Wasm via Clang, not Atto-to-Wasm, and does not qualify the actual Atto backend, runtime allocation, or full integrated tree. Hosted execution pending.
