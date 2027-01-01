using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Ores.Net.Compiler;

/// <summary>
/// Ahead-of-time coverage (<c>oresnet compile-coverage-v1</c>): the CIL of compile-structured plus
/// one counter per site, and an atto-coverage v1 map. See docs/coverage-cil-v1.md.
/// </summary>
public static class CoverageCilV1
{
    // Same limit as Ores.Net.Runtime.CoverageCountersV1.MaxSites.
    public const int MaxSites = 65_536;

    public static (byte[] Assembly, string Map) Compile(string source, string unit, string compilerSha256)
    {
        ArgumentNullException.ThrowIfNull(source);
        if (!IndexDeclarationsV1.Unit(unit)) throw new FormatException("Invalid logical .atto unit");
        if (source.StartsWith('\uFEFF')) throw new FormatException("Invalid exact-byte source");
        // compile-structured gives these profiles other lowerings than the one counted here.
        if (OresParser.TryLowerVerifiedRefinementModule(source) is not null)
            throw CoveragePlanV1.Unsupported("refinement types");
        var ordinary = Describe(OresStructuredCfgLowering.LowerModule(source));
        var program = OresStructuredParser.Parse(source);
        var plan = new CoveragePlanV1(program, source);
        if (plan.Sites.Count > MaxSites) throw CoveragePlanV1.Unsupported("more than 65,536 sites");
        VerifiedCfgModule counted;
        try { counted = OresStructuredCfgLowering.LowerModule(program, plan); }
        catch (FormatException error) when (error.Message.Contains("budget", StringComparison.Ordinal))
        {
            throw CoveragePlanV1.Unsupported("a function too large to hold its counters");
        }
        plan.RequireAll();
        if (Describe(counted) != ordinary) throw CoveragePlanV1.Inventory("counters changed the program");
        var assembly = CilEmitter.BuildLibrary(counted);
        return (assembly, Map(source, unit, compilerSha256, assembly, plan.Sites));
    }

    private static string Digest(ReadOnlySpan<byte> bytes) =>
        Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();

    private static string Map(string source, string unit, string compiler, byte[] assembly,
        IReadOnlyList<CoverageSiteV1> sites)
    {
        using var stream = new MemoryStream();
        using (var json = new Utf8JsonWriter(stream))
        {
            json.WriteStartObject();
            json.WriteNumber("version", 1);
            json.WriteStartObject("build");
            json.WriteString("source_tree", "sha256:" + Digest(Encoding.UTF8.GetBytes(source)));
            json.WriteString("artifact_sha256", Digest(assembly));
            json.WriteString("compiler_sha256", compiler);
            json.WriteString("config_sha256", Digest(Encoding.UTF8.GetBytes(
                "atto-coverage-config-v1;mode=full;backend=atto-source.net;target=cil-net10.0;" +
                "site-keys=checked-ordinal-v1;counter-abi=Ores.Net.Runtime.CoverageCountersV1")));
            json.WriteString("backend", "atto-source.net");
            json.WriteString("target", "cil-net10.0");
            json.WriteEndObject();
            json.WriteStartArray("sites");
            foreach (var site in sites)
            {
                json.WriteStartObject();
                json.WriteString("semantic_id", unit + "::" + site.Key);
                json.WriteString("kind", site.Kind);
                json.WriteString("symbol", site.Symbol);
                json.WriteString("file", unit);
                json.WriteNumber("line", site.Line);
                json.WriteNumber("column", site.Column);
                json.WriteEndObject();
            }
            json.WriteEndArray();
            json.WriteEndObject();
        }
        return Encoding.UTF8.GetString(stream.ToArray()) + "\n";
    }

    // The module as text without its counters. Values are renumbered in creation order, so the
    // result equals the ordinary module exactly when the counters are the only difference.
    private static string Describe(VerifiedCfgModule module)
    {
        var text = new StringBuilder();
        foreach (var method in module.Helpers.Append(module.Main))
        {
            var ids = new Dictionary<int, int>();
            foreach (int id in method.Blocks.SelectMany(block => block.Parameters.Select(p => p.Id)
                .Concat(block.Instructions.Where(op => op.Opcode != CfgOpcode.CoverageHit).Select(op => op.ResultId))).Order())
                ids.Add(id, ids.Count);
            string Id(int? id) => id is int value ? ids[value].ToString(CultureInfo.InvariantCulture) : "-";
            string Ids(IEnumerable<int>? values) => values is null ? "-" : string.Join(',', values.Select(v => Id(v)));
            text.Append(CultureInfo.InvariantCulture,
                $"method {method.Name} {method.ResultType} {string.Join(',', method.Parameters)} {method.Entry}\n");
            foreach (var block in method.Blocks)
            {
                text.Append(CultureInfo.InvariantCulture, $"{block.Name} {block.OverflowTarget}")
                    .Append(string.Concat(block.Parameters.Select(p => $" {Id(p.Id)}:{p.Type}"))).Append('\n');
                foreach (var op in block.Instructions)
                    if (op.Opcode != CfgOpcode.CoverageHit)
                        text.Append(CultureInfo.InvariantCulture, $" {Id(op.ResultId)} {op.Opcode} {op.Type} {Id(op.Left)} {Id(op.Right)} {op.I64Constant} {op.BoolConstant} {op.Target} {Ids(op.Arguments)} {op.TextOperand}\n");
                text.Append(block.Terminator switch
                {
                    CfgReturn end => "return " + Id(end.ValueId),
                    CfgReturnVoid => "return",
                    CfgSignal end => $"signal {Id(end.Error)} {end.Effect}",
                    CfgJump end => $"jump {end.Target} {Ids(end.Arguments)}",
                    CfgBranch end => $"branch {Id(end.Condition)} {end.TrueTarget} {Ids(end.TrueArguments)} {end.FalseTarget} {Ids(end.FalseArguments)}",
                    _ => throw CoveragePlanV1.Inventory("an unknown terminator"),
                }).Append('\n');
            }
        }
        return text.ToString();
    }
}
