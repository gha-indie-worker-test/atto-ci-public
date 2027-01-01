using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
using Ores.Net.Compiler;

// Verification-only CoreCLR host. The native companion statically links the
// exact emitted library bytes; production guest execution uses no reflection.
if (args.Length != 1) throw new ArgumentException("Expected fresh output directory");
string root = Path.GetFullPath(args[0]);
if (Directory.Exists(root) || File.Exists(root)) throw new InvalidOperationException("Output already exists");
Directory.CreateDirectory(root);
long[] values = [long.MinValue, -999999, -1, 0, 1, long.MaxValue];
string Literal(long n) => n.ToString(CultureInfo.InvariantCulture);
int accepted = 0, rejected = 0;
void Check(string id, string body, long expected)
{
    string source = "pub fnc main(): int { " + body + " }";
    string directory = Path.Combine(root, id);
    Directory.CreateDirectory(directory);
    string output = Path.Combine(directory, "OresGenerated.dll");
    var cfg = OresStructuredCfgLowering.TryLowerProductionModule(source)
        ?? throw new InvalidOperationException("Production route missed " + id);
    CilEmitter.EmitLibrary(cfg, output);
    if (RunManaged(output) != expected) throw new InvalidOperationException("Wrong tagged return: " + id);
    File.WriteAllText(Path.Combine(directory, "expected.txt"), Literal(expected) + "\n");
    File.WriteAllText(Path.Combine(directory, "source.atto"), source + "\n");
    Console.WriteLine("TAGGED_MANAGED_GUEST " + id + " return=" + Literal(expected));
    accepted++;
}
for (int alias = 0; alias < 2; ++alias)
{
    string marker = alias == 0 ? "^?" : "return?";
    for (int i = 0; i < values.Length; ++i)
    {
        string value = Literal(values[i]);
        Check($"option-direct-{alias}-{i}", $"{marker} Some({value}); return 17;", values[i]);
        Check($"option-local-{alias}-{i}", $"val Option<int> x = Some({value}); {marker} x; return 17;", values[i]);
        Check($"result-direct-{alias}-{i}", $"{marker} Ok({value}); return 17;", values[i]);
        Check($"result-local-{alias}-{i}", $"val Result<int, string> x = Ok({value}); {marker} x; return 17;", values[i]);
    }
    Check($"none-direct-{alias}", $"{marker} None; return {Literal(long.MinValue)};", long.MinValue);
    Check($"none-local-{alias}", $"val Option<int> x = None; {marker} x; return {Literal(long.MaxValue)};", long.MaxValue);
    Check($"err-text-{alias}", $"val Result<int, string> x = Err(\"no\"); {marker} x; return {Literal(long.MaxValue)};", long.MaxValue);
    Check($"err-error-{alias}", $"val Result<int, Error> x = Err(Error(\"no\")); {marker} x; return {Literal(long.MinValue)};", long.MinValue);
    foreach (string tagged in new[] { "Some(0)", "Ok(0)" })
    {
        string source = "pub fnc main(): int { " + marker + "=0 " + tagged + "; return 42; }";
        string output = Path.Combine(root, "rejected-" + rejected + ".dll");
        try
        {
            var cfg = OresStructuredCfgLowering.TryLowerProductionModule(source)
                ?? throw new InvalidOperationException("Production route missed invalid selector");
            CilEmitter.EmitLibrary(cfg, output);
            throw new InvalidOperationException("Explicit selector accepted tagged value");
        }
        catch (FormatException error)
        {
            if (File.Exists(output) || !error.Message.Contains("offset", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException("Missing positioned diagnostic or stale artifact", error);
            Console.WriteLine("TAGGED_REJECTED_WITHOUT_CIL alias=" + alias + " value=" + tagged);
            rejected++;
        }
    }
}
if (accepted != 56 || rejected != 4) throw new InvalidOperationException("Incomplete tagged corpus");
Console.WriteLine($"TAGGED_MANAGED_PASS accepted={accepted} rejected={rejected}");

static long RunManaged(string path)
{
    var context = new AssemblyLoadContext("atto-tagged-verification", isCollectible: true);
    try
    {
        using var bytes = new MemoryStream(File.ReadAllBytes(path), writable: false);
        var assembly = context.LoadFromStream(bytes);
        var method = assembly.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
            .GetMethod("Run", BindingFlags.Public | BindingFlags.Static, null, Type.EmptyTypes, null);
        if (method is null || method.ReturnType != typeof(long))
            throw new InvalidOperationException("Unexpected emitted entry");
        return (long)(method.Invoke(null, null) ?? throw new InvalidOperationException("Null guest return"));
    }
    finally { context.Unload(); }
}
