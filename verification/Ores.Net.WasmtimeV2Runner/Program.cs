using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Security;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Wasmtime;

// Guest ABI v1 runtime host shape: no Wasm compilation APIs in this binary.
// Only in-memory deserialization of a verified, precompiled artifact whose
// signed schema_version 2 capability manifest passes validation. The
// manifest is verified (signature, exact fields, source identity, budgets)
// BEFORE Module.Deserialize ever receives the bytes.
//
// NOT production: the public key is a command-line fixture input and is NOT
// a pinned organizational signing identity. The builder generates an
// ephemeral CI key; untrusted guest admission MUST remain disabled.
if (OperatingSystem.IsWindows())
{
    Console.Error.WriteLine("WASMTIME_V2_WINDOWS_CET_UNVERIFIED");
    return 78;
}
if (RuntimeFeature.IsDynamicCodeSupported)
{
    Console.Error.WriteLine("WASMTIME_V2_REQUIRES_PUBLISHED_NATIVE_AOT");
    return 78;
}
if (Environment.GetEnvironmentVariable("ORES_WASMTIME_SYNTHETIC_CI_ONLY") != "1")
{
    Console.Error.WriteLine("WASMTIME_SYNTHETIC_PROBE_NOT_AUTHORIZED");
    return 78;
}
if (args.Length != 2)
{
    Console.Error.WriteLine("Usage: oresnet-wasmtime-v2-runner <artifact-dir> <trusted-public-key-pem>");
    return 64;
}

byte[] manifest = ReadBoundedFile(Path.Combine(args[0], "guest.manifest.json"), 8192);
byte[] signature = ReadBoundedFile(Path.Combine(args[0], "guest.manifest.sig"), 1024);
byte[] artifact = ReadBoundedFile(Path.Combine(args[0], "guest.cwasm"), 16 * 1024 * 1024);
string publicKeyPem = Encoding.UTF8.GetString(ReadBoundedFile(args[1], 8192));

string guestAbi = VerifyManifest(manifest, signature, artifact, publicKeyPem);

// Negative admission: all must reject before deserialization.
byte[] tamperedArtifact = (byte[])artifact.Clone();
tamperedArtifact[0] ^= 1;
ExpectRefused(() => VerifyManifest(manifest, signature, tamperedArtifact, publicKeyPem),
    "modified native-code artifact");
byte[] tamperedManifest = (byte[])manifest.Clone();
tamperedManifest[0] ^= 1;
ExpectRefused(() => VerifyManifest(tamperedManifest, signature, artifact, publicKeyPem),
    "tampered signed manifest");
byte[] badSignature = (byte[])signature.Clone();
badSignature[0] ^= 1;
ExpectRefused(() => VerifyManifest(manifest, badSignature, artifact, publicKeyPem),
    "altered RSA-PSS signature");
using (var wrongIssuer = RSA.Create(3072))
{
    ExpectRefused(() => VerifyManifest(manifest, signature, artifact,
        wrongIssuer.ExportSubjectPublicKeyInfoPem()), "untrusted signing identity");
}

// Correct cryptography alone must not override ABI/budget policy.
string signedJson = Encoding.UTF8.GetString(manifest);
using (var localSigner = RSA.Create(3072))
{
    string localPem = localSigner.ExportSubjectPublicKeyInfoPem();
    void DenySigned(string changed, string reason)
    {
        if (changed == signedJson)
            throw new Exception("Malformed metadata fixture did not change: " + reason);
        byte[] content = Encoding.UTF8.GetBytes(changed);
        byte[] proof = localSigner.SignData(content, HashAlgorithmName.SHA256, RSASignaturePadding.Pss);
        ExpectRefused(() => VerifyManifest(content, proof, artifact, localPem), reason);
    }
    DenySigned(signedJson.Replace("\"guest_abi\": \"" + guestAbi + "\"",
        "\"guest_abi\": \"unapproved-guest-abi\"", StringComparison.Ordinal),
        "signed but incompatible guest ABI");
    DenySigned(signedJson.Replace("\"schema_version\": 2,",
        "\"schema_version\": 1,", StringComparison.Ordinal),
        "schema_version 1 is the synthetic-only path");
    DenySigned(signedJson.Replace("\"fuel_per_turn\": 100000",
        "\"fuel_per_turn\": 2000000", StringComparison.Ordinal),
        "signed but over-budget fuel");
    if (guestAbi == "atto-scalar-v1")
    {
        DenySigned(signedJson.Replace("\"exports\": [\"main\", \"panic_code\"]",
            "\"exports\": [\"main\"]", StringComparison.Ordinal),
            "signed scalar manifest missing panic_code export");
    }
    DenySigned(signedJson.Replace("\"imports\": []",
        "\"imports\": [\"host.io_read\"]", StringComparison.Ordinal),
        "signed import without granted capability");
    DenySigned(signedJson.Replace("\"capabilities\": []",
        "\"capabilities\": [\"host.net\"]", StringComparison.Ordinal),
        "signed unknown capability");
    DenySigned(signedJson.Replace("\"atto_source_head\": \"",
        "\"atto_source_head\": \"not-a-head\"", StringComparison.Ordinal),
        "signed unpinned source identity");
}

