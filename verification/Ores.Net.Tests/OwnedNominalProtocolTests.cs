using Ores.Net.Compiler;

/// <summary>`define protocol P` and `define actor A implements P` (atto-spec
/// language/actor-protocol-typestate-v1): what one program file cannot show.
/// fixtures/protocol-actors-v1 has the programs that every compiler runs or refuses.</summary>
internal static class OwnedNominalProtocolTests
{
    private const string Opening = """
        define protocol Opening as
          initial Shut
          state Shut as
            on Open -> Wide replies int
          end
          terminal state Wide
        end
        define class Open implements UnaryRequest<int> as pub val int by; end

        """;

    private const string Door = Opening + """
        pub define actor Door implements Opening as
          receive(ActorMail<Open> mail): void {
            mail.respond_with(mail.value.by).unwrap();
          }
        end
        pub susp fnc pass(int by): Result<int, RequestError> {
          val shut = await spawn Door();
          val (answer, wide) = (await shut.call(new Open(by)))?;
          wide.complete_protocol();
          return Ok(answer);
        }

        """;

    private const string UsesPass = "pub susp fnc main(): int { val got = await pass(42); return got.unwrap(); }";

    private static readonly List<string> failures = [];

    private static string Emit(string main, string? door = null)
    {
        string folder = Directory.CreateTempSubdirectory("atto-protocol-").FullName;
        try
        {
            string file = Path.Combine(folder, "main.atto");
            File.WriteAllText(file, main);
            if (door is not null) File.WriteAllText(Path.Combine(folder, "door.atto"), door);
            return OresStructuredParser.EmitOwnedNominalModules(file, [folder]).CSharp;
        }
        finally { Directory.Delete(folder, recursive: true); }
    }

    private static void Accept(string main, string? door = null)
    {
        try { Emit(main, door); }
        catch (FormatException failure) { failures.Add($"Refused: {failure.Message}\n{main}"); }
    }

    private static void Reject(string reason, string main, string? door = null)
    {
        try { Emit(main, door); }
        catch (FormatException failure) when (failure.Message.Contains(reason, StringComparison.Ordinal)) { return; }
        catch (FormatException failure) { failures.Add($"Expected {reason}, found {failure.Message}\n{main}"); return; }
        failures.Add($"Expected {reason}, but this compiled:\n{main}");
    }

    private static string Guest(string body) => Door + $"pub susp fnc main(): int {{ {body} }}";

