using System.Text;

namespace Ores.Net.Runtime;

public enum FiniteOntologyStatus { Complete, Invalid, Indeterminate }

/// <summary>Host inference result. Facts are F records in tuple order, not input wire order.
/// Sort records ordinally before canonical wire export. No admission authority.</summary>
public sealed record FiniteOntologyResult(
    FiniteOntologyStatus Status, IReadOnlyList<string> Facts, int Work);

/// <summary>Bounded positive closure for ATTO-ONTOLOGY-FINITE/1 byte snapshots.</summary>
public static partial class FiniteOntologyInference
{
    private const string Header = "ATTO-ONTOLOGY-FINITE/1\n";
    private const int MaxBytes = 65536;
    private const int MaxRecords = 512;
    private const int MaxRecordBytes = 1024;
    private const int MaxArity = 8;
    private const int MaxBody = 8;
    private static readonly StringComparer Ordinal = StringComparer.Ordinal;

    private sealed record Rule(string Id, string[] Head, string[][] Body,
        KeyValuePair<string, string>[] Variables);

    private sealed class Rejection(FiniteOntologyStatus status) : Exception
    {
        public FiniteOntologyStatus Status { get; } = status;
    }

    public static FiniteOntologyResult Evaluate(
        ReadOnlySpan<byte> input, int maxFacts = 4096, int maxWork = 1_000_000)
    {
        if (maxFacts is < 0 or > 4096 || maxWork is < 0 or > 1_000_000)
            return Reject(FiniteOntologyStatus.Invalid);
        if (input.Length > MaxBytes) return Reject(FiniteOntologyStatus.Indeterminate);
        try
        {
            // Latin-1 copies bytes without replacement; validate the copy before parsing.
            string text = Encoding.Latin1.GetString(input);
            var (_, relations, facts, rules) = Decode(text);
            return Close(relations, facts, rules, maxFacts, maxWork);
        }
        catch (Rejection failure)
        {
            return Reject(failure.Status);
        }
    }

    private static FiniteOntologyResult Reject(FiniteOntologyStatus status) =>
        new(status, Array.Empty<string>(), 0);

    private static void Require(bool valid)
    {
        if (!valid) throw new Rejection(FiniteOntologyStatus.Invalid);
    }

    private static void RequireCapacity(bool available)
    {
        if (!available) throw new Rejection(FiniteOntologyStatus.Indeterminate);
    }

    private static bool LetterOrUnderscore(char c) =>
        c is >= 'A' and <= 'Z' or >= 'a' and <= 'z' or '_';

    private static bool IdentifierStart(char c) => LetterOrUnderscore(c) || char.IsAsciiDigit(c);

    private static bool Identifier(string value)
    {
        if (value.Length is < 1 or > 64 || !IdentifierStart(value[0])) return false;
        return value.All(c => IdentifierStart(c) || c is '.' or ':' or '-');
    }

    private static bool Variable(string value) => value.Length is >= 2 and <= 64
        && value[0] == '?' && LetterOrUnderscore(value[1])
        && value.AsSpan(2).IndexOfAnyExcept(
            "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_") < 0;

    private static (Dictionary<string, string> Constants, SortedDictionary<string, string[]> Relations,
        List<string[]> Facts, List<Rule> Rules)
        Decode(string text)
    {
        Require(text.StartsWith(Header, StringComparison.Ordinal) && text[^1] == '\n');
        var constants = new Dictionary<string, string>(Ordinal);
        var relations = new SortedDictionary<string, string[]>(Ordinal);
        var facts = new List<string[]>();
        var rules = new List<Rule>();
        var ruleNames = new HashSet<string>(Ordinal);
        int previousTag = -1;
        string previousRow = "";
        int count = 0;
        for (int offset = Header.Length; offset < text.Length;)
        {
            int end = text.IndexOf('\n', offset);
            RequireCapacity(++count <= MaxRecords && end - offset <= MaxRecordBytes);
            string row = text[offset..end];
            offset = end + 1;
            Require(row.All(c => c is >= '!' and <= '~'));
            var fields = row.Split('|');
            Require(fields.Length >= 2 && fields[0].Length == 1 && fields.All(x => x.Length > 0));
            int tag = "CRFQ".IndexOf(fields[0][0]);
            Require(tag >= 0 && (tag > previousTag ||
                tag == previousTag && Ordinal.Compare(previousRow, row) < 0));
            previousRow = row;
            previousTag = tag;
            switch (fields[0][0])
            {
                case 'C':
                    Require(fields.Length == 3 && Identifier(fields[1]) && Identifier(fields[2])
                        && constants.TryAdd(fields[1], fields[2]));
                    break;
                case 'R':
                    RequireCapacity(fields.Length - 2 <= MaxArity);
                    Require(Identifier(fields[1]) && fields.Skip(2).All(Identifier)
                        && relations.TryAdd(fields[1], fields[2..]));
                    break;
                case 'F':
                    facts.Add(fields[1..]);
                    CheckAtom(facts[^1], constants, relations, null, false);
                    break;
                case 'Q':
                    RequireCapacity(fields.Length - 3 <= MaxBody);
                    Require(fields.Length >= 3 && Identifier(fields[1]) && ruleNames.Add(fields[1]));
                    var head = fields[2].Split(',');
                    var body = fields.Skip(3).Select(field => field.Split(',')).ToArray();
                    var variables = new Dictionary<string, string>(Ordinal);
                    foreach (var atom in body) CheckAtom(atom, constants, relations, variables, true);
                    CheckAtom(head, constants, relations, variables, false);
                    rules.Add(new Rule(fields[1], head, body, variables.OrderBy(v => v.Key, Ordinal).ToArray()));
                    break;
            }
        }
        return (constants, relations, facts, rules);
    }

