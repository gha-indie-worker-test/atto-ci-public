using System.Text.Json;
using Ores.Net.Compiler;
using Ores.Net.Runtime.EventSourcing;
using static Atto.Generated.EventSourced_Names;

/// <summary>
/// Which event-sourced actors are accepted, and what is stored about them. Running them needs
/// the C++ runtime: see .github/workflows/event-sourced-actors.yml.
/// </summary>
internal static class EventSourcedActorTests
{
    // The other compilers' lexer has no hex integers and no line breaks inside strings, so these are refused.
    private static readonly string[] OnlyInJava = ["i_hex", "t_multi"];

    private static string? Refusal(string source)
    {
        try { _ = EventSourcedActorEmitter.EmitCSharp(EventSourcedActor.Parse(source)); }
        catch (FormatException refused) { return refused.Message; }
        return null;
    }

    public static void Run()
    {
        var root = Path.Combine(AppContext.BaseDirectory, "event-sourced-actor-v1");
        string Fixture(string name) => File.ReadAllText(Path.Combine(root, name));

        int accepted = 0, refused = 0;
        using var programs = JsonDocument.Parse(Fixture("syntax.json"));
        foreach (var program in programs.RootElement.EnumerateArray())
        {
            var (name, source) = (program.GetProperty("name").GetString()!, program.GetProperty("source").GetString()!);
            // Most of these programs are older than the rule that the file names its namespace.
            var refusal = Refusal(source.StartsWith("use ", StringComparison.Ordinal) ? source : "use namespace demo;\n" + source);
            if (refusal is null != (program.GetProperty("java").GetBoolean() && !OnlyInJava.Contains(name)))
                throw new Exception($"event-sourced actor {name}: {refusal ?? "accepted"}");
            if (refusal is not null && !refusal.StartsWith("E_EVENT_SOURCED_ACTOR: ", StringComparison.Ordinal) && !refusal.StartsWith("E_CONST_OVERFLOW: ", StringComparison.Ordinal))
                throw new Exception($"event-sourced actor {name}: no error code in '{refusal}'");
            if (refusal is null) accepted++; else refused++;
        }
        if (accepted < 100 || refused < 100) throw new Exception("event-sourced actors: programs are missing");

        // Stored data names these types and rules. If this fails, existing actors are at risk.
        var bank = EventSourcedActor.Parse(Fixture("publishing_account.atto"));
        Equal(bank.StoredType, "BankAccount.account");
        Equal(bank.Types[bank.State].Text, "record\nbalance:int,owner:string\n");
        Equal(bank.Types[bank.Event].Text, "enum\nOpened{owner:string}\nDeposited{amount:int}\nWithdrawn{amount:int}\n");
        Equal(Convert.ToHexStringLower(EventSourcedActorEmitter.ReplayRules(bank)), "58c7d3ae3b503f1d80c30279acf14a603888cd6204fd3d9dae3b9145622e3e17");

        const string counter = """
            use namespace demo.count;
            define enum Ev { Added { amount: int } }
            define durable actor Counter implements EventSourced<int, int, Ev> as
              state { let int total = 0; }
              pure decide(int total, int change): Result<Array<Ev>, string> { return Ok([Ev.Added({ amount: change })]); }
              pure apply_event(int total, Ev event): int { return match event over on Ev.Added { amount } -> total + amount; end; }
            end
            """;
        string Rules(string source) => Convert.ToHexString(EventSourcedActorEmitter.ReplayRules(EventSourcedActor.Parse(source)));
        // Only what replay depends on changes the rules.
        Equal(Rules(counter.Replace("total", "sum", StringComparison.Ordinal).Replace("change", "by", StringComparison.Ordinal)), Rules(counter));
        Equal(Rules(counter.Replace("[Ev.Added({ amount: change })]", "[]", StringComparison.Ordinal)), Rules(counter));
        foreach (var (from, to) in new[] { ("total + amount", "amount + total"), ("total = 0", "total = 1"), ("{ amount: int }", "{ amount: int }, Other"), ("Added", "Put") })
        {
            var changed = counter.Replace(from, to, StringComparison.Ordinal);
            if (to.EndsWith("Other", StringComparison.Ordinal)) changed = changed.Replace("amount;", "amount; default -> 0;", StringComparison.Ordinal);
            if (Rules(changed) == Rules(counter)) throw new Exception($"event-sourced actors: the rules ignore '{to}'");
        }
        // Stored order is by the text `name:type`, where `line1:` comes before `line:`.
        var address = counter.Replace("define enum", "define record Address as string line; string line1; end\ndefine enum", StringComparison.Ordinal);
        Equal(EventSourcedActor.Parse(address).Types.Single(type => type.Name == "Address").Text, "record\nline1:string,line:string\n");
        // The two halves of an operator must touch.
        string Decides(string condition) => counter.Replace("{ return Ok(", "{ if (" + condition + ") { return Ok([]); } return Ok(", StringComparison.Ordinal);
        foreach (var mark in new[] { "|", "&" })
        {
            if (Refusal(Decides($"total == 1 {mark}{mark} change == 2")) is { } refusal) throw new Exception("event-sourced actors: " + refusal);
            foreach (var gap in new[] { " ", "\n", "/**/" })
                if (Refusal(Decides($"total == 1 {mark}{gap}{mark} change == 2")) is null) throw new Exception($"event-sourced actors: '{mark}{gap}{mark}' is accepted");
        }
        // Names that mean something in C#, and text that C# writes differently.
        foreach (var name in new[] { "int32_", "class", "Cell", "Add", "failed", "namespace" })
            if (!EventSourcedActorEmitter.EmitHostCSharp(EventSourcedActor.Parse(counter.Replace("Counter", name, StringComparison.Ordinal))).Contains($"class EventSourced_{name}\n", StringComparison.Ordinal))
                throw new Exception($"event-sourced actors: the class of {name} has another name");
        Equal(Fixture("csharp_names.g.cs"), EventSourcedActorEmitter.EmitHostCSharp(EventSourcedActor.Parse(Fixture("csharp_names.atto"))));
        CSharpTypes();
        Console.WriteLine($"PASS EventSourcedActorTests accepted={accepted} refused={refused}");
    }

