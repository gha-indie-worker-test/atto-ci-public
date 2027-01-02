using Ores.Net.Compiler;

/// <summary>
/// `a &lt;- b` lends and `a &lt;- take! b` moves. Follows atto-spec
/// decisions/2026-12-31-arrow-borrows.md. The programs in atto-platform-conformance
/// contracts/arrow-borrow-v1.json cover straight-line code; these cover branches,
/// loops, failures and values that are released.
/// </summary>
internal static class OwnedNominalArrowTests
{
    private const string Items = """
        pub define class Item as pub let int x; end
        define class Shelf as
          pub let Item item;
          pub constructor(rebind Item item) { self.item = take! item; }
        end
        fnc look(Item item): int { return item.x; }
        fnc bump(mut Item item): void { set item.x <- item.x + 1; return; }

        """;

    private static string InMain(string body) => Items + "pub fnc main(): int { " + body + " }";

    private static string Emit(string source) => OresStructuredParser.EmitOwnedNominalCSharp(source);

    private static readonly List<string> failures = [];

    private static string Text(string source)
    {
        try { return Emit(source); }
        catch (FormatException e) { failures.Add($"refused: {e.Message}:\n{source}"); return ""; }
    }

    private static void Accept(string body) => AcceptSource(InMain(body));

    private static void AcceptSource(string source) => Text(source);

    private static void Reject(string body, string code, string text = "") => RejectSource(InMain(body), code, text);

    private static void RejectSource(string source, string code, string text = "")
    {
        try { Emit(source); }
        catch (FormatException e) when (e.Message.StartsWith("NET_NOMINAL_" + code + ":", StringComparison.Ordinal) &&
            e.Message.Contains(text, StringComparison.Ordinal)) { return; }
        catch (FormatException e) { failures.Add($"expected {code} {text}, got {e.Message}:\n{source}"); return; }
        failures.Add($"expected {code} {text}, but it compiled:\n{source}");
    }

    internal static void Run()
    {
        StraightLine();
        NeedsSet();
        Branches();
        Loops();
        Failures();
        ReleasedValues();
        Strings();
        Suspension();
        if (failures.Count != 0) throw new Exception(string.Join("\n\n", failures));
    }

    // `set a <- b;` gives a new value. `a = b;` and a bare `a <- b;` are errors
    // (atto-spec language/copyable-ownership-v1.md, "bare arrow").
    private static void NeedsSet()
    {
        const string two = "let Item a = new Item(1); let Item b = new Item(2); ";
        foreach (string body in new[]
        {
            "let int n = 0; {0}n <- 42; return n;",
            "let int n = 0; if true do {0}n <- 42; fi return n;",
            "let string s = \"a\"; {0}s <- \"b\"; return s eq \"b\" ? 42 : 1;",
            two + "{0}a <- b; return look(a);",
            two + "{0}a <- take! b; return look(a);",
            "let mut Item a = new Item(1); {0}a.x <- 42; return a.x;",
            "let int n = 0; for (let int i = 0; i < 3; {0}i <- i + 1) { set n <- n + 1; } return n;",
        })
        {
            Accept(body.Replace("{0}", "set "));
            Reject(body.Replace("{0}", ""), "ARROW_NEEDS_SET", "`set a <- value`");
        }
        foreach (string body in new[]
        {
            "let int n = 0; n = 42; return n;",
            "let int n = 0; set n = 42; return n;",
            "let int n = 0; for (let int i = 0; i < 3; i = i + 1) { set n <- n + 1; } return n;",
            "let string s = \"a\"; s = \"b\"; return 0;",
            two + "a = take! b; return look(a);",
        })
            Reject(body, "ASSIGN_NEEDS_ARROW", "E_ASSIGN_NEEDS_ARROW: write `set ");
        Accept("let mut Item a = new Item(1); a.x = 42; return a.x;");
        Reject("let mut Array<int> xs = [1, 2]; xs[0] <- 42; return xs[0];", "ARROW_NEEDS_SET", "`items[0] = value`");
        Accept("let mut Array<int> xs = [1, 2]; xs[0] = 42; return xs[0];");
        Accept("let int n = 0; set n <- 42; return n < -1 ? 1 : n;");
    }

