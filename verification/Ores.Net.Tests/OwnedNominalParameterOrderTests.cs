using Ores.Net.Compiler;

/// <summary>
/// `int a` and `a: int` declare the same parameter, so both must give the same C#. Also where
/// a method outside its class may stand, and what its receiver lets it do.
/// scripts/compile-shared-program.sh builds and runs programs.
/// </summary>
internal static class OwnedNominalParameterOrderTests
{
    private static readonly List<string> Failures = [];

    private static string? Emit(string source, out string error)
    {
        error = "";
        try { return OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException refused) { error = refused.Message; return null; }
    }

    private static void Same(string first, string second)
    {
        string? one = Emit(first, out string firstError), two = Emit(second, out string secondError);
        if (one is null || two is null) Failures.Add($"{firstError}{secondError} for {first}\nand {second}");
        else if (one != two) Failures.Add($"different C# for {first}\nand {second}");
    }

    // `$1` is replaced by each list of parameters in turn.
    private static void Lists(string source, string typeFirst, params string[] others)
    {
        foreach (string other in others)
            Same(source.Replace("$1", typeFirst, StringComparison.Ordinal), source.Replace("$1", other, StringComparison.Ordinal));
    }

    private static void Reject(string source, string code)
    {
        if (Emit(source, out string error) is not null) Failures.Add($"expected {code} for {source}");
        else if (!error.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal))
            Failures.Add($"expected {code}, got {error} for {source}");
    }

    internal static void Run()
    {
        Callables();
        Modifiers();
        Generics();
        Receivers();
        Duplicates();
        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET nominal parameter order and methods outside their class");
    }

    private static void Callables()
    {
        // Any callable may call a routine.
        foreach (string kind in new[] { "fnc", "routine" })
            Lists(kind + " pick($1): int { return b ? a : 0 - a; } pub fnc main(): int { return pick(42, true); }",
                "int a, bool b", "a: int, b: bool", "int a, b: bool", "a: int, bool b");
        const string main = " pub fnc main(): int { val x = new X(); return x.pick(50, 8); }";
        foreach (string owner in new[]
        {
            "define class X as end pub mtd (X self) pick($1) -> int { return a - b; }",
            "define class X as end pub mtd (mut self: X) pick($1) -> int { return a - b; }",
            "define class X as pub pick($1): int { return a - b; } end",
            "define class X as pub pick(mut self)($1): int { return a - b; } end",
            "define class X as pub pick(self, $1): int { return a - b; } end"
        })
            Lists(owner + main, "int a, int b", "a: int, b: int", "int a, b: int", "a: int, int b");
        Lists("define class X as pub static fnc pick($1): int { return a - b; } end pub fnc main(): int { return X.pick(50, 8); }",
            "int a, int b", "a: int, b: int");
        Lists("define class P as pub val int a; pub val int b; constructor($1) { self.a = a; self.b = b; } end " +
            "pub fnc main(): int { val p = new P(50, 8); return p.a - p.b; }", "int a, int b", "a: int, b: int");
        // An interface and its class need not agree on the order.
        const string contract = "define interface Pick as pick(int a, int b): int; end define class X implements Pick as " +
            "pub pick(int a, int b): int { return a - b; } end fnc use_it(Pick p): int { return p.pick(50, 8); } " +
            "pub fnc main(): int { return use_it(new X()); }";
        Same(contract, contract.Replace("as pick(int a, int b)", "as pick(a: int, b: int)", StringComparison.Ordinal));
        Same(contract, contract.Replace("pub pick(int a, int b)", "pub pick(a: int, b: int)", StringComparison.Ordinal));
        Same(contract, contract.Replace("Pick p", "p: Pick", StringComparison.Ordinal));
        foreach (string call in new[] { "pick(b: 8, a: 50)", "pick(50, b: 8)" })
            Lists("fnc pick($1): int { return a - b; } pub fnc main(): int { return " + call + "; }", "int a, int b", "a: int, b: int");
    }

    private static void Modifiers()
    {
        Lists("define class Cell as pub let int n = 1; end fnc use_it($1): int { c.n = 42; return c.n; } " +
            "pub fnc main(): int { val c = new Cell(); return use_it(borrow! mut c); }", "mut Cell c", "mut c: Cell");
        Lists("fnc up($1): int { set n <- n + 1; return n; } pub fnc main(): int { return up(41); }", "rebind int n", "rebind n: int");
        // A modifier's name can be a parameter's name.
        Lists("fnc id($1): int { return rebind; } pub fnc main(): int { return id(42); }", "int rebind", "rebind: int");
    }

    private static void Generics()
    {
        Lists("fnc second<A, B>($1): B { return b; } pub fnc main(): int { return second<bool, int>(true, 42); }",
            "A a, B b", "a: A, b: B", "a: A, B b");
        // The type arguments come from the call, by place or by name.
        foreach (string call in new[] { "second(true, 42)", "second(b: 42, a: true)" })
            Lists("fnc second<A, B>($1): B { return b; } pub fnc main(): int { return " + call + "; }", "A a, B b", "a: A, b: B");
        Lists("fnc change<A, B>($1): B { return with_it(a); } pub fnc main(): int { return change(41, |int x| -> x + 1); }",
            "A a, (fnc(A) => B) with_it", "a: A, with_it: (fnc(A) => B)");
    }

    private const string Counter = "define class Counter as let int count = 2; end ";
    private const string Add = "add(int by): int { set self.count <- self.count + by; return self.count; } ";
    private const string Main = "pub fnc main(): int { val c = new Counter(); return c.add(40); }";

    private static void Receivers()
    {
        string written = Counter + "pub mtd (mut self: Counter) " + Add + Main;
        Same(written, Counter + "pub mtd (mut Counter self) " + Add + Main);
        // `(Counter)` says nothing about the receiver, so the body decides.
        Same(written, Counter + "pub mtd (Counter) " + Add + Main);
        const string generic = "define class Box<T> as let int count = 2; end pub mtd ($1) add(int by): int " +
            "{ set self.count <- self.count + by; return self.count; } pub fnc main(): int { val c = new Box<bool>(); return c.add(40); }";
        Lists(generic, "mut self: Box<T>", "mut Box<T> self", "Box<T>");
        // A method may come before its class.
        foreach (string receiver in new[] { "mut self: Counter", "Counter" })
            Same(written, "pub mtd (" + receiver + ") " + Add + Counter + Main);
        foreach (string receiver in new[] { "self: Counter", "Counter self" })
            Reject(Counter + "pub mtd (" + receiver + ") " + Add + Main, "OWNERSHIP");
        foreach (string receiver in new[] { "mut self: Counter", "Counter" })
            Reject(Counter + "pub mtd (" + receiver + ") " + Add + Main.Replace("val c", "const c", StringComparison.Ordinal), "BORROW");
        Reject(Counter + "pub mtd (mut Counter) " + Add + Main, "SYNTAX");
        Reject(Counter + "pub mtd (self: Missing) " + Add + Main, "ACTOR");
        Reject("pub mtd (self: Missing) " + Add + Counter + Main, "ACTOR");
    }

    private static void Duplicates()
    {
        const string main = " pub fnc main(): int { return 0; }";
        foreach (string before in new[] { "fnc", "routine", "define class X as end pub mtd (X self)", "define class X as end pub mtd (self: X)" })
        {
            string again = before[(before.LastIndexOf("end ", StringComparison.Ordinal) is var end && end < 0 ? 0 : end + 4)..];
            Reject(before + " hi(int a, bool b) -> void {} " + again + " hi(a: int, b: bool) -> void {}" + main, "DUPLICATE");
        }
        // The receiver is not part of a method's identity.
        Reject("define class X as end pub mtd (self: X) hi(int a): void {} pub mtd (mut self: X) hi(a: int): void {}" + main, "DUPLICATE");
        Reject("fnc hi(a: int, int a): void {}" + main, "DUPLICATE");
        foreach (string broken in new[] { "a:", "a: , int b", ": int", "a int: b", "a: int b", "a: b: int", "int a: int", "a: nothing",
            "a: int,", "mut a: int", "a: mut int", "a: int mut", "a", "1: int", "fnc: int" })
            if (Emit("fnc hi(" + broken + "): void {}" + main, out _) is not null) Failures.Add("accepted the parameter " + broken);
    }
}
