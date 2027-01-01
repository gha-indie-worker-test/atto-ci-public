using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Ores.Net.Compiler;

// Host-only projection of the actual frozen VerifiedCfgModule. Block arguments
// become predecessor-indexed phi inputs. No reconstruction from source text.
public static class SsaEvidenceV1
{
    private static FormatException Bad(string message) => new("SSA evidence: " + message);
    private static string Type(IrValueType t) => t switch
    {
        IrValueType.I64 => "int", IrValueType.Bool => "bool", _ => throw Bad("unsupported type")
    };
    private static bool Name(string s) => s.Length is >= 1 and <= 128 &&
        Regex.IsMatch(s, @"\A[A-Za-z_][A-Za-z0-9_]*\z", RegexOptions.CultureInvariant);
    private static string Number(int n) => n.ToString(CultureInfo.InvariantCulture);
    private static string Value(int id) => id >= 0 ? "v" + Number(id) : throw Bad("invalid value ID");
    private static string Function(VerifiedCfgFunction f) => f.Name + "/" + Number(f.Parameters.Count);

    private sealed class Budget
    {
        internal int Blocks, Definitions, Uses;
        internal void Add(int blocks, int defs, int uses)
        {
            if (blocks > 128 - Blocks || defs > 4096 - Definitions || uses > 16384 - Uses)
                throw Bad("document budget exceeded");
            Blocks += blocks; Definitions += defs; Uses += uses;
        }
    }

    public static string Emit(string source, string unit)
    {
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(unit);
        var utf8 = new UTF8Encoding(false, true);
        if (unit.Length > 1024 || !unit.EndsWith(".atto", StringComparison.Ordinal) ||
            !StaticFactsV0Exporter.ValidIndexUnit(unit) || utf8.GetByteCount(unit) > 1024)
            throw Bad("invalid logical unit");
        if (source.Length > 1048576 || source.StartsWith('\uFEFF') || source.Contains('\0'))
            throw Bad("invalid exact source");
        byte[] bytes = utf8.GetBytes(source);
        if (bytes.Length > 1048576) throw Bad("source budget exceeded");
        // The same closed declaration admission and verified module lowering
        // as the structured compiler path; all dormant helpers are checked.
        var program = OresStructuredParser.ParseIndexDeclarationProfile(source);
        var module = OresStructuredCfgLowering.LowerModule(program);
        var methods = module.Helpers.Append(module.Main).ToArray();
        if (methods.Length is < 1 or > 128) throw Bad("method budget");
        var signatures = new Dictionary<string, VerifiedCfgFunction>(StringComparer.Ordinal);
        foreach (var f in methods)
        {
            if (!Name(f.Name) || f.Parameters.Count > 1024 || !signatures.TryAdd(f.Name,f))
                throw Bad("unsupported function identity");
            _ = Type(f.ResultType);
            foreach (var p in f.Parameters) _ = Type(p);
        }
        var budget = new Budget();
        using var stream = new MemoryStream();
        using (var j = new Utf8JsonWriter(stream))
        {
            j.WriteStartObject();
            j.WriteString("schema", "atto-ssa-evidence-v1");
            j.WritePropertyName("unit");
            // The path validator excludes controls, backslashes and invalid
            // UTF-16. Preserve literal Unicode including supplementary scalars
            // rather than emitting .NET's optional Unicode escape spellings.
            j.WriteRawValue("\"" + unit.Replace("\"", "\\\"") + "\"", skipInputValidation: false);
            j.WriteString("source_sha256", Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant());
            j.WriteString("compiler", "atto-source.net");
            j.WriteString("compiler_version", "net-verified-cfg-ssa-v1");
            j.WriteStartArray("functions");
            foreach (var f in methods) WriteFunction(j,f,signatures,budget);
            j.WriteEndArray();
            j.WriteEndObject();
            j.Flush();
        }
        if (stream.Length > 1048576) throw Bad("output budget exceeded");
        return utf8.GetString(stream.ToArray()) + "\n";
    }

