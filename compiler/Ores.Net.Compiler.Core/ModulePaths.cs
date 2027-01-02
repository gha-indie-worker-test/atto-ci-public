namespace Ores.Net.Compiler;

// Dotted module names (atto-spec import-selectors-v1, sections 2 and 4).
// `define module foo.bar.baz as ... end` declares one flat logical name. It is
// not nested in foo.bar, and no prefix has to exist.
public static partial class OresStructuredParser
{
    private const int MaxModuleComponents = 8;

    // The keyword table of atto-spec chapter 16. None of them names a module or a declaration,
    // except that `do` and `done` may name a function or a method.
    private static readonly HashSet<string> ModuleKeywords = new((
        "abstract actor arr as async await block break catch cb class conforms const continue " +
        "contract cpu def default defer define do done elif else elseif end eq extends false fi " +
        "finally fnc for from generator gpu if ifnot impl implements import interface is isoactor " +
        "let loop match matches module mut namespace nb neq new nlex null obj of over panic private " +
        "pub quantum raise readch recover return routine rt select self shared spawn static struct " +
        "super suspends switch then throw trait trap true try type typeof types unless untrusted val " +
        "void while writech yield").Split(' '), StringComparer.Ordinal);

    private static bool AtModuleHeaderName(List<Token> tokens, int at) =>
        at > 1 && tokens[at - 1].Text == "module" &&
        (tokens[at - 2].Text == "define" || at > 2 && tokens[at - 2].Text == "pub" && tokens[at - 3].Text == "define") &&
        PortableUnicodeIdentifier.IsName(tokens[at].Text);

    /// <summary>
    /// Joins each module path into one token, in module headers and where a path
    /// qualifies a member, and keeps its offset. The longest known path wins.
    /// A function whose own names could also own a path it uses is refused.
    /// With <paramref name="plainNames"/> that also covers modules of this file
    /// whose name has no dot; otherwise the caller decides about those.
    /// </summary>
    private static List<Token> JoinModulePaths(List<Token> tokens, int start, IEnumerable<string> imported, bool plainNames)
    {
        var known = imported.ToHashSet(StringComparer.Ordinal);
        var declared = new HashSet<string>(StringComparer.Ordinal);
        for (int at = start; at < tokens.Count; at++)
            if (AtModuleHeaderName(tokens, at))
            {
                int count = Components(at);
                if (count > MaxModuleComponents)
                    throw new FormatException($"Module name exceeds eight components at offset {tokens[at].Offset}");
                for (int part = at; part < at + 2 * count; part += 2)
                    if (ModuleKeywords.Contains(tokens[part].Text))
                        throw new FormatException($"E_RESERVED: '{tokens[part].Text}' is a reserved word and cannot be used in a module name at offset {tokens[part].Offset}");
                declared.Add(PathAt(at, count));
            }
        known.UnionWith(declared);
        if (!(plainNames && declared.Count != 0) && !known.Any(name => name.Contains('.'))) return tokens;

        var joined = tokens.GetRange(0, start);
        var scopes = new ModulePathScopes(tokens);
        for (int at = start; at < tokens.Count;)
        {
            scopes.Enter(at);
            Token token = tokens[at];
            bool member = at > 0 && tokens[at - 1].Text == ".";
            int count = 1;
            if (AtModuleHeaderName(tokens, at)) count = Components(at);
            else if (!member && PortableUnicodeIdentifier.IsName(token.Text))
            {
                count = Math.Min(Components(at), MaxModuleComponents);
                while (count > 0 && !(Text(at + 2 * count - 1) == "." && known.Contains(PathAt(at, count)))) count--;
                if (count > 1 || count == 1 && plainNames && declared.Contains(token.Text)) scopes.Use(token);
                // A call and the qualifier of an imported module declare nothing.
                else if (count == 0 && Text(at + 1) != "(") scopes.Name(token.Text);
                count = Math.Max(count, 1);
            }
            joined.Add(count == 1 ? token : token with { Text = PathAt(at, count) });
            at += 2 * count - 1;
        }
        scopes.FinishClass();
        return joined;

        string Text(int at) => at < tokens.Count ? tokens[at].Text : "";
        string PathAt(int at, int count) => string.Join('.', Enumerable.Range(0, count).Select(i => tokens[at + 2 * i].Text));
        int Components(int at)
        {
            int count = 1;
            while (Text(at + 2 * count - 1) == "." && PortableUnicodeIdentifier.IsName(Text(at + 2 * count))) count++;
            return count;
        }
    }

    /// <summary>
    /// The names that could also own a module path: the parameters and locals of
    /// one callable, and the fields of the class around it (rule 5). Methods need
    /// no keyword, so inside a class a callable also ends where its body closes.
    /// A callable that does not use the path keeps the name free.
    /// </summary>
    private sealed class ModulePathScopes(List<Token> tokens)
    {
        private readonly List<Token> used = [], classUsed = [];
        private readonly HashSet<string> names = new(StringComparer.Ordinal), fields = new(StringComparer.Ordinal);
        private int depth, parens, classDepth;
        private bool inHeader, inClass;

        private bool MemberLevel => inClass && parens == 0 && depth == classDepth;

        internal void Use(Token root) => used.Add(root);
        internal void Name(string name) => (MemberLevel ? fields : names).Add(name);

        internal void Enter(int at)
        {
            bool named = at + 1 < tokens.Count && PortableUnicodeIdentifier.IsName(tokens[at + 1].Text);
            switch (tokens[at].Text)
            {
                case "define": FinishClass(); break;
                case "class" or "actor" or "struct" when named: FinishClass(); inHeader = true; break;
                case "as" when inHeader: OpenClass(); break;
                case "fnc" or "routine" or "mtd" when named: Finish(); break;
                // A typed return prefix, as in `fnc <int> name()`.
                case "fnc" or "routine" when tokens[at + 1].Text == "<": Finish(); break;
                case "pub" or "private": Finish(); break;
                case "end" when MemberLevel: FinishClass(); break;
                case "(" or "[": parens++; break;
                case ")" or "]": if (parens != 0) parens--; break;
                case "{":
                    depth++;
                    if (inHeader) OpenClass();
                    break;
                case "}":
                    if (depth != 0) depth--;
                    if (inClass && depth < classDepth) FinishClass();
                    else if (MemberLevel) Finish();
                    break;
            }
        }

        private void OpenClass()
        {
            inHeader = false;
            inClass = true;
            classDepth = depth;
        }

        // Ends one callable. Its paths still count against the class's fields.
        private void Finish()
        {
            Reject(used, names);
            names.Clear();
            if (inClass) classUsed.AddRange(used);
            used.Clear();
        }

        internal void FinishClass()
        {
            Finish();
            Reject(classUsed, fields);
            inHeader = inClass = false;
            classUsed.Clear();
            fields.Clear();
        }

        private static void Reject(List<Token> used, HashSet<string> names)
        {
            foreach (Token root in used)
                if (names.Contains(root.Text))
                    throw new FormatException($"E_MODULE_PATH_AMBIGUOUS: '{root.Text}' starts a module path and is also a name in this scope; " +
                        $"rename it or import the module with 'as' at offset {root.Offset}");
        }
    }
}
