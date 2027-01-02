using System.Buffers.Binary;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace Ores.Net.Compiler;

/// <summary>
/// One SHA-256 for the code of each actor type of a program, and one for the code
/// outside its actors. An operator can compare a running process with a new source
/// by them (<c>atto deploy changed</c>).
///
/// A digest covers every generated member and type that the code can reach. Each
/// reference is the number of its target in the order the walk meets it, so names
/// and numbers that only depend on the rest of the program do not count. A reference
/// to another actor type is that type's name: its code has a digest of its own. The
/// fields of an enum's cases and the methods of a class count if the code names
/// them, so a new case does not change who only sends an old one. What
/// the walk cannot name belongs to every digest, because a wrong "unchanged" would
/// leave old code running, and a wrong "changed" only deploys something twice.
/// </summary>
internal sealed class ActorCodeDigests
{
    /// <summary>Encloses a number that the generated program does not keep.</summary>
    internal const char Mark = '\u0003';
    internal const string Outside = "-";
    private const string Program = "NominalProgram", Format = "atto-net-actor-code-v1";

    /// <param name="Roots">Members that are this actor's own code.</param>
    /// <param name="Starts">Members by which other code starts one.</param>
    internal sealed record Actor(string Name, IReadOnlyList<string> Roots, IReadOnlyList<string> Starts);

    /// <param name="Marks">The marks in the code that this actor can reach.</param>
    /// <param name="Starts">The actor types that this code starts.</param>
    internal sealed record Reached(string Sha256, IReadOnlyCollection<int> Marks, IReadOnlyCollection<string> Starts);

    private enum Kind { Word, Text, Interpolated, Sign, Mark }
    private readonly record struct Token(Kind Kind, string Text)
    {
        internal bool Is(char sign) => Kind == Kind.Sign && Text[0] == sign;
    }
    private sealed record Piece(string Owner, string Name, Token[] Tokens);

    private readonly Dictionary<(string Owner, string Name), List<Piece>> pieces = [];
    // Of enums and classes: what counts only when its name is used.
    private readonly Dictionary<string, SortedDictionary<string, List<Piece>>> onUse = new(StringComparer.Ordinal);
    private readonly HashSet<string> owners = new(StringComparer.Ordinal);
    private readonly HashSet<string> extensions = new(StringComparer.Ordinal);
    private readonly List<Piece> everywhere = [];
    private readonly Dictionary<string, (Actor Actor, bool Start)> actorMembers = new(StringComparer.Ordinal);

    /// <summary>Digests by actor name, and by <see cref="Outside"/>.</summary>
    internal static IReadOnlyDictionary<string, Reached> Of(string code, IReadOnlyList<Actor> actors)
    {
        var digests = new ActorCodeDigests();
        foreach (Actor actor in actors)
        {
            foreach (string name in actor.Roots) digests.actorMembers.Add(name, (actor, false));
            foreach (string name in actor.Starts) digests.actorMembers.Add(name, (actor, true));
        }
        digests.Split(Read(code));
        var found = new Dictionary<string, Reached>(StringComparer.Ordinal) { [Outside] = digests.Walk(null, ["Run", "RunAsync"]) };
        foreach (Actor actor in actors) found.Add(actor.Name, digests.Walk(actor, actor.Roots));
        return found;
    }

    /// <summary>The code as it is compiled, without marks.</summary>
    internal static string WithoutMarks(string code)
    {
        if (!code.Contains(Mark)) return code;
        var text = new StringBuilder(code.Length);
        string[] parts = code.Split(Mark);
        for (int at = 0; at < parts.Length; at += 2) text.Append(parts[at]);
        return text.ToString();
    }

