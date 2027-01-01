using System.Text;

namespace Ores.Net.Compiler;

/// <summary>Export of one checked ontology from a dedicated source unit.</summary>
public sealed record FiniteOntologyExport(string Name, IReadOnlyList<string> Entities, string FiniteIr);

public static class FiniteOntologySource
{
    public const int MaximumSourceBytes = 65536;
    private const string Header = "ATTO-ONTOLOGY-FINITE/1\n";
    private static readonly StringComparer Ordinal = StringComparer.Ordinal;

    public static FiniteOntologyExport Compile(string source, string ontology)
    {
        ArgumentNullException.ThrowIfNull(source);
        ArgumentNullException.ThrowIfNull(ontology);
        if (source.Length > MaximumSourceBytes || Encoding.UTF8.GetByteCount(source) > MaximumSourceBytes)
            throw new FormatException("E_ONTOLOGY_LIMIT: source exceeds 65536 bytes");
        if (source.Contains('\0')) throw new FormatException("E_ONTOLOGY_SOURCE: unexpected NUL");
        return new Parser(source).Compile(ontology);
    }

    private sealed class Parser(string source)
    {
        private int cursor, members;

        public FiniteOntologyExport Compile(string selected)
        {
            var names = new HashSet<string>(Ordinal);
            FiniteOntologyExport? result = null;
            while (Peek() != '\0')
            {
                ExpectWord("define");
                ExpectWord("ontology");
                string name = Word();
                Require(names.Add(name), $"duplicate ontology {name}");
                ExpectWord("as");
                var declaration = ReadDeclaration(name);
                if (name == selected) result = declaration;
            }
            return result ?? throw Error($"unknown ontology {selected}");
        }

        private FiniteOntologyExport ReadDeclaration(string name)
        {
            var entities = new SortedSet<string>(Ordinal);
            var constants = new Dictionary<string, (string Type, int Site)>(Ordinal);
            var relations = new Dictionary<string, (string[] Types, int Site)>(Ordinal);
            var facts = new List<(string Name, string[] Args, int Site)>();
            for (;;)
            {
                int site = cursor;
                string member = Word();
                if (member == "end") break;
                if (++members > 512)
                    throw new FormatException("E_ONTOLOGY_LIMIT: source exceeds 512 members");
                string id = Word();
                switch (member)
                {
                    case "entity":
                        Require(entities.Add(id), $"duplicate entity {id}");
                        break;
                    case "constant":
                        Expect(':');
                        Require(constants.TryAdd(id, (Word(), site)), $"duplicate constant {id}");
                        break;
                    case "relation":
                        Require(relations.TryAdd(id, (Arguments(), site)), $"duplicate relation {id}");
                        break;
                    case "fact":
                        facts.Add((id, Arguments(), site));
                        break;
                    default:
                        throw Error($"unsupported member {member}", site);
                }
                Expect(';');
            }

            var constantRows = new SortedSet<string>(Ordinal);
            var relationRows = new SortedSet<string>(Ordinal);
            var factRows = new SortedSet<string>(Ordinal);
            foreach (var (id, (type, site)) in constants)
            {
                Require(entities.Contains(type), $"unknown entity {type}", site);
                constantRows.Add($"C|{id}|{type}");
            }
            foreach (var (id, (types, site)) in relations)
            {
                foreach (string type in types)
                    Require(entities.Contains(type), $"unknown entity {type}", site);
                relationRows.Add(Row('R', id, types));
            }
            foreach (var (id, arguments, site) in facts)
            {
                if (!relations.TryGetValue(id, out var relation) || relation.Types.Length != arguments.Length)
                    throw Error($"unknown relation or wrong arity for {id}", site);
                for (int i = 0; i < arguments.Length; i++)
                    Require(constants.TryGetValue(arguments[i], out var constant)
                        && constant.Type == relation.Types[i],
                        $"unknown or ill-typed argument {arguments[i]} in {id}", site);
                Require(factRows.Add(Row('F', id, arguments)), $"duplicate fact {id}", site);
            }

            var ir = new StringBuilder(Header);
            foreach (var row in constantRows.Concat(relationRows).Concat(factRows))
                ir.Append(row).Append('\n');
            if (ir.Length > 65536)
                throw new FormatException("E_ONTOLOGY_LIMIT: output exceeds 65536 bytes");
            return new FiniteOntologyExport(name, Array.AsReadOnly(entities.ToArray()), ir.ToString());
        }

        private static string Row(char tag, string id, string[] args) =>
            args.Length == 0 ? $"{tag}|{id}" : $"{tag}|{id}|{string.Join('|', args)}";

        private string[] Arguments()
        {
            Expect('(');
            var args = new List<string>();
            if (Peek() != ')')
                for (;;)
                {
                    if (args.Count == 8)
                        throw new FormatException("E_ONTOLOGY_LIMIT: arity exceeds eight");
                    args.Add(Word());
                    if (Peek() != ',') break;
                    cursor++;
                }
            Expect(')');
            return args.ToArray();
        }

        private char Peek()
        {
            for (;;)
            {
                while (cursor < source.Length && source[cursor] is ' ' or '\t' or '\r' or '\n') cursor++;
                if (source.AsSpan(cursor).StartsWith("//", StringComparison.Ordinal))
                {
                    int end = source.IndexOf('\n', cursor);
                    cursor = end < 0 ? source.Length : end + 1;
                    continue;
                }
                return cursor == source.Length ? '\0' : source[cursor];
            }
        }

        private string Word()
        {
            Require(Start(Peek()), "expected ASCII identifier");
            int start = cursor++;
            while (cursor < source.Length && (Start(source[cursor]) || char.IsAsciiDigit(source[cursor])))
                cursor++;
            Require(cursor - start <= 64, "identifier exceeds 64 bytes", start);
            return source[start..cursor];
        }

        private static bool Start(char c) => char.IsAsciiLetter(c) || c == '_';

        private void ExpectWord(string word) => Require(Word() == word, $"expected {word}");

        private void Expect(char token)
        {
            Require(Peek() == token, $"expected '{token}'");
            cursor++;
        }

        private void Require(bool valid, string message, int? site = null)
        {
            if (!valid) throw Error(message, site);
        }

        private FormatException Error(string message, int? site = null) =>
            new($"E_ONTOLOGY_SOURCE: {message} at offset {site ?? cursor}");
    }
}
