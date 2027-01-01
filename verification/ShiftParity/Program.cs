using System.Globalization;
using System.Reflection;
using System.Runtime.Loader;
using System.Numerics;
using Ores.Net.Compiler;

if (args.Length != 1) throw new ArgumentException("Expected fresh output directory");
string root = Path.GetFullPath(args[0]);
if (Directory.Exists(root) || File.Exists(root)) throw new InvalidOperationException("Output already exists");
Directory.CreateDirectory(root);
long[] values = [long.MinValue, long.MaxValue, -1, -256, 0, 1, 65535];
string[] operators = ["ashr", ">>>", "<<<"];
string Literal(long n) => n.ToString(CultureInfo.InvariantCulture);
BigInteger modulus = BigInteger.One << 64;
long Expected(long x, int count, int op)
{
    BigInteger unsigned = x < 0 ? modulus + x : x;
    BigInteger scale = BigInteger.One << count;
    BigInteger answer = op switch {
        0 => x >= 0 ? (BigInteger)x / scale : -((-(BigInteger)x + scale - 1) / scale),
        1 => unsigned / scale,
        2 => (unsigned * scale) % modulus,
        _ => throw new InvalidOperationException()
    };
    if (answer >= modulus / 2) answer -= modulus;
    return (long)answer;
}
string Source(string op, long x, long count) =>
    $"fnc shift(int x, int n): int {{ return x {op} n; }} pub fnc main(): int {{ return shift({Literal(x)}, {Literal(count)}); }}";
int passed = 0, trapped = 0, rejected = 0;
string output = Path.Combine(root, "OresGenerated.dll");
for (int op=0; op<operators.Length; op++)
for (int i=0; i<values.Length; i++)
for (int n=0; n<64; n++)
{
    string source = Source(operators[op],values[i],n);
    long expected = Expected(values[i],n,op);
    if (File.Exists(output)) throw new InvalidOperationException("Stale CIL");
    CilEmitter.EmitLibrary(OresStructuredCfgLowering.LowerModule(source),output);
    if (Run(output) != expected) throw new InvalidOperationException($"Shift mismatch op={op}, value={values[i]}, count={n}");
    // Static native representatives preserve the exact managed-tested CIL.
    if ((op==0 && i==0 && n==63) || (op==1 && i==2 && n==1) || (op==2 && i==5 && n==63))
    {
        string dir=Path.Combine(root,"native-"+op);
        Directory.CreateDirectory(dir);
        File.Copy(output,Path.Combine(dir,"OresGenerated.dll"));
        File.WriteAllText(Path.Combine(dir,"expected.txt"),Literal(expected)+"\n");
        File.WriteAllText(Path.Combine(dir,"source.atto"),source+"\n");
    }
    File.Delete(output);
    passed++;
}
foreach (string op in operators)
foreach (long count in new long[] {-1,64,long.MaxValue})
{
    CilEmitter.EmitLibrary(OresStructuredCfgLowering.LowerModule(Source(op,1,count)),output);
    bool overflow=false;
    try { _=Run(output); }
    catch(TargetInvocationException e) when(e.InnerException is OverflowException) { overflow=true; }
    if(!overflow) throw new InvalidOperationException($"Invalid distance accepted {op} {count}");
    File.Delete(output);
    trapped++;
}
foreach (string source in new[] {
    "pub fnc main(): int { return 8 >> 8; }",
    "pub fnc main(): int { return 1 << 2; }",
    "pub fnc main(): int { return true ashr 1; }",
    "pub fnc main(): int { return 1 >>> true; }",
    "pub fnc main(): int { const int x = 1 <<< 64; return x; }"
})
{
    try {
        CilEmitter.EmitLibrary(OresStructuredCfgLowering.LowerModule(source),output);
        throw new InvalidOperationException("Invalid shift accepted: "+source);
    }
    catch(FormatException) {
        if(File.Exists(output)) throw new InvalidOperationException("Rejected source emitted artifact");
        rejected++;
    }
}
if ((passed,trapped,rejected)!=(1344,9,5)) throw new InvalidOperationException("Incomplete inventory");
Console.WriteLine($"SHIFT_MANAGED_PASS positive={passed} traps={trapped} rejects={rejected}");

static long Run(string path)
{
    var context = new AssemblyLoadContext("shift-verification",isCollectible:true);
    try {
        using var bytes = new MemoryStream(File.ReadAllBytes(path),writable:false);
        var assembly=context.LoadFromStream(bytes);
        var method=assembly.GetType("Oreslang.Generated.OresProgram",throwOnError:true)!
            .GetMethod("Run",BindingFlags.Public|BindingFlags.Static,null,Type.EmptyTypes,null);
        if(method is null || method.ReturnType!=typeof(long)) throw new InvalidOperationException("Invalid entry");
        return (long)(method.Invoke(null,null) ?? throw new InvalidOperationException("Null return"));
    } finally { context.Unload(); }
}
