using System.Globalization;

namespace Ores.Net.Compiler;

public static partial class OresParser
{
    // Hosted entry point only. Check the whole closed group before starting the VM.
    private const string WorkerAdmission = """
        static bool Admit(int children)
        {
            var limit = Environment.GetEnvironmentVariable("ATTO_WORKERS_MAX_CHILDREN");
            if (limit is null) return true;
            if (limit.Length != 1 || limit[0] is < '1' or > '8')
            {
                Console.Error.WriteLine("E_SPAWN_POLICY");
                return false;
            }
            if (children <= limit[0] - '0') return true;
            Console.Error.WriteLine("E_SPAWN_QUOTA");
            return false;
        }
        """;

    /// <summary>Every actor, serial ones included, reaches its state through handle_state.</summary>
    private static void RefuseDirectState(IReadOnlyList<Token> tokens, string actor, string field)
    {
        for (int i = 0; i + 3 < tokens.Count; i++)
            if (tokens[i].Text == "self" && tokens[i + 1].Text == "." &&
                tokens[i + 2].Text == field && tokens[i + 3].Text != "(")
                throw new FormatException($"E_SEALED: state '{field}' of actor '{actor}' cannot be read or written " +
                    $"directly at {tokens[i].Offset}; use handle_state(critical-write |s| -> {{ s.{field} = ...; }})");
    }

