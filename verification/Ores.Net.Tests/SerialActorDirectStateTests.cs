using Ores.Net.Compiler;

/// <summary>
/// A serial actor handles one message at a time, so its plain fields may be
/// named directly. Every other actor, and every state { ... } field, needs
/// handle_state.
/// </summary>
internal static class SerialActorDirectStateTests
{
    private const string Main = """

        pub async routine main(): void {
          val worker = spawn Counter() under workers;
          await worker.get_ready();
          worker.send(4);
          val first = (await worker.outputs.next()).value.unwrap();
          stdio.stdout.write(first.value);
          stop worker;
          await worker.get_done();
          return;
        }
        """;

    private const string Direct = """
        define serial actor Counter as
          let int count = 3;
          receive(ActorMail<int> mail): void {
            self.count += mail.value;
            self.send(self.count);
            return;
          }
        end
        """ + Main;

    private const string Guarded = """
        define serial actor Counter as
          state { let int count: 3; }
          receive(ActorMail<int> mail): void {
            val total = handle_state(critical-write |s| -> {
              s.count = s.count + mail.value;
              s.count;
            });
            self.send(total);
            return;
          }
        end
        """ + Main;

    public static void Run()
    {
        string expected = OresParser.TryEmitActorLifecycle(Guarded)
            ?? throw new Exception("serial actor: guarded form not recognised");
        foreach (var source in new[]
        {
            Direct,
            Direct.Replace("self.count += mail.value", "self.count = self.count + mail.value"),
        })
            if (OresParser.TryEmitActorLifecycle(source) != expected)
                throw new Exception("serial actor: direct and guarded forms emit different programs");

        int refused = 0;
        foreach (var (before, after) in new[]
        {
            ("serial actor", "actor"),                       // may handle several messages at once
            ("let int count = 3;", "state { let int count: 3; }"), // sealed in any actor
            ("self.count += mail", "self.other += mail"),
            ("self.count += mail", "self.count + = mail"),
            ("self.count += mail", "count += mail"),
            ("send(self.count)", "send(count)"),
            ("send(self.count)", "send(self.other)"),
            ("mail.value;", "mail;"),
        })
        {
            if (Direct.Split(before).Length != 2) throw new Exception("serial actor: bad case " + before);
            string source = Direct.Replace(before, after);
            try
            {
                // The CLI falls through to the general frontend when this profile declines.
                if (OresParser.TryEmitActorLifecycle(source) is null) OresParser.Parse(source);
            }
            catch (FormatException) { refused++; continue; }
            throw new Exception($"serial actor: accepted '{after}'");
        }
        Console.WriteLine($"PASS SerialActorDirectStateTests equal=2 refused={refused}");
    }
}
