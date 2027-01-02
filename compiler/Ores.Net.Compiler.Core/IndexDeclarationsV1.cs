using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    // Use the existing lexer only as a conservative profile gate. The
    // declaration table and types below come from the checked parser.
    internal static StructuredProgram ParseIndexDeclarationProfile(string source, bool allowScalarComparisons = false)
    {
        ValidateSourceInput(source);
        var lexer = new Lexer(source, moduleMode: false);
        string before = "", last = "";
        while (lexer.Read() is { Text.Length: > 0 } token)
        {
            // The arrow of `set x <- value` arrives as `<` and `-`. It compares nothing.
            bool arrow = token.Text == "<" && before == "set";
            (before, last) = (last, token.Text);
            if (arrow) continue;
            if (token.Text is "use" or "namespace" or "module" or "import" or "export"
                or "class" or "actor" or "struct" or "type" or "denote" or "enum"
                or "gen" or "generator" or "routine" or "task" or "sync" or "async"
                or "susp" or "suspends" or "trap" or "trap!" or "throw" or "throw!"
                or "raises" or "throws" or "panics" or "@" or "->" ||
                (!allowScalarComparisons && token.Text is ("<" or ">")) ||
                (allowScalarComparisons && token.Text is ("Option" or "Result" or "Some" or "None" or "Ok" or "Err")) )
                throw new FormatException("Unsupported index declaration profile");
        }
        return Parse(source);
    }
}

public static class IndexDeclarationsV1
{
    private static bool Name(string s) =>
        s.Length is >= 1 and <= 128 && Regex.IsMatch(s, @"\A[A-Za-z_][A-Za-z0-9_]*\z",
            RegexOptions.CultureInvariant);
    // Same lossless UTF-8 unit identity as Rust/Java/JS; no normalization.
    internal static bool Unit(string s)
    {
        if (string.IsNullOrEmpty(s) ||
            s.Any(c => char.IsControl(c) || c == ':' || c == '\\') ||
            s.Split('/').Any(p => p.Length == 0 || p is "." or ".."))
            return false;
        try { _ = new UTF8Encoding(false, true).GetByteCount(s); return true; }
        catch (EncoderFallbackException) { return false; }
    }
    private static string Type(IrValueType type) => type switch
    {
        IrValueType.I64 => "int", IrValueType.Bool => "bool",
        _ => throw new FormatException("Unsupported index scalar type")
    };

    public static string Emit(string source, string unit)
    {
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(unit);
        if (!Unit(unit)) throw new FormatException("Invalid logical .atto unit");
        if (source.Length > 1_048_576 || source.StartsWith('\uFEFF') || source.Contains('\0'))
            throw new FormatException("Invalid exact-byte source");
        var bytes = new UTF8Encoding(false, true).GetBytes(source);
        if (bytes.Length > 1_048_576) throw new FormatException("Source exceeds byte limit");
        var program = OresStructuredParser.ParseIndexDeclarationProfile(source);
        // Same verified CFG lowering as check-structured, with all helper bodies
        // validated. No CIL publication or execution and no source reparse.
        _ = OresStructuredCfgLowering.LowerModule(program);
        var declarations = program.Functions ?? throw new FormatException("Missing declarations");
        var order = program.FunctionOrder ?? throw new FormatException("Missing declaration order");
        if (program.Name != "main" || order.Count != declarations.Count)
            throw new FormatException("Invalid root declaration graph");
        var output = new StringBuilder();
        void Record(Action<Utf8JsonWriter> write)
        {
            using var stream = new MemoryStream();
            using (var j = new Utf8JsonWriter(stream))
            {
                j.WriteStartObject(); write(j); j.WriteEndObject(); j.Flush();
            }
            output.Append(Encoding.UTF8.GetString(stream.ToArray())).Append('\n');
        }

        string digest = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
        Record(j =>
        {
            j.WriteString("kind", "unit"); j.WriteString("schema", "atto-index-facts-v1");
            j.WriteString("unit", unit); j.WriteString("source_sha256", digest);
            j.WriteString("compiler", "atto-source.net");
            j.WriteString("compiler_version", "net-checked-scalar-body-v1");
            j.WriteNull("compiler_git_sha"); j.WriteString("outcome", "accepted");
            j.WriteNull("diagnostic"); j.WriteString("precision", "none");
            j.WriteNumber("lines", source.Count(c => c == '\n') +
                (source.Length > 0 && !source.EndsWith('\n') ? 1 : 0));
        });
        var seen = new HashSet<string>(StringComparer.Ordinal);
        void Function(string name, IrValueType result, IReadOnlyList<StructuredParameter> parameters, IReadOnlyList<StructuredStmt> statements)
        {
            if (parameters.Count > 1024 || !Name(name) || !seen.Add(name) || parameters.Any(p => !Name(p.Name)) ||
                parameters.Select(p => p.Name).Distinct(StringComparer.Ordinal).Count() != parameters.Count)
                throw new FormatException("Invalid declaration identity");
            string id = name + "/" + parameters.Count.ToString(System.Globalization.CultureInfo.InvariantCulture);
            var body = IndexScalarBodyV1.Project(name, result, parameters, statements, declarations);
            Record(j =>
            {
                j.WriteString("kind", "function"); j.WriteString("id", id);
                j.WriteString("qname", name); j.WriteNumber("arity", parameters.Count);
                j.WriteString("owner", "top"); j.WriteString("ret", Type(result));
                j.WriteBoolean("suspends", false); j.WriteNumber("line", 0);
                j.WriteNumber("col", 0); j.WriteNumber("end_line", 0);
                j.WriteString("coverage", "partial"); j.WriteStartArray("gaps");
                j.WriteStringValue(body is { Count: > 0 } ? "body-profile-limited" : "body-not-exported"); j.WriteStringValue("spans-not-exported");
                j.WriteEndArray(); j.WriteNull("rejected");
            });
            for (int i = 0; i < parameters.Count; i++)
            {
                var p = parameters[i];
                Record(j =>
                {
                    j.WriteString("kind", "binding"); j.WriteString("id", id + "#" + p.Name + "@0");
                    j.WriteString("fn", id); j.WriteString("name", p.Name); j.WriteString("type", Type(p.Type));
                    j.WriteBoolean("mutable", false); j.WriteString("role", "param");
                    j.WriteNumber("param_index", i); j.WriteNumber("line", 0); j.WriteNumber("col", 0);
                });
            }
            if (body is not null) foreach (var row in body) Record(row);
        }
        foreach (var name in order)
        {
            var f = declarations[name];
            if (f.Name != name) throw new FormatException("Noncanonical declaration");
            Function(f.Name, f.ResultType, f.Parameters, f.Body);
        }
        Function(program.Name, IrValueType.I64, Array.Empty<StructuredParameter>(), program.Body);
        return output.ToString();
    }
}
