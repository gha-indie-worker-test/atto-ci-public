using System.Numerics;
using System.Security.Cryptography;
using System.Text;
using Ores.Net.Runtime;

internal static class FiniteOntologyCertificateTests
{
    private const string H = "ATTO-ONTOLOGY-FINITE/1\n", T = "ATTO-ONTOLOGY-TRACE/1\n";
    private const string Alphabet = "abcdefghijklmnopqrstuvwxyz0";

    private static void Check(bool ok)
    {
        if (!ok) throw new Exception("Portable .NET ontology trace mismatch");
    }

    private static FiniteOntologyResult Verify(string p, string t, int f = 4096, int w = 1_000_000)
    {
        var result = FiniteOntologyInference.VerifyCertificate(
            Encoding.ASCII.GetBytes(p), Encoding.ASCII.GetBytes(t), f, w);
        if (result.Status != FiniteOntologyStatus.Complete)
            Check(result.Facts.Count == 0 && result.Work == 0);
        return result;
    }

    private static int Pop(int n) => BitOperations.PopCount((uint)n);
    private static int Round(int rules, int state)
    {
        int next = state;
        for (int i = 0; i < 8; i++)
            if ((rules & (1 << i)) != 0 && (state & (i % 4)) == i % 4)
                next |= 1 << (i / 4);
        return next;
    }

