using System.Text;

namespace Ores.Net.Runtime;

public static partial class FiniteOntologyInference
{
    private const string TraceHeader = "ATTO-ONTOLOGY-TRACE/1";

    /// <summary>Independent typed trace replay and Cartesian saturation over an admitted byte snapshot.
    /// COMPLETE establishes only relative finite positive closure, never authorization or provenance.
    /// The caller owns both input buffers during copying. Logical work is not a physical time or heap bound.</summary>
    public static FiniteOntologyResult VerifyCertificate(
        ReadOnlySpan<byte> input, ReadOnlySpan<byte> certificate,
        int maxFacts = 4096, int maxWork = 1_000_000)
    {
        if (maxFacts is < 0 or > 4096 || maxWork is < 0 or > 1_000_000)
            return Reject(FiniteOntologyStatus.Invalid);
        if (input.Length > MaxBytes || certificate.Length > 262144)
            return Reject(FiniteOntologyStatus.Indeterminate);
        try
        {
            var (constants, _, asserted, rules) = Decode(Encoding.Latin1.GetString(input));
            string proof = Encoding.Latin1.GetString(certificate);
            Require(proof.EndsWith('\n') && proof.All(c => c == '\n' || c is >= '!' and <= '~'));
            string[] steps = proof.Split('\n');
            Require(steps.Length >= 2 && steps[0] == TraceHeader && steps[^1].Length == 0);
            RequireCapacity(steps.Length - 2 <= 4096);
            int work = 0;
            void Charge()
            {
                RequireCapacity(work < maxWork);
                work++;
            }

            var known = new HashSet<string>(Ordinal);
            foreach (var row in asserted)
            {
                Charge();
                RequireCapacity(known.Count < maxFacts);
                Require(known.Add(string.Join(',', row)));
            }
            var domains = new Dictionary<string, List<string>>(Ordinal);
            foreach (var (name, type) in constants.OrderBy(c => c.Key, Ordinal))
            {
                Charge();
                if (!domains.TryGetValue(type, out var domain))
                {
                    domain = new List<string>();
                    domains.Add(type, domain);
                }
                domain.Add(name);
            }
            var byId = new Dictionary<string, Rule>(Ordinal);
            foreach (Rule rule in rules)
            {
                Charge();
                byId.Add(rule.Id, rule);
            }

            static string Ground(string[] atom, Dictionary<string, string> env) =>
                string.Join(',', atom.Select(t => t[0] == '?' ? env[t] : t));
            bool Enabled(Rule rule, Dictionary<string, string> env) =>
                rule.Body.All(atom => known.Contains(Ground(atom, env)));

            for (int i = 1; i < steps.Length - 1; i++)
            {
                Charge();
                Require(steps[i].Length <= 4226);
                string[] fields = steps[i].Split('|');
                if (fields.Length < 2 || fields[0] != "P" ||
                    !byId.TryGetValue(fields[1], out var rule))
                    throw new Rejection(FiniteOntologyStatus.Invalid);
                Require(fields.Length == rule.Variables.Length + 2);
                var env = new Dictionary<string, string>(Ordinal);
                for (int j = 0; j < rule.Variables.Length; j++)
                {
                    Charge();
                    var variable = rule.Variables[j];
                    string value = fields[j + 2];
                    Require(constants.TryGetValue(value, out string? type) && type == variable.Value);
                    env.Add(variable.Key, value);
                }
                Require(Enabled(rule, env));
                string fact = Ground(rule.Head, env);
                Require(!known.Contains(fact));
                RequireCapacity(known.Count < maxFacts);
                known.Add(fact);
            }

            // No evaluator joins: enumerate every well-typed substitution independently.
            bool Saturated(Rule rule, int depth, Dictionary<string, string> env)
            {
                Charge();
                if (depth == rule.Variables.Length)
                    return !Enabled(rule, env) || known.Contains(Ground(rule.Head, env));
                var variable = rule.Variables[depth];
                if (!domains.TryGetValue(variable.Value, out var values)) return true;
                foreach (string value in values)
                {
                    env[variable.Key] = value;
                    if (!Saturated(rule, depth + 1, env)) return false;
                }
                env.Remove(variable.Key);
                return true;
            }
            foreach (Rule rule in rules)
            {
                Charge();
                Require(Saturated(rule, 0, new Dictionary<string, string>(Ordinal)));
            }
            var result = new List<string>(known.Count);
            foreach (string fact in known)
            {
                Charge();
                result.Add(fact);
            }
            // Comma precedes every admitted identifier character in ASCII.
            // Sorting keys gives tuple order, unlike sorting serialized F records.
            result.Sort(Ordinal);
            for (int i = 0; i < result.Count; i++)
                result[i] = "F|" + result[i].Replace(',', '|');
            return new(FiniteOntologyStatus.Complete, result.AsReadOnly(), work);
        }
        catch (Rejection failure)
        {
            return Reject(failure.Status);
        }
    }
}
