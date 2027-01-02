# Static numeric array driver

This opt-in target accepts closed, checked Atto programs with an integer
entry, numeric arrays and the supported core and alloc imports. It uses
the Rust frontend pinned in dense-nativeaot.yml. The standard CIL CLI is
unchanged. Unsupported statements, unbounded call depth and recursion
fail before a target source file is produced.

## Compile a guest

From this repository with a sibling atto-source.rs checkout and the .NET
8 Native AOT build prerequisites, generate one numbered class per entry.

```sh
bash array-aot/build.sh ../atto-source.rs /tmp/atto-net-array
/tmp/atto-net-array sample.atto -o Guest0.cs
```

Compile Guest0.cs with Frame.cs and a static host in the same project.
Dense.csproj is the Linux x64 test project. Each generated class has one
entry of the following form.

```cs
int status = AttoDense.Guest0.Run(storage, ref result);
```

The host supplies an exclusive writable span of up to 1048576 bytes and
a disjoint long result slot. The frame clears the span and keeps all
guest references as offsets into it. The host may reuse or release the
entire span on return. The guest can leave scratch bytes in it.
Only success writes the result. Status 1 reports checked arithmetic
overflow, 3 an invalid capacity or exhausted storage, 8 a shift count
error, and 10 an invalid array index. These are entry statuses for this
restricted profile. They do not implement general typed exception handling.

## Exercise the Native AOT image

```sh
bash array-aot/test.sh ../atto-source.rs ../atto-tensor ../atto-autograd
```

Use the three dependency revisions in the workflow. The Wasm test runs
check each independent numerical oracle. The collector sends the very
same source to the static .NET emitter and records the expected return
value from actual Wasm. The test host calls the generated methods in
one published image twice, checks failures separately and exits on any
difference. Neither CLR dynamic code nor an Atto interpreter participates
in guest execution. No process-wide zero-GC guarantee is implied.
