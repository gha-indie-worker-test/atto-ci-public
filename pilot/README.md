# Trusted static AOT experiment

Run `cargo run --manifest-path pilot/Cargo.toml` on x86-64 Linux. The standalone pilot uses its own restricted ASCII parser to admit a single synchronous parameterless int main returning a closed expression with integer literals, addition, subtraction and multiplication. Every intermediate must fit i32. The full atto-source.rs frontend is not linked. The build writes program.atab and links one Cranelift object into the host. No bytecode dispatch or runtime compilation takes place.

The public host exercises the compiled entry directly. Domain admission and quota tests run separately in the VM repository.

This fixture statically trusts the checked-in source and build toolchain. Do not use it to admit untrusted modules. It does not implement OresVM loading, general Atto compilation, hardware isolation, or dynamic memory growth.
