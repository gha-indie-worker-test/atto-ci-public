using Ores.Net.Compiler;

/// <summary>
/// The keyword table of atto-spec chapter 16: none of its words names a value, a field, a function,
/// a type or a case. `do` and `done` may name a function or a method, and `shared` and `untrusted`
/// are words of an actor header only.
/// </summary>
internal static class OwnedNominalReservedNameTests
{
    private const string Reserved =
        "abstract arr as async await block break catch cb class conforms const continue contract cpu def default defer " +
        "define do done elif else elseif end eq extends false fi finally fnc for from generator gpu if ifnot impl " +
        "implements import interface is isoactor let loop match matches module mut namespace nb neq new nlex null obj of " +
        "over panic private pub quantum raise recover return routine rt select self spawn static struct super suspends " +
        "switch then throw trait trap true try type typeof types unless val void while writech yield";

    private static readonly Dictionary<string, string> Values = new()
    {
        ["local"] = "pub fnc main(): int { val $ = 42; return 0; }",
        ["variable"] = "pub fnc main(): int { let int $ = 42; return 0; }",
        ["parameter"] = "fnc f(int $): int { return 1; } pub fnc main(): int { return f(1); }",
        ["field"] = "define class Box as pub val int $; end pub fnc main(): int { return 0; }",
        ["case"] = "define enum E as $, Other end pub fnc main(): int { return 0; }",
    };

    private static readonly Dictionary<string, string> Callables = new()
    {
        ["function"] = "fnc $(int n): int { return n; } pub fnc main(): int { return $(1); }",
        ["method"] = "define class Box as pub val int n; pub $(): int { return self.n; } end pub fnc main(): int { val b = new Box(1); return b.$(); }",
    };

    internal static void Run()
    {
        var wrong = new List<string>();
        void Check(string word, KeyValuePair<string, string> kind, bool accepted)
        {
            string refusal = "";
            try { OresStructuredParser.EmitOwnedNominalCSharp(kind.Value.Replace("$", word, StringComparison.Ordinal)); }
            catch (FormatException error) { refusal = error.Message; }
            if ((refusal.Length == 0) != accepted) wrong.Add($"{kind.Key} {word}: {(accepted ? refusal : "accepted")}");
        }
        foreach (string word in Reserved.Split(' '))
        {
            foreach (var kind in Values) Check(word, kind, accepted: false);
            foreach (var kind in Callables) Check(word, kind, accepted: word is "do" or "done");
        }
        foreach (string word in new[] { "shared", "untrusted", "ended", "stop", "state", "first", "record" })
            foreach (var kind in Values.Concat(Callables)) Check(word, kind, accepted: true);
        if (wrong.Count != 0) throw new InvalidOperationException("reserved names:\n" + string.Join("\n", wrong));
        Console.WriteLine("RESERVED_NAMES_PASS");
    }
}
