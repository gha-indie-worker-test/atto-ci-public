using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Ores.Net.Compiler;

// Separate host-only evidence format: projection of the actual verified CFG,
// not source reconstruction and not a certificate of native lowering.
public static class IndexCfgV1
{
    private static string Type(IrValueType t) => t switch
    {
        IrValueType.I64 => "int", IrValueType.Bool => "bool",
        _ => throw new FormatException("Unsupported CFG evidence type")
    };

    /// <summary>
    /// Experimental advisory call inventory of the verified normal-flow CFG.
    /// Ordinals are per-caller CFG block/instruction order, not source spans,
    /// runtime execution order or the expression-tree preorder of another IR.
    /// The scope deliberately never marks actor communication complete.
    /// </summary>
    public static string EmitCallSites(string source, string unit)
    {
        using var cfg = JsonDocument.Parse(Emit(source, unit));
        var root = cfg.RootElement;
        var functions = root.GetProperty("functions").EnumerateArray().ToArray();
        if (functions.Length is < 1 or > 512)
            throw new FormatException("Call inventory procedure budget");
        var ids = new Dictionary<string, (string Id, int Arity)>(StringComparer.Ordinal);
        foreach (var fn in functions)
        {
            string name = fn.GetProperty("name").GetString() ??
                throw new FormatException("Missing CFG function name");
            int arity = fn.GetProperty("params").GetArrayLength();
            if (name.Length is < 1 or > 200 || arity > 128 ||
                !ids.TryAdd(name, ($"__root__.{name}/{arity}", arity)))
                throw new FormatException("Invalid CFG procedure identity");
        }
        var sites = new List<(string Caller, int Ordinal, string Callee)>();
        var edges = new HashSet<(string Caller, string Callee)>();
        int visited = 0;
        foreach (var fn in functions)
        {
            var caller = ids[fn.GetProperty("name").GetString()!].Id;
            int ordinal = 0;
            foreach (var block in fn.GetProperty("blocks").EnumerateArray())
            foreach (var op in block.GetProperty("ops").EnumerateArray())
            {
                if (++visited > 32768)
                    throw new FormatException("Call inventory traversal budget");
                if (op.GetProperty("op").GetString() != "Call") continue;
                string target = op.GetProperty("target").GetString() ??
                    throw new FormatException("Missing verified call target");
                if (!ids.TryGetValue(target, out var callee) ||
                    op.GetProperty("args").GetArrayLength() != callee.Arity)
                    throw new FormatException("Unresolved verified call target or arity");
                if (sites.Count >= 8192)
                    throw new FormatException("Call inventory site budget");
                sites.Add((caller, ordinal++, callee.Id));
                edges.Add((caller, callee.Id));
            }
        }
        using var stream = new MemoryStream();
        using var j = new Utf8JsonWriter(stream);
        j.WriteStartObject();
        j.WriteString("version", "atto-static-call-sites/v1");
        j.WriteString("unit", "sha256:" + root.GetProperty("source_sha256").GetString());
        j.WriteString("scope", "verified-scalar-cfg");
        j.WriteBoolean("call_sites_complete", true);
        j.WriteBoolean("communication_complete", false);
        j.WriteStartArray("procedures");
        foreach (var id in ids.Values.Select(x => x.Id).OrderBy(x => x, StringComparer.Ordinal))
            j.WriteStringValue(id);
        j.WriteEndArray();
        j.WriteStartArray("sites");
        foreach (var s in sites.OrderBy(x => x.Caller, StringComparer.Ordinal).ThenBy(x => x.Ordinal))
        {
            j.WriteStartObject();
            j.WriteString("caller", s.Caller); j.WriteString("callee", s.Callee);
            j.WriteNumber("ordinal", s.Ordinal);
            j.WriteString("relation", "call"); j.WriteString("guard", "unproved");
            j.WriteEndObject();
        }
        j.WriteEndArray();
        j.WriteStartArray("distinct_call_edges");
        foreach (var e in edges.OrderBy(x => x.Caller, StringComparer.Ordinal)
                               .ThenBy(x => x.Callee, StringComparer.Ordinal))
        {
            j.WriteStartObject(); j.WriteString("caller", e.Caller);
            j.WriteString("callee", e.Callee); j.WriteEndObject();
        }
        j.WriteEndArray();
        j.WriteNumber("site_count", sites.Count);
        j.WriteNumber("distinct_edge_count", edges.Count);
        j.WriteEndObject(); j.Flush();
        if (stream.Length > 1_048_576) throw new FormatException("Call inventory receipt budget");
        return Encoding.UTF8.GetString(stream.ToArray());
    }

