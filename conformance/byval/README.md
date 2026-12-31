# Direct aggregate read loans

Use the [draft parameter contract](https://github.com/atto-lang/atto-spec/blob/main/proposals/byval-byref-terminology-v1.md)
and the [shared loan registry](../byval-direct-v1.json). In the integer profile
`fnc read(byval Point p): u64 { return p.x; }` receives a read loan.
`read(copy! p)` lends a temporary for one call. The verified layout contains
only integer leaves, with no identity, nested references, mutation, escape
or cleanup. Eliding that temporary introduces no guest heap allocation or
host service. Neither `copy!` nor `copy!!` is a parameter modifier.
Deep-copy support is outside these probes. Imperative branches use
`if flag eq 1 do set p <- q; fi`.

## Checking compiler and library revisions together

Use separate Git checkouts for common source and each compiler. Fetch the
commits from each compiler's `vendor/atto-stdlib/lock.json` into the common
checkout without switching the independently selected verifier revision.
From this conformance repository run

```sh
sh conformance/byval/check_library_profiles.sh "$COMMON" "$LLVM" "$JAVA"
python3 conformance/byval/check_llvm_pair.py "$CLI"
sh conformance/byval/check_shared_loans.sh "$CLI" "$JAVA"
python3 "$LLVM/tests/atto_libraries_v1.py" --compiler "$CLI" --clang clang
(cd "$JAVA" && mvn -Dtest=AttoLibrariesV1Test test)
```

The first check uses [atto-stdlib](https://github.com/atto-lang/atto-common-source/blob/main/docs/SHARED_STDLIB.md)
for pinned source, local variants and profile dependency checks. It also
compares the required [library v1](../../libraries/v1/) fixtures byte for
byte. The last two commands execute the separate library guests. Their
v1 import spellings do not change v2 selector rules.

Keep the [layer constraints](https://github.com/atto-lang/atto-spec/blob/main/language/core-alloc-std-libraries-v1.md)
at import admission. Core needs no heap, scheduler or host. Alloc requires
an explicit allocator provider and cannot depend on std. Std requires a
hosted target and the applicable capabilities. A direct argument conveys
none of those permissions. The closed aggregate probes exercise no imports
and do not qualify arbitrary library calls or freestanding execution.
