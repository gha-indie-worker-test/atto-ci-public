using System.Security;
using System.Text.Json;
using System.Text.RegularExpressions;

// Design-only validator for the proposed guest ABI v1 capability manifest
// (docs/proposals/wasmtime-guest-abi-v1.md). This does NOT admit any guest:
// it proves the manifest rules reject unknown capabilities, over-budget
// budgets, unlisted imports and missing source identity before any
// WasmtimeSandbox admission exists. The synthetic schema_version 1 path
// in TrustedAotArtifact is untouched.
internal static class WasmtimeGuestManifestV1Tests
{
    private const string EngineProfile =
        "fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff";
    private static readonly HashSet<string> ExactFields = new(StringComparer.Ordinal)
    {
        "schema_version", "guest_kind", "wasmtime_version", "target_rid",
        "engine_profile", "guest_abi", "source_sha256", "artifact_sha256",
        "artifact_size", "source_identity", "exports", "imports",
        "capabilities", "budgets"
    };
    private static readonly HashSet<string> KnownCapabilities = new(StringComparer.Ordinal)
    {
        "host.mailbox", "host.clock", "host.io"
    };
    private static readonly HashSet<string> RequiredExports = new(StringComparer.Ordinal)
    {
        "memory", "atto_init", "atto_turn", "atto_stop"
    };
    private static readonly Dictionary<string, string> ImportCapability = new(StringComparer.Ordinal)
    {
        ["host.mailbox_send"] = "host.mailbox",
        ["host.mailbox_recv"] = "host.mailbox",
        ["host.clock_now"] = "host.clock",
        ["host.io_read"] = "host.io",
        ["host.io_write"] = "host.io"
    };
    private static readonly Regex Hex40 = new("^[0-9a-f]{40}$", RegexOptions.Compiled);
    private static readonly Regex Hex64 = new("^[0-9a-f]{64}$", RegexOptions.Compiled);

    internal static void Validate(string json)
    {
        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(json, new JsonDocumentOptions
            {
                AllowTrailingCommas = false,
                CommentHandling = JsonCommentHandling.Disallow,
                MaxDepth = 8
            });
        }
        catch (JsonException ex)
        {
            throw new SecurityException("manifest is not valid JSON", ex);
        }
        using (doc)
        {
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
                throw new SecurityException("manifest must be a JSON object");
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var property in root.EnumerateObject())
            {
                if (!ExactFields.Contains(property.Name) || !seen.Add(property.Name))
                    throw new SecurityException("unexpected or duplicate manifest property: " + property.Name);
            }
            if (seen.Count != ExactFields.Count)
                throw new SecurityException("manifest is missing required properties");

            if (root.GetProperty("schema_version").GetInt32() != 2)
                throw new SecurityException("guest ABI v1 requires schema_version 2");
            if (root.GetProperty("guest_kind").GetString() != "atto-compiled")
                throw new SecurityException("guest ABI v1 requires guest_kind atto-compiled");
            if (root.GetProperty("guest_abi").GetString() != "atto-tenantvm-v1")
                throw new SecurityException("guest ABI v1 requires guest_abi atto-tenantvm-v1");
            if (root.GetProperty("engine_profile").GetString() != EngineProfile)
                throw new SecurityException("engine_profile does not match the pinned host profile");
            if (!Hex64.IsMatch(root.GetProperty("source_sha256").GetString() ?? ""))
                throw new SecurityException("source_sha256 must be 64 lowercase hex");
            if (!Hex64.IsMatch(root.GetProperty("artifact_sha256").GetString() ?? ""))
                throw new SecurityException("artifact_sha256 must be 64 lowercase hex");
            if (root.GetProperty("artifact_size").GetInt32() is < 16 or > 16 * 1024 * 1024)
                throw new SecurityException("artifact_size out of bounds");

            var identity = root.GetProperty("source_identity");
            if (identity.ValueKind != JsonValueKind.Object ||
                !Hex40.IsMatch(identity.GetProperty("atto_source_head").GetString() ?? "") ||
                !Hex40.IsMatch(identity.GetProperty("compiler_head").GetString() ?? "") ||
                !Regex.IsMatch(identity.GetProperty("compiler").GetString() ?? "",
                    "^atto-source\\.[a-z]+$"))
                throw new SecurityException("source_identity must pin exact source and compiler heads");