    private Reached Walk(Actor? self, IReadOnlyList<string> roots)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        void Add(char kind, string text)
        {
            byte[] bytes = Encoding.UTF8.GetBytes(text);
            Span<byte> head = stackalloc byte[5];
            head[0] = (byte)kind;
            BinaryPrimitives.WriteInt32LittleEndian(head[1..], bytes.Length);
            hash.AppendData(head);
            hash.AppendData(bytes);
        }
        var numbers = new Dictionary<(string, string), int>();
        var open = new Queue<List<Piece>>();
        var marks = new SortedSet<int>();
        var starts = new SortedSet<string>(StringComparer.Ordinal);
        var used = new HashSet<string>(StringComparer.Ordinal);
        var types = new List<string>();
        var members = new HashSet<(string, string)>();
        void Refer(string owner, string name)
        {
            if (owner == Program && actorMembers.TryGetValue(name, out var known) && (known.Start || known.Actor != self))
            {
                if (known.Start) starts.Add(known.Actor.Name);
                Add('a', known.Actor.Name);
                return;
            }
            if (!numbers.TryGetValue((owner, name), out int number))
            {
                numbers.Add((owner, name), number = numbers.Count);
                open.Enqueue(pieces[(owner, name)]);
                if (owner.Length == 0 && onUse.ContainsKey(name)) types.Add(name);
            }
            Add('r', number.ToString(CultureInfo.InvariantCulture));
        }
        Add('f', Format);
        open.Enqueue(everywhere);
        foreach (string root in roots) if (pieces.ContainsKey((Program, root))) Refer(Program, root);
        do
            while (open.TryDequeue(out List<Piece>? next)) foreach (Piece piece in next) Read(piece);
        while (UseMembers());
        return new(Convert.ToHexStringLower(hash.GetHashAndReset()), marks, starts);

        // A call through an interface names the method and not the class, so a name counts for every type.
        bool UseMembers()
        {
            for (int type = 0; type < types.Count; type++)
                foreach (var (name, member) in onUse[types[type]])
                    if (used.Contains(name) && members.Add((types[type], name)))
                    {
                        Add('m', type.ToString(CultureInfo.InvariantCulture));
                        open.Enqueue(member);
                    }
            return open.Count != 0;
        }

