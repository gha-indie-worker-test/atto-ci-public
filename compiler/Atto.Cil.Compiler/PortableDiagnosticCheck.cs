using System.Text;

namespace Atto.Cil.Compiler;

// Closed scalar check-only profile. The ordinary parser and CIL checker
// retain semantic authority. No new grammar, artifact emission or repair.
internal static class PortableDiagnosticCheck
{
    internal static bool Identifier(string value) =>
        value.Length is > 0 and <= 128 &&
        (value[0] is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or '_') &&
        value.All(ch => ch is >= 'a' and <= 'z' or >= 'A' and <= 'Z' or >= '0' and <= '9' or '_');

    private static int Failure(string code, string phase, string message)
    {
        Console.Error.Write($"{{\"schemaVersion\":1,\"code\":\"{code}\",\"severity\":\"error\",\"phase\":\"{phase}\",\"message\":\"{message}\",\"subject\":null,\"primary\":null,\"related\":[],\"fixes\":[]}}\n");
        return 2;
    }

    private static int Unsupported() => Failure("ATTO-E-CAPABILITY-UNSUPPORTED", "capability", "Portable diagnostic mapping unavailable in this closed scalar profile.");
    private static int Io() => Failure("ATTO-E-IO", "io", "Source input unavailable.");

    internal static int Run(string[] args)
    {
        if (args.Length != 3 || args[1] != "--check" || args[2].StartsWith("-", StringComparison.Ordinal))
            return Unsupported();
        string source;
        string file;
        var encoding = new UTF8Encoding(false, true);
        try
        {
            file = Path.GetFileName(args[2]);
            if (!file.EndsWith(".atto", StringComparison.Ordinal) || !Identifier(file[..^5])) return Io();
            var info = new FileInfo(args[2]);
            if (info.LinkTarget != null || !info.Exists || info.Length > 65536) return Io();
            using var stream = File.OpenRead(args[2]);
            byte[] bytes = new byte[65537];
            int count = stream.ReadAtLeast(bytes, bytes.Length, false);
            if (count > 65536 || (count >= 3 && bytes[0] == 239 && bytes[1] == 187 && bytes[2] == 191)) return Io();
            source = encoding.GetString(bytes, 0, count);
            if (source.Contains('\0')) return Io();
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or ArgumentException or DecoderFallbackException)
        { return Io(); }
        try
        {
            var parser = new Parser(source);
            if (!parser.OriginalPortableShape(out string subject, out int offset)) return Unsupported();
            var functions = parser.Parse();
            if (!parser.OriginalPortableShape(out string checkedSubject, out int checkedOffset) ||
                checkedSubject != subject || checkedOffset != offset) return Unsupported();
            try { new CIL(functions, allowStdio: false).Check(); return 0; }
            catch (CompilerError ex) when (ex.Code == "E_SYMBOL" && ex.UnresolvedValue == subject && Identifier(subject))
            {
                int start = encoding.GetByteCount(source.AsSpan(0, offset));
                int end = start + subject.Length;
                Console.Error.Write($"{{\"schemaVersion\":1,\"code\":\"ATTO-E-NAME-UNRESOLVED\",\"severity\":\"error\",\"phase\":\"resolve\",\"message\":\"Cannot resolve name '{subject}'.\",\"subject\":\"{subject}\",\"primary\":{{\"file\":\"{file}\",\"startByte\":{start},\"endByte\":{end}}},\"related\":[],\"fixes\":[]}}\n");
                return 1;
            }
        }
        catch (CompilerError) { return Unsupported(); }
    }
}
