using System.Runtime.CompilerServices;
using System.Text;
using System.Text.RegularExpressions;

internal static class AsyncIoBoundarySelfTest
{
    private static readonly (Regex Pattern, string Why)[] Forbidden =
    {
        (new Regex(@"\bFile\.(?:ReadAllBytes|ReadAllText|ReadAllLines|WriteAllBytes|WriteAllText|WriteAllLines|AppendAllText|AppendAllLines|OpenRead|OpenWrite)\s*\(",
            RegexOptions.CultureInvariant), "synchronous System.IO.File data-plane API"),
        (new Regex(@"\bnew\s+FileStream\s*\(", RegexOptions.CultureInvariant),
            "FileStream construction requires an explicitly reviewed async provider"),
        (new Regex(@"\.(?:Receive|ReceiveFrom|Send|SendTo|Accept|Connect)\s*\(",
            RegexOptions.CultureInvariant), "synchronous socket data-plane API"),
        (new Regex(@"\bConsole\.(?:Read|ReadLine|Write|WriteLine)\s*\(",
            RegexOptions.CultureInvariant), "synchronous console I/O"),
        (new Regex(@"\bThread\.Sleep\s*\(", RegexOptions.CultureInvariant),
            "thread parking is not an async I/O implementation"),
        (new Regex(@"\.GetAwaiter\(\)\.GetResult\(\)", RegexOptions.CultureInvariant),
            "sync-over-async wait"),
        (new Regex(@"\bTask\.WaitAll\s*\(|\bTask\.WaitAny\s*\(",
            RegexOptions.CultureInvariant), "blocking task wait"),
        (new Regex(@"\bHttpClient\.Send\s*\(", RegexOptions.CultureInvariant),
            "synchronous HTTP transport"),
    };

