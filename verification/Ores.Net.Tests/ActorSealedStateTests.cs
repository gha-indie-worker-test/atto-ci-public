using Ores.Net.Compiler;

/// <summary>
/// Every actor reaches its state through handle_state, serial ones included,
/// whether a field is plain or declared in state { ... }.
/// </summary>
internal static class ActorSealedStateTests
{
    private const string Main = """

        pub async routine main(): void {
          val worker = spawn Counter() under workers;
          await worker.get_ready();
          worker.send(4);
          val first = (await worker.outputs.next()).value.unwrap();
          stdio.stdout.write(first.value);
          stop! worker;
          await worker.get_done();
          return;
        }
        """;

    private const string Block = """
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

    private const string Guard = """
        val total = handle_state(critical-write |s| -> {
              s.count = s.count + mail.value;
              s.count;
            });
        """;

    private static string Swap(string source, string before, string after)
    {
        if (source.Split(before).Length != 2) throw new Exception("sealed state: bad case " + before);
        return source.Replace(before, after);
    }

    public static void Run()
    {
        string expected = OresParser.TryEmitActorLifecycle(Block)
            ?? throw new Exception("sealed state: state block not recognised");
        string plain = Swap(Block, "state { let int count: 3; }", "let int count = 3;");
        if (OresParser.TryEmitActorLifecycle(plain) != expected)
            throw new Exception("sealed state: a plain field and a state block emit different programs");

        // Only `stop!` is reserved.
        if (OresParser.TryEmitActorLifecycle(Block.Replace("worker.", "stop.")
                .Replace("val worker ", "val stop ").Replace("stop! worker;", "stop! stop;")) is null)
            throw new Exception("sealed state: an actor named stop was not recognised");
        try
        {
            OresParser.TryEmitActorLifecycle(Swap(Block, "stop! worker;", "stop worker;"));
            throw new Exception("sealed state: stop without its bang was accepted");
        }
        catch (FormatException error) when (error.Message.Contains("E_STOP_REQUIRES_BANG") &&
            error.Message.Contains("'stop! worker'")) { }
        foreach (string source in new[] { Block, plain })
        {
            if (OresParser.TryEmitActorLifecycle(Swap(source, "= handle_state(", "= self.handle_state(")) != expected)
                throw new Exception("sealed state: self.handle_state and handle_state emit different programs");
        }

        int refused = 0;
        foreach (string source in new[] { Block, plain })
        {
            foreach (string direct in new[]
            {
                Swap(source, Guard, "self.count += mail.value;"),
                Swap(Swap(source, Guard, "self.count = self.count + mail.value;"), "send(total)", "send(self.count)"),
                Swap(source, "send(total)", "send(self.count)"),
                Swap(source, Guard, "val total = self.count;"),
            })
            {
                try { OresParser.TryEmitActorLifecycle(direct); }
                catch (FormatException error) when (error.Message.Contains("E_SEALED") &&
                    error.Message.Contains("'count'") && error.Message.Contains("handle_state"))
                { refused++; }
                // An ordinary actor belongs to the general frontend.
                try
                {
                    string ordinary = Swap(direct, "serial actor", "actor");
                    if (OresParser.TryEmitActorLifecycle(ordinary) is null) OresParser.Parse(ordinary);
                }
                catch (FormatException) { refused++; }
            }
            foreach (var (before, after) in new[]
            {
                ("send(total)", "send(count)"),
                ("s.count = s.count +", "s.other = s.count +"),
                ("mail.value;", "mail;"),
                // Only the actor's own intrinsic guards its state.
                ("= handle_state(", "= imports::handle_state("),
                ("= handle_state(", "= mail.handle_state("),
            })
            {
                string other = Swap(source, before, after);
                try { if (OresParser.TryEmitActorLifecycle(other) is null) OresParser.Parse(other); }
                catch (FormatException) { refused++; }
            }
        }
        if (refused != 26) throw new Exception($"sealed state: refused {refused} of 26 programs");
        Console.WriteLine($"PASS ActorSealedStateTests equal=4 refused={refused}");
    }
}