using var config = new Config()
    .WithFuelConsumption(true)
    .WithMaximumStackSize(256 * 1024)
    .WithMemory64(false)
    .WithReferenceTypes(false)
    .WithMultiMemory(false)
    .WithWasmThreads(false);
using var engine = new Engine(config);

// Deserialize only the exact authenticated in-memory native code bytes.
using var module = Module.Deserialize(engine, "guest-abi-v1-guest", artifact);
if (module.Imports.Count != 0)
    throw new SecurityException("Signed native artifact requested host imports");
var exportNames = module.Exports.Select(e => e.Name).OrderBy(n => n, StringComparer.Ordinal).ToArray();
string[] expectedExports = guestAbi == "atto-scalar-v1"
    ? new[] { "main", "panic_code" }
    : new[] { "atto_init", "atto_stop", "atto_turn", "memory" };
if (!exportNames.SequenceEqual(expectedExports, StringComparer.Ordinal))
    throw new SecurityException($"Signed artifact exports do not match the {guestAbi} set");

using var linker = new Linker(engine); // NO WASI, FFI or host-defined imports.
if (guestAbi == "atto-scalar-v1")
{
    // Genuine attoc scalar guest: i64 main() with a panic_code global.
    using var store = new Store(engine);
    store.Fuel = 100_000;
    var tenant = linker.Instantiate(store, module);
    var main = tenant.GetFunction<long>("main") ?? throw new SecurityException("Missing main export");
    long result = main();
    var panicCode = tenant.GetGlobals().FirstOrDefault(g => g.Item1 == "panic_code").Item2
        ?? throw new SecurityException("Missing panic_code global");
    Require(panicCode.GetValue() is int code && code == 0, "scalar guest completed without a checked trap");
    Console.WriteLine($"NET_WASMTIME_V2_SCALAR_MAIN={result}");
    Console.WriteLine("NET_WASMTIME_V2_RUNNER_PASS");
    return 0;
}

using var storeA = new Store(engine);
using var storeB = new Store(engine);
storeA.Fuel = 100_000;
storeB.Fuel = 100_000;
var tenantA = linker.Instantiate(storeA, module);
var tenantB = linker.Instantiate(storeB, module);

var memoryA = tenantA.GetMemory("memory") ?? throw new SecurityException("Missing memory export (A)");
var memoryB = tenantB.GetMemory("memory") ?? throw new SecurityException("Missing memory export (B)");
if (memoryA.Is64Bit || memoryB.Is64Bit || memoryA.Minimum < 1 || memoryB.Minimum < 1)
    throw new SecurityException("Guest memory schema not admitted");

var initA = tenantA.GetFunction<int>("atto_init") ?? throw new SecurityException("Missing atto_init (A)");
var initB = tenantB.GetFunction<int>("atto_init") ?? throw new SecurityException("Missing atto_init (B)");
var turnA = tenantA.GetFunction<int, int, int>("atto_turn") ?? throw new SecurityException("Missing atto_turn (A)");
var turnB = tenantB.GetFunction<int, int, int>("atto_turn") ?? throw new SecurityException("Missing atto_turn (B)");
var stopA = tenantA.GetFunction<int>("atto_stop") ?? throw new SecurityException("Missing atto_stop (A)");
var stopB = tenantB.GetFunction<int>("atto_stop") ?? throw new SecurityException("Missing atto_stop (B)");

memoryA.WriteInt32(0, 41);
memoryB.WriteInt32(0, 7);
Require(initA() == 0 && initB() == 0, "atto_init ready on both tenants");
Require(turnA(0, 4) == 0, "atto_turn accepted on tenant A");
Require(memoryA.ReadInt32(0) == 42 && memoryB.ReadInt32(0) == 7,
    "tenant A turn advanced only its own mailbox");
Require(turnB(0, 4) == 0, "atto_turn accepted on tenant B");
Require(memoryB.ReadInt32(0) == 8 && memoryA.ReadInt32(0) == 42,
    "tenant B turn advanced only its own mailbox");
Require(stopA() == 0 && stopB() == 0, "atto_stop terminal completion on both tenants");

Console.WriteLine("NET_WASMTIME_V2_RUNNER_PASS");
return 0;

