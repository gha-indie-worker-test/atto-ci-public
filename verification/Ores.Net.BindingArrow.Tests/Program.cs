using Ores.Net.Compiler;
using System.Runtime.Loader;

// This focused compiler test does NOT waive the full runtime suite or its module initializer.
string[] positive = {
    "let b=21; let a <- b; return a+b;",
    "let b=21; let int a <- b; return a+b;",
    "let a=0; let b=21; set a <- b; return a+b;",
    "let a=0; set a <- 42; return a;",
    "let a=0; set a <- 21+21; return a;",
    "let flag <- true; return if flag then 42 else 0 fi;",
    "let a=21; let a <- a; return a+a;",
    "let a=0; let a <- 21; let b=21; set a <- b; return a+b;",
    "let a=21; let b <- a; let a <- 0; set a <- b; return a+b;"
};
string[] negative = {
    "const a <- 42; return a;", "int a <- 42; return a;",
    "val a <- 42; return a;", "let a=0; set! a <- 42; return a;",
    "let a=0; a <- 42; return a;", "let a=42; set a <- a; return a;",
    "set missing <- 42; return 0;", "const a=0; set a <- 42; return a;",
    "let a=0; set a <- true; return a;", "let a < - 42; return a;",
    "let a • 42; return a;", "let Option<int> a <- Some(42); return 0;"
};
foreach (string body in positive)
{
    var graph = OresStructuredCfgLowering.Lower("fnc main():int{" + body + "}");
    string folder = Path.Combine(Path.GetTempPath(), "atto-arrow-" + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(folder);
    var ctx = new AssemblyLoadContext("arrow-guest", isCollectible: true);
    try
    {
        string output = Path.Combine(folder, "guest.dll");
        CilEmitter.EmitLibrary(graph, output);
        using var bytes = new MemoryStream(File.ReadAllBytes(output));
        var guest = ctx.LoadFromStream(bytes);
        var method = guest.GetType("Oreslang.Generated.OresProgram", throwOnError: true)!
            .GetMethod("Run", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static)
            ?? throw new Exception("Missing generated guest");
        if (Convert.ToInt64(method.Invoke(null, null)) != 42) throw new Exception("Guest mismatch: " + body);
        Console.WriteLine("ARROW_GUEST_PASS " + body);
    }
    finally { ctx.Unload(); Directory.Delete(folder, recursive: true); }
}
foreach (string body in negative)
{
    try { _ = OresStructuredCfgLowering.Lower("fnc main():int{" + body + "}"); }
    catch (FormatException) { Console.WriteLine("ARROW_REJECT_PASS " + body); continue; }
    throw new Exception("Unexpected arrow admission: " + body);
}
// Identity-sensitive negatives must reach the ownership check, not merely a parser error.
string[] shadowSelfTransfers = {
    "let a=21; let a <- a; set a <- a; return a;",
    "let a=0; let a=1; let a=42; set a <- a; return a;",
    "let a=false; let a <- true; set a <- a; return 42;"
};
foreach (string body in shadowSelfTransfers)
{
    try { _ = OresStructuredCfgLowering.Lower("fnc main():int{" + body + "}"); }
    catch (FormatException e) when (e.Message.Contains("E_OWNERSHIP: cannot transfer a binding into itself", StringComparison.Ordinal))
    {
        Console.WriteLine("ARROW_SHADOW_SELF_REJECT_PASS " + body);
        continue;
    }
    throw new Exception("Unexpected shadow self-transfer admission: " + body);
}
Console.WriteLine($"NET_ARROW_FOCUSED_PASS {positive.Length} emitted CLR guests, {negative.Length + shadowSelfTransfers.Length} rejections; full runtime suite separate");
