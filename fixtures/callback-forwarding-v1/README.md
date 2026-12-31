# Callback forwarding controls

This corpus exercises [private forwarding](https://github.com/atto-lang/atto-spec/pull/1184)
alongside the [callable lifecycle matrix](../callable-lifecycle-v1/matrix.json).
It contains independent scalar guest programs. Each negative control makes
one literal replacement in its paired positive program. An accepted program
must return the specified integer. A rejected program must fail before
emitting an executable and produce the expected callback diagnostic.

Run from this directory with Python 3. Use a new output directory.

```sh
python3 -m unittest test_check.py
python3 check.py --emit out
```

The exporter writes 40 UTF-8 Atto files and a manifest with the SHA-256
of each byte sequence. The checker verifies structure, expected results
and diagnostic identities. It makes no guest execution claim.

Five pairs exercise `@after_init` across two helpers. They check local scope,
invocation inside an initializer, early returns, mutable bindings and repeat calls.

## Backend evidence

Use each target's actual compiler on the emitted file without translating
or rewriting it. Use a clean artifact path per case. Check the source digest
and record compiler revision, target, scheduling mode, exit status, diagnostic
and guest result. A generic syntax error, crash, timeout, missing compiler or
skipped case cannot satisfy a rejection. Keep unsupported features visible.

Apply the matrix's single-threaded and multithreaded requirements independently
to Java, Rust, LLVM, .NET, Cranelift, JS, Forge and Wasmtime. A scalar result
alone does not establish actor isolation, capture lifetime, concurrent safety
or AOT qualification. The corpus remains UNQUALIFIED until the corresponding
backend evidence exists.