    internal static void Run()
    {
        byte[] data = File.ReadAllBytes(Path.Combine(AppContext.BaseDirectory, "js-trace-corpus-v1.txt"));
        Check(Convert.ToHexStringLower(SHA256.HashData(data)) ==
            "96ecbdca4d81b5bafe7b4c71c324fc7b446a675b466220e6e265209d4a9ce9d0");
        var lines = Encoding.ASCII.GetString(data).Split('\n');
        Check(lines.Length == 4 && lines[0] == "ATTO-ONTOLOGY-JS-TRACE-CORPUS/1" && lines[3] == "");
        var graphs = lines[1].Split(' ');
        var ground = lines[2].Split(' ');
        Check(graphs.Length == 512 && ground.Length == 64);
        int valid = 0, mutants = 0, cuts = 0;

        void Replay(string p, string t, List<string> expected, int work)
        {
            var actual = Verify(p, t);
            Check(actual.Status == FiniteOntologyStatus.Complete &&
                actual.Facts.SequenceEqual(expected) && actual.Work == work);
            valid++;
            var exact = Verify(p, t, w: work);
            Check(exact.Status == FiniteOntologyStatus.Complete &&
                exact.Work == work && exact.Facts.SequenceEqual(expected));
            cuts++;
            if (work > 0)
            {
                Check(Verify(p, t, w: work - 1).Status == FiniteOntologyStatus.Indeterminate);
                cuts++;
            }
            if (expected.Count > 0)
            {
                Check(Verify(p, t, f: expected.Count - 1).Status == FiniteOntologyStatus.Indeterminate);
                cuts++;
            }
            Check(Verify(p, t + "P|unknown\n").Status == FiniteOntologyStatus.Invalid);
            mutants++;
            if (t != T)
            {
                Check(Verify(p, t[..(t.LastIndexOf('\n', t.Length - 2) + 1)]).Status ==
                    FiniteOntologyStatus.Invalid);
                Check(Verify(p, t + t[T.Length..]).Status == FiniteOntologyStatus.Invalid);
                mutants += 2;
            }
        }

        for (int mask = 0; mask < 512; mask++)
        {
            var p = new StringBuilder(H + "C|a|N\nC|b|N\nC|c|N\nR|p|N|N\n");
            var t = new StringBuilder(T);
            for (int i = 0; i < 9; i++)
                if ((mask & (1 << i)) != 0)
                    p.Append($"F|p|{Alphabet[i / 3]}|{Alphabet[i % 3]}\n");
            p.Append("Q|r|p,?x,?z|p,?x,?y|p,?y,?z\n");
            string packed = graphs[mask] == "-" ? "" : graphs[mask];
            Check(packed.Length <= 9);
            foreach (char c in packed)
            {
                int n = Alphabet.IndexOf(c);
                Check(n >= 0);
                t.Append($"P|r|{Alphabet[n / 9]}|{Alphabet[n / 3 % 3]}|{Alphabet[n % 3]}\n");
            }
            int closure = mask;
            for (int k = 0; k < 3; k++)
                for (int i = 0; i < 3; i++)
                    for (int j = 0; j < 3; j++)
                        if ((closure & (1 << (i * 3 + k))) != 0 && (closure & (1 << (k * 3 + j))) != 0)
                            closure |= 1 << (i * 3 + j);
            var expected = new List<string>();
            for (int i = 0; i < 9; i++)
                if ((closure & (1 << i)) != 0)
                    expected.Add($"F|p|{Alphabet[i / 3]}|{Alphabet[i % 3]}");
            Replay(p.ToString(), t.ToString(), expected,
                45 + Pop(mask) + 4 * packed.Length + Pop(closure));
        }

        for (int r = 0; r < 256; r++)
            for (int s = 0; s < 4; s++)
            {
                var p = new StringBuilder(H + "R|a\nR|b\n");
                var t = new StringBuilder(T);
                for (int i = 0; i < 2; i++)
                    if ((s & (1 << i)) != 0) p.Append($"F|{Alphabet[i]}\n");
                for (int i = 0; i < 8; i++)
                    if ((r & (1 << i)) != 0)
                    {
                        p.Append($"Q|r{i}|{Alphabet[i / 4]}");
                        for (int j = 0; j < 2; j++)
                            if (((i % 4) & (1 << j)) != 0) p.Append($"|{Alphabet[j]}");
                        p.Append('\n');
                    }
                string packed = ground[((r & 1) | ((r & 4) >> 1) | ((r & 16) >> 2) |
                    ((r & 32) >> 2)) * 4 + s];
                if (packed != "-")
                    foreach (char c in packed)
                    {
                        Check(c is >= '0' and <= '7');
                        t.Append($"P|r{c}\n");
                    }
                int least = 3;
                for (int model = 0; model < 4; model++)
                    if ((model & s) == s && Round(r, model) == model) least &= model;
                var expected = new List<string>();
                for (int i = 0; i < 2; i++)
                    if ((least & (1 << i)) != 0) expected.Add($"F|{Alphabet[i]}");
                Replay(p.ToString(), t.ToString(), expected, 3 * Pop(r) + 2 * Pop(least));
            }

        Check(valid == 1536 && mutants == 3370 && cuts == 4542);
        // Prefix identifiers distinguish tuple order from pipe-delimited input-record order.
        string[] names = { "a", "a-", "a.", "a0", "a:", "aA", "a_", "aa", "b" };
        int differentWireOrder = 0;
        for (int mask = 0; mask < 512; mask++)
        {
            var rows = new List<string>();
            for (int i = 0; i < names.Length; i++)
                if ((mask & (1 << i)) != 0)
                    for (int j = 0; j < names.Length; j++)
                        if ((j + mask) % 3 == 0)
                            rows.Add("F|" + names[i] + "|" + names[j]);
            var wire = H + string.Concat(names.Select(n => "C|" + n + "|N").OrderBy(x => x, StringComparer.Ordinal).Select(x => x + "\n"))
                + string.Concat(names.Select(n => "R|" + n + "|N").OrderBy(x => x, StringComparer.Ordinal).Select(x => x + "\n"))
                + string.Concat(rows.OrderBy(x => x, StringComparer.Ordinal).Select(x => x + "\n"));
            // Independent component comparator, not delimiter-key sorting.
            var expected = rows.OrderBy(x => x.Split('|')[1], StringComparer.Ordinal)
                .ThenBy(x => x.Split('|')[2], StringComparer.Ordinal).ToArray();
            if (!expected.SequenceEqual(rows.OrderBy(x => x, StringComparer.Ordinal))) differentWireOrder++;
            var evaluated = FiniteOntologyInference.Evaluate(Encoding.ASCII.GetBytes(wire));
            var checkedTrace = Verify(wire, T);
            Check(evaluated.Status == FiniteOntologyStatus.Complete && evaluated.Facts.SequenceEqual(expected));
            Check(checkedTrace.Status == FiniteOntologyStatus.Complete && checkedTrace.Facts.SequenceEqual(expected));
            Check(Verify(wire, T, expected.Length, checkedTrace.Work).Facts.SequenceEqual(expected));
        }
        Check(differentWireOrder == 254);

        // A body-only variable, wrong type, omitted step, missing LF and empty domain.
        string typed = H + "C|a|X\nC|b|Y\nR|edge|X|Y\nR|goal|X\nF|edge|a|b\nQ|r|goal,?x|edge,?x,?y\n";
        var good = Verify(typed, T + "P|r|a|b\n");
        Check(good.Status == FiniteOntologyStatus.Complete && good.Work == 13 &&
            good.Facts.SequenceEqual(new[] { "F|edge|a|b", "F|goal|a" }));
        Check(Verify(typed, T + "P|r|b|a\n").Status == FiniteOntologyStatus.Invalid);
        Check(Verify(typed, T + "P|r|a\n").Status == FiniteOntologyStatus.Invalid);
        Check(Verify(typed, T).Status == FiniteOntologyStatus.Invalid);
        Check(Verify(typed, T + "P|r|a|b").Status == FiniteOntologyStatus.Invalid);
        var empty = Verify(H + "R|a|X\nR|b|X\nQ|r|b,?x|a,?x\n", T, f: 0, w: 3);
        Check(empty.Status == FiniteOntologyStatus.Complete && empty.Work == 3 && empty.Facts.Count == 0);
        Console.WriteLine($"ATTO_ONTOLOGY_NET_PORTABLE_HOST_PASS valid={valid} mutations={mutants} cuts={cuts}");
    }
}