    private static void CheckAtom(string[] atom, Dictionary<string, string> constants,
        SortedDictionary<string, string[]> relations, Dictionary<string, string>? variables,
        bool bind)
    {
        RequireCapacity(atom.Length - 1 <= MaxArity);
        if (!relations.TryGetValue(atom[0], out var signature) || signature.Length != atom.Length - 1)
            throw new Rejection(FiniteOntologyStatus.Invalid);
        for (int i = 1; i < atom.Length; i++)
        {
            string term = atom[i], type = signature[i - 1];
            if (variables is not null && Variable(term))
            {
                if (bind) variables.TryAdd(term, type);
                Require(variables.TryGetValue(term, out string? known) && known == type);
            }
            else
            {
                Require(constants.TryGetValue(term, out string? known) && known == type);
            }
        }
    }

    private static FiniteOntologyResult Close(SortedDictionary<string, string[]> relations,
        List<string[]> asserted, List<Rule> rules, int maxFacts, int maxWork)
    {
        var database = new SortedDictionary<string, SortedDictionary<string, string[]>>(Ordinal);
        foreach (string relation in relations.Keys)
            database.Add(relation, new SortedDictionary<string, string[]>(Ordinal));
        int count = 0, work = 0;

        void Charge()
        {
            RequireCapacity(work < maxWork);
            work++;
        }

        bool Insert(string[] row)
        {
            Charge();
            var rows = database[row[0]];
            string key = string.Join(',', row);
            if (rows.ContainsKey(key)) return false;
            RequireCapacity(count < maxFacts);
            rows.Add(key, row);
            count++;
            return true;
        }

        bool Derive(Rule rule, int depth, Dictionary<string, string> bindings,
            Dictionary<string, List<string[]>> snapshot)
        {
            Charge();
            if (depth == rule.Body.Length)
                return Insert(rule.Head.Select(term => term[0] == '?' ? bindings[term] : term).ToArray());
            bool added = false;
            var pattern = rule.Body[depth];
            foreach (var fact in snapshot[pattern[0]])
            {
                Charge();
                var next = new Dictionary<string, string>(bindings, Ordinal);
                bool matches = true;
                for (int i = 1; i < pattern.Length && matches; i++)
                {
                    string term = pattern[i];
                    matches = term[0] == '?'
                        ? next.TryAdd(term, fact[i]) || next[term] == fact[i]
                        : term == fact[i];
                }
                if (matches) added |= Derive(rule, depth + 1, next, snapshot);
            }
            return added;
        }

        foreach (var row in asserted) Insert(row);
        bool changed;
        do
        {
            Charge(); // One fixed-point round, including the final unchanged round.
            changed = false;
            var snapshot = new Dictionary<string, List<string[]>>(Ordinal);
            foreach (var (relation, rows) in database)
            {
                Charge();
                var copied = new List<string[]>(rows.Count);
                foreach (var row in rows.Values)
                {
                    Charge();
                    copied.Add(row);
                }
                snapshot.Add(relation, copied);
            }
            foreach (var rule in rules)
            {
                Charge();
                changed |= Derive(rule, 0, new Dictionary<string, string>(Ordinal), snapshot);
            }
        } while (changed);

        var result = new List<string>(count);
        foreach (var rows in database.Values)
            foreach (var row in rows.Values)
            {
                Charge();
                result.Add(string.Join(',', row));
            }
        // Comma precedes every admitted identifier character in ASCII.
        // Sorting keys gives tuple order, unlike sorting serialized F records.
        result.Sort(Ordinal);
        for (int i = 0; i < result.Count; i++)
            result[i] = "F|" + result[i].Replace(',', '|');
        return new(FiniteOntologyStatus.Complete, result.AsReadOnly(), work);
    }
}
