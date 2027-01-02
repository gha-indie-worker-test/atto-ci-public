using System.Runtime.InteropServices;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using Wasmtime;

// TRUSTED BUILD-TIME ONLY. Emits a signed guest ABI v1 (schema_version 2)
// manifest for a precompiled WASM guest plus its .atto provenance source.
// The WASM bytes are supplied by the caller (compiled by attoc for
// guest_kind "atto-compiled", or by a documented fixture for
// "atto-fixture"); this builder never compiles .atto source itself and
// never claims a guest was attoc-compiled unless the operator passes
// --kind atto-compiled with a real compiler head. Compilation to native
// code happens HERE, never in the NativeAOT runtime program.
// Deliberate test-only opt-in. Wasmtime 50.0.1 carries fixed-in-50.0.2
// upstream advisories, and this CLI accepts an ephemeral test trust key.
if (Environment.GetEnvironmentVariable("ORES_WASMTIME_SYNTHETIC_CI_ONLY") != "1")
{
    Console.Error.WriteLine("WASMTIME_SYNTHETIC_PROBE_NOT_AUTHORIZED");
    return 78;
}

string? sourcePath = null, wasmPath = null, outDir = null, kind = null,
    compilerHead = null, attoSourceHead = null, compiler = null, abi = null;
for (int i = 0; i < args.Length; i++)
{
    switch (args[i])
    {
        case "--source": sourcePath = args[++i]; break;
        case "--wasm": wasmPath = args[++i]; break;
        case "--out": outDir = args[++i]; break;
        case "--kind": kind = args[++i]; break;
        case "--compiler-head": compilerHead = args[++i]; break;
        case "--atto-source-head": attoSourceHead = args[++i]; break;
        case "--compiler": compiler = args[++i]; break;
        case "--abi": abi = args[++i]; break;
        default:
            Console.Error.WriteLine("Usage: oresnet-wasmtime-v2-builder --source <file.atto> --wasm <file.wasm> --out <dir> --kind atto-fixture|atto-compiled --abi atto-tenantvm-v1|atto-scalar-v1 --compiler-head <40-hex> --atto-source-head <40-hex> --compiler <atto-source.rs|atto-fixture>");
            return 64;
    }
}
if (sourcePath is null || wasmPath is null || outDir is null || kind is null ||
    compilerHead is null || attoSourceHead is null || compiler is null || abi is null)
{
    Console.Error.WriteLine("Usage: oresnet-wasmtime-v2-builder --source <file.atto> --wasm <file.wasm> --out <dir> --kind atto-fixture|atto-compiled --abi atto-tenantvm-v1|atto-scalar-v1 --compiler-head <40-hex> --atto-source-head <40-hex> --compiler <atto-source.rs|atto-fixture>");
    return 64;
}
if (abi is not ("atto-tenantvm-v1" or "atto-scalar-v1"))
    throw new ArgumentException("unknown guest ABI");
if (abi == "atto-scalar-v1" && kind != "atto-compiled")
    throw new ArgumentException("atto-scalar-v1 guests must be atto-compiled by attoc");
if (abi == "atto-tenantvm-v1" && kind != "atto-fixture")
    throw new ArgumentException("atto-tenantvm-v1 guests are the hand-written fixture profile");
var hex40 = new Regex("^[0-9a-f]{40}$");
if (!hex40.IsMatch(compilerHead) || !hex40.IsMatch(attoSourceHead))
    throw new ArgumentException("compiler-head and atto-source-head must be 40 lowercase hex");
if (kind == "atto-compiled" && compiler != "atto-source.rs")
    throw new ArgumentException("atto-compiled guests require --compiler atto-source.rs");
if (kind == "atto-fixture" && compiler != "atto-fixture")
    throw new ArgumentException("atto-fixture guests require --compiler atto-fixture");
if (kind is not ("atto-compiled" or "atto-fixture"))
    throw new ArgumentException("unknown guest kind");

byte[] sourceBytes = File.ReadAllBytes(sourcePath);
byte[] wasm = File.ReadAllBytes(wasmPath);
if (wasm.Length < 8 || wasm.Length > 1024 * 1024)
    throw new SecurityException("WASM guest exceeds bounded admission");
if (wasm[0] != 0 || wasm[1] != (byte)'a' || wasm[2] != (byte)'s' || wasm[3] != (byte)'m' ||
    wasm[4] != 1 || wasm[5] != 0 || wasm[6] != 0 || wasm[7] != 0)
    throw new SecurityException("invalid Wasm binary header/version");

