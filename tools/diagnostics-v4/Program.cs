using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Ores.Net.Compiler;

internal static partial class LexicalProbe
{
    // A successful scan does not prove acceptance. Exit 2 outside the supported errors.
    public static int Main(string[] args)
    {
        if (args.Length != 1 || args[0].Length != 40 || args[0].All(c => c == '0') ||
            !args[0].All(c => c is >= '0' and <= '9' or >= 'a' and <= 'f')) return 2;
        using var input = Console.OpenStandardInput();
        var bytes = new byte[65537];
        int length = input.ReadAtLeast(bytes, bytes.Length, throwOnEndOfStream: false);
        if (length == bytes.Length) return 2;
        var utf8 = new UTF8Encoding(false, true);
        string source;
        try { source = utf8.GetString(bytes, 0, length); }
        catch (DecoderFallbackException) { return 2; }
        if (source.StartsWith('\uFEFF') || source.Contains('\0')) return 2;
        try
        {
            var lexer = new Lexer(source);
            while (lexer.Read().Text.Length != 0) { }
        }
        catch (FormatException error)
        {
            if (error.Data[typeof(ContextualTaskBoundary.Rejection)] is not
                ContextualTaskBoundary.Rejection d) return 2;
            var report = new {
                schema = "atto-compiler-diagnostics-v4", unit = "main.atto",
                compiler = "atto-source.net", compiler_version = "lexer-v4",
                compiler_git_sha = args[0], backend = "net", target = "cil",
                source_sha256 = Convert.ToHexStringLower(SHA256.HashData(bytes.AsSpan(0, length))),
                outcome = "rejected", profile_compliance = "NOT_VERIFIED",
                diagnostics = new[] { new {
                    code = d.Code, message = d.Detail, severity = "error", phase = "lex", category = "syntax",
                    primary_span = new {
                        start_byte = utf8.GetByteCount(source.AsSpan(0, d.Start)),
                        end_byte = utf8.GetByteCount(source.AsSpan(0, d.End))
                    },
                    related = Array.Empty<string>(), fixes = Array.Empty<string>(),
                    expected = (string?)null, actual = (string?)null, rule = (string?)null
                } }
            };
            Console.WriteLine(JsonSerializer.Serialize(report));
            return 1;
        }
        return 2;
    }
}
