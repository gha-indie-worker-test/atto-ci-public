# Representation admission v1

Companion to atto-spec #966 and atto-common-source #520. With clean
sibling checkouts use Node 22+ and atto-common-source revision
`b390749d4b54597393a712698239dad004bf1722` and run

```sh
node reference/type-properties/qualify.mjs ../atto-common-source/reference/type-properties/properties.mjs
```

The runner pins the host module bytes. Review changes to the expected
matrix independently before updating that digest. The columns mean fixed
size, duplication, relocation, zero validity and trivial destruction.
Each row changes one element of an inline array under two record layers.
The final row creates an invalid by-value cycle. Restoring u32 must permit
the fast path again. An unknown layout must fail even after a positive hit.

Guest qualification remains open. Compile positive and negative assertions
and constrained uses for each row, compare the property and field path,
and execute both copy operators with optimized and unoptimized builds.
Require identity, alias, rollback and cleanup traces before claiming parity.
