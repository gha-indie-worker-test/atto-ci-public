using System.Globalization;
using System.Text.Json;

namespace Ores.Net.Compiler;

// Only checked, straight-line integer bodies. No partial row publication.
internal static class IndexScalarBodyV1
{
    private sealed class OutsideProfile : Exception { }
    private static string Key(string name, int arity) => name + "/" + arity.ToString(CultureInfo.InvariantCulture);

    internal static List<Action<Utf8JsonWriter>>? Project(string name, IrValueType result,
        IReadOnlyList<StructuredParameter> parameters, IReadOnlyList<StructuredStmt> body,
        IReadOnlyDictionary<string, StructuredFunction> declarations)
    {
        if (result != IrValueType.I64 || parameters.Any(p => p.Type != IrValueType.I64) ||
            body.Count == 0 || body.Count > 1024 || body[^1] is not StructuredReturn ret) return null;
        string id = Key(name, parameters.Count);
        var rows = new List<Action<Utf8JsonWriter>>();
        var bindings = parameters.ToDictionary(p => p.Name, p => id + "#" + p.Name + "@0", StringComparer.Ordinal);
        var mutable = new HashSet<string>(StringComparer.Ordinal);
        int visited = 0;
        void Row(string kind, Action<Utf8JsonWriter> fields)
        {
            if (rows.Count >= 4096) throw new OutsideProfile();
            rows.Add(j => {
                j.WriteString("kind", kind); j.WriteString("fn", id);
                fields(j); j.WriteNumber("line", 0); j.WriteNumber("col", 0); j.WriteNull("guard");
            });
        }
        void Flow(string dst, string src, string rel) => Row("flow", j => {
            j.WriteString("dst", dst); j.WriteString("src", src); j.WriteString("rel", rel);
        });
        List<string> Reads(StructuredExpr expr, int depth = 0)
        {
            if (depth > 32 || ++visited > 4096 || expr.Type != IrValueType.I64) throw new OutsideProfile();
            switch (expr)
            {
                case StructuredInt: return new();
                case StructuredRead read when bindings.TryGetValue(read.Name, out var binding):
                    Row("ref", j => { j.WriteString("binding", binding); j.WriteString("access", "read"); });
                    return new() { binding };
                case StructuredNegate neg: return Reads(neg.Value, depth + 1);
                case StructuredBinary bin when bin.Operator is StructuredOperator.Add or StructuredOperator.Subtract or StructuredOperator.Multiply:
                    var left = Reads(bin.Left, depth + 1);
                    foreach (var key in Reads(bin.Right, depth + 1))
                        if (!left.Contains(key, StringComparer.Ordinal)) left.Add(key);
                    return left;
                default: throw new OutsideProfile();
            }
        }
        void Value(StructuredExpr value, string dst)
        {
            if (value is StructuredCall call)
            {
                if (!declarations.TryGetValue(call.Name, out var target) ||
                    target.ResultType != IrValueType.I64 || target.Parameters.Any(p => p.Type != IrValueType.I64) ||
                    call.Arguments.Count != target.Parameters.Count || bindings.ContainsKey(call.Name)) throw new OutsideProfile();
                string callee = Key(target.Name, target.Parameters.Count);
                var args = new List<(List<string> Reads, bool Direct)>();
                for (int i = 0; i < call.Arguments.Count; i++)
                {
                    var arg = call.Arguments[i];
                    var keys = Reads(arg);
                    bool direct = arg is StructuredRead;
                    foreach (string key in keys) Flow(callee + "#param" + i.ToString(CultureInfo.InvariantCulture),
                        key, direct ? "PASSED_AS" : "PASSED_DERIVED");
                    args.Add((keys, direct));
                }
                Row("call", j => {
                    j.WriteString("callee", callee); j.WriteString("call_kind", "call"); j.WriteString("certainty", "EXACT");
                    j.WriteStartArray("args");
                    foreach (var arg in args)
                    {
                        j.WriteStartObject(); j.WriteStartArray("reads");
                        foreach (string key in arg.Reads) j.WriteStringValue(key);
                        j.WriteEndArray(); j.WriteBoolean("direct", arg.Direct); j.WriteEndObject();
                    }
                    j.WriteEndArray();
                });
                Flow(dst, callee + "#return", "RETURNED_FROM");
            }
            else foreach (string key in Reads(value))
                Flow(dst, key, value is StructuredRead ? "COPIED_FROM" : "DERIVED_FROM");
        }
        try
        {
            for (int i = 0; i < body.Count - 1; i++)
            {
                switch (body[i])
                {
                    case StructuredLet local when local.ValueType == IrValueType.I64 &&
                        local.Kind is StructuredBindingKind.Let or StructuredBindingKind.Val or StructuredBindingKind.Const:
                    {
                        // The verified parser retains lexical names; never expose
                        // synthesized compiler slots or shadowed source identities.
                        if (!System.Text.RegularExpressions.Regex.IsMatch(local.Name, @"\A[A-Za-z_][A-Za-z0-9_]{0,127}\z",
                                System.Text.RegularExpressions.RegexOptions.CultureInvariant) ||
                            bindings.ContainsKey(local.Name) || rows.Count >= 4096)
                            throw new OutsideProfile();
                        string key = id + "#" + local.Name + "@0";
                        bool writable = local.Kind == StructuredBindingKind.Let;
                        rows.Add(j => {
                            j.WriteString("kind", "binding"); j.WriteString("id", key);
                            j.WriteString("fn", id); j.WriteString("name", local.Name);
                            j.WriteString("type", "int"); j.WriteBoolean("mutable", writable);
                            j.WriteString("role", "local"); j.WriteNull("param_index");
                            j.WriteNumber("line", 0); j.WriteNumber("col", 0);
                        });
                        // Evaluate initializer in the previous lexical scope.
                        Value(local.Initializer, key);
                        Row("ref", j => { j.WriteString("binding", key); j.WriteString("access", "write"); });
                        bindings.Add(local.Name, key);
                        if (writable) mutable.Add(local.Name);
                        break;
                    }
                    case StructuredSet set when mutable.Contains(set.Name) && bindings.TryGetValue(set.Name, out var key):
                        Value(set.Value, key);
                        Row("ref", j => { j.WriteString("binding", key); j.WriteString("access", "write"); });
                        break;
                    default: throw new OutsideProfile();
                }
            }
            Value(ret.Value, id + "#return");
            return rows;
        }
        catch (OutsideProfile) { return null; }
    }
}
