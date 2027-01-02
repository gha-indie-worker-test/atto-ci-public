using Ores.Net.Compiler;

/// <summary>
/// Which <c>upgrade from</c> and <c>downgrade to</c> blocks a general actor may have.
/// The cases are those of the Cranelift compiler (nominal_migration_test.rs).
/// `ci/test-general-actor-upgrade.sh` runs accepted blocks on live actors.
/// </summary>
internal static class GeneralActorMigrationBlockTests
{
    private const string State = """let String label = "none"; let int total = 0; let bool open = true;""";
    private const string Full = "int count, String label, bool open";

    private static string Program(string state, string blocks) => $$"""
        define enum Mode { Idle, Busy }
        define enum Shape { Dot, Named { name: String, size: int } }
        define enum Link { Nobody, To { sink: ActorRef<Sink>, tries: int } }
        define actor Sink as
          receive(ActorMail<int> mail): void { return; }
        end
        define actor Store as
          {{(state.StartsWith("state {") ? state : "state { " + state + " }")}}
          {{blocks}}
          receive(ActorMail<String> mail): void using state.read, state.write { return; }
        end
        fnc helper(int value) -> int { return value; }
        fnc same<T>(T value): T { return value; }
        susp fnc later(int value): int { await process.sleep_async(1); return value; }
        susp fnc ready(): bool { return true; }
        pub susp fnc main(): int { return 0; }
        """;

    private static int accepted, refused;

    private static string Accepted(string state, string blocks)
    {
        accepted++;
        try { return OresStructuredParser.EmitOwnedNominalCSharp(Program(state, blocks)); }
        catch (FormatException failure) { throw new Exception($"refused: {blocks}: {failure.Message}"); }
    }

    private static void Refused(string state, string blocks, string expected)
    {
        refused++;
        try { OresStructuredParser.EmitOwnedNominalCSharp(Program(state, blocks)); }
        catch (FormatException failure)
        {
            if (failure.Message.Contains(expected, StringComparison.Ordinal)) return;
            throw new Exception($"{blocks}: expected {expected}, got {failure.Message}");
        }
        throw new Exception("accepted: " + blocks);
    }

    private static void Writes(string code, params string[] lines)
    {
        foreach (string line in lines)
            if (!code.Contains(line, StringComparison.Ordinal)) throw new Exception($"no '{line}' in the generated block");
    }