    private static void WriteFunction(Utf8JsonWriter j, VerifiedCfgFunction f,
        Dictionary<string,VerifiedCfgFunction> signatures, Budget budget)
    {
        var blocks = f.Blocks.OrderBy(b => b.Name == f.Entry ? 0 : 1).ToArray();
        if (blocks.Length == 0 || blocks[0].Name != f.Entry || blocks[0].Parameters.Count != 0)
            throw Bad("invalid entry");
        budget.Add(blocks.Length,f.Parameters.Count,0);
        var indexes = new Dictionary<string,int>(StringComparer.Ordinal);
        for (int n=0;n<blocks.Length;n++)
            if (!indexes.TryAdd(blocks[n].Name,n) || blocks[n].OverflowTarget is not null)
                throw Bad("duplicate block or unsupported exceptional edge");
        var incoming = blocks.Select(_ => new SortedDictionary<int,IReadOnlyList<int>>()).ToArray();
        int Target(string name) => indexes.TryGetValue(name,out int n) && n != 0 ? n : throw Bad("invalid edge");
        void Edge(int from,string target,IReadOnlyList<int> args)
        {
            int to = Target(target);
            if (args.Count != blocks[to].Parameters.Count || !incoming[to].TryAdd(from,args))
                throw Bad("unsupported parallel edge or phi arity");
            budget.Add(0,0,args.Count);
        }
        for (int n=0;n<blocks.Length;n++)
            switch (blocks[n].Terminator)
            {
                case CfgJump jump: Edge(n,jump.Target,jump.Arguments); break;
                case CfgBranch branch:
                    Edge(n,branch.TrueTarget,branch.TrueArguments);
                    Edge(n,branch.FalseTarget,branch.FalseArguments);
                    break;
                case CfgReturn: break;
                default: throw Bad("unsupported terminator");
            }
        // Arguments are already typed by the native CFG verifier. Map the
        // entry ldarg definitions onto the corresponding formal parameters.
        // Require exactly one entry definition per slot; other loads reject.
        var aliases = new Dictionary<int,string>();
        var slots = new HashSet<int>();
        for (int n=0;n<blocks.Length;n++)
            foreach (var op in blocks[n].Instructions)
                if (op.Opcode == CfgOpcode.Argument)
                {
                    if (n != 0 || op.I64Constant is not long slot || slot < 0 ||
                        slot >= f.Parameters.Count || !slots.Add((int)slot) ||
                        !aliases.TryAdd(op.ResultId,"p"+Number((int)slot)))
                        throw Bad("invalid argument inventory");
                }
        if (slots.Count != f.Parameters.Count) throw Bad("missing argument definition");
        string Ref(int id) => aliases.TryGetValue(id,out string? alias) ? alias : Value(id);
        void Args(IEnumerable<int> ids)
        {
            j.WriteStartArray("args");
            foreach (int id in ids) { budget.Add(0,0,1); j.WriteStringValue(Ref(id)); }
            j.WriteEndArray();
        }
        j.WriteStartObject(); j.WriteString("id",Function(f));
        j.WriteStartArray("params");
        for (int i=0;i<f.Parameters.Count;i++)
        {
            j.WriteStartObject(); j.WriteString("id","p"+Number(i));
            j.WriteString("type",Type(f.Parameters[i])); j.WriteEndObject();
        }
        j.WriteEndArray(); j.WriteString("result",Type(f.ResultType));
        j.WriteStartArray("blocks");
        for (int n=0;n<blocks.Length;n++)
        {
            var b = blocks[n];
            j.WriteStartObject(); j.WriteStartArray("phis");
            for (int k=0;k<b.Parameters.Count;k++)
            {
                budget.Add(0,1,0);
                var p = b.Parameters[k];
                j.WriteStartObject(); j.WriteString("id",Value(p.Id)); j.WriteString("type",Type(p.Type));
                j.WriteStartArray("inputs");
                foreach (var edge in incoming[n])
                {
                    j.WriteStartObject(); j.WriteNumber("from",edge.Key);
                    j.WriteString("id",Ref(edge.Value[k])); j.WriteEndObject();
                }
                j.WriteEndArray(); j.WriteEndObject();
            }
            j.WriteEndArray(); j.WriteStartArray("ops");
            foreach (var op in b.Instructions)
            {
                if (op.Opcode == CfgOpcode.Argument) continue;
                budget.Add(0,1,0);
                j.WriteStartObject(); j.WriteString("id",Value(op.ResultId)); j.WriteString("type",Type(op.Type));
                switch (op.Opcode)
                {
                    case CfgOpcode.ConstantI64:
                        j.WriteString("op","const");
                        j.WriteString("value",(op.I64Constant ?? throw Bad("missing integer")).ToString(CultureInfo.InvariantCulture));
                        break;
                    case CfgOpcode.ConstantBool:
                        j.WriteString("op","const");
                        j.WriteBoolean("value",op.BoolConstant ?? throw Bad("missing boolean"));
                        break;
                    case CfgOpcode.Call:
                        if (op.Target is null || !signatures.TryGetValue(op.Target,out var callee) || op.Arguments is null)
                            throw Bad("unresolved call");
                        j.WriteString("op","call"); j.WriteString("callee",Function(callee)); Args(op.Arguments);
                        break;
                    case CfgOpcode.BoolNot:
                        j.WriteString("op","not"); Args(new[]{op.Left ?? throw Bad("missing operand")}); break;
                    default:
                        string opcode = op.Opcode switch
                        {
                            CfgOpcode.CheckedAdd => "checked_add", CfgOpcode.CheckedSubtract => "checked_sub",
                            CfgOpcode.CheckedMultiply => "checked_mul", CfgOpcode.EqualI64 or CfgOpcode.EqualBool => "eq",
                            CfgOpcode.LessThanI64 => "lt", _ => throw Bad("unsupported instruction")
                        };
                        j.WriteString("op",opcode);
                        Args(new[]{op.Left ?? throw Bad("missing left operand"),op.Right ?? throw Bad("missing right operand")});
                        break;
                }
                j.WriteEndObject();
            }
            j.WriteEndArray(); j.WriteStartObject("term");
            switch (b.Terminator)
            {
                case CfgJump jump:
                    j.WriteString("op","jump"); j.WriteNumber("to",Target(jump.Target)); break;
                case CfgBranch branch:
                    budget.Add(0,0,1);
                    j.WriteString("op","branch"); j.WriteString("cond",Ref(branch.Condition));
                    j.WriteNumber("yes",Target(branch.TrueTarget)); j.WriteNumber("no",Target(branch.FalseTarget)); break;
                case CfgReturn ret:
                    budget.Add(0,0,1);
                    j.WriteString("op","return"); j.WriteString("value",Ref(ret.ValueId)); break;
                default: throw Bad("unsupported terminator");
            }
            j.WriteEndObject(); j.WriteEndObject();
        }
        j.WriteEndArray(); j.WriteEndObject();
    }
}
