using Ores.Net.Compiler;

/// <summary>The scalar actor profile and its migration blocks, on the .atto files every backend shares.</summary>
internal static class ActorScalarSourceTests
{
    private static readonly string Root = Path.Combine(AppContext.BaseDirectory, "actor-migration-v1");

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("scalar actor source: " + label);
    }

    private static VerifiedScalarActor Shared(string name) =>
        OresParser.InspectScalarActor(File.ReadAllText(Path.Combine(Root, name + ".atto")));

    private static void Refuses(string source, string expected, string label)
    {
        try { ActorGenerationSourceEmitter.EmitCSharp(OresParser.InspectScalarActor(source), "X"); }
        catch (FormatException e)
        {
            Require(e.Message.Contains(expected, StringComparison.Ordinal), $"{label}: {e.Message}");
            return;
        }
        throw new Exception($"scalar actor source: accepted {label}");
    }

    private static string Actor(string receive, string start = "", string fields = "let int a = 0; let int b = 0;") =>
        $"define actor C as state {{ {fields} }} on_start(): void {{ {start} return; }} " +
        $"receive(ActorMail<int> mail): void {{ {receive} return; }} end";

    public static void Run()
    {
        foreach (var (name, label) in new[] { ("v1", "M1"), ("v2", "M2"), ("v3-one-way", "M3"), ("v5-on-start", "M5") })
        {
            var golden = File.ReadAllText(Path.Combine(Root, $"Counter_{label}.g.cs"));
            Require(ActorGenerationSourceEmitter.EmitCSharp(Shared(name), label) ==
                golden.Replace("\r\n", "\n", StringComparison.Ordinal), $"linked {label} differs from {name}.atto; re-emit it");
        }

        var refused = Directory.GetFiles(Path.Combine(Root, "refused"), "*.atto");
        Require(refused.Length == 19, $"{refused.Length} refused files");
        foreach (var file in refused)
        {
            var source = File.ReadAllText(file);
            Refuses(source, source.Split('\n')[0].Replace("// expect: ", "", StringComparison.Ordinal).TrimEnd(),
                Path.GetFileName(file));
        }

        foreach (var (older, newer) in new[] { ("v1", "v2"), ("v2", "v1"), ("v1", "v3-one-way"), ("v1", "v5-on-start"), ("v2", "v5-on-start") })
            Require(ActorUpgradeCheckV1.Refusals(Shared(older), Shared(newer)).Count == 0, $"{older} to {newer}");
        foreach (var (older, newer) in new[] { ("v2", "v3-one-way"), ("v3-one-way", "v2"), ("v5-on-start", "v2") })
        {
            var reasons = ActorUpgradeCheckV1.Refusals(Shared(older), Shared(newer));
            Require(reasons.Count != 0 && reasons[0].StartsWith("E_UPGRADE_MIGRATE_MISSING: ", StringComparison.Ordinal) &&
                reasons[0].EndsWith("no 'upgrade from' block names exactly the previous fields", StringComparison.Ordinal),
                $"{older} to {newer}: {string.Join("; ", reasons)}");
        }
        // HU03: a new field with nothing to start from, for the two reasons there are.
        var one = OresParser.InspectScalarActor(Actor("self.send(1);", fields: "let int a = 0;"));
        foreach (var (field, reason) in new[] { ("let int b;", "has no literal initializer"), ("let int b = 1;", "is set by on_start") })
        {
            var next = OresParser.InspectScalarActor(Actor("self.send(1);",
                "self.handle_state(critical-write |s| -> { s.b = 2; });", "let int a = 0; " + field));
            Require(ActorUpgradeCheckV1.Refusals(one, next) is [var only] &&
                only.StartsWith("E_UPGRADE_FIELD_UNSOURCED: actor C: new field 'b' " + reason, StringComparison.Ordinal), reason);
        }

        const string Write = "self.handle_state(critical-write |s| -> { s.a = mail.value; }); ";
        foreach (var (receive, start, expected) in new[]
        {
            ("self.a = 1;", "", "E_SEALED: actor state 'a'"),
            ("", "self.a = 1;", "E_SEALED: actor state 'a'"),
            ("self.send(self.a);", "", "E_SEALED: actor state 'a'"),
            ("self.handle_state(critical-write |s| -> { s.a = self.b; });", "", "actor state guard may not use self"),
            ("self.handle_state(critical-write |s| -> { s.c = 1; });", "", "unknown actor field 'c'"),
            ("self.handle_state(critical-read |s| -> { s.a = 1; });", "", "expected 'critical-write'"),
            ("self.handle_state(critical - write |s| -> { s.a = 1; });", "", "expected 'critical-write'"),
            ("self.handle_state(critical-write |s| -> { s.a = s.b / 2; });", "", "use Integer.div_trunc"),
            ("self.handle_state(critical-write |s| -> { s.a = s.b eq 2; });", "", "has type bool but expected int"),
            ("self.handle_state(critical-write |s| -> { s.a = if s.b then 1 else 2 fi; });", "", "has type int but expected bool"),
            ("self.handle_state(critical-write |s| -> { s.a = 9223372036854775808; });", "", "expected an int literal"),
            ("self.handle_state(critical-write |s| -> { s.a = " + new string('(', 40) + "1" + new string(')', 40) + "; });", "", "nested too deeply"),
            ("self.handle_state(critical-write |s| -> { s.a = 0" + string.Concat(Enumerable.Repeat(" + 1", 300)) + "; });", "", "too large"),
            (Write + "self.send(mail.value);", "self.handle_state(critical-write |s| -> { s.a = mail.value; });", "unknown name 'mail'"),
            ("self.send(1);", "self.handle_state(critical-write |s| -> { s.a = Integer.div_trunc(1, s.b); });", "on_start cannot compute 'a'"),
        }) Refuses(Actor(receive, start), expected, receive + start);
        Refuses(Actor("self.handle_state(critical-write |s| -> { s.a = 1; });", fields: "val int a = 0;"), "cannot be reassigned", "val field");
        Refuses(Actor("self.send(1);", fields: "let int a;"), "needs a literal", "a field nothing sets");

        // A hook that declares its state effects declares every guard kind it uses.
        const string Both = "self.handle_state(critical-write |s| -> { s.a = 4; }); self.send(self.handle_state(critical-read |s| -> s.a));";
        string Declares(string start, string receive) => Actor(Both, "self.handle_state(critical-write |s| -> { s.a = 1; });")
            .Replace("on_start(): void", "on_start(): void " + start, StringComparison.Ordinal)
            .Replace("mail): void", "mail): void " + receive, StringComparison.Ordinal);
        foreach (var (start, receive) in new[] { ("using state.write", ""), ("using state.read, state.write", "using state.write, state.read") })
            _ = OresParser.InspectScalarActor(Declares(start, receive));
        foreach (var (start, receive, expected) in new[]
        {
            ("using state.read", "", "E_STATE_EFFECT: on_start uses critical-write and must declare 'using state.write'"),
            ("", "using state.write", "E_STATE_EFFECT: receive uses critical-read and must declare 'using state.read'"),
            ("using state.write, state.write", "", "duplicate function effect 'state.write'"),
            ("using state.own", "", "unknown function effect 'state.own'"),
        }) Refuses(Declares(start, receive), expected, start + receive);

        // Constants reach C# through calls, so arithmetic that fails is still compiled, and fails at run time.
        var edges = ActorGenerationSourceEmitter.EmitCSharp(OresParser.InspectScalarActor(Actor(
            "self.handle_state(critical-write |s| -> { s.a = -9223372036854775808; s.b = if not (s.a < -1) || 1 eq 1 then -(3) else 4 fi; }); " +
            "self.send(self.handle_state(critical-read |s| -> Integer.mod(s.a, 7)) + 1);",
            "self.handle_state(critical-write |s| -> { s.b = Integer.bit_xor(5, 1) * 2 - 1; });")), "X");
        foreach (var part in new[] { "f0 = long.MinValue;", "f1 = (((!(f0 < (-1L))) || (1L == 1L)) ? Int64.Neg(3L) : 4L);",
            "long reply = Int64.Add(Int64.Mod(f0, 7L), 1L);", "Int64Default: 7L" })
            Require(edges.Contains(part, StringComparison.Ordinal), $"missing {part} in\n{edges}");

        ActorMigrationBlockChecks.Run();
        Console.WriteLine("PASS ActorScalarSourceTests");
    }
}
