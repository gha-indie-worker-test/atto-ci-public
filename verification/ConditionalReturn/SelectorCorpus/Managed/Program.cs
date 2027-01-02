using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json;
using Ores.Net.Compiler;

// Verification-only CoreCLR execution. Reflection is not used by the
// production runtime or the separate statically linked NativeAOT host.
if (args.Length != 1) throw new ArgumentException("Expected canonical corpus JSON");
using var document = JsonDocument.Parse(File.ReadAllText(args[0]));
var rows = document.RootElement.EnumerateArray().ToArray();
if (rows.Length != 318) throw new InvalidOperationException("Corpus count drift");
int accepted = 0, rejected = 0;
var ids = new HashSet<string>(StringComparer.Ordinal);
string scratch = Path.Combine(Path.GetTempPath(), "atto-selector-" + Guid.NewGuid().ToString("N"));
Directory.CreateDirectory(scratch);
try
{
    foreach (var row in rows)
    {
        string id = row.GetProperty("id").GetString()!;
        if (!ids.Add(id)) throw new InvalidOperationException("Duplicate case " + id);
        string source = row.GetProperty("source").GetString()!;
        string expect = row.GetProperty("expect").GetString()!;
        if (expect is not ("accept" or "reject")) throw new InvalidOperationException("Invalid expectation");
        string output = Path.Combine(scratch, "OresGenerated.dll");
        if (File.Exists(output)) throw new InvalidOperationException("Stale emitted assembly");
        try
        {
            var module = OresStructuredCfgLowering.LowerModule(source);
            if (expect == "reject") throw new InvalidOperationException("Unexpected source acceptance: " + id);
            CilEmitter.EmitLibrary(module, output);
        }
        catch (FormatException error) when (expect == "reject")
        {
            if (File.Exists(output) || !error.Message.Contains("offset", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Missing positioned diagnostic or unexpected artifact: " + id, error);
            rejected++;
            Console.WriteLine("DIAGNOSTIC_REJECTED " + id);
            // Recovery must go through the actual compiler again.
            CilEmitter.EmitLibrary(OresStructuredCfgLowering.LowerModule(
                "pub fnc main(): int { return? 42; return 1; }"), output);
            if (RunManaged(output) != 42) throw new InvalidOperationException("Recovery failed");
            File.Delete(output);
            continue;
        }
        long expected = long.Parse(row.GetProperty("expectedReturn").GetString()!, CultureInfo.InvariantCulture);
        long actual = RunManaged(output);
        if (actual != expected)
            throw new InvalidOperationException($"{id}: expected {expected}, actual {actual}");
        File.Delete(output);
        accepted++;
        Console.WriteLine($"MANAGED_GUEST_EXECUTED {id} return={actual.ToString(CultureInfo.InvariantCulture)}");
    }
    if (accepted != 314 || rejected != 4) throw new InvalidOperationException("Incomplete corpus");
    Console.WriteLine($"MANAGED_SELECTOR_CORPUS_PASS accepted={accepted} rejected={rejected}");
}
finally { Directory.Delete(scratch, recursive: true); }

static long RunManaged(string path)
{
    var context = new AssemblyLoadContext("atto-selector-verification", isCollectible: true);
    try
    {
        using var bytes = new MemoryStream(File.ReadAllBytes(path), writable: false);
        var assembly = context.LoadFromStream(bytes);
        var method = assembly.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
            .GetMethod("Run", BindingFlags.Public | BindingFlags.Static, null, Type.EmptyTypes, null);
        if (method is null || method.ReturnType != typeof(long))
            throw new InvalidOperationException("Unexpected emitted entry signature");
        return (long)(method.Invoke(null, null) ?? throw new InvalidOperationException("Null guest return"));
    }
    finally { context.Unload(); }
}
