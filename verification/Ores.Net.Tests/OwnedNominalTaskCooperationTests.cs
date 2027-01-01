using Ores.Net.Compiler;

internal static class OwnedNominalTaskCooperationTests
{
    private static void Reject(string source)
    {
        try { OresStructuredParser.EmitOwnedNominalCSharp(source); }
        catch (FormatException failure) when (failure.Message.Contains("NET_NOMINAL_EFFECT", StringComparison.Ordinal))
        { return; }
        throw new Exception("Expected unsupported root cooperation effect to be rejected");
    }

    internal static void Run()
    {
        string emitted = OresStructuredParser.EmitOwnedNominalCSharp("""
            pub susp fnc main() -> int {
                rt cooperate;
                return 0;
            }
            """);
        if (!emitted.Contains("await SourceHttpEnvironment.CooperateAsync();", StringComparison.Ordinal))
            throw new Exception("Root cooperation did not emit an admitted scheduler requeue");
        Reject("pub fnc main() -> int { rt cooperate; return 0; }");
        Reject("""
            pub susp fnc main() -> int {
                val values = Array.of(42);
                val loan = borrow! values;
                rt cooperate;
                return loan.size;
            }
            """);
        Console.WriteLine("ATTO_NET_ROOT_COOPERATION_SOURCE_CHECK_PASS positives=1 negatives=2");
    }
}
