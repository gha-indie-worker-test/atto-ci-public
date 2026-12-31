# Catalog selection fixture

catalog.atto must return 7. abstain.atto must return 0. Both must run without
a panic. Compile the full matrix using an atto_compiler Rust library and
execute it using a local WebAssembly runtime.

    rustc --edition=2021 matrix.rs --extern atto_compiler="$ATTO_RLIB" -o matrix
    ./matrix > guests.bin
    node run.mjs guests.bin

The runner requires 675 results in order, with 75 selections and 600
abstentions. The standalone input matrix covers 3 years, 3 revisions,
5 IDs per candidate and 3 score orders. Record the compiler revision and
artifact digest separately. It checks runtime filtering, not nominal
assurance syntax. The companion solver model is in atto-formal-verification #123.
