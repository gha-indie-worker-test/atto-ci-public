using Ores.Net.Compiler;

// Compiler-side trusted verification tool: no reflection and no guest source
// fallback. Emits the exact bounded CFG/CIL that NativeAOT will link.
if (args.Length != 2 && !(args.Length == 3 && args[2] is ("--strict-conditionals" or "--conditional-return")))
    throw new ArgumentException("usage: Emitter FIXTURE.atto OUTPUT/OresGenerated.dll");
var sourcePath = Path.GetFullPath(args[0]);
var outputPath = Path.GetFullPath(args[1]);
if (!sourcePath.EndsWith(".atto", StringComparison.Ordinal))
    throw new ArgumentException("NativeAOT fixture must be .atto");
var code = File.ReadAllText(sourcePath);
if (args.Length == 3 && args[2] == "--conditional-return")
{
    var checkedModule = OresStructuredCfgLowering.LowerModule(code);
    Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!);
    CilEmitter.EmitLibrary(checkedModule, outputPath);
}
else
{
    var checkedCfg = args.Length == 3 ? OresStructuredCfgLowering.LowerStrictConditionals(code) : OresStructuredCfgLowering.Lower(code);
    Directory.CreateDirectory(Path.GetDirectoryName(outputPath)!);
    CilEmitter.EmitLibrary(checkedCfg, outputPath);
}
Console.WriteLine("ATTO_IFNOT_NATIVEAOT_EMITTED_VERIFIED_CIL");