static byte[] ReadBoundedFile(string path, int maxLength)
{
    if (maxLength < 1 || maxLength > 16 * 1024 * 1024)
        throw new ArgumentOutOfRangeException(nameof(maxLength));
    using var stream = new FileStream(path, FileMode.Open, FileAccess.Read,
        FileShare.Read, bufferSize: 4096, options: FileOptions.SequentialScan);
    if (!stream.CanSeek)
        throw new SecurityException("AOT artifact input must be seekable");
    long observedLength = stream.Length;
    if (observedLength < 1 || observedLength > maxLength)
        throw new SecurityException("AOT artifact exceeds its admission limit");
    using var output = new MemoryStream(capacity: (int)observedLength);
    byte[] buffer = new byte[Math.Min(8192, maxLength + 1)];
    while (true)
    {
        int remaining = maxLength - checked((int)output.Length);
        int toRead = Math.Min(buffer.Length, remaining + 1);
        int count = stream.Read(buffer.AsSpan(0, toRead));
        if (count == 0) break;
        if (count > remaining)
            throw new SecurityException("AOT artifact grew during bounded read");
        output.Write(buffer.AsSpan(0, count));
    }
    if (output.Length == 0 || output.Length != observedLength)
        throw new SecurityException("AOT artifact truncated or empty while reading");
    return output.ToArray();
}

static string VerifyManifest(byte[] manifestBytes, byte[] signature, byte[] artifact, string trustedPublicKeyPem)
{
    if (manifestBytes.Length is < 1 or > 8192 || signature.Length is < 1 or > 1024 ||
        artifact.Length is < 1 or > 16 * 1024 * 1024)
        throw new SecurityException("Invalid signed AOT artifact lengths");
    if (string.IsNullOrWhiteSpace(trustedPublicKeyPem) || trustedPublicKeyPem.Length > 8192)
        throw new SecurityException("Missing pinned AOT verifier identity");
    using var verifier = RSA.Create();
    try
    {
        verifier.ImportFromPem(trustedPublicKeyPem);
        if (verifier.KeySize < 3072 ||
            !verifier.VerifyData(manifestBytes, signature, HashAlgorithmName.SHA256, RSASignaturePadding.Pss))
            throw new SecurityException("AOT manifest signer not trusted");
    }
    catch (Exception ex) when (ex is CryptographicException or ArgumentException)
    {
        throw new SecurityException("Invalid trusted AOT signer key", ex);
    }

    JsonDocument doc;
    try
    {
        doc = JsonDocument.Parse(manifestBytes, new JsonDocumentOptions
        {
            AllowTrailingCommas = false,
            CommentHandling = JsonCommentHandling.Disallow,
            MaxDepth = 8
        });
    }
    catch (JsonException ex)
    {
        throw new SecurityException("Invalid signed AOT manifest JSON", ex);
    }
    using (doc)
    {
        string abi = "";
        try
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
                throw new SecurityException("AOT manifest must be a JSON object");
            var exactFields = new HashSet<string>(StringComparer.Ordinal)
            {
                "schema_version", "guest_kind", "wasmtime_version", "target_rid",
                "engine_profile", "guest_abi", "source_sha256", "artifact_sha256",
                "artifact_size", "source_identity", "exports", "imports",
                "capabilities", "budgets"
            };
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in root.EnumerateObject())
            {
                if (!exactFields.Contains(property.Name) || !seen.Add(property.Name))
                    throw new SecurityException("Unexpected/duplicate AOT manifest property: " + property.Name);
            }
            if (seen.Count != exactFields.Count)
                throw new SecurityException("Missing signed AOT manifest property");

            if (root.GetProperty("schema_version").GetInt32() != 2 ||
                root.GetProperty("guest_kind").GetString() is not ("atto-compiled" or "atto-fixture") ||
                root.GetProperty("wasmtime_version").GetString() != "50.0.1" ||
                root.GetProperty("target_rid").GetString() != RuntimeInformation.RuntimeIdentifier ||
                root.GetProperty("engine_profile").GetString() !=
                    "fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff" ||
                root.GetProperty("guest_abi").GetString() is not ("atto-tenantvm-v1" or "atto-scalar-v1") ||
                root.GetProperty("artifact_size").GetInt32() != artifact.Length)
                throw new SecurityException("AOT guest ABI/runtime/RID/profile mismatch");

            if (!IsLowerHex(root.GetProperty("source_sha256").GetString(), 64) ||
                !IsLowerHex(root.GetProperty("artifact_sha256").GetString(), 64))
                throw new SecurityException("AOT manifest digest has invalid syntax");
            if (!CryptographicOperations.FixedTimeEquals(
                    Convert.FromHexString(root.GetProperty("artifact_sha256").GetString()!),
                    SHA256.HashData(artifact)))
                throw new SecurityException("Native AOT artifact differs from signed manifest");

            var identity = root.GetProperty("source_identity");
            if (identity.ValueKind != JsonValueKind.Object)
                throw new SecurityException("source_identity must be an object");
            var identityFields = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in identity.EnumerateObject())
            {
                if (property.Name is not ("atto_source_head" or "compiler_head" or "compiler") ||
                    !identityFields.Add(property.Name))
                    throw new SecurityException("Unexpected/duplicate source_identity property");
            }
            if (identityFields.Count != 3 ||
                !IsLowerHex(identity.GetProperty("atto_source_head").GetString(), 40) ||
                !IsLowerHex(identity.GetProperty("compiler_head").GetString(), 40))
                throw new SecurityException("source_identity must pin exact source and compiler heads");
            string compiler = identity.GetProperty("compiler").GetString() ?? "";
            string kind = root.GetProperty("guest_kind").GetString()!;
            if ((kind == "atto-compiled" && compiler != "atto-source.rs") ||
                (kind == "atto-fixture" && compiler != "atto-fixture"))
                throw new SecurityException("source_identity compiler does not match guest_kind");

            var exports = StringSet(root.GetProperty("exports"));
            abi = root.GetProperty("guest_abi").GetString()!;
            string[] expectedExports = abi == "atto-scalar-v1"
                ? new[] { "main", "panic_code" }
                : new[] { "memory", "atto_init", "atto_turn", "atto_stop" };
            if (!exports.SetEquals(expectedExports))
                throw new SecurityException($"exports must be exactly the {abi} set");
            if (abi == "atto-scalar-v1" && kind != "atto-compiled")
                throw new SecurityException("atto-scalar-v1 guests must be atto-compiled");
            var capabilities = StringSet(root.GetProperty("capabilities"));
            if (!capabilities.IsSubsetOf(new[] { "host.mailbox", "host.clock", "host.io" }))
                throw new SecurityException("unknown capability requested");
            foreach (var import in StringSet(root.GetProperty("imports")))
            {
                string? required = import switch
                {
                    "host.mailbox_send" or "host.mailbox_recv" => "host.mailbox",
                    "host.clock_now" => "host.clock",
                    "host.io_read" or "host.io_write" => "host.io",
                    _ => null
                };
                if (required is null || !capabilities.Contains(required))
                    throw new SecurityException("import not covered by a granted capability: " + import);
            }

            var budgets = root.GetProperty("budgets");
            if (budgets.ValueKind != JsonValueKind.Object)
                throw new SecurityException("budgets must be an object");
            var budgetFields = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in budgets.EnumerateObject())
            {
                if (property.Name is not ("fuel_per_turn" or "max_memory_pages" or "max_stack_bytes" or
                        "max_mailbox_bytes" or "max_mailbox_records" or "max_actor_heap_bytes") ||
                    !budgetFields.Add(property.Name))
                    throw new SecurityException("Unexpected/duplicate budget property");
            }
            if (budgetFields.Count != 6)
                throw new SecurityException("Missing budget property");
            CheckBudget(budgets, "fuel_per_turn", 1, 1_000_000);
            CheckBudget(budgets, "max_memory_pages", 1, 16);
            CheckBudget(budgets, "max_stack_bytes", 1, 262_144);
            CheckBudget(budgets, "max_mailbox_bytes", 1, 1024 * 1024);
            CheckBudget(budgets, "max_mailbox_records", 1, 1024);
            CheckBudget(budgets, "max_actor_heap_bytes", 1, 1024 * 1024);
        }
        catch (Exception ex) when (ex is InvalidOperationException or FormatException or OverflowException)
        {
            throw new SecurityException("Malformed signed AOT policy metadata", ex);
        }
        return abi;
    }
}

