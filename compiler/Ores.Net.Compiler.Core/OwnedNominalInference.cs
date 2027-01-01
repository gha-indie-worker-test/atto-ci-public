namespace Ores.Net.Compiler;

// Type arguments a call leaves out: `equal(1, 2)` is `equal<int>(1, 2)`.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // By the source and the place of the call. A call inside an argument is read for
        // its own types, for those of the outer call, and when it is compiled.
        private readonly Dictionary<(SourceScope Scope, int At, IReadOnlyDictionary<string, NominalType>? Outer), NominalType[]> inferred = [];

        /// <summary>
        /// The type arguments of the call whose <c>(</c> is next. Reads the arguments once for
        /// their types, then puts everything back, so the call is compiled as if it named them.
        /// </summary>
        private NominalType[] InferTypeArguments(string name, Template template)
        {
            var key = (currentScope, index, typeArguments);
            if (inferred.TryGetValue(key, out NominalType[]? known)) return known;
            var found = new Dictionary<string, NominalType>(StringComparer.Ordinal);
            List<(int From, int To)> formals = Slices(template.Scope.Tokens, template.Body, signature: true);
            List<(int From, int To)> actuals = Slices(tokens, index);
            int start = index;
            for (int at = 0; at < actuals.Count && at < formals.Count; at++)
            {
                var (from, to) = actuals[at];
                int slot = at;
                if (tokens[from + 1].Text is ":" or "=")
                {
                    slot = formals.FindIndex(formal => template.Scope.Tokens[formal.To - 1].Text == tokens[from].Text);
                    if (slot < 0) throw Error("CALL", "unknown named argument " + tokens[from].Text);
                    from += 2;
                }
                // It says nothing about a type parameter, or has no type of its own.
                if (!Mentions(formals[slot]) || !HasOwnType(from, to)) continue;
                index = from;
                Unify(formals[slot].From, TypeOfExpression());
            }
            index = start;
            if (template.Parameters.FirstOrDefault(parameter => !found.ContainsKey(parameter)) is { } missing)
                throw Error("GENERIC", $"the arguments do not say what {missing} is; write {PlainName(name)}<{string.Join(", ", template.Parameters)}>");
            return inferred[key] = [.. template.Parameters.Select(parameter => found[parameter])];

            bool Mentions((int From, int To) formal) =>
                template.Scope.Tokens[formal.From..(formal.To - 1)].Any(token => template.Parameters.Contains(token.Text));

            // Matches the type at `at` in the signature with the type of an argument.
            void Unify(int at, NominalType actual)
            {
                List<Token> types = template.Scope.Tokens;
                while (types[at].Text is "take!" or "borrow!" or "share!" or "copy!" or "mut" or "rebind") at++;
                string word = types[at].Text;
                if (template.Parameters.Contains(word) && types[at + 1].Text != "<")
                {
                    if (found.TryAdd(word, actual) || found[word] == actual) return;
                    throw Error("TYPE", $"{word} cannot be both {DescribeType(found[word])} and {DescribeType(actual)}");
                }
                if (types[at + 1].Text != "<") return;
                NominalType?[] parts = word == actual.Name ? [actual.Argument, actual.Error]
                    : classes.TryGetValue(actual.Name, out Class? owner) && owner.TypeArguments is { } own &&
                      actual.Name.StartsWith(template.Scope.Canonical(word) + "_of", StringComparison.Ordinal) ? [.. own.Values] : [];
                int next = 0;
                foreach (var (from, _) in Slices(types, at + 1, signature: true))
                    if (next < parts.Length && parts[next++] is { } part) Unify(from, part);
            }
        }

        // The comma-separated parts of `(...)` or `<...>`, whose first token is at `open`.
        private static List<(int From, int To)> Slices(List<Token> source, int open, bool signature = false)
        {
            var slices = new List<(int From, int To)>();
            int depth = 0, from = open + 1;
            for (int at = open; source[at].Text.Length != 0; at++)
            {
                string text = source[at].Text;
                int types = at == open ? 0 : TypeListEnd(source, at, signature);
                if (types != 0) { at = types; continue; }
                if (text is "(" or "[" or "{" || at == open) depth++;
                else if (text is ")" or "]" or "}" || text == ">" && source[open].Text == "<") depth--;
                if (depth != 0 && (depth != 1 || text != ",")) continue;
                if (at > from) slices.Add((from, at));
                from = at + 1;
                if (depth == 0) return slices;
            }
            throw new FormatException("NET_NOMINAL_CALL: unterminated argument list");
        }

        // The `>` of a type list such as `<int, Array<String>>` at `at`, or 0. In a call only `name<...>(` has one; otherwise it is a comparison.
        private static int TypeListEnd(List<Token> source, int at, bool signature)
        {
            if (source[at].Text != "<") return 0;
            for (int depth = 0; ; at++)
            {
                string text = source[at].Text;
                depth += text == "<" ? 1 : text == ">" ? -1 : 0;
                if (depth == 0) return signature || source[at + 1].Text == "(" ? at : 0;
                if (text is not ("<" or ">" or "," or "." or "(" or ")" or "=>") && !char.IsAsciiLetter(text.FirstOrDefault())) return 0;
            }
        }

        // None or a lambda gets its type from the formal. Blocks and await can write
        // statements, so they are not read twice.
        private bool HasOwnType(int from, int to)
        {
            if (tokens[from].Text is "|" or "||" or "None" or "Ok" or "Err" or "[" or "fnc") return false;
            for (int at = from; at < to; at++)
                if (tokens[at].Text is "await" or "{" or "|" or "spawn" or "select" or "match" or "trap" or "trap!" or "nb" or "->") return false;
            return true;
        }

        private NominalType TypeOfExpression()
        {
            Dictionary<Binding, BindingLiveness> live = LiveBindings();
            Dictionary<Binding, BindingLiveness>[] flows = [.. exceptionalFlows.Select(flow => new Dictionary<Binding, BindingLiveness>(flow))];
            var (observer, effects, temporaries) = (borrowObserver, evaluatedEffects, callTemporaries.Count);
            borrowObserver = null;
            NominalType type = Expression().Type;
            borrowObserver = observer;
            evaluatedEffects = effects;
            callTemporaries.RemoveRange(temporaries, callTemporaries.Count - temporaries);
            Restore(live);
            for (int at = 0; at < flows.Length; at++)
                foreach (var (binding, state) in flows[at]) exceptionalFlows[at][binding] = state;
            return type;
        }
    }
}
