using System.Diagnostics;
using System.Globalization;
using System.Reflection;
using Ores.Net.Compiler;
using Ores.Net.Runtime;

/// <summary>`double` in the class compiler (atto-spec decisions/2026-12-31-int-division.md).</summary>
internal static class OwnedNominalDoubleTests
{
    private const string Folder = "owned-double-v1";
    private const string Namespace = "Oreslang.Generated.Doubles";
    private static readonly string[] Functions = ["arithmetic", "mixing", "columns", "containers", "equality", "replaced", "text", "taken"];
    private static readonly List<string> Failures = [];

    internal static void Run()
    {
        RunsCommittedGuest();
        Refusals();
        Text();
        if (Failures.Count != 0) throw new Exception(string.Join("\n---\n", Failures));
        Console.WriteLine("PASS .NET double: arithmetic, mixing with int, columns, containers, equality and text");
    }

    // The committed C# is what the compiler writes today, and it is part of this test build.
    private static void RunsCommittedGuest()
    {
        string folder = Path.Combine(AppContext.BaseDirectory, Folder);
        string now = OresStructuredParser.EmitOwnedNominalCSharp(File.ReadAllText(Path.Combine(folder, "guest.atto")))
            .Replace("namespace Oreslang.Generated;", $"namespace {Namespace};", StringComparison.Ordinal);
        if (now != File.ReadAllText(Path.Combine(folder, "guest.g.cs")))
        {
            string written = Path.Combine(Path.GetTempPath(), Folder + ".guest.g.cs");
            File.WriteAllText(written, now);
            Failures.Add("guest.g.cs is out of date; the new text is in " + written);
        }
        foreach (string function in Functions)
        {
            object given = typeof(Oreslang.Generated.Doubles.NominalProgram)
                .GetMethod("Call_u0_" + function, BindingFlags.Static | BindingFlags.NonPublic)!.Invoke(null, null)!;
            if (!given.Equals(42L)) Failures.Add($"{function} gave {given}");
        }
    }

    private static void Refusals()
    {
        foreach (var (body, message) in new[]
        {
            ("val int n = 4 / 2;", "Integer.div_trunc"),
            ("val int n = 2.0;", "a double does not become an int"),
            ("val double x = 2;", "expected double, found int"),
            ("let int n = 1; n += 1.5;", "a double does not become an int"),
            ("let double x = 1.0; x += true;", "expected double, found bool"),
            ("val x = true ? 1.5 : 2;", "TYPE"),
            ("val x = 2.5 & 1;", "& is not defined for double"),
            ("val x = 1 <<< 2.0;", "<<< is not defined for double"),
            ("val x = ~1.5;", "TYPE"),
            ("val x = 1.5 + true;", "TYPE"),
            ("val x = \"a\" + 1.5;", "TYPE"),
            ("val int n = 3; if n < 2.5 { return 1; }", "convert the int first"),
            ("if 9007199254740993 == 1.5 { return 1; }", "convert the int first"),
            ("val x = 1.0e999;", "too large for a double"),
            ("val x = 1_.5;", "digit separator"),
            ("val x = 1.5_;", "digit separator"),
            ("val x = 1e5;", "literal"),
            ("val x = 1.5; val y = take! x; val z = x;", "MOVED"),
            ("val xs = [1, 2.5];", "TYPE"),
            ("val x = 1.5; return match x over on 1 -> 1, on _ -> 2 end;", "MATCH"),
        })
        {
            string source = $"pub fnc main(): int {{ {body} return 0; }}";
            try { OresStructuredParser.EmitOwnedNominalCSharp(source); Failures.Add("accepted " + source); }
            catch (FormatException error) { if (!error.Message.Contains(message, StringComparison.Ordinal)) Failures.Add($"{source}\n{error.Message}"); }
        }
    }

    // The text reads back as the same number, and no shorter one does.
    private static void Text()
    {
        var random = new Random(1);
        foreach (string culture in new[] { "", "de-DE" })
        {
            CultureInfo before = CultureInfo.CurrentCulture;
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo(culture);
            try
            {
                for (int at = 0; at < 200_000; at++)
                {
                    // Every power of two and its neighbours first, then any bits.
                    double number = BitConverter.Int64BitsToDouble(at < 6141 ? ((long)(at / 3) << 52) + at % 3 - 1 : random.NextInt64());
                    if (!double.IsFinite(number)) continue;
                    string text = AttoDouble.Text(number);
                    if (double.Parse(text, NumberStyles.Float, CultureInfo.InvariantCulture) != number || !text.Contains('.') ||
                        text.Contains('e') != (Math.Abs(number) is not 0 and (< 1e-4 or >= 1e16)))
                    { Failures.Add($"{number:E17} printed as {text}"); return; }
                }
            }
            finally { CultureInfo.CurrentCulture = before; }
        }
    }
}
