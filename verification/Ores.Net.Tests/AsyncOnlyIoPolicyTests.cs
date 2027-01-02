internal static class AsyncOnlyIoPolicyTests
{
    public static void Run()
    {
        // Match the complete Result member, not identifiers such as ResultValue.
        // This remains a conservative lexical policy, not a semantic C# proof.
        foreach (var allowed in new[] { "ticket.ResultValue", "entry.Results", "ticket.Result_Value" })
            if (ContainsForbidden(allowed, ".Result"))
                throw new Exception("FAILED: async-only policy rejected nonblocking result member: " + allowed);
        foreach (var denied in new[] { "task.Result", "task . Result", "task.@Result", "task.Result.ToString()", "task?.Result" })
            if (!ContainsForbidden(denied, ".Result"))
                throw new Exception("FAILED: async-only policy missed Result access: " + denied);
        foreach (var allowed in new[] { "SourceReadFile.Open(path)", "SourceReadFile.OpenRead(path)", "OtherFile.ReadAllText(path)" })
            if (ContainsForbidden(allowed, "File.Open(") || ContainsForbidden(allowed, "File.OpenRead(") || ContainsForbidden(allowed, "File.ReadAll"))
                throw new Exception("FAILED: async-only policy rejected a different file provider identifier: " + allowed);
        foreach (var denied in new[] { "File.Open(path)", "System.IO.File.Open(path)", "global::System.IO.@File . @Open (path)",
            "using F = System.IO.File; F.Open(path)", "using static System.IO.File; Open(path)" })
            if (!ContainsForbidden(denied, "File.Open("))
                throw new Exception("FAILED: async-only policy missed blocking File.Open: " + denied);

        var root = FindRepositoryRoot();
        foreach (var relative in new[] { "runtime", "host" })
        {
            foreach (var path in Directory.EnumerateFiles(Path.Combine(root, relative), "*.cs",
                         SearchOption.AllDirectories))
            {
                var source = File.ReadAllText(path);
                foreach (var forbidden in Forbidden)
                {
                    var auditedSource = forbidden == "GetAwaiter().GetResult()" &&
                        Path.GetRelativePath(root, path) == Path.Combine(
                            "runtime", "Ores.Net.Runtime", "GuestAwaitResults.cs")
                        ? AsyncIoBoundarySelfTest.AuditCompletedTaskObservations(source)
                        : source;
                    if (ContainsForbidden(auditedSource, forbidden))
                        throw new Exception($"FAILED: blocking runtime/host I/O token '{forbidden}' in {Path.GetRelativePath(root, path)}");
                }
            }
        }
    }

    private static bool ContainsForbidden(string source, string forbidden)
    {
        if (forbidden == ".Result")
            return System.Text.RegularExpressions.Regex.IsMatch(source,
                @"\.\s*@?Result(?![\p{L}\p{Nd}\p{Mn}\p{Mc}\p{Pc}\p{Cf}])",
                System.Text.RegularExpressions.RegexOptions.CultureInvariant);
        if (forbidden.StartsWith("File.", StringComparison.Ordinal))
        {
            const string identifier = @"[\p{L}\p{Nd}\p{Mn}\p{Mc}\p{Pc}\p{Cf}]";
            string member = forbidden[5..];
            bool call = member.EndsWith('(');
            if (call) member = member[..^1];
            string memberPattern = "@?" + System.Text.RegularExpressions.Regex.Escape(member) + (call ? @"\s*\(" : "");
            var options = System.Text.RegularExpressions.RegexOptions.CultureInvariant;
            bool Match(string pattern) => System.Text.RegularExpressions.Regex.IsMatch(source, pattern, options);
            if (Match($@"(?<!{identifier})@?File\s*\.\s*{memberPattern}")) return true;
            var aliases = System.Text.RegularExpressions.Regex.Matches(source,
                @"\busing\s+@?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(?:global\s*::\s*)?System\s*\.\s*IO\s*\.\s*@?File\s*;", options);
            foreach (System.Text.RegularExpressions.Match alias in aliases)
                if (Match($@"(?<!{identifier})@?{System.Text.RegularExpressions.Regex.Escape(alias.Groups[1].Value)}\s*\.\s*{memberPattern}")) return true;
            return Match(@"\busing\s+static\s+(?:global\s*::\s*)?System\s*\.\s*IO\s*\.\s*@?File\s*;") &&
                Match($@"(?<!{identifier}){memberPattern}");
        }
        return source.Contains(forbidden, StringComparison.Ordinal);
    }

    private static string FindRepositoryRoot()
    {
        var current = new DirectoryInfo(AppContext.BaseDirectory);
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName,
                    "runtime", "Ores.Net.Runtime", "RuntimeHost.cs")))
                return current.FullName;
            current = current.Parent;
        }
        throw new Exception("FAILED: could not locate repository root for async-only I/O policy");
    }

    private static readonly string[] Forbidden =
    {
        "Console.Write(",
        "Console.WriteLine(",
        "Console.Out.Write(",
        "Console.Out.WriteLine(",
        "Console.Error.Write(",
        "Console.Error.WriteLine(",
        "Console.Read(",
        "Console.ReadLine(",
        "Console.In.Read(",
        "Console.In.ReadLine(",
        "File.ReadAll",
        "File.WriteAll",
        "File.AppendAll",
        "File.Open(",
        "File.OpenRead(",
        "File.OpenWrite(",
        "Socket.Connect(",
        "Socket.Accept(",
        "Socket.Receive(",
        "Socket.Send(",
        "HttpClient.Send(",
        ".Result",
        ".Wait(",
        "GetAwaiter().GetResult()",
        "Thread.Sleep(",
        "Task.Run("
    };
}
