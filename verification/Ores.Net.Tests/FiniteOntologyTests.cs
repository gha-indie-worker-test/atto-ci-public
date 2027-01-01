using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Ores.Net.Compiler;
using Ores.Net.Runtime;

internal static class FiniteOntologyTests
{
    private const string Header = "ATTO-ONTOLOGY-FINITE/1\n";

    private static void Check(bool condition, string message)
    {
        if (!condition) throw new Exception("Finite ontology: " + message);
    }

    private static FiniteOntologyResult Evaluate(string rows, int facts = 4096, int work = 1_000_000) =>
        FiniteOntologyInference.Evaluate(Encoding.UTF8.GetBytes(Header + rows), facts, work);

    internal static void Run()
    {
        SourceConcepts();
        FiniteOntologyCertificateTests.Run();
        var empty = Evaluate(string.Empty);
        Check(empty.Status == FiniteOntologyStatus.Complete && empty.Work == 1 && empty.Facts.Count == 0,
            "empty fixed point");
        const string ground = "R|zero\nQ|seed|zero\n";
        var seeded = Evaluate(ground, facts: 1, work: 12);
        Check(seeded.Status == FiniteOntologyStatus.Complete && seeded.Work == 12 &&
            seeded.Facts.SequenceEqual(new[] { "F|zero" }), "zero-arity ground rule and exact work");
        for (int i = 0; i < 12; i++)
            Rejected(Evaluate(ground, work: i), FiniteOntologyStatus.Indeterminate);
        Rejected(Evaluate(ground, facts: 0), FiniteOntologyStatus.Indeterminate);
        Rejected(Evaluate(ground, work: -1), FiniteOntologyStatus.Invalid);
        Rejected(FiniteOntologyInference.Evaluate(new byte[65537]), FiniteOntologyStatus.Indeterminate);
        Rejected(Evaluate("C|" + new string('a', 1024) + "|Node\n"), FiniteOntologyStatus.Indeterminate);
        Rejected(Evaluate(string.Concat(Enumerable.Range(0, 513).Select(i => $"R|r{i:D3}\n"))),
            FiniteOntologyStatus.Indeterminate);
        foreach (string malformed in new[]
        {
            "\n", "R|x\r\n", "R|x", "R|é\n", "R|x\nR|x\n", "R|z\nR|a\n",
            "C|a|One\nC|a|Two\n", "R|x|One\nF|x|missing\n",
            "C|a|One\nR|x|Two\nF|x|a\n", "R|x|One\nQ|unsafe|x,?v\n",
            "R|x|One\nR|y|Two\nQ|bad|x,?v|y,?v\n",
            "R|x\nQ|same|x\nQ|same|x|x\n",
        })
            Rejected(Evaluate(malformed), FiniteOntologyStatus.Invalid);

        var workLedger = new StringBuilder();
        for (int graph = 0; graph < 512; graph++)
            workLedger.Append(CheckGraph(graph).ToString(CultureInfo.InvariantCulture)).Append('\n');
        // Exact C++ host evaluator at atto-source.llvm 549b4299ef7c, in mask order.
        string workDigest = Convert.ToHexStringLower(SHA256.HashData(
            Encoding.ASCII.GetBytes(workLedger.ToString())));
        Check(workDigest == "681afbfa8366182791d37e0708dc9bbcb64e9d5cf8f9deb1a84139015eb01800",
            "all 512 work counts agree with the C++ evaluator");
        Console.WriteLine("ATTO_FINITE_ONTOLOGY_NET_HOST_PASS graphs=512 cutoff_vectors=12");
    }

