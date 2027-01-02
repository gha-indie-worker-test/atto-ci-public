using Ores.Net.Compiler;

// Integer.div_trunc in the structured lane: source -> verified CFG -> reference
// evaluation. The direct CIL lane is covered by scripts/test-cil-guest.sh.
internal static class IntegerDivTruncTests
{
    private const string Min = "-9223372036854775808";
    private const string Max = "9223372036854775807";

    private static void Require(bool pass, string why)
    {
        if (!pass) throw new Exception("FAILED: Integer.div_trunc " + why);
    }

    // The operands reach the division through parameters, as in library code.
    private static string Source(string body, string left, string right) =>
        "fnc divide(int a, int b): int { return " + body + "; }\n" +
        "pub fnc main(): int { return divide(" + left + ", " + right + "); }";

    private static long Evaluate(string source) =>
        CfgReferenceEvaluator.Evaluate(OresStructuredCfgLowering.Lower(source));

    private static string Outcome(string source)
    {
        try { return Evaluate(source).ToString(System.Globalization.CultureInfo.InvariantCulture); }
        catch (DivideByZeroException) { return "divide by zero"; }
        catch (OverflowException) { return "overflow"; }
    }

    public static void Run()
    {
        foreach (var (left, right, expected) in new[]
        {
            ("7", "2", "3"), ("-7", "2", "-3"), ("7", "-2", "-3"), ("-7", "-2", "3"),
            ("1", "2", "0"), ("-1", "2", "0"), ("0", "-5", "0"),
            (Max, "1", Max), (Max, "-1", "-" + Max), (Min, "1", Min),
            (Min, "2", "-4611686018427387904"), (Min, Max, "-1"), (Max, Min, "0"),
            ("7", "0", "divide by zero"), (Min, "-1", "overflow")
        })
        {
            string named = Outcome(Source("Integer.div_trunc(a, b)", left, right));
            Require(named == expected, left + " by " + right + ": expected " + expected + ", got " + named);
        }

        // The arguments keep their own grouping, and the result is an ordinary int.
        Require(Evaluate(Source("Integer.div_trunc(a + 1, b - 1) * 2 + 2", "79", "5")) == 42, "nested expression");
        Require(Evaluate(Source("Integer.div_trunc(Integer.div_trunc(a, b), b)", "168", "2")) == 42, "nested call");
        // The scalar entry point must route the name to the structured lane.
        Require(OresStructuredCfgLowering.TryLowerProductionModule("pub fnc main(): int { return Integer.div_trunc(84, 2); }") is not null,
            "structured routing");

        foreach (string call in new[]
        {
            "Integer.div_trunc()", "Integer.div_trunc(a)", "Integer.div_trunc(a, b, 1)",
            "Integer.div_trunc(true, b)", "Integer.div_trunc(a, false)", "Other.div_trunc(a, b)"
        })
        {
            bool rejected = false;
            try { _ = OresStructuredParser.Parse(Source(call, "84", "2")); }
            catch (FormatException) { rejected = true; }
            Require(rejected, "accepted invalid call " + call);
        }

        // int / int is a double. The structured lane has none, so it refuses the operator.
        Refuses("structured", () => OresStructuredParser.Parse(Source("a / b", "84", "2")));
        Refuses("structured nested", () => OresStructuredParser.Parse(Source("1 + (a / b) * 2", "84", "2")));
        const string nominal = "pub fnc main() -> int { val a = 84; return ";
        try { OresStructuredParser.EmitOwnedNominalCSharp(nominal + "a / 2; }"); Require(false, "nominal lane made an int of a double"); }
        catch (FormatException error) when (error.Message.Contains("Integer.div_trunc", StringComparison.Ordinal)) { }
        Require(OresStructuredParser.EmitOwnedNominalCSharp(nominal + "a / 2 == 42.0 ? 42 : 0; }").Contains("(double)", StringComparison.Ordinal), "nominal lane divides to a double");
        Require(OresStructuredParser.EmitOwnedNominalCSharp(nominal + "Integer.div_trunc(a + 1, 2) - 42; }")
            .Contains(" / ", StringComparison.Ordinal), "nominal lane must divide");
        bool typed = false;
        try { OresStructuredParser.EmitOwnedNominalCSharp(nominal + "Integer.div_trunc(a, true); }"); }
        catch (FormatException) { typed = true; }
        Require(typed, "nominal lane accepted a bool divisor");
    }

    private static void Refuses(string lane, Action compile)
    {
        try { compile(); }
        catch (FormatException error) when (error.Message.Contains("E_INT_DIVISION", StringComparison.Ordinal) &&
            error.Message.Contains("Integer.div_trunc", StringComparison.Ordinal)) { return; }
        throw new Exception("FAILED: " + lane + " lane did not refuse int / int");
    }
}