static HashSet<string> StringSet(JsonElement element)
{
    if (element.ValueKind != JsonValueKind.Array)
        throw new SecurityException("expected a JSON array");
    var set = new HashSet<string>(StringComparer.Ordinal);
    foreach (var item in element.EnumerateArray())
    {
        if (item.ValueKind != JsonValueKind.String || !set.Add(item.GetString()!))
            throw new SecurityException("duplicate or non-string array entry");
    }
    return set;
}

static void CheckBudget(JsonElement budgets, string name, int min, int max)
{
    if (!budgets.TryGetProperty(name, out var value) ||
        value.ValueKind != JsonValueKind.Number ||
        value.GetInt32() < min || value.GetInt32() > max)
        throw new SecurityException($"budget {name} missing or out of bounds");
}

static bool IsLowerHex(string? value, int length)
{
    if (value is null || value.Length != length) return false;
    foreach (char c in value)
        if (!(c is >= '0' and <= '9') && !(c is >= 'a' and <= 'f')) return false;
    return true;
}

static void Require(bool condition, string description)
{
    if (!condition)
        throw new Exception("V2_RUNNER_FAILED: " + description);
}

static void ExpectRefused(Action action, string description)
{
    try { action(); }
    catch (SecurityException) { return; }
    throw new Exception("V2_RUNNER_FAILED: admitted " + description);
}
