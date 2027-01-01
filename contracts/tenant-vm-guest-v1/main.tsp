import "@typespec/json-schema";
using TypeSpec.JsonSchema;

/** What tools/tenant-vm/lower-guest writes beside a guest library, as manifest.json. README.md says how to use it. */
namespace Atto.TenantVm;

@id("Sha256")
@pattern("^[0-9a-f]{64}$")
scalar Sha256 extends string;

/** bounds: every memory access is checked. guard: only the cage protects, for tests of the cage. */
@id("GuestMode")
enum GuestMode {
  bounds,
  guard,
}

/** What the admitted WebAssembly module has. */
@id("GuestAdmission")
model GuestAdmission {
  table_slots: uint32;
  functions: uint32;
  exports: string[];
}

/** Actor kinds are numbered in source order from 0. Both are empty for a module that was not compiled from .atto. */
@id("GuestKinds")
model GuestKinds {
  actors: uint32;

  /** The kind that runs the program's main. It comes after the actors. */
  main: uint32 | null;
}

@id("GuestTools")
model GuestTools {
  clang: string;
  wasm2c: string;
}

@id("GuestManifest")
model GuestManifest {
  schema: "ores-tenant-vm-guest-v1";

  /** In the same folder. */
  library: "guest.so" | "guest.dylib";

  /** Of the library. A host loads exactly these bytes or nothing. */
  sha256: Sha256;

  /** Name of the source file, without its folder. */
  @pattern("^[^/]+$")
  input: string;

  input_sha256: Sha256;
  wasm_sha256: Sha256;
  mode: GuestMode;

  /** Faults that were built in on purpose. Not empty means a test build, which must never serve a tenant. */
  test_defines: string[];

  /** Linear memory of one actor, in whole WebAssembly pages. */
  @minValue(65536)
  @maxValue(268435456)
  @multipleOf(65536)
  memory_bytes: uint32;

  /** Input and output of one turn. */
  @minValue(1)
  scratch_bytes: uint32;

  admission: GuestAdmission;
  kinds: GuestKinds;
  tools: GuestTools;
}