    private static void StraightLine()
    {
        const string two = "let Item a = new Item(1); let mut Item b = new Item(2); ";
        Accept(two + "set a <- b; val n = look(a) + look(b); set a <- new Item(3); set b.x <- 4; return n + b.x;");
        // The lender is fixed, not only its name.
        Reject(two + "set a <- b; bump(borrow! b); return look(a);", "BORROW");
        Reject(two + "set a <- b; set b <- new Item(3); return look(a);", "BORROW");
        // A loan of a loan keeps the first borrower fixed too.
        Reject(two + "set a <- b; let Item c <- a; set a <- new Item(3); return look(c);", "BORROW");
        Accept(two + "set a <- b; let Item c <- a; return look(c) + look(a);");
        // What a borrows cannot leave through it.
        Reject(two + "set a <- b; val s = new Shelf(take! a); return s.item.x;", "OWNERSHIP");
        Reject(two + "set a <- b; val s = new Shelf(a); return s.item.x;", "OWNERSHIP");
        Reject(two + "set a <- borrow! mut b; return look(a);", "BORROW", "read-only");
        Reject(two + "set a <- borrow! a; return look(a);", "OWNERSHIP", "itself");
        RejectSource(Items + "fnc f(Item p): Item { let Item a <- p; return a; } pub fnc main(): int { return 0; }", "OWNERSHIP");
        // `let mut` can write again once it owns its value.
        Accept("let mut Item b = new Item(2); let mut Item a <- b; set a <- new Item(3); set a.x <- 5; return a.x + b.x;");
        Reject("let mut Item b = new Item(2); let mut Item a <- b; set a.x <- 5; return b.x;", "OWNERSHIP");
        // val and const lend as well, and stay loans.
        Accept("let Item b = new Item(2); val a <- b; const c <- b; return look(a) + look(c);");
        Reject("let Item b = new Item(2); val a <- b; set b <- new Item(3); return look(a);", "BORROW");
        // A field lends like a local, and is never lent to another field.
        Accept("val s = new Shelf(new Item(2)); let Item a <- s.item; return look(a);");
        Reject("val s = new Shelf(new Item(2)); let Item a <- s.item; set s.item <- new Item(3); return look(a);", "BORROW");
        Reject("val s = new Shelf(new Item(2)); let Item b = new Item(3); set s.item <- borrow! b; return s.item.x;", "OWNERSHIP", "take!");
    }

    private static void Branches()
    {
        const string two = "let Item a = new Item(1); let mut Item b = new Item(2); val bool c = b.x == 2; ";
        Accept(two + "if c do set a <- b; fi return look(a) + look(b);");
        // After the join only what is legal on both paths is allowed.
        Reject(two + "if c do set a <- b; fi bump(borrow! b); return look(a);", "BORROW");
        Reject(two + "if c do set a <- b; fi val s = new Shelf(take! a); return s.item.x;", "OWNERSHIP");
        Accept(two + "if c do set a <- b; else set a <- new Item(3); fi set a <- new Item(4); bump(borrow! b); return look(a);");
        // Two lenders, one on each path.
        const string three = two + "let mut Item d = new Item(5); if c do set a <- b; else set a <- d; fi ";
        Accept(three + "return look(a);");
        Reject(three + "bump(borrow! b); return look(a);", "BORROW");
        Reject(three + "bump(borrow! d); return look(a);", "BORROW");
        // The lender ends inside the branch.
        Reject(two + "if c do let Item i = new Item(3); set a <- i; fi return look(a);", "LIFETIME", "`a` borrows `i`");
        Accept(two + "if c do let Item i = new Item(3); set a <- i; set a <- new Item(6); fi return look(a);");
        Accept(two + "if c do let Item i = new Item(3); set a <- i; fi set a <- new Item(6); return look(a);");
    }

    private static void Loops()
    {
        const string two = "let Item a = new Item(1); let mut Item b = new Item(2); let n = 0; ";
        // The second pass would write to b while a borrows it.
        Reject(two + "while n < 2 do set b.x <- n; set a <- b; set n <- n + 1; done return look(a);", "BORROW", "active loan");
        Accept(two + "while n < 2 do set b.x <- n; set a <- b; set n <- n + look(a); set a <- new Item(1); set n <- n + 1; done return look(a);");
        Accept(two + "while n < 2 do let Item i <- b; set n <- n + look(i); done return n;");
        // A loan from before the loop is still there on every pass.
        Accept(two + "set a <- b; while n < 2 do set n <- n + look(a); done return n;");
        Reject(two + "set a <- b; while n < 2 do bump(borrow! b); set n <- n + 1; done return look(a);", "BORROW");
        // A loan from one pass is there when the next one starts.
        Accept(two + "while n < 2 do set n <- n + 1; set a <- b; done return look(a) + look(b);");
        Accept(two + "loop { set a <- b; set n <- n + 1; if n > 2 do break; fi } return look(a);");
        Accept(two + "for (let k = 0; k < 2; set k <- k + 1) { set a <- b; } return look(a);");
        Accept(two + "while n < 2 do set n <- n + 1; if n == 1 do set a <- b; continue; fi done return look(a);");
        Accept(two + "while n < 2 do let k = 0; while k < 2 do set a <- b; set k <- k + 1; done set n <- n + 1; done return look(a);");
        Reject(two + "while n < 2 do set n <- n + look(a); bump(borrow! b); set a <- b; done return n;", "BORROW");
        Reject(two + "while n < 2 do set n <- n + 1; set a <- b; done bump(borrow! b); return look(a);", "BORROW");
        Reject(two + "while n < 2 do set n <- n + 1; set a <- b; done val s = new Shelf(take! a); return s.item.x;", "OWNERSHIP");
        Reject(two + "while n < 2 do set n <- n + 1; val s = new Shelf(take! a); set a <- b; done return look(a);", "OWNERSHIP");
        Reject(two + "while n < 2 do set n <- n + 1; set a <- b; val s = new Shelf(take! b); set b <- new Item(4); done return look(a);", "BORROW");
        // The lender ends with its pass.
        Reject(two + "while n < 2 do let Item i = new Item(3); set a <- i; set n <- n + 1; done return n;", "BORROW", "loop starts again");
        // Each loop finds a loan of its own, so the source is read more than twice.
        const string nested = two + "let Item c = new Item(3); let mut Item d = new Item(4); while n < 4 do set n <- n + 1; set a <- b; while n < 2 do set n <- n + 1; set c <- d; done done ";
        Accept(nested + "return look(a) + look(c);");
        Reject(nested + "bump(borrow! b); return look(a);", "BORROW");
        Reject(nested + "bump(borrow! d); return look(c);", "BORROW");
        // break leaves with the loan, also when the lender is gone.
        Reject(two + "while n < 2 do let Item i = new Item(3); set a <- i; break; done return look(a);", "LIFETIME");
        Reject(two + "while n < 2 do set a <- b; break; done bump(borrow! b); return look(a);", "BORROW");
        Accept(two + "while n < 2 do set a <- b; break; done return look(a);");
    }

