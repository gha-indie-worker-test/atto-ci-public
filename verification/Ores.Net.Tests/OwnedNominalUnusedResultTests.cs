using Ores.Net.Compiler;

/// <summary>A statement may not drop a Result: nobody would see the error.</summary>
internal static class OwnedNominalUnusedResultTests
{
    private static string Guest(string body) => $$"""
        fnc risky(int value): Result<int, String> {
          if value > 3 do return Err("too big"); fi
          return Ok(value);
        }
        fnc plain(int value): int { return value; }
        fnc maybe(int value): Option<int> { return Some(value); }
        pub fnc main(): int { {{body}} return 42; }
        """;

    internal static void Run()
    {
        foreach (string body in new[]
        {
            "risky(3).unwrap();", "risky(5).is_err();", "val kept = risky(5); if kept.is_ok() do return 1; fi",
            "match risky(5) over on Ok(v) -> { return v; } on Err(e) -> { plain(1); } end",
            "plain(1);", "maybe(1);"
        })
            OresStructuredParser.EmitOwnedNominalCSharp(Guest(body));
        foreach (string body in new[] { "risky(5);", "if plain(1) == 1 do risky(5); fi" })
        {
            try { OresStructuredParser.EmitOwnedNominalCSharp(Guest(body)); }
            catch (FormatException e) when (e.Message.Contains("E_UNUSED: a Result must be used", StringComparison.Ordinal)) { continue; }
            throw new Exception("a dropped Result was accepted: " + body);
        }
        // A reply is a send: nobody has to look at its answer.
        OresStructuredParser.EmitOwnedNominalCSharp("""
            define class Ask implements UnaryRequest<Answer> as pub let int n = 1; end
            define class Answer as pub let int n = 1; end
            define serial actor Teller receives Ask sends Answer as
              state { let int seen = 0; }
              receive(ActorMail<Ask> mail): void using state.read, state.write { mail.respond_with(new Answer()); }
            end
            pub fnc main(): int { return 42; }
            """);
        Console.WriteLine("PASS .NET refuses a dropped Result");
    }
}
