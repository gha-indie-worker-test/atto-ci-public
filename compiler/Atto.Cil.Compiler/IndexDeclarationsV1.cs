using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Atto.Cil.Compiler;

// Trusted host-only declaration projection. No reflection-based serializer,
// guest instrumentation, CIL emission or NativeAOT dependency is introduced.
internal static class IndexDeclarationsV1
{
    private const int MaxBytes = 65536;

    private static bool Letter(char c) => c is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_';
    private static bool Digit(char c) => c is >= '0' and <= '9';
    private static bool Identifier(string s) => s.Length is > 0 and <= 128 &&
        Letter(s[0]) && s.All(c => Letter(c) || Digit(c));
    // Same lossless UTF-8 unit identity as Rust/Java/JS; no normalization.
    private static bool LogicalUnit(string s)
    {
        if (string.IsNullOrEmpty(s) ||
            s.Any(c => char.IsControl(c) || c == ':' || c == '\\') ||
            s.Split('/').Any(p => p.Length == 0 || p is "." or ".."))
            return false;
        try { _ = new UTF8Encoding(false, true).GetByteCount(s); return true; }
        catch (EncoderFallbackException) { return false; }
    }

    private static byte[] ReadSource(string path)
    {
        // This is a trusted local compiler input, not a sandbox for untrusted
        // filesystem paths. Reject obvious nonregular files and bound reads.
        var info = new FileInfo(path);
        if ((info.Attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint | FileAttributes.Device)) != 0 ||
            info.Length > MaxBytes)
            throw new CompilerError("E_INDEX_SOURCE", "expected bounded regular .atto source");
        using var file = File.OpenRead(path);
        byte[] buffer = new byte[MaxBytes + 1];
        int count = 0;
        while (count < buffer.Length)
        {
            int n = file.Read(buffer, count, buffer.Length - count);
            if (n == 0) break;
            count += n;
        }
        if (count > MaxBytes) throw new CompilerError("E_LIMIT", "64 KiB source limit");
        return buffer[..count];
    }

    internal static int Run(string[] args)
    {
        if (args.Length != 3 || !args[1].EndsWith(".atto", StringComparison.Ordinal) ||
            !LogicalUnit(args[2]))
        {
            Console.Error.WriteLine("usage: atto-cil --index-facts-v1 SOURCE.atto LOGICAL_UNIT");
            return 64;
        }
        try
        {
            var bytes = ReadSource(args[1]);
            var text = new UTF8Encoding(false, true).GetString(bytes);
            if (text.StartsWith('\uFEFF'))
                throw new CompilerError("E_INDEX_SOURCE", "BOM source is not admitted");
            if (ActorStateAdmission.Inspect(text) is not null)
                throw new CompilerError("E_INDEX_PROFILE", "actor state is not a scalar declaration");
            var functions = new Parser(text).ParseIndexDeclarations();
            new CIL(functions, allowStdio: false).Check();
            foreach (var f in functions)
                if (!Identifier(f.Name) || f.Args.Count > 1024 ||
                    f.Args.Distinct(StringComparer.Ordinal).Count() != f.Args.Count ||
                    f.Args.Any(a => !Identifier(a)) ||
                    f.CompilerGenerated || f.Placement is not null || f.MutableWrite is not null ||
                    f.MutableScalar || f.ReturnType != CheckedType.Int)
                    throw new CompilerError("E_INDEX_PROFILE", "unsupported declaration metadata");

            using var output = new MemoryStream();
            void Record(Action<Utf8JsonWriter> write)
            {
                using (var json = new Utf8JsonWriter(output))
                {
                    json.WriteStartObject();
                    write(json);
                    json.WriteEndObject();
                    json.Flush();
                }
                output.WriteByte(10);
            }
            int lines = text.Count(c => c == '\n') +
                (text.Length > 0 && text[^1] != '\n' ? 1 : 0);
            Record(j =>
            {
                j.WriteString("kind", "unit");
                j.WriteString("schema", "atto-index-facts-v1");
                j.WriteString("unit", args[2]);
                j.WriteString("source_sha256", Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant());
                j.WriteString("compiler", "atto-source.net");
                j.WriteString("compiler_version", "net-direct-cil-declarations-v1");
                j.WriteNull("compiler_git_sha");
                j.WriteString("outcome", "accepted");
                j.WriteNull("diagnostic");
                j.WriteString("precision", "none");
                j.WriteNumber("lines", lines);
            });
            foreach (var f in functions)
            {
                string id = f.Name + "/" + f.Args.Count.ToString(System.Globalization.CultureInfo.InvariantCulture);
                Record(j =>
                {
                    j.WriteString("kind", "function");
                    j.WriteString("id", id);
                    j.WriteString("qname", f.Name);
                    j.WriteNumber("arity", f.Args.Count);
                    j.WriteString("owner", "top");
                    j.WriteString("ret", "int");
                    j.WriteBoolean("suspends", false);
                    j.WriteNumber("line", 0);
                    j.WriteNumber("col", 0);
                    j.WriteNumber("end_line", 0);
                    j.WriteString("coverage", "partial");
                    j.WriteStartArray("gaps");
                    j.WriteStringValue("body-not-exported");
                    j.WriteStringValue("spans-not-exported");
                    j.WriteEndArray();
                    j.WriteNull("rejected");
                });
                for (int i = 0; i < f.Args.Count; i++)
                {
                    var name = f.Args[i];
                    Record(j =>
                    {
                        j.WriteString("kind", "binding");
                        j.WriteString("id", id + "#" + name + "@0");
                        j.WriteString("fn", id);
                        j.WriteString("name", name);
                        j.WriteString("type", "int");
                        j.WriteBoolean("mutable", false);
                        j.WriteString("role", "param");
                        j.WriteNumber("param_index", i);
                        j.WriteNumber("line", 0);
                        j.WriteNumber("col", 0);
                    });
                }
            }
            // Publish only after complete parse, type checking and projection.
            output.Position = 0;
            using var stdout = Console.OpenStandardOutput();
            output.CopyTo(stdout);
            stdout.Flush();
            return 0;
        }
        catch (CompilerError e) { Console.Error.WriteLine($"{e.Code}: {e.Message}"); return 2; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or DecoderFallbackException)
        { Console.Error.WriteLine($"E_IO: {e.Message}"); return 3; }
    }
}