            var exports = StringSet(root.GetProperty("exports"));
            if (!RequiredExports.IsSubsetOf(exports) || exports.Count != RequiredExports.Count)
                throw new SecurityException("exports must be exactly the ABI v1 set");

            var capabilities = StringSet(root.GetProperty("capabilities"));
            if (!capabilities.IsSubsetOf(KnownCapabilities))
                throw new SecurityException("unknown capability requested");

            foreach (var import in StringSet(root.GetProperty("imports")))
            {
                if (!ImportCapability.TryGetValue(import, out var capability) ||
                    !capabilities.Contains(capability))
                    throw new SecurityException("import not covered by a granted capability: " + import);
            }

            var budgets = root.GetProperty("budgets");
            CheckBudget(budgets, "fuel_per_turn", 1, 1_000_000);
            CheckBudget(budgets, "max_memory_pages", 1, 16);
            CheckBudget(budgets, "max_stack_bytes", 1, 262_144);
            CheckBudget(budgets, "max_mailbox_bytes", 1, 1024 * 1024);
            CheckBudget(budgets, "max_mailbox_records", 1, 1024);
            CheckBudget(budgets, "max_actor_heap_bytes", 1, 1024 * 1024);
        }
    }

    private static HashSet<string> StringSet(JsonElement element)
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

    private static void CheckBudget(JsonElement budgets, string name, int min, int max)
    {
        if (!budgets.TryGetProperty(name, out var value) ||
            value.ValueKind != JsonValueKind.Number ||
            value.GetInt32() is < 0 or > int.MaxValue ||
            value.GetInt32() < min || value.GetInt32() > max)
            throw new SecurityException($"budget {name} missing or out of bounds");
    }

    internal static void Run()
    {
        const string valid = """
            {
              "schema_version": 2,
              "guest_kind": "atto-compiled",
              "wasmtime_version": "50.0.1",
              "target_rid": "linux-x64",
              "engine_profile": "fuel-stack262144-mem64off-reftypesoff-multimemoryoff-threadsoff",
              "guest_abi": "atto-tenantvm-v1",
              "source_sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
              "artifact_sha256": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
              "artifact_size": 4096,
              "source_identity": {
                "atto_source_head": "1111111111111111111111111111111111111111",
                "compiler_head": "2222222222222222222222222222222222222222",
                "compiler": "atto-source.rs"
              },
              "exports": ["memory", "atto_init", "atto_turn", "atto_stop"],
              "imports": ["host.mailbox_send", "host.clock_now"],
              "capabilities": ["host.mailbox", "host.clock"],
              "budgets": {
                "fuel_per_turn": 100000,
                "max_memory_pages": 4,
                "max_stack_bytes": 65536,
                "max_mailbox_bytes": 65536,
                "max_mailbox_records": 64,
                "max_actor_heap_bytes": 65536
              }
            }
            """;
        Validate(valid);

        ExpectDenied(valid.Replace("\"host.mailbox\", \"host.clock\"", "\"host.mailbox\", \"host.clock\", \"host.net\""),
            "unknown capability");
        ExpectDenied(valid.Replace("\"imports\": [\"host.mailbox_send\", \"host.clock_now\"]",
            "\"imports\": [\"host.mailbox_send\", \"host.io_read\"]"),
            "import without granted capability");
        ExpectDenied(valid.Replace("\"fuel_per_turn\": 100000", "\"fuel_per_turn\": 2000000"),
            "fuel budget above hard cap");
        ExpectDenied(valid.Replace("\"exports\": [\"memory\", \"atto_init\", \"atto_turn\", \"atto_stop\"]",
            "\"exports\": [\"memory\", \"atto_init\", \"atto_turn\"]"),
            "missing required export");
        ExpectDenied(valid.Replace("\"schema_version\": 2", "\"schema_version\": 1"),
            "schema_version 1 is the synthetic-only path");
        ExpectDenied(valid.Replace("\"atto_source_head\": \"1111111111111111111111111111111111111111\"",
            "\"atto_source_head\": \"not-a-head\""),
            "unpinned source identity");
        ExpectDenied(valid.Replace("\"artifact_size\": 4096", "\"artifact_size\": 4096, \"extra\": true"),
            "unknown property");
    }

    private static void ExpectDenied(string json, string why)
    {
        try
        {
            Validate(json);
        }
        catch (SecurityException)
        {
            return;
        }
        throw new Exception("manifest incorrectly admitted: " + why);
    }
}