using var config = new Config()
    .WithFuelConsumption(true)
    .WithMaximumStackSize(256 * 1024)
    .WithMemory64(false)
    .WithReferenceTypes(false)
    .WithMultiMemory(false)
    .WithWasmThreads(false);
using var engine = new Engine(config);
using var module = Module.FromBytes(engine, "guest-abi-v1-guest", wasm);
if (module.Imports.Count != 0)
    throw new SecurityException("guest ABI v1.0 guests must have no host imports");
var exports = module.Exports.Select(e => e.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
string[] expectedExports = abi == "atto-scalar-v1"
    ? new[] { "main", "panic_code" }
    : new[] { "atto_init", "atto_stop", "atto_turn", "memory" };
if (!exports.SequenceEqual(expectedExports, StringComparer.Ordinal))
    throw new SecurityException($"guest exports must be exactly {string.Join("/", expectedExports)} for {abi}");

// COMPILATION HAPPENS HERE, never in the NativeAOT runtime program.
byte[] nativeArtifact = module.Serialize();
if (nativeArtifact.Length < 16 || nativeArtifact.Length > 16 * 1024 * 1024)
    throw new InvalidDataException("Unexpected native artifact size");

string Hex(byte[] bytes) => Convert.ToHexString(bytes).ToLowerInvariant();
string manifest =
    "{\n" +
    "  \"schema_version\": 2,\n" +
    "  \"guest_kind\": \"" + kind + "\",\n" +
    "  \"wasmtime_version\": \"50.0.1\",\n" +
    "  \"target_rid\": \"" + RuntimeInformation.RuntimeIdentifier + "\",\n" +
    "  \"engine_profile\": \"fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff\",\n" +
    "  \"guest_abi\": \"" + abi + "\",\n" +
    "  \"source_sha256\": \"" + Hex(SHA256.HashData(sourceBytes)) + "\",\n" +
    "  \"artifact_sha256\": \"" + Hex(SHA256.HashData(nativeArtifact)) + "\",\n" +
    "  \"artifact_size\": " + nativeArtifact.Length + ",\n" +
    "  \"source_identity\": {\n" +
    "    \"atto_source_head\": \"" + attoSourceHead + "\",\n" +
    "    \"compiler_head\": \"" + compilerHead + "\",\n" +
    "    \"compiler\": \"" + compiler + "\"\n" +
    "  },\n" +
    "  \"exports\": [" + string.Join(", ", expectedExports.Select(e => "\"" + e + "\"")) + "],\n" +
    "  \"imports\": [],\n" +
    "  \"capabilities\": [],\n" +
    "  \"budgets\": {\n" +
    "    \"fuel_per_turn\": 100000,\n" +
    "    \"max_memory_pages\": 4,\n" +
    "    \"max_stack_bytes\": 65536,\n" +
    "    \"max_mailbox_bytes\": 65536,\n" +
    "    \"max_mailbox_records\": 64,\n" +
    "    \"max_actor_heap_bytes\": 65536\n" +
    "  }\n" +
    "}\n";
byte[] manifestBytes = Encoding.UTF8.GetBytes(manifest);
using var signingKey = RSA.Create(3072);
byte[] signature = signingKey.SignData(
    manifestBytes, HashAlgorithmName.SHA256, RSASignaturePadding.Pss);

string dir = Path.GetFullPath(outDir);
Directory.CreateDirectory(dir);
var output = new DirectoryInfo(dir);
if ((output.Attributes & FileAttributes.ReparsePoint) != 0 ||
    Directory.EnumerateFileSystemEntries(dir).Any())
    throw new IOException("Trusted AOT output directory must be a fresh, empty, non-symlink directory");
WriteNew(Path.Combine(dir, "guest.cwasm"), nativeArtifact);
WriteNew(Path.Combine(dir, "guest.manifest.json"), manifestBytes);
WriteNew(Path.Combine(dir, "guest.manifest.sig"), signature);
WriteNew(Path.Combine(dir, "ephemeral-ci-public.pem"),
    Encoding.UTF8.GetBytes(signingKey.ExportSubjectPublicKeyInfoPem()));

Console.WriteLine("NET_WASMTIME_V2_BUILDER_PASS");
return 0;

void WriteNew(string path, byte[] bytes)
{
    using var file = new FileStream(path, FileMode.CreateNew, FileAccess.Write,
        FileShare.None);
    file.Write(bytes);
    file.Flush(flushToDisk: true);
}