    // The stateless profile uses one runtime
    // turn per child. Serial counters keep a single supervised actor across turns.
    public static string? TryEmitActorLifecycle(string source)
    {
        ArgumentNullException.ThrowIfNull(source);
        if (source.Length > 1_048_576) return null;
        var prefix = new Lexer(source, false);
        try
        {
            if (prefix.Read().Text != "define") return null;
            string kind = prefix.Read().Text;
            if (kind == "serial") kind = prefix.Read().Text;
            if (kind != "actor") return null;
        }
        catch (FormatException) { return null; } // leave unrelated profiles to their own frontend
        var tokens = Tokenize(source, allowSupervisorClause: true);
        bool serial = tokens.Count > 1 && tokens[1].Text == "serial";
        int i = serial ? 2 : 1;
        // handle_state guards a plain field as it guards one in state { ... }.
        // Ordinary actors with plain fields belong to the general frontend.
        bool plain = serial && tokens.Count > i + 3 && tokens[i + 3].Text == "let";
        bool counter = tokens.Count > i + 3 && (plain || tokens[i + 3].Text == "state") &&
            tokens.Any(token => token.Text == "ActorMail");
        if (tokens.Count < i + 7 || tokens[0].Text != "define" ||
            tokens[i].Text != "actor" || tokens[i + 2].Text != "as" ||
            !counter && (tokens[i + 3].Text != "receive" || tokens[i + 4].Text != "(" ||
            tokens[i + 5].Text != "ActorMail")) return null;

        var r = new CounterMainReader(tokens, counter ? 4097 : 2049);
        void Expect(params string[] words)
        {
            foreach (var word in words) r.Expect(word);
        }
        string Binding()
        {
            string name = r.Identifier();
            if ((counter && name is "state" or "critical") || name is "self" or "stdio" or "await" or "spawn" or "val" or "const" or "let"
                or "actor" or "serial" or "define" or "as" or "end" or "return" or "receive"
                or "fnc" or "type" or "private" or "pub" or "async" or "routine" or "main" or "int" or "void" or "ActorMail"
                or "workers" or "supervisor" or "under" or "with" or "cpu" or "gpu" or "quantum" or "true" or "false" or "null" or "handle_state" or "suspends" or "_")
                throw new FormatException("E_ACTOR_LIFECYCLE: reserved binding");
            return name;
        }

        Expect("define");
        if (serial) Expect("serial");
        Expect("actor");
        string actor = Binding();
        Expect("as");
        long Nonnegative()
        {
            long n = r.Number();
            return n >= 0 ? n : throw new FormatException("E_COUNTER_LITERAL");
        }

        long initial = 0, delta = 0;
        if (counter)
        {
            if (!serial) throw new FormatException("E_SERIAL_REQUIRED");
            if (!plain) Expect("state", "{");
            Expect("let", "int");
            string field = Binding();
            RefuseDirectState(tokens, actor, field);
            Expect(plain ? "=" : ":");
            initial = Nonnegative();
            Expect(";");
            if (!plain) Expect("}");
            Expect("receive", "(", "ActorMail", "<", "int", ">");
            string mail = Binding();
            Expect(")", ":", "void", "{", "val");
            string total = Binding();
            Expect("=");
            // self.handle_state(...) and a bare handle_state(...) are one intrinsic.
            if (r.TakeLifecycle("self")) Expect(".");
            Expect("handle_state", "(");
            r.ExpectCriticalWrite();
            Expect("|");
            string scope = Binding();
            if (scope == mail || scope == total || total == mail)
                throw new FormatException("E_COUNTER_BINDING");
            Expect("|", "->", "{", scope, ".", field, "=", scope, ".", field,
                "+", mail, ".", "value", ";", scope, ".", field, ";", "}", ")", ";",
                "self", ".", "send", "(", total, ")", ";", "return", ";", "}", "end");
        }
        else
        {
            Expect("receive", "(", "ActorMail", "<", "int", ">");
            string mail = Binding();
            Expect(")", ":", "void", "{", "self", ".", "send", "(", mail, ".", "value", "+");
            delta = r.Number();
            Expect(")", ";", "self", ".", "end", "(", ")", ";", "return", ";", "}", "end");
        }
        Expect("pub", "async", "routine", "main", "(", ")", ":", "void", "{", "val");
        var names = new HashSet<string>(StringComparer.Ordinal);
        string Local()
        {
            string name = Binding();
            if (!names.Add(name)) throw new FormatException("E_REPLY_BINDING: duplicate binding");
            return name;
        }
        string Spawn()
        {
            string worker = Local();
            Expect("=", "spawn", actor, "(", ")");
            if (r.TakeLifecycle("under")) Expect("workers");
            else if (r.TakeLifecycle("with")) Expect("{", "supervisor", "=", "workers", ";", "}");
            else throw new FormatException("E_SUPERVISOR_REQUIRED: explicit workers supervisor required");
            Expect(";", "await", worker, ".", "get_ready", "(", ")", ";");
            return worker;
        }
        string ReadOutput(string worker)
        {
            Expect(")", ";", "val");
            string name = Local();
            Expect("=", "(", "await", worker, ".", "outputs", ".", "next", "(", ")", ")",
                ".", "value", ".", "unwrap", "(", ")", ";");
            return name;
        }
        string first = Spawn();
        if (counter)
        {
            long checkedTotal = initial;
            var amounts = new List<long>();
            do
            {
                if (amounts.Count == 64) throw new FormatException("E_COUNTER_LIMIT");
                Expect(first, ".", "send", "(");
                long amount = Nonnegative();
                if (amount > long.MaxValue - checkedTotal) throw new FormatException("E_OVERFLOW");
                checkedTotal += amount;
                amounts.Add(amount);
                string result = ReadOutput(first);
                Expect("stdio", ".", "stdout", ".", "write", "(", result, ".", "value", ")", ";");
            } while (!r.TakeStop());
            Expect(first, ";", "await", first, ".", "get_done", "(", ")", ";", "return", ";", "}");
            r.Done();
            return $$"""
            using System;
            using System.Globalization;
            using System.Threading.Tasks;
            using Ores.Net.Runtime;

            public static class ActorLifecycleProgram
            {
                static void Trace(string step)
                {
            #if ATTO_LIFECYCLE_TRACE
                    Console.Error.WriteLine(step);
            #endif
                }

                {{WorkerAdmission}}

                public static async Task<int> Main()
                {
                    if (!Admit(1)) return 1;
                    await Run();
                    return 0;
                }

                static Task Run() => OresVmHost.RunSerialCounterAsync(
                    "{{actor}}", {{Literal(initial)}}, [{{string.Join(", ", amounts.Select(Literal))}}],
                    static reply => Console.Write(reply.ToString(CultureInfo.InvariantCulture)), Trace);
            }
            """;
        }
        string? second = r.TakeLifecycle("val") ? Spawn() : null;
        Expect(first, ".", "send", "(");
        long input = r.Number();
        string reply = ReadOutput(first);
        if (second is not null)
        {
            Expect(second, ".", "send", "(");
            if (!r.TakeLifecycle(reply))
                throw new FormatException("E_REPLY_BINDING: forward the first actor's reply");
            Expect(".", "value");
            reply = ReadOutput(second);
        }
        Expect("stdio", ".", "stdout", ".", "write", "(", reply, ".", "value", ")", ";");
        Expect("await", first, ".", "get_done", "(", ")", ";");
        if (second is not null) Expect("await", second, ".", "get_done", "(", ")", ";");
        Expect("return", ";", "}");
        r.Done();
        // Reject impossible replies before either actor is admitted. The emitted
        // handler still computes checked results from real mailbox payloads.
        try
        {
            long intermediate = checked(input + delta);
            if (second is not null) _ = checked(intermediate + delta);
        }
        catch (OverflowException e)
        {
            throw new FormatException("E_OVERFLOW: checked i64 reply overflow", e);
        }

        static string Literal(long n) => n == long.MinValue ? "long.MinValue" :
            n.ToString(CultureInfo.InvariantCulture) + "L";
        return $$"""
        using System;
        using System.Globalization;
        using System.Threading.Tasks;
        using Ores.Net.Runtime;

        public static class ActorLifecycleProgram
        {
            static void Trace(string step)
            {
        #if ATTO_LIFECYCLE_TRACE
                Console.Error.WriteLine(step);
        #endif
            }

            {{WorkerAdmission}}

            public static async Task<int> Main()
            {
                if (!Admit({{(second is null ? "1" : "2")}})) return 1;
                await Run();
                return 0;
            }

            static Task Run() => OresVmHost.RunUnderWorkersAsync(
                "{{actor}}", {{(serial ? "true" : "false")}}, {{Literal(input)}},
                static value => checked(value + {{Literal(delta)}}),
                static reply => Console.Write(reply.ToString(CultureInfo.InvariantCulture)), Trace,
                forwardToSibling: {{(second is null ? "false" : "true")}});
        }
        """;
    }
}