    [ModuleInitializer]
    public static void Run()
    {
        // Socket syntax and actor-mailbox admission share the name Send.
        // Permit only the reviewed, statically typed ActorRuntime mailbox site;
        // keep every other synchronous transport spelling under the same rule.
        const string actor = "internal ActorMailbox Mailbox { get; } void Dispatch() { cell.Mailbox.Send(destination, data); }";
        const string socket = "Socket socket; socket.Send(data);";
        if (Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(actor, "ActorRuntime.cs"))))
            throw new Exception("FAILED: bounded actor mailbox mistaken for socket I/O");
        if (!Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(socket, "ActorRuntime.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(actor + socket, "ActorRuntime.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(
                actor.Replace("ActorMailbox", "Socket"), "ActorRuntime.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(actor, "OtherRuntime.cs"))))
            throw new Exception("FAILED: socket boundary exception became broader than reviewed mailbox site");
        // The tenant host's single SendActor site is reviewed the same way, and
        // neither file's receiver spelling is accepted in the other file.
        const string tenant = "internal ActorMailbox Mailbox { get; } void SendActor() { actor.Mailbox.Send(destination, payload); }";
        if (Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(tenant, "OresVmHost.cs"))))
            throw new Exception("FAILED: tenant host mailbox mistaken for socket I/O");
        if (!Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(tenant + socket, "OresVmHost.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(tenant, "ActorRuntime.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(actor, "OresVmHost.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(tenant, "OtherRuntime.cs"))))
            throw new Exception("FAILED: tenant host mailbox exception became broader than its reviewed site");
        // The typed ADT transport exempts only its own private ActorMailbox field.
        const string adt = "private readonly ActorMailbox _mailbox; void Send() { _mailbox.Send(destination, frame); }";
        if (Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(adt, "ActorAdtMailboxV1.cs"))))
            throw new Exception("FAILED: ADT mailbox field mistaken for socket I/O");
        if (!Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(adt + socket, "ActorAdtMailboxV1.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(adt.Replace("ActorMailbox", "Socket"), "ActorAdtMailboxV1.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(adt.Replace("_mailbox.Send", "other._mailbox.Send"), "ActorAdtMailboxV1.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(adt, "ActorRuntime.cs"))) ||
            !Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(adt, "OtherRuntime.cs"))))
            throw new Exception("FAILED: ADT mailbox exception became broader than its reviewed site");
        // Scoped replay adapter owns a typed in-memory ADT mailbox, not a socket.
        const string replay = "private readonly ActorAdtMailboxV1 _inner; void Send() { _inner.Send(_scope, value); }";
        const string replayFile = "ActorAdtScopedReplayMailboxV1.cs";
        if (Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(replay, replayFile))))
            throw new Exception("FAILED: typed replay mailbox mistaken for socket I/O");
        foreach (var (code, file) in new[] {
            (replay + socket, replayFile), (replay.Replace("ActorAdtMailboxV1", "Socket"), replayFile),
            (replay.Replace("_inner.Send", "other._inner.Send"), replayFile),
            (replay.Replace("_scope, value", "other, value"), replayFile),
            (replay + " _inner.Send(_scope, value);", replayFile),
            (replay, "OtherRuntime.cs")
        }) {
            if (!Forbidden.Any(r => r.Pattern.IsMatch(ReviewedMailboxCode(code, file))))
                throw new Exception("FAILED: replay mailbox exception became broader than its reviewed site");
        }
        // Completed Task state is monotonic. Admit only the exact reviewed
        // helper bodies, not arbitrary waits in the file or a missing guard.
        const string completed = "internal static void ObserveCompleted(Task pending) { ArgumentNullException.ThrowIfNull(pending); if (!pending.IsCompleted) throw new InvalidOperationException(); pending.GetAwaiter().GetResult(); }";
        const string scalar = "internal static long ReadCompletedI64(Task<long> pending) { ArgumentNullException.ThrowIfNull(pending); if (!pending.IsCompleted) throw new InvalidOperationException(); return pending.GetAwaiter().GetResult(); }";
        bool ForbiddenWait(string value, string file) =>
            Forbidden.Any(r => r.Pattern.IsMatch(ReviewedCompletedTaskCode(value, file)));
        if (ForbiddenWait(completed + "\n" + scalar, "GuestAwaitResults.cs"))
            throw new Exception("FAILED: reviewed completed-task pair was denied");
        foreach (var (name, code, file) in new[] {
            ("wrong file", completed + "\n" + scalar, "OtherRuntime.cs"),
            ("inverted guard", completed.Replace("!pending.IsCompleted", "pending.IsCompleted") + "\n" + scalar, "GuestAwaitResults.cs"),
            ("missing guard", completed + "\n" + scalar.Replace("if (!pending.IsCompleted) throw new InvalidOperationException();", ""), "GuestAwaitResults.cs"),
            ("extra wait", completed + "\n" + scalar + "\n another.GetAwaiter().GetResult();", "GuestAwaitResults.cs"),
            ("duplicate method", completed + "\n" + completed + "\n" + scalar, "GuestAwaitResults.cs")
        }) {
            if (!ForbiddenWait(code, file))
                throw new Exception("FAILED: completed-task audit admitted " + name);
        }
        string root = FindRepositoryRoot();
        string runtime = Path.Combine(root, "runtime");
        int scanned = 0;
        foreach (string path in Directory.EnumerateFiles(runtime, "*.cs", SearchOption.AllDirectories))
        {
            if (path.Contains(Path.DirectorySeparatorChar + "bin" + Path.DirectorySeparatorChar,
                    StringComparison.Ordinal) ||
                path.Contains(Path.DirectorySeparatorChar + "obj" + Path.DirectorySeparatorChar,
                    StringComparison.Ordinal))
                continue;

            scanned++;
            string code = StripCommentsAndLiterals(File.ReadAllText(path, Encoding.UTF8));
            code = ReviewedMailboxCode(code, Path.GetFileName(path));
            code = ReviewedCompletedTaskCode(code, Path.GetFileName(path));
            foreach (var rule in Forbidden)
            {
                if (rule.Pattern.IsMatch(code))
                    throw new Exception($"FAILED: {Path.GetRelativePath(root, path)} contains {rule.Why}");
            }
        }

        if (scanned == 0)
            throw new Exception("FAILED: async-I/O boundary audit scanned no .NET runtime sources");
    }

    // Each reviewed file may exempt exactly one spelling of the bounded
    // in-memory ActorMailbox.Send call, and only while the file declares that
    // ActorMailbox exactly as reviewed and mentions no socket/System.Net type.
    private const string MailboxProperty = @"\binternal\s+ActorMailbox\s+Mailbox\s*\{\s*get\s*;\s*\}";
    private static readonly (string File, string Declaration, string Call)[] ReviewedMailboxSites =
    {
        ("ActorRuntime.cs", MailboxProperty, @"\bcell\s*\.\s*Mailbox\s*\.\s*Send\s*\("),
        ("OresVmHost.cs", MailboxProperty, @"\bactor\s*\.\s*Mailbox\s*\.\s*Send\s*\("),
        // Typed ADT copy transport: a private readonly ActorMailbox field.
        ("ActorAdtMailboxV1.cs", @"\bprivate\s+readonly\s+ActorMailbox\s+_mailbox\s*;",
            @"(?<![\w.])_mailbox\s*\.\s*Send\s*\("),
        ("ActorAdtScopedReplayMailboxV1.cs", @"\bprivate\s+readonly\s+ActorAdtMailboxV1\s+_inner\s*;",
            @"(?<![\w.])_inner\s*\.\s*Send\s*\((?=\s*_scope\s*,\s*value\s*\))"),
    };

    private static string ReviewedMailboxCode(string code, string fileName)
    {
        (string File, string Declaration, string Call)? site = null;
        foreach (var candidate in ReviewedMailboxSites)
            if (candidate.File == fileName) site = candidate;
        if (site is null ||
            !Regex.IsMatch(code, site.Value.Declaration, RegexOptions.CultureInvariant) ||
            Regex.IsMatch(code, @"\bSocket\b|\bSystem\s*\.\s*Net\b", RegexOptions.CultureInvariant))
            return code;
        if (fileName == "ActorAdtScopedReplayMailboxV1.cs" &&
            Regex.Matches(code, site.Value.Call, RegexOptions.CultureInvariant).Count != 1)
            return code;
        // No file-wide exemption: only this concrete bounded-memory call is
        // removed from this lexical socket audit. All other calls still scan.
        return Regex.Replace(code, site.Value.Call,
            "VerifiedActorMailboxAdmission(", RegexOptions.CultureInvariant);
    }

    internal static string AuditCompletedTaskObservations(string source) =>
        ReviewedCompletedTaskCode(StripCommentsAndLiterals(source), "GuestAwaitResults.cs");

    private static string ReviewedCompletedTaskCode(string code, string fileName)
    {
        if (fileName != "GuestAwaitResults.cs") return code;
        const string guard = @"ArgumentNullException\s*\.\s*ThrowIfNull\s*\(\s*pending\s*\)\s*;\s*if\s*\(\s*!\s*pending\s*\.\s*IsCompleted\s*\)\s*throw\s+new\s+InvalidOperationException\s*\(\s*\)\s*;\s*";
        const string observe = @"pending\s*\.\s*GetAwaiter\s*\(\s*\)\s*\.\s*GetResult\s*\(\s*\)\s*;\s*\}";
        var patterns = new[] {
            @"\binternal\s+static\s+void\s+ObserveCompleted\s*\(\s*Task\s+pending\s*\)\s*\{\s*" + guard + observe,
            @"\binternal\s+static\s+long\s+ReadCompletedI64\s*\(\s*Task\s*<\s*long\s*>\s+pending\s*\)\s*\{\s*" + guard + @"return\s+" + observe
        };
        // A duplicate reviewed method is itself invalid; never exempt it.
        foreach (var pattern in patterns)
            if (Regex.Matches(code, pattern, RegexOptions.CultureInvariant).Count != 1)
                return code;
        foreach (var pattern in patterns)
            code = Regex.Replace(code, pattern, " VerifiedCompletedTaskObservation ", RegexOptions.CultureInvariant);
        return code;
    }

    private static string FindRepositoryRoot()
    {
        foreach (string origin in new[] { Environment.CurrentDirectory, AppContext.BaseDirectory })
        {
            var dir = new DirectoryInfo(Path.GetFullPath(origin));
            for (int depth = 0; dir is not null && depth < 16; depth++, dir = dir.Parent)
            {
                if (File.Exists(Path.Combine(dir.FullName, "runtime", "Ores.Net.Runtime",
                        "Ores.Net.Runtime.csproj")))
                    return dir.FullName;
            }
        }
        throw new Exception("FAILED: could not locate .NET repository root for async-I/O audit");
    }

    private static string StripCommentsAndLiterals(string source)
    {
        var output = new StringBuilder(source.Length);
        bool lineComment = false, blockComment = false, literal = false, escaped = false;
        char quote = '\0';

        for (int i = 0; i < source.Length; i++)
        {
            char c = source[i];
            char next = i + 1 < source.Length ? source[i + 1] : '\0';

            if (lineComment)
            {
                if (c == '\n')
                {
                    lineComment = false;
                    output.Append('\n');
                }
                continue;
            }
            if (blockComment)
            {
                if (c == '*' && next == '/')
                {
                    blockComment = false;
                    i++;
                }
                continue;
            }
            if (literal)
            {
                if (escaped) escaped = false;
                else if (c == '\\') escaped = true;
                else if (c == quote) literal = false;
                else if (c == '\n' && quote != '\'')
                    throw new Exception("FAILED: malformed runtime source literal during async-I/O audit");
                continue;
            }

            if (c == '/' && next == '/')
            {
                lineComment = true;
                i++;
            }
            else if (c == '/' && next == '*')
            {
                blockComment = true;
                i++;
            }
            else if (c == '"' || c == '\'')
            {
                literal = true;
                quote = c;
            }
            else output.Append(c);
        }

        if (blockComment || literal)
            throw new Exception("FAILED: unterminated runtime comment/literal during async-I/O audit");
        return output.ToString();
    }
}
