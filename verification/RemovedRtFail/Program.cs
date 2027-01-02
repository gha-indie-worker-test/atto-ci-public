using Ores.Net.Compiler;
var cases = new[]{"rt fail","rt\tfail","rt\nfail","rt /* outer /* nested */ */ fail","rt // comment\n fail"};
foreach (var pair in cases)
foreach (var prefix in new[]{"", "return 42; "})
{
    string source = "pub fnc main(): int { " + prefix + pair + "(\"bad\"); return 42; }";
    foreach (Action parse in new Action[]{() => OresParser.Parse(source), () => OresStructuredParser.Parse(source), () => OresStructuredParser.ParseStrictConditionals(source)})
    {
        try { parse(); }
        catch (FormatException e) when (e.Message.Contains("E_REMOVED_RT_FAIL", StringComparison.Ordinal)) { continue; }
        throw new Exception("missing canonical rejection: "+source);
    }
}
foreach(var source in new[]{"pub fnc main(): int { /* rt fail /* nested */ */ return 42; }", "pub fnc main(): int { return 42; } // rt fail"})
{
    _ = OresParser.Parse(source);
    _ = OresStructuredParser.Parse(source);
}
Console.WriteLine("30 production rejection checks and four positive parse controls passed");