    internal static void Run()
    {
        Accept(Door + UsesPass);
        // Another file uses the functions of the protocol's file, and cannot spawn the actor.
        Accept("import fnc pass from \"./door.atto\";\n" + UsesPass, Door);
        Reject("E_PROTOCOL_SPAWN", "import module doors from \"./door.atto\";\npub susp fnc main(): int { val door = await spawn doors.Door(); return 42; }", "define pub module doors as\n" + Door + "end\n");
        // The same inside a module, and next to one.
        Accept("define module doors as\n" + Door + "end\npub susp fnc main(): int { val got = await doors.pass(42); return got.unwrap(); }");
        Reject("E_PROTOCOL_SPAWN", "define module doors as\n" + Door + "end\npub susp fnc main(): int { val door = await spawn doors.Door(); return 42; }");

        // A program cannot write the generated names, or take the reference out of a handle.
        Reject("Invalid character", Guest("val door = await Door$start(); return 42;"));
        Reject("NET_NOMINAL_", Guest("val door = await Door\u01c0\u01c0start(); return 42;"));
        Reject("E_TYPE: a protocol handle has", Guest("val shut = await spawn Door(); val got = await shut.request(new Open(1)); shut.abort_protocol(); return 42;"));
        Reject("stop! requires a typed actor reference", Guest("val shut = await spawn Door(); stop! shut; return 42;"));
        Reject("NET_NOMINAL_TYPE", Guest("val ActorRef<Door> shut = await spawn Door(); return 42;"));
        Reject("E_PROTOCOL_SPAWN", Guest("val shut = await spawn Door() with { supervisor = workers; }; shut.abort_protocol(); return 42;"));

        // The values of `init`, in both spellings of a parameter.
        foreach (string formals in new[] { "int base, String name", "base: int, name: String" })
            Accept(Opening + $$"""
                define actor Door implements Opening as
                  state { let int base = 0; let String name = ""; }
                  init({{formals}}): void using state.write { self.handle_state(critical-write |s| -> { s.base = base; s.name = name; }); return; }
                  receive(ActorMail<Open> mail): void using state.read {
                    val base = self.handle_state(critical-read |s| -> s.base);
                    mail.respond_with(base).unwrap();
                  }
                end
                pub susp fnc main(): int { val shut = await spawn Door(1, "front"); shut.abort_protocol(); return 42; }
                """);

        // The actor: its kind, its contract and its handler.
        foreach (string kind in new[] { "isolated", "unary", "durable", "persistent" })
            Reject("E_TYPE: an actor with a protocol is", Door.Replace("define actor", $"define {kind} actor") + UsesPass);
        foreach (string kind in new[] { "serial", "shared" })
            Accept(Door.Replace("define actor", $"define {kind} actor") + UsesPass);
        Reject("the protocol already says", Door.Replace("implements Opening as\n  receive", "implements Opening receives Open sends int as\n  receive") + UsesPass);
        Reject("exactly the messages of Opening", Door.Replace("ActorMail<Open>", "ActorMail<Shove>") +
            "define class Shove implements UnaryRequest<int> as pub val int by; end\n" + UsesPass);

        // A handle has an owner that finishes it, also where an error or a loan is involved.
        foreach (string body in new[]
        {
            "val shut = await spawn Door(); if (await shut.call(new Open(1))).is_ok() do return 1; fi return 42;",
            "val shut = await spawn Door(); val open = (await shut.call(new Open(1))).is_err(); return 42;",
            "val t = task<int> { val shut = await spawn Door(); return 1; }; return await t;",
            "task scope { val shut = await spawn Door(); } return 42;",
            "val shut = await spawn Door(); val pair = (take! shut, 1); return 42;",
            "val shut = await spawn Door(); val _ = take! shut; return 42;",
            "spawn Door(); return 42;",
            "val later = spawn Door(); return 42;"
        })
            Reject("E_PROTOCOL_", Guest(body));
        foreach (string body in new[]
        {
            "val later = spawn Door(); val shut = await later; shut.abort_protocol(); return 42;",
            "val shut = await spawn Door(); val got = await shut.call(new Open(1)); do match take! got over on Ok(s) -> { val (by, wide) = take! s; wide.complete_protocol(); } on Err(e) -> { return 1; } end return 42;",
            "val t = task<int> { val shut = await spawn Door(); shut.abort_protocol(); return 1; }; return await t;",
            "val shut = await spawn Door(); val message = new Open(1); val (by, wide) = (await shut.call(take! message)).unwrap(); wide.complete_protocol(); return by;"
        })
            Accept(Guest(body));

        // Limits, and the words outside a protocol.
        string states = string.Concat(Enumerable.Range(0, 64).Select(at => $"state S{at} as on Open -> {(at == 63 ? "Wide" : "S" + (at + 1))} replies int end\n"));
        Reject("E_PROTOCOL_BUDGET", Door.Replace("initial Shut", "initial S0").Replace("state Shut as\n    on Open -> Wide replies int\n  end", states) + UsesPass);
        Accept("""
            define class Phone as pub val int call; end
            fnc call(int n): int { return n; }
            pub fnc main(): int { val protocol = new Phone(2); return call(40) + protocol.call; }
            """);
        if (failures.Count != 0) throw new Exception(string.Join("\n\n", failures));
        Console.WriteLine("PROTOCOL_ACTORS_PASS");
    }
}