    /// <summary>The bytes are those of "Event-sourced actor storage v2". The actor's names all need care in C#.</summary>
    private static void CSharpTypes()
    {
        static void Same<T>(EventSourcedTypeV1<T> type, T value, string hex)
        {
            Equal(Convert.ToHexStringLower(type.Encode(value)), hex);
            if (!Equals(type.Decode(Convert.FromHexString(hex)), value)) throw new Exception($"event-sourced actors: {hex} gives another value");
        }
        static void Refused<T>(EventSourcedTypeV1<T> type, params string[] values)
        {
            foreach (var hex in values)
            {
                try { type.Decode(Convert.FromHexString(hex)); }
                catch (FormatException) { continue; }
                throw new Exception($"event-sourced actors: {hex} is accepted");
            }
        }
        static void Invalid(Action encode)
        {
            try { encode(); }
            catch (ArgumentException) { return; }
            throw new Exception("event-sourced actors: an invalid value is encoded");
        }

        var program = Atto.Generated.EventSourced_Names.Program;
        Equal(program.State.Text, "record\nProgram:int,Program_:int,ToString:bool,class:string,line1:string,line:string\n");
        var state = new Program_ { Program = -2, Program__ = long.MaxValue, ToString_ = true, @class = "é😀", line = "", line1 = "x" };
        Same(program.State, state, "fffffffffffffffe" + "7fffffffffffffff" + "01" + "00000006c3a9f09f9880" + "0000000178" + "00000000");
        Refused(program.State, "", "fffffffffffffffe7fffffffffffffff02000000000000000000000000", "fffffffffffffffe7fffffffffffffff010000000000000000ffffffff");

        Same(program.Command, new Open_.Open { Open_ = 1, Clone_ = "b" }, "00000001" + "0000000162" + "0000000000000001");
        Same(program.Command, new Open_.Close(), "00000002");
        Same(program.Command, new Open_.Equals__ { @long = false }, "0000000300");
        Same(program.Command, new Open_.Equals_(), "00000004");
        // No case, unknown cases, a byte too many, a byte missing, and text that is not UTF-8.
        Refused(program.Command, "", "00000000", "00000005", "ffffffff", "0000000200", "000003", "00000001000000020000000000000001",
            "0000000100000001ff0000000000000001", "0000000100000003eda0800000000000000001");

        Same(program.Effect, "a", "0000000161");
        Invalid(() => program.Effect.Encode("\ud800"));
        Invalid(() => program.Effect.Encode(null!));
        Invalid(() => program.Command.Encode(null!));

        // An enum reads values from when it had fewer cases, and no others.
        var text = program.Command.Text;
        if (!program.Command.CanRead(text) || !program.Command.CanRead("enum\nOpen{Clone:string,Open:int}\n") || program.Command.CanRead(text + "New{}\n") ||
            program.Command.CanRead("enum\nClose{}\n") || program.Effect.CanRead("int") || program.State.CanRead("record\n"))
            throw new Exception("event-sourced actors: wrong types can be read");
    }

    private static void Equal(string found, string expected)
    {
        if (found != expected) throw new Exception($"event-sourced actors: expected '{expected}', found '{found}'");
    }
}