    private static void SourceConcepts()
    {
        const string source = """
            // Declarations can follow their use.
            define ontology DistributedSystems as
                fact coordinates(coordinator, lease_protocol);
                relation coordinates(Actor, Protocol);
                constant lease_protocol: Protocol;
                entity Protocol;
                entity Actor;
                constant coordinator: Actor;
                entity Unused;
            end
            define ontology Testing as
                entity Actor;
                relation ready();
                fact ready();
            end
            """;
        var exported = FiniteOntologySource.Compile(source, "DistributedSystems");
        Check(exported.Entities.SequenceEqual(new[] { "Actor", "Protocol", "Unused" }),
            "include unused concepts in source metadata");
        Check(exported.FiniteIr == Header + "C|coordinator|Actor\nC|lease_protocol|Protocol\n" +
            "R|coordinates|Actor|Protocol\nF|coordinates|coordinator|lease_protocol\n", "canonical source export");
        var closure = FiniteOntologyInference.Evaluate(Encoding.ASCII.GetBytes(exported.FiniteIr));
        Check(closure.Status == FiniteOntologyStatus.Complete && closure.Facts.Count == 1,
            "source-to-interchange-to-host execution");
        Check(FiniteOntologySource.Compile(source, "Testing").FiniteIr == Header + "R|ready\nF|ready\n",
            "separate concept scopes");
        foreach (string mutant in new[]
        {
            source.Replace("Actor, Protocol", "Protocol, Actor", StringComparison.Ordinal),
            source.Replace("entity Unused;", "entity Actor;", StringComparison.Ordinal),
            source.Replace("constant lease_protocol: Protocol;", "", StringComparison.Ordinal),
            source.Replace("fact ready();", "fact ready(); fact ready();", StringComparison.Ordinal),
            source.Replace("entity Actor;", "entity Actor extends Parent;", StringComparison.Ordinal),
            source.Replace("fact ready();", "rule goal: ready();", StringComparison.Ordinal),
            source + "\0" + source,
        })
        {
            try { _ = FiniteOntologySource.Compile(mutant, "DistributedSystems"); }
            catch (FormatException) { continue; }
            throw new Exception("Invalid ontology source produced an artifact");
        }
    }

    private static void Rejected(FiniteOntologyResult result, FiniteOntologyStatus status) =>
        Check(result.Status == status && result.Facts.Count == 0 && result.Work == 0,
            $"expected atomic {status}, received {result.Status}");

    private static int CheckGraph(int mask)
    {
        var reachable = new bool[3, 3];
        var source = new StringBuilder("C|a|Node\nC|b|Node\nC|c|Node\nR|edge|Node|Node\nR|path|Node|Node\n");
        var expected = new List<string>();
        for (int i = 0; i < 3; i++)
            for (int j = 0; j < 3; j++)
                if ((mask & 1 << (i * 3 + j)) != 0)
                {
                    reachable[i, j] = true;
                    string edge = $"F|edge|{(char)('a' + i)}|{(char)('a' + j)}";
                    source.Append(edge).Append('\n');
                    expected.Add(edge);
                }
        source.Append("Q|base|path,?x,?y|edge,?x,?y\nQ|step|path,?x,?z|path,?x,?y|edge,?y,?z\n");
        for (int k = 0; k < 3; k++)
            for (int i = 0; i < 3; i++)
                for (int j = 0; j < 3; j++)
                    reachable[i, j] |= reachable[i, k] && reachable[k, j];
        for (int i = 0; i < 3; i++)
            for (int j = 0; j < 3; j++)
                if (reachable[i, j]) expected.Add($"F|path|{(char)('a' + i)}|{(char)('a' + j)}");
        var actual = Evaluate(source.ToString());
        Check(actual.Status == FiniteOntologyStatus.Complete && actual.Facts.SequenceEqual(expected),
            $"reachable pairs for graph {mask}");
        Rejected(Evaluate(source.ToString(), work: actual.Work - 1), FiniteOntologyStatus.Indeterminate);
        Check(Evaluate(source.ToString(), work: actual.Work).Facts.SequenceEqual(expected),
            $"stable exact cutoff for graph {mask}");
        return actual.Work;
    }
}