    public static string Emit(string source, string unit)
    {
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(unit);
        var utf8 = new UTF8Encoding(false, true);
        // Logical unit identity follows the shared lossless declaration/CFG contract.
        // It is metadata, not a physical filename. Bound work by the existing receipt
        // budget: a valid UTF-8 unit larger than the entire receipt cannot fit.
        // Check length before splitting and validate Unicode before GetByteCount.
        const int receiptByteLimit = 1_048_576;
        if (unit.Length > receiptByteLimit ||
            !IndexDeclarationsV1.Unit(unit) ||
            utf8.GetByteCount(unit) > receiptByteLimit)
            throw new FormatException("Invalid CFG logical unit");
        if (source.Length > 1_048_576 || source.StartsWith('\uFEFF') || source.Contains('\0'))
            throw new FormatException("Invalid CFG source");
        var bytes = utf8.GetBytes(source);
        if (bytes.Length > 1_048_576) throw new FormatException("CFG source exceeds byte limit");
        var program = OresStructuredParser.ParseIndexDeclarationProfile(source, allowScalarComparisons: true);
        var module = OresStructuredCfgLowering.LowerModule(program);
        using var stream = new MemoryStream();
        using var j = new Utf8JsonWriter(stream);
        void Ids(string name, IReadOnlyList<int> ids)
        {
            j.WriteStartArray(name); foreach (int id in ids) j.WriteNumberValue(id); j.WriteEndArray();
        }
        void Edge(string name, string target, IReadOnlyList<int> args)
        {
            j.WriteStartObject(name); j.WriteString("target", target); Ids("args", args); j.WriteEndObject();
        }
        j.WriteStartObject();
        j.WriteString("schema", "atto-index-scalar-cfg-v1");
        j.WriteString("producer", "atto-source.net");
        j.WriteString("unit", unit);
        j.WriteString("source_sha256", Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant());
        j.WriteString("scope", "normal-flow-scalar-ssa");
        j.WriteStartArray("functions");
        foreach (var fn in module.Helpers.Append(module.Main))
        {
            j.WriteStartObject(); j.WriteString("name", fn.Name); j.WriteString("ret", Type(fn.ResultType));
            j.WriteString("entry", fn.Entry); j.WriteStartArray("params");
            foreach (var type in fn.Parameters) j.WriteStringValue(Type(type));
            j.WriteEndArray(); j.WriteStartArray("blocks");
            foreach (var b in fn.Blocks)
            {
                if (b.OverflowTarget is not null) throw new FormatException("Exceptional CFG edges outside evidence scope");
                j.WriteStartObject(); j.WriteString("id", b.Name);
                j.WriteStartArray("params");
                foreach (var p in b.Parameters)
                {
                    j.WriteStartObject(); j.WriteNumber("id", p.Id); j.WriteString("type", Type(p.Type)); j.WriteEndObject();
                }
                j.WriteEndArray(); j.WriteStartArray("ops");
                foreach (var op in b.Instructions)
                {
                    if (op.TextOperand is not null || op.Opcode is not (
                        CfgOpcode.ConstantI64 or CfgOpcode.ConstantBool or CfgOpcode.Argument or
                        CfgOpcode.CheckedAdd or CfgOpcode.CheckedSubtract or CfgOpcode.CheckedMultiply or
                        CfgOpcode.CheckedDivide or CfgOpcode.EqualI64 or CfgOpcode.NotEqualI64 or
                        CfgOpcode.LessThanI64 or CfgOpcode.GreaterThanI64 or CfgOpcode.LessThanOrEqualI64 or
                        CfgOpcode.GreaterThanOrEqualI64 or CfgOpcode.EqualBool or CfgOpcode.NotEqualBool or
                        CfgOpcode.XorBool or CfgOpcode.BoolNot or CfgOpcode.Call))
                        throw new FormatException("Unsupported scalar CFG opcode");
                    j.WriteStartObject(); j.WriteNumber("id", op.ResultId); j.WriteString("type", Type(op.Type));
                    j.WriteString("op", op.Opcode.ToString());
                    if (op.Left is int left) j.WriteNumber("left", left);
                    if (op.Right is int right) j.WriteNumber("right", right);
                    if (op.I64Constant is long integer) j.WriteString("integer", integer.ToString(CultureInfo.InvariantCulture));
                    if (op.BoolConstant is bool boolean) j.WriteBoolean("boolean", boolean);
                    if (op.Target is string target) j.WriteString("target", target);
                    if (op.Arguments is not null) Ids("args", op.Arguments);
                    j.WriteEndObject();
                }
                j.WriteEndArray(); j.WriteStartObject("term");
                switch (b.Terminator)
                {
                    case CfgReturn r:
                        j.WriteString("op", "return"); j.WriteNumber("value", r.ValueId); break;
                    case CfgJump jump:
                        j.WriteString("op", "jump"); Edge("edge", jump.Target, jump.Arguments); break;
                    case CfgBranch branch:
                        j.WriteString("op", "branch"); j.WriteNumber("condition", branch.Condition);
                        Edge("yes", branch.TrueTarget, branch.TrueArguments); Edge("no", branch.FalseTarget, branch.FalseArguments); break;
                    default: throw new FormatException("Unsupported scalar CFG terminator");
                }
                j.WriteEndObject(); j.WriteEndObject();
            }
            j.WriteEndArray(); j.WriteEndObject();
        }
        j.WriteEndArray(); j.WriteEndObject(); j.Flush();
        if (stream.Length > receiptByteLimit) throw new FormatException("CFG receipt exceeds byte limit");
        return utf8.GetString(stream.ToArray());
    }
}
