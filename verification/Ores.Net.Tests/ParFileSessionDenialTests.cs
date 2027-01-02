using Ores.Net.Compiler;

// Both parser entry points must agree before any guest lowering.
internal static class ParFileSessionDenialTests
{
    internal static void Run()
    {
        foreach (string name in new[] {
            "file-session-static-valid", "file-session-legacy-equivalent",
            "file-session-header-mismatch", "file-session-terminal-outgoing",
            "file-session-foreign-target", "file-session-consumed-handle",
            "file-session-read-after-close", "file-session-read-before-open"
        })
        {
            string source = File.ReadAllText(Path.Combine(AppContext.BaseDirectory,
                "actor-protocol-typestate-v1", name + ".atto"));
            string code = name switch
            {
                "file-session-header-mismatch" => "HEADER_MISMATCH",
                "file-session-terminal-outgoing" or "file-session-foreign-target" => "STATE",
                "file-session-consumed-handle" => "AFFINE_HANDLE",
                "file-session-read-after-close" or "file-session-read-before-open" => "ILLEGAL_MESSAGE_STATE",
                _ => "RUNTIME_UNSUPPORTED"
            };
            int offset = source.IndexOf("protocol", StringComparison.Ordinal);
            RejectBoth(source, offset, code);
            if (name == "file-session-static-valid")
            {
                RejectBoth(source.Replace("await opening?", "await opening"), offset, "REPLY_REQUIRED");
                RejectBoth(source.Replace("opened_result: OpenResult", "opened_result: ReadResult"), offset, "REPLY_MISMATCH");
                RejectBoth(source.Replace("closed.complete_protocol();", ""), offset, "TERMINAL_INCOMPLETE");
                RejectBoth(source.Replace("return 0;", "spawn FileServer(); return 0;"), offset, "CFG_UNSUPPORTED");
            }
            RecoverScalar();
        }
        foreach (string source in new[] {
            "define /* gap */ protocol P as end",
            "define pub protocol P as end"
        })
            RejectBoth(source, source.IndexOf("protocol", StringComparison.Ordinal));

        const string scalar = "fnc main():int{ /* define protocol P as end */ return 42; }";
        _ = OresParser.Parse(scalar);
        _ = OresStructuredParser.Parse(scalar);
        Console.WriteLine("PAR_FILESESSION_DENIAL_PASS: eight shared fixtures, eight scalar recoveries, two contextual declarations, two comment controls; no protocol guest");
    }

    private static void RecoverScalar()
    {
        const string source = "fnc main():int{return 42;}";
        _ = OresParser.Parse(source);
        _ = OresStructuredParser.Parse(source);
    }

    private static void RejectBoth(string source, int offset, string code = "RUNTIME_UNSUPPORTED")
    {
        if (offset < 0) throw new Exception("Missing protocol keyword");
        foreach (Action parse in new Action[] {
            () => { _ = OresParser.Parse(source); },
            () => { _ = OresStructuredParser.Parse(source); }
        })
        {
            try { parse(); }
            catch (FormatException ex) when (
                ex.Message.StartsWith("E_PROTOCOL_" + code + ":", StringComparison.Ordinal) &&
                ex.Message.EndsWith("offset " + offset, StringComparison.Ordinal))
            { continue; }
            throw new Exception("Expected explicit protocol denial at offset " + offset);
        }
    }
}
