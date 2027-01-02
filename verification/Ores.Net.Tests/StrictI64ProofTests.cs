using Ores.Net.Compiler;

static class StrictI64ProofTests
{
    public static void Run()
    {
        const string pre = "define dimension Time; define unit Second: Time; type Bounded = int where self >= 1 and self <= 42; ";
        static string Main(string expression) => "pub fnc main() -> int { return " + expression + "; }";
        foreach (string body in new[] {
            Main("40+2"), Main("Integer.div_trunc(84, 2)"), Main("42 as Bounded"),
            "fnc f(Bounded x) -> int { return x+1; } " + Main("f(41)"),
            Main("-9223372036854775808"),
        })
            _ = OresParser.LowerVerifiedStrict(pre + body);
        // int / int is a double, which the strict profile does not have.
        foreach (string body in new[] { Main("84 / 2"), Main("42/0"), "fnc f(Bounded x) -> int { return 84/x; } " + Main("f(2)") })
            Reject(pre + body, "E_INT_DIVISION");
        Reject(pre + Main("Integer.div_trunc(42<Second>, 1<Second>)"), "E_VERIFY_UNSUPPORTED");
        foreach (string body in new[] {
            Main("Integer.div_trunc(42, 0)"), Main("Integer.div_trunc(-9223372036854775808, -1)"),
            Main("9223372036854775807+1"), Main("(9223372036854775807+1)*0"),
            "fnc f(int x) -> int { return -x; } " + Main("f(-42)"),
            "fnc f(int x) -> int { return x+1; } " + Main("f(41)"),
            "fnc f(int x) -> Bounded { return x as Bounded; } " + Main("f(42)"),
            "pub fnc main() -> int { val int x = 9223372036854775807+1; return 42; }",
        })
            Reject(pre+body, "E_VERIFY_UNPROVEN");
        foreach(string body in new[] {
            "fnc f(int x) -> int { if x != 0 { return Integer.div_trunc(42, x); } return 0; } " + Main("f(1)"),
            "fnc f(int x) -> int { if x != 0 && Integer.div_trunc(42, x) > 0 { return 1; } return 42; } " + Main("f(0)"),
            "fnc f(int x) -> int { if x == 0 || Integer.div_trunc(42, x) > 0 { return 42; } return 0; } " + Main("f(0)"),
            "fnc f(int x) -> int { if x != 0 && x != -1 { return Integer.div_trunc(-9223372036854775808, x); } return 0; } " + Main("f(2)"),
            "fnc f(int x) -> int { if !(x == 0) { return Integer.div_trunc(42, x); } else { return 42; } } " + Main("f(0)"),
            "fnc f(int x) -> int { if x < 0 || x > 0 { return Integer.div_trunc(42, x); } return 0; } " + Main("f(-1)")
        }) _=OresParser.LowerVerifiedStrict(pre+body);
        foreach(string body in new[] {
            "fnc f(int x) -> int { if Integer.div_trunc(42, x) > 0 && x != 0 { return 42; } return 0; } " + Main("f(1)"),
            "fnc f(int x) -> int { if x != 0 { return Integer.div_trunc(-9223372036854775808, x); } return 0; } " + Main("f(2)"),
            "fnc f(int x) -> int { if x != 0 || Integer.div_trunc(42, x) > 0 { return 42; } return 0; } " + Main("f(0)"),
            "fnc f(int x, int y) -> int { if x != 0 { return Integer.div_trunc(42, y); } return 0; } " + Main("f(1,1)"),
            "fnc f(int x) -> int { if x != 0 || x == 0 { return Integer.div_trunc(42, x); } return 0; } " + Main("f(1)")
        }) Reject(pre+body,"E_VERIFY_UNPROVEN");
        foreach(string body in new[]{
            "pub fnc main() -> int { let int x = 1; set x <- 42; return x; }",
            "pub fnc main() -> int { let Bounded x = 1; while x < 42 { set x <- x+1; } return x; }",
            "pub fnc main() -> int { let int x = 42; while x > 0 { set x <- x-1; } return x+42; }",
            "pub fnc main() -> int { let int x = 0; while x < 21 { set x <- x+1; } while x < 42 { set x <- x+1; } return x; }",
            "fnc f(int x) -> int { let int d = x; if d != 0 { set d <- 1; return Integer.div_trunc(42, d); } return 0; } "+Main("f(2)")
        }) _=OresParser.LowerVerifiedStrict(pre+body);
        Reject(pre+"pub fnc main() -> int { let int x = 1; set x <- 0; return Integer.div_trunc(42, x); }","E_VERIFY_UNPROVEN");
        Reject(pre+"pub fnc main() -> int { let int x = 0; while x >= 0 { set x <- x+1; } return x; }","E_VERIFY_UNPROVEN");
        Reject(pre+"pub fnc main() -> int { let Bounded x = 1; while x <= 42 { set x <- x+1; } return x; }","E_REFINEMENT_BINDING");
        Reject(pre+"pub fnc main() -> int { let int x = 1; while x > 0 { set x <- x-1; } return Integer.div_trunc(42, x); }","E_VERIFY_UNPROVEN");
        Reject(pre+"fnc f(int x) -> int { let int d = x; if d != 0 { set d <- 1; return Integer.div_trunc(42, d); } return Integer.div_trunc(42, d); } "+Main("f(0)"),"E_VERIFY_UNPROVEN");
        // Multiple ordered writes are now admitted; the second uses the new range.
        _ = OresParser.LowerVerifiedStrict(pre+"pub fnc main() -> int { let int x = 1; while x < 42 { set x <- x+1; set x <- x+1; } return x; }");
        // The same loop cannot preserve a tighter declared refinement.
        Reject(pre+"pub fnc main() -> int { let Bounded x = 1; while x < 42 { set x <- x+1; set x <- x+1; } return x; }","E_REFINEMENT_BINDING");
        Reject(pre+"pub fnc main() -> int { let int x = 0; while x >= 0 { set x <- x+1; set x <- x+1; } return x; }","E_VERIFY_UNPROVEN");
        _ = OresParser.LowerVerifiedStrict(pre+"type Small = int where self >= 1 and self <= 21; fnc f(Small n) -> Bounded { val a=n+n; return a; } "+Main("f(21)"));
        _ = OresParser.LowerVerifiedStrict(pre+"pub fnc main() -> int { val a=21; val b=a+a; return b; }");
        Reject(pre+"pub fnc main() -> int { val a=9223372036854775807+1; return 42; }","E_VERIFY_UNPROVEN");
        Reject(pre+"pub fnc main() -> int { val a=a; return 42; }","E_REFINEMENT_NAME");
        Reject(pre+"pub fnc main() -> int { val a=1; val a=2; return a; }","E_REFINEMENT_DUPLICATE");
        Reject(pre+"pub fnc main() -> int { val a=1; set a <- 0; return a; }","E_VERIFY_UNSUPPORTED");
        _ = OresParser.LowerVerifiedStrict(pre+"pub fnc main() -> int { let Bounded x=1; val int old=x; while x<42 { set x <- x+1; } return x+old-1; }");
        _ = OresParser.LowerVerifiedStrict(pre+"pub fnc main() -> int { let Bounded x=1; set x <- 2; val old=x; while x<42 { set x <- x+1; } val after: int=x; set x <- 1; return old+after+x; }");
        Reject(pre+"pub fnc main() -> int { let int x=1; val snapshot=x; set x <- 0; return Integer.div_trunc(42, x); }","E_VERIFY_UNPROVEN");
        Reject(pre+"pub fnc main() -> int { let int x=1; val snapshot=x; set snapshot <- 0; return snapshot; }","E_VERIFY_UNSUPPORTED");
        Reject(pre+"pub fnc main() -> int { let int x=1; val snapshot=9223372036854775807+1; return x; }","E_VERIFY_UNPROVEN");
        const string header="fnc f(int x) -> int requires x >= 1 requires x <= 42";
        foreach (string body in new[]{" { return Integer.div_trunc(84, x); }","\nbegin return Integer.div_trunc(84, x); end"," :: return Integer.div_trunc(84, x); end","\n:: return Integer.div_trunc(84, x); end"})
            _ = OresParser.LowerVerifiedStrict(pre+header+body+" "+Main("f(2)"));
        // Both body closer spellings, branch-local scope and reachable joins.
        _ = OresParser.LowerVerifiedStrict(pre+header+"\nbegin if x > 1 { return Integer.div_trunc(84, x); } return 42; end "+Main("f(2)"));
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(int x) -> int { let int d=1; if x > 0 { set d <- 2; } return Integer.div_trunc(42, d); } "+Main("f(0)"));
        Reject(pre+"fnc f(int x) -> int { let int d=1; if x > 0 { set d <- 0; } return Integer.div_trunc(42, d); } "+Main("f(0)"),"E_VERIFY_UNPROVEN");
        Reject(pre+"fnc f(int x) -> int { if x > 0 { val a=42; } return a; } "+Main("f(1)"),"E_REFINEMENT_NAME");
        Reject(pre+"fnc f(int x) -> int { if x > 0 { return 42; } } "+Main("f(0)"),"E_VERIFY_UNSUPPORTED");
        Reject(pre+"pub fnc main() -> int { while 1 < 2 { val x=42; } return 42; }","E_VERIFY_UNSUPPORTED");
        Reject(pre+"pub fnc main() -> int { while 1<2 { val x=42; } return 42; }","E_VERIFY_UNSUPPORTED");
        _ = OresParser.LowerVerifiedStrict(pre+"pub fnc main() -> int { if 1<2 { return 42; } return 0; }");
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(int x) -> int { if 1<x { return 42; } return 0; } "+Main("f(2)"));
        _ = OresParser.LowerVerifiedStrict(pre+Main("42<Second> / 1<Second>"));
        Reject(pre+Main("1<NotUnit>"), "E_UNIT_NAME");
        Reject(pre+header+" begin return Integer.div_trunc(84, x); end "+Main("f(2)"),"E_SYNTAX");
        // Join must retain a hole only if both continuing arms exclude that value.
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(int x) -> int { let int d=1; if x>0 { set d <- -1; } return Integer.div_trunc(42, d); } "+Main("f(0)"));
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(int x) -> int { let int d=2; if x>0 { set d <- -2; } return Integer.div_trunc(-9223372036854775808, d); } "+Main("f(1)"));
        Reject(pre+"fnc f(int x) -> int { let int d=2; if x>0 { set d <- -1; } return Integer.div_trunc(-9223372036854775808, d); } "+Main("f(1)"),"E_VERIFY_UNPROVEN");
        Reject(pre+"fnc f(int x) -> int { let int d=2; if x>0 { set d <- 0; } return Integer.div_trunc(42, d); } "+Main("f(1)"),"E_VERIFY_UNPROVEN");
        // Returning branches must not contaminate the continuation's range.
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(int x) -> int { let int d=2; if x>0 { set d <- 0; return 42; } return Integer.div_trunc(84, d); } "+Main("f(0)"));
        // Relational postconditions are intersected across live arms, not unioned.
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(Bounded x, int flag) -> int ensures result <= x { let int d=x; if flag>0 { set d <- x-1; } return d; } "+Main("f(42,0)"));
        Reject(pre+"fnc f(Bounded x, int flag) -> int ensures result <= x { let int d=x; if flag>0 { set d <- x+1; } return d; } "+Main("f(42,1)"),"E_REFINEMENT_POSTCONDITION");
        _ = OresParser.LowerVerifiedStrict(pre+"fnc f(Bounded x, int flag) -> int ensures result <= x { let int d=x; if flag>0 { set d <- x+1; return 0; } return d; } "+Main("f(42,0)"));
        _ = OresParser.LowerVerifiedStrict(pre+"pub fnc main() -> int { val a=Array.of(40,42); return a[1]; }");
        Reject(pre+"pub fnc main() -> int { val a=Array.of(40,42); return a[2]; }","E_VERIFY_UNPROVEN");
        Reject(pre+"pub fnc main() -> int { val int n; return 42; }","E_MISSING_INITIALIZER");
        Reject(pre+"pub fnc main() -> int { let int n=0; while n<1 { break; } return Integer.div_trunc(42, n); }","E_VERIFY_UNPROVEN");
        Reject(Main("42"),"E_VERIFY_UNSUPPORTED");
        Reject(pre+"type Narrow = i32 where self > 0; "+Main("42"),"E_VERIFY_UNSUPPORTED");
        // Ordinary checked profile must infer immutable bindings too, not only strict proofs.
        foreach (string body in new[] {
            "pub fnc main() -> int { val a=42<Second>; return a/1<Second>; }",
            "pub fnc main() -> int { val a=21; val b=a+a; return b; }",
            "pub fnc main() -> int { val Bounded a=42; val b: Bounded=a; return b; }",
        })
            if (OresParser.TryLowerVerifiedRefinementModule(pre + body) is null)
                throw new InvalidOperationException("Ordinary verified binding not lowered");
        foreach (var (body, diagnostic) in new[] {
            ("type Narrow = i32 where self > 0; pub fnc main() -> int { val Narrow a=42; val Narrow b=2; return a / b; }", "E_INT_DIVISION"),
            ("type Narrow = i32 where self > 0; pub fnc main() -> int { val Narrow a=42; return a / 2; }", "E_INT_DIVISION"),
            ("pub fnc main() -> int { val a=a; return 42; }", "E_REFINEMENT_NAME"),
            ("pub fnc main() -> int { val a=b; val b=42; return a; }", "E_REFINEMENT_NAME"),
            ("pub fnc main() -> int { val a=1; val a=2; return a; }", "E_REFINEMENT_DUPLICATE"),
            ("pub fnc main() -> int { val a=42<Second>; return a; }", "E_UNIT_ERASURE"),
            ("pub fnc main() -> int { val int a=42<Second>; return 42; }", "E_UNIT_DIMENSION"),
            ("pub fnc main() -> int { val self=42; return self; }", "E_REFINEMENT_NAME"),
        })
        {
            bool denied = false;
            try { _ = OresParser.TryLowerVerifiedRefinementModule(pre + body); }
            catch (FormatException error) when (error.Message.Contains(diagnostic + ":", StringComparison.Ordinal)) { denied = true; }
            if (!denied) throw new InvalidOperationException("Expected " + diagnostic + " for " + body);
        }
        Console.WriteLine("PASS strict signed-i64 source-to-CFG admission (not native guest execution)");
    }

    private static void Reject(string source,string code)
    {
        try { _ = OresParser.LowerVerifiedStrict(source); }
        catch (FormatException e) when (e.Message.Contains(code + ":",StringComparison.Ordinal)) { return; }
        throw new InvalidOperationException("Expected " + code + " for " + source);
    }
}
