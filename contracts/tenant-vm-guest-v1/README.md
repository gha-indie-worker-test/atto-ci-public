# The manifest of a tenant-VM guest, version 1

`tools/tenant-vm/lower-guest` writes `manifest.json` beside every guest library it builds. Every host, in every language, reads
it to find the library and the SHA-256 that the library must have.

`main.tsp` and `authored.schema.json` both define it. Both are written by hand, neither comes from the other, and they have to
agree. `instances` holds manifests that both must accept or refuse.

Beyond the shape, a host that loads a guest for a tenant must:

- load the library only through the core, with the `sha256` of a manifest it has a reason to trust. The manifest is not signed,
  so whoever can change it can also change the library.
- refuse a guest whose `mode` is not `bounds`, or whose `test_defines` is not empty. Those are for tests.

To check the contract, and the manifests of a build:

```sh
check.sh TJSV [LOWERED_FOLDER]
```

TJSV is the validator of `ORESoftware/typespec-json-schema-validator`. CMake runs this as `tenant_vm_guest_manifest_contract`
when it finds `tjsv`.