    internal static void Run()
    {
        // The header is in the order that the older program stored.
        Writes(Accepted(State, """
            upgrade from (int count, String title, bool open) as |old, s| -> {
              s.label = old.title + "!";
              s.total = if old.open then Integer.div_trunc(old.count, 2) else -old.count fi;
            }
            """), "built[2] = values[2];");
        Writes(Accepted(State, """
            downgrade to (bool open, String title) as |cur, s| -> { s.title = cur.label; drop! cur.total; }
            """), "built[0] = values[2];");
        Writes(Accepted("""
            state { let Mode mode = Mode.Idle; let Shape shape = Shape.Dot; let ActorRef<Sink> sink; }
            init(ActorRef<Sink> to): void using state.write {
              self.handle_state(critical-write |s| -> { s.sink = to; }); return;
            }
            """, """
            upgrade from (int size, Shape shape, bool busy, ActorRef<Sink> sink) as |old, s| -> {
              s.mode = if old.busy then Mode.Busy else Mode.Idle fi;
              drop! old.size;
            }
            upgrade from (Mode mode, String name, ActorRef<Sink> sink) as |old, s| -> {
              s.shape = Shape.Named { name: old.name, size: match old.mode over on Mode.Idle -> 0, on Mode.Busy -> 1 end };
            }
            """), "built[1] = values[1];", "built[2] = values[3];", "built[2] = values[2];");

        // An ActorRef moves into an enum, and from one enum to another.
        Accepted("let Link link = Link.Nobody;", """
            upgrade from (ActorRef<Sink> sink, int tries) as |old, s| -> {
              s.link = Link.To { sink: old.sink, tries: old.tries };
            }
            """);
        Accepted("let Link link = Link.Nobody; let int tries = 0;", """
            upgrade from (Link link) as |old, s| -> {
              s.tries = match old.link over on Link.Nobody -> 0, on Link.To { sink, tries } -> tries end;
            }
            """);

        // An Option is carried as it is, made from a value, and taken apart. Every read is a new one.
        const string Held = "let Option<int> held = None; let Option<ActorRef<Sink>> sink = None; let int total = 0;";
        Writes(Accepted(Held, """
            upgrade from (int total, Option<ActorRef<Sink>> sink, int count) as |old, s| -> { s.held = Some(old.count); }
            """), "built[1] = values[1];", "built[2] = values[0];");
        Accepted(Held, """
            upgrade from (Option<int> held, ActorRef<Sink> sink) as |old, s| -> {
              s.held = None;
              s.sink = Some(old.sink);
              s.total = match old.held over on Some(v) -> v, on None -> 0 end;
            }
            """);
        Refused(Held, "upgrade from (int count) as |old, s| -> { s.held = Some(helper(old.count)); s.sink = None; }", "E_UPGRADE_MIGRATE_IMPURE");
        // Only the version before it has an Option.
        Accepted("let int total = 0;", """
            upgrade from (Option<int> held) as |old, s| -> { s.total = match old.held over on Some(v) -> v, on None -> 0 end; }
            """);

        // No literal names an actor, and only a general actor has a number to store.
        Refused("let Link link = Link.To { sink: 1, tries: 1 };", "", "NET_NOMINAL_INIT");
        foreach (string actor in new[] { "", "define isolated actor Old receives int as receive(int value): void { return; } end" })
        {
            try { OresStructuredParser.EmitOwnedNominalCSharp(actor + " define enum Link { To { one: ActorRef<Old> } } pub fnc main(): int { return 0; }"); }
            catch (FormatException failure) when (failure.Message.Contains("ActorRef of a general actor", StringComparison.Ordinal)) { continue; }
            throw new Exception("accepted an enum with the address of: " + actor);
        }

        // A literal counts only while no start hook replaces it.
        static string Started(string body) => $$"""
            state { let int total = 0; let int origin = -7; let bool open = true; let String label = "a"; }
            on_start(): void using state.read, state.write { {{body}} return; }
            private reset(): void using state.write {
              self.handle_state(critical-write |s| -> { s.origin = 3; }); return;
            }
            """;
        const string WithoutOrigin = "upgrade from (int total, bool open, String label) as |old, s| -> { }";
        Accepted(Started(""), WithoutOrigin);
        foreach (string body in new[]
        {
            "self.handle_state(critical-write |s| -> { s.origin = 1; });",
            "self.handle_state(critical-write |s| -> { set s.origin <- 1; });",
            "self.handle_state(critical-write |s| -> { if s.open do s.origin = 1; fi });",
            "self.reset();",
        }) Refused(Started(body), WithoutOrigin, "E_UPGRADE_FIELD_UNSOURCED");

        foreach (var (header, body, expected) in new[]
        {
            (Full, "", "E_UPGRADE_FIELD_UNDISPOSED"),
            (Full, "s.total = 1;", "E_UPGRADE_FIELD_UNDISPOSED"),
            (Full, "s.total = old.count; s.total = 1;", "E_UPGRADE_STATE_DUPLICATED"),
            (Full, "drop! old.count; s.total = old.count;", "E_UPGRADE_STATE_DUPLICATED"),
            (Full, "drop! old.count; drop! old.count;", "dropped twice"),
            (Full, "s.total = old.missing;", "unknown actor field"),
            (Full, "s.missing = old.count;", "unknown actor field"),
            (Full, "s.total = s.total + old.count;", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = helper(old.count);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = process.unix_ms();", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = old.label.length();", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = self.total;", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = old;", "E_UPGRADE_MIGRATE_IMPURE"),
            // A block runs between two turns, so nothing in it may wait.
            (Full, "s.total = await later(old.count);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = if await ready() then old.count else 0 fi;", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "await process.sleep_async(1);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "drop! old.count; await process.sleep_async(1);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = old.count |> helper();", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = (helper)(old.count);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = same<int>(old.count);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = (|int x| -> x)(old.count);", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "process.stdout.write(\"x\");", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = old.count; return;", "E_UPGRADE_MIGRATE_IMPURE"),
            (Full, "s.total = old.label; drop! old.count;", "NET_NOMINAL_TYPE"),
            (Full, "s.total = count;", "NET_NOMINAL_NAME"),
            ("String total, String label, bool open", "", "E_UPGRADE_FIELD_UNDISPOSED"),
            ("int count, int count", "", "duplicate field"),
            ("bool open, int total, String label", "", "own fields"),
            ("int total, String label, Array<int> open", "", "NET_NOMINAL_STATE"),
        }) Refused(State, $"upgrade from ({header}) as |old, s| -> {{ {body} }}", expected);
        // Same name, other type: not carried.
        Accepted(State, "upgrade from (String total, String label, bool open) as |old, s| -> { drop! old.total; }");

        Refused(State, "downgrade to (String label, int total, bool open, int extra) as |cur, s| -> { }", "E_UPGRADE_FIELD_UNSOURCED");
        Refused(State, """
            upgrade from (int a) as |old, s| -> { s.total = old.a; }
            upgrade from (int a) as |old, s| -> { drop! old.a; }
            """, "name the same fields");
        foreach (string binders in new[] { "s, s", "total, s", "a, s", "old, Mode", "self, s", "old, Integer" })
            Refused(State, $"upgrade from (int a) as |{binders}| -> {{ }}", "need names of their own");

        try
        {
            OresStructuredParser.EmitOwnedNominalCSharp("""
                define actor Echo as
                  upgrade from (int count) as |old, s| -> { drop! old.count; }
                  susp receive(ActorMail<String> mail): void {
                    val request = http.claim(mail.value);
                    await request.respond(200, "text/plain", "echo");
                    return;
                  }
                end
                pub susp fnc main(): void { val handler = http.handler("Echo"); return; }
                """);
            throw new Exception("accepted a block on an HTTP actor");
        }
        catch (FormatException failure) when (failure.Message.Contains("only a general actor", StringComparison.Ordinal)) { }

        // The `if` value that blocks use works in ordinary code too.
        foreach (var (body, valid) in new[]
        {
            ("return if 1 < 2 then 3 else 4 fi;", true),
            ("val x = ifnot 1 < 2 then 3 elif 2 < 1 then 5 else 4 fi; return x + 1;", true),
            ("return 1 + unless true then 3 else (if false then 1 else 2 fi) fi;", true),
            ("return if not (1 < 2) then 3 else 4 fi;", true),
            ("return if 1 < 2 then 3 fi;", false),
            ("return if 1 < 2 then 3 else true fi;", false),
            ("return if 1 then 3 else 4 fi;", false),
        })
        {
            bool compiled = true;
            try { OresStructuredParser.EmitOwnedNominalCSharp("pub fnc main(): int { " + body + " }"); }
            catch (FormatException) { compiled = false; }
            if (compiled != valid) throw new Exception($"{(compiled ? "accepted" : "refused")}: {body}");
        }
        LayersAreBounded();
        Console.WriteLine($"PASS GeneralActorMigrationBlockTests accepted={accepted} refused={refused + 1}");
    }

    // Each layer names the one below twice, so 60 layers written out would not fit in memory.
    private static void LayersAreBounded()
    {
        static string Enums(int count) => "define enum E0 { Leaf }\n" + string.Concat(Enumerable.Range(1, count).Select(at =>
            $"define enum E{at} {{ Leaf, Two {{ a: E{at - 1}, b: E{at - 1} }} }}\n"));
        static string Actor(string state) => $$"""
            define actor Keeper as
              state { {{state}} let int total = 0; }
              receive(ActorMail<int> mail): void using state.read, state.write {
                self.handle_state(critical-write |s| -> { set s.total <- s.total + mail.value; });
                return;
              }
            end
            pub routine main(): void { return; }
            """;
        static string Chain(int count) => "define enum E0 { Leaf }\n" + string.Concat(Enumerable.Range(1, count).Select(at =>
            $"define enum E{at} {{ Leaf, One {{ a: E{at - 1} }} }}\n"));
        static string Mail(int count) => "define class C0 as\n  val int v;\n  constructor(int v) { self.v = v; }\nend\n" +
            string.Concat(Enumerable.Range(1, count).Select(at => $$"""
            define class C{{at}} as
              val C{{at - 1}} a;
              val C{{at - 1}} b;
              constructor(mut C{{at - 1}} a, mut C{{at - 1}} b) { self.a = take! a; self.b = take! b; }
            end

            """)) + $"define actor Keeper as\n  receive(ActorMail<C{count}> mail): void {{ return; }}\nend\npub routine main(): void {{ return; }}";
        OresStructuredParser.EmitOwnedNominalCSharp(Enums(9) + Actor("let E9 held = E9.Leaf;"));
        OresStructuredParser.EmitOwnedNominalCSharp(Mail(3));
        foreach (string source in new[]
        {
            Enums(60) + Actor("let E60 held = E60.Leaf;"),
            Enums(60) + "pub fnc main(): int { return 1; }",
            Chain(3000) + "pub fnc main(): int { return 1; }",
            Mail(26),
        })
        {
            var clock = System.Diagnostics.Stopwatch.StartNew();
            try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
            catch (FormatException failure) when (failure.Message.Contains("stores more than 1024 values", StringComparison.Ordinal) ||
                failure.Message.Contains("type definition length", StringComparison.Ordinal))
            {
                if (clock.Elapsed > TimeSpan.FromSeconds(30)) throw new Exception("layered enums took " + clock.Elapsed);
                continue;
            }
            throw new Exception("accepted layered enums: " + source[..60]);
        }
    }
}