    private static void Failures()
    {
        const string start = "let Item a = new Item(1); let mut Item b = new Item(2); ";
        const string fail = "val sum = 9223372036854775807 + b.x; ";
        // The body may stop while a still borrows.
        Reject(start + "try { set a <- b; " + fail + "set a <- new Item(3); } catch (e) { bump(borrow! b); return look(a); } return look(a);", "BORROW");
        Reject(start + "try { let Item i = new Item(4); set a <- i; " + fail + "} catch (e) { return look(a); } return 0;", "LIFETIME");
        Accept(start + "try { set a <- b; " + fail + "} catch (e) { return look(a); } return look(a);");
    }

    // A local that owns bytes releases them when it is set. A borrower must not.
    private static void ReleasedValues()
    {
        static string Bytes(string body) => "fnc size(Bytes b): int { return b.equals(b) ? 1 : 0; } fnc one(): Bytes { return Bytes.from_list([1]); } fnc run(bool c): int { " +
            body + " } pub fnc main(): int { return 0; }";
        const string own = "let Bytes a = one(); let Bytes b = one(); ";
        static int Releases(string source) =>
            Text(Bytes(source)).Split("GuestBytes.Replace(ref ").Length - 1;
        void Count(int expected, string source)
        {
            if (Releases(source) is var found && found != expected)
                failures.Add($"expected {expected} releases, found {found}: {source}");
        }
        Count(1, own + "set a <- one(); return size(a) + size(b);");
        Count(1, own + "set a <- b; return size(a) + size(b);");
        Count(1, own + "set a <- b; set a <- one(); return size(a) + size(b);");
        Count(0, "let Bytes b = one(); let Bytes a <- b; set a <- one(); return size(a) + size(b);");
        RejectSource(Bytes(own + "if c do set a <- b; fi set a <- one(); return size(a) + size(b);"), "OWNERSHIP", "on one path");
        RejectSource(Bytes("let Bytes b = one(); let Bytes a <- b; let n = 0; while n < 2 do set a <- one(); set n <- n + 1; done return size(a) + size(b);"), "BORROW", "loop starts again");
    }

    private static void Strings()
    {
        Accept("let String s = \"a\"; let String t = \"b\"; set s <- t; set t <- \"c\"; return s eq \"b\" ? 1 : 0;");
        Accept("let String t = \"b\"; val s = take! t; set t <- \"c\"; return s eq \"b\" && t eq \"c\" ? 1 : 0;");
        Reject("let String t = \"b\"; val bool c = t eq \"b\"; if c do val s = take! t; fi return t eq \"b\" ? 1 : 0;", "MOVED");
        Reject("let String t = \"b\"; let n = 0; while n < 2 do val s = take! t; set n <- n + 1; done return n;", "MOVED", "repeating loop");
        Reject("val n = 1; set n <- n; return n;", "OWNERSHIP");
    }

    private static void Suspension()
    {
        static string Later(string body) => Items + "pub susp fnc main(): int { let Item a = new Item(1); let Item b = new Item(2); " + body + " }";
        RejectSource(Later("set a <- b; await process.sleep_async(1); return look(a);"), "BORROW");
        AcceptSource(Later("set a <- b; set a <- new Item(3); await process.sleep_async(1); return look(a);"));
    }
}