        void Read(Piece piece)
        {
            Add('p', "");
            Token[] tokens = piece.Tokens;
            for (int at = 0; at < tokens.Length; at++)
            {
                Token token = tokens[at];
                switch (token.Kind)
                {
                    case Kind.Mark:
                        marks.Add(int.Parse(token.Text, CultureInfo.InvariantCulture));
                        break;
                    case Kind.Interpolated:
                        Add('t', token.Text);
                        // Its holes are code. Every name in it counts, also one that is only text.
                        foreach (Token inner in ActorCodeDigests.Read(token.Text[(token.Text.IndexOf('"') + 1)..], words: true)) Name([inner], 0);
                        break;
                    case Kind.Word when Name(tokens, at): break;
                    default: Add(token.Kind == Kind.Text ? 't' : 's', token.Text); break;
                }
            }

            bool Name(Token[] all, int at)
            {
                string word = all[at].Text;
                used.Add(word);
                if (at > 0 && all[at - 1].Is('.'))
                {
                    if (at > 1 && all[at - 2] is { Kind: Kind.Word } before && owners.Contains(before.Text) && pieces.ContainsKey((before.Text, word)))
                    {
                        Refer(before.Text, word);
                        return true;
                    }
                    if (!extensions.Contains(word)) return false;
                    foreach (string owner in owners.Order(StringComparer.Ordinal))
                        if (pieces.ContainsKey((owner, word))) Refer(owner, word);
                    return true;
                }
                if (piece.Owner.Length != 0 && pieces.ContainsKey((piece.Owner, word))) { Refer(piece.Owner, word); return true; }
                if (pieces.ContainsKey(("", word))) { Refer("", word); return true; }
                if (!owners.Contains(word)) return false;
                if (at + 2 < all.Length && all[at + 1].Is('.') && all[at + 2].Kind == Kind.Word && pieces.ContainsKey((word, all[at + 2].Text))) return true;
                foreach (string member in pieces.Keys.Where(key => key.Owner == word).Select(key => key.Name).Order(StringComparer.Ordinal).ToArray())
                    Refer(word, member);
                return true;
            }
        }
    }

    // ---- The generated C#: types at the top, and the members of static classes. ----

    private void Split(Token[] tokens)
    {
        int at = Array.FindIndex(tokens, token => token is { Kind: Kind.Word, Text: "namespace" });
        for (at = at < 0 ? 0 : Array.FindIndex(tokens, at, token => token.Is(';')) + 1; at < tokens.Length;)
        {
            int end = End(tokens, at, tokens.Length);
            int brace = Array.FindIndex(tokens, at, end - at, token => token.Is('{'));
            int kind = Array.FindIndex(tokens, at, (brace < 0 ? end : brace) - at, token => token is { Kind: Kind.Word, Text: "class" or "struct" or "interface" or "enum" });
            string? name = kind < 0 ? MemberName(tokens, at, end) : tokens[kind + 1].Text;
            bool split = kind >= 0 && tokens[kind].Text == "class" && brace >= 0 &&
                (name == Program || tokens.AsSpan(at, kind - at).Contains(new Token(Kind.Word, "static")));
            if (name is not null && brace >= 0 && (name.StartsWith("Enum_", StringComparison.Ordinal) || name.StartsWith("Class_", StringComparison.Ordinal)))
                Put("", name, Always(name, tokens, at, brace, end));
            else if (!split) Put("", name, tokens[at..end]);
            else
            {
                owners.Add(name!);
                for (int member = brace + 1; member < end - 1;)
                {
                    int last = End(tokens, member, end - 1);
                    Put(name!, MemberName(tokens, member, last), tokens[member..last]);
                    member = last;
                }
            }
            at = end;
        }
    }

    // How an enum is written down follows from its definition, which counts where it
    // is a message or state. Only generated code calls `Call_` methods.
    private static readonly string[] Written = ["Definition", "Write", "Read", "Encode", "Decode", "FromTag"];

    private Token[] Always(string type, Token[] tokens, int at, int brace, int end)
    {
        var always = new List<Token>(tokens[at..(brace + 1)]);
        if (!onUse.TryGetValue(type, out var known)) onUse.Add(type, known = new(StringComparer.Ordinal));
        for (int member = brace + 1; member < end - 1;)
        {
            int last = End(tokens, member, end - 1);
            Token[] text = tokens[member..last];
            string? name = MemberName(tokens, member, last);
            bool isEnum = type.StartsWith("Enum_", StringComparison.Ordinal);
            if (name is not null && (isEnum ? name[0] == 'F' && name.Length > 1 && char.IsDigit(name[1]) : name.StartsWith("Call_", StringComparison.Ordinal)))
            {
                if (!known.TryGetValue(name, out List<Piece>? same)) known.Add(name, same = []);
                same.Add(new Piece("", name, text));
            }
            else if (!isEnum || !Written.Contains(name)) always.AddRange(text);
            member = last;
        }
        return [.. always];
    }

    private void Put(string owner, string? name, Token[] tokens)
    {
        var piece = new Piece(owner, name ?? "", tokens);
        // A static constructor runs with whatever is used of its class.
        if (name is null || name == owner) { everywhere.Add(piece); return; }
        if (!pieces.TryGetValue((owner, name), out List<Piece>? known)) pieces.Add((owner, name), known = []);
        known.Add(piece);
        int open = Array.FindIndex(tokens, token => token.Is('('));
        if (owner.Length != 0 && open >= 0 && open + 1 < tokens.Length && tokens[open + 1] is { Kind: Kind.Word, Text: "this" }) extensions.Add(name);
    }

    private static int Depth(Token token) => token.Kind != Kind.Sign ? 0 : token.Text[0] switch { '(' or '[' or '{' => 1, ')' or ']' or '}' => -1, _ => 0 };

    // A declaration ends with `;`, or with the brace of its body.
    private static int End(Token[] tokens, int at, int limit)
    {
        bool value = false;
        for (int nested = 0; at < limit; at++)
        {
            nested += Depth(tokens[at]);
            if (nested != 0) continue;
            if (tokens[at].Is('=')) value = true;
            else if (tokens[at].Is(';')) return at + 1;
            else if (tokens[at].Is('}') && !value && !(at + 1 < limit && tokens[at + 1].Is('='))) return at + 1;
        }
        return limit;
    }

    // The first name before `(`, `=`, `{` or `;`, with its type parameters in between.
    private static string? MemberName(Token[] tokens, int at, int end)
    {
        for (; at < end; at++)
        {
            if (tokens[at].Is('(') || tokens[at].Is('['))
            {
                int nested = 0;
                do nested += Depth(tokens[at]); while (nested != 0 && ++at < end);
                continue;
            }
            if (tokens[at].Kind != Kind.Word || tokens[at].Text is "static" or "readonly" or "ref" or "async" or "internal" or "public" or "private" or "extern" or "unsafe" or "const" or "partial") continue;
            if (tokens[at].Text is "operator" or "implicit" or "explicit") return null;
            int next = at + 1;
            if (next < end && tokens[next].Is('<'))
                for (int nested = 0; next < end;)
                {
                    nested += tokens[next].Is('<') ? 1 : tokens[next].Is('>') ? -1 : 0;
                    next++;
                    if (nested == 0) break;
                }
            if (next < end && (tokens[next].Is('(') || tokens[next].Is('=') || tokens[next].Is('{') || tokens[next].Is(';'))) return tokens[at].Text;
        }
        return null;
    }

    // ---- C# as tokens, without comments, directives and layout. ----

    private static Token[] Read(string code, bool words = false)
    {
        var tokens = new List<Token>();
        bool Word(int at) => at < code.Length && (char.IsLetterOrDigit(code[at]) || code[at] == '_');
        for (int at = 0; at < code.Length;)
        {
            char here = code[at], next = at + 1 < code.Length ? code[at + 1] : '\0';
            int start = at;
            if (char.IsWhiteSpace(here)) { at++; continue; }
            if (char.IsLetter(here) || here == '_' || here == '@' && (char.IsLetter(next) || next == '_'))
            {
                for (at++; Word(at); at++) { }
                tokens.Add(new(Kind.Word, code[start..at]));
                continue;
            }
            if (words) { at++; tokens.Add(new(Kind.Sign, here.ToString())); continue; }
            if (here == '/' && next == '/' || here == '#')
            {
                at = code.IndexOf('\n', at);
                if (at < 0) break;
                continue;
            }
            if (here == '/' && next == '*') { at = code.IndexOf("*/", at + 2, StringComparison.Ordinal) + 2; continue; }
            if (here == Mark)
            {
                at = code.IndexOf(Mark, at + 1) + 1;
                tokens.Add(new(Kind.Mark, code[(start + 1)..(at - 1)]));
                continue;
            }
            if (char.IsDigit(here))
            {
                while (Word(at)) at++;
                tokens.Add(new(Kind.Text, code[start..at]));
                continue;
            }
            if (here == '\'')
            {
                for (at++; code[at] != '\''; at++) if (code[at] == '\\') at++;
                tokens.Add(new(Kind.Text, code[start..++at]));
                continue;
            }
            int quote = at;
            while (quote < code.Length && code[quote] is '$' or '@') quote++;
            if (quote < code.Length && code[quote] == '"')
            {
                bool holes = code.AsSpan(at, quote - at).Contains('$');
                at = EndOfString(code, quote, code.AsSpan(at, quote - at).Contains('@'), holes);
                string text = code[start..at];
                if (holes)
                {
                    string[] parts = text.Split(Mark);
                    for (int part = 1; part < parts.Length; part += 2) tokens.Add(new(Kind.Mark, parts[part]));
                    tokens.Add(new(Kind.Interpolated, WithoutMarks(text)));
                }
                // A digest cannot contain itself, so a string in marks is a place for one.
                else tokens.Add(new(Kind.Text, text.Contains(Mark) ? "\"\"" : text));
                continue;
            }
            tokens.Add(new(Kind.Sign, here.ToString()));
            at++;
        }
        return [.. tokens];
    }

    private static int EndOfString(string code, int quote, bool verbatim, bool holes)
    {
        int quotes = 0;
        while (quote + quotes < code.Length && code[quote + quotes] == '"') quotes++;
        if (quotes >= 3)
        {
            string close = new('"', quotes);
            return code.IndexOf(close, quote + quotes, StringComparison.Ordinal) + quotes;
        }
        int nested = 0;
        for (int at = quote + 1; at < code.Length; at++)
        {
            if (holes && code[at] is '{' or '}' && at + 1 < code.Length && code[at + 1] == code[at] && nested == 0) at++;
            else if (holes && code[at] == '{') nested++;
            else if (holes && code[at] == '}') nested--;
            else if (code[at] == '\\' && !verbatim) at++;
            else if (code[at] == '"')
            {
                if (nested != 0) at = EndOfString(code, at, verbatim: false, holes: false) - 1;
                else if (verbatim && at + 1 < code.Length && code[at + 1] == '"') at++;
                else return at + 1;
            }
        }
        throw new FormatException("NET_ACTOR_CODE: unterminated string in the generated program");
    }
}
