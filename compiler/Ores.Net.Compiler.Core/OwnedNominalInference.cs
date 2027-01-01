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
        /// <remarks>For a member such as <c>option.map(f)</c>, <paramref name="receiver"/> is the first argument.</remarks>
        private NominalType[] InferTypeArguments(string name, Template template, NominalType? receiver = null) =>
            InferTypeArguments(name, template, Formals(template), receiver);

        /// <param name="names">The fields of an enum variant, whose <c>{</c> or <c>(</c> is next instead.</param>
        /// <param name="given">The type arguments that the source names.</param>
        private NominalType[] InferTypeArguments(string name, Template template, List<(int From, int To)> places, NominalType? receiver = null,
            string[]? names = null, IReadOnlyDictionary<string, NominalType>? given = null)
        {
            var key = (currentScope, index, typeArguments);
            if (inferred.TryGetValue(key, out NominalType[]? known)) return known;
            var found = new Dictionary<string, NominalType>(given ?? new Dictionary<string, NominalType>(), StringComparer.Ordinal);
            // The places of a variant's fields hold their types only.
            List<(int From, int To, string Name)> formals = names is null
                ? [.. places.Select(place => TypeOfFormal(template.Scope.Tokens, place))]
                : [.. places.Zip(names, (place, field) => (place.From, place.To - 1, field))];
            List<(int From, int To)> actuals = Slices(tokens, index);
            if (receiver is not null)
            {
                Unify(formals[0].From, receiver);
                formals.RemoveAt(0);
            }
            var functions = new List<(int Formal, int From)>();
            int start = index;
            for (int at = 0; at < actuals.Count && at < formals.Count; at++)
            {
                var (from, to) = actuals[at];
                int slot = at;
                if (tokens[from + 1].Text is ":" or "=" && tokens[from].Text != "||")
                {
                    slot = formals.FindIndex(formal => formal.Name == tokens[from].Text);
                    if (slot < 0) throw Error("CALL", "unknown named argument " + tokens[from].Text);
                    from += 2;
                }
                // It may say nothing about a type parameter.
                if (Mentions(formals[slot])) Argument(formals[slot].From, from, to);
            }
            // A lambda can leave out the parameter types that the other arguments give.
            foreach (var (formal, from) in functions)
            {
                if (FunctionFormal(formal) is not { } signature) continue;
                lambdaParameters = [.. signature.Parameters.Select(at => TypeInTemplate(at))];
                index = from;
                NominalType actual = TypeOfExpression();
                lambdaParameters = null;
                Unify(formal, actual);
            }
            index = start;
            if (template.Parameters.FirstOrDefault(parameter => !found.ContainsKey(parameter)) is { } missing)
                throw Error("GENERIC", $"the {(names is null ? "arguments" : "fields")} do not say what {missing} is; write {PlainName(name)}<{string.Join(", ", template.Parameters)}>");
            return inferred[key] = [.. template.Parameters.Select(parameter => found[parameter])];

            void Argument(int formal, int from, int to)
            {
                List<Token> types = template.Scope.Tokens;
                while (types[formal].Text is "take!" or "borrow!" or "share!" or "copy!" or "mut" or "rebind") formal++;
                if (tokens[from].Text == "[" && types[formal].Text is "List" or "Array" && types[formal + 1].Text == "<")
                {
                    // The elements of a list say what its element type is.
                    foreach (var (first, end) in Slices(tokens, from)) Argument(formal + 2, first, end);
                    return;
                }
                if (HasOwnType(from, to))
                {
                    index = from;
                    Unify(formal, TypeOfExpression());
                }
                else if (AtLambda(tokens, from)) functions.Add((formal, from));
            }

            bool Mentions((int From, int To, string Name) formal) =>
                template.Scope.Tokens[formal.From..formal.To].Any(token => template.Parameters.Contains(token.Text));

            // The places of the parameter types and the result type of `fnc(A) => B`.
            (int[] Parameters, int Result)? FunctionFormal(int at)
            {
                List<Token> types = template.Scope.Tokens;
                while (types[at].Text == "Sendable" && types[at + 1].Text == "<") at += 2;
                while (types[at].Text == "(" && (types[at + 1].Text is "fnc" or "(" || SuspendWord(types[at + 1].Text))) at++;
                if (SuspendWord(types[at].Text)) at++;
                if (types[at].Text == "fnc") at++;
                if (types[at].Text != "(") return null;
                int[] parameters = [.. Slices(types, at, signature: true).Select(slice => slice.From)];
                for (int nested = 0; ; at++)
                {
                    nested += types[at].Text == "(" ? 1 : types[at].Text == ")" ? -1 : 0;
                    if (nested == 0) break;
                }
                return types[at + 1].Text is "=>" or "->" ? (parameters, at + 2)
                    : types[at + 1].Text == "=" && types[at + 2].Text == ">" ? (parameters, at + 3) : null;
            }

            // A type of the signature, once every type parameter in it is known.
            NominalType? TypeInTemplate(int at)
            {
                var (scope, outerIndex, outerArguments) = (currentScope, index, typeArguments);
                SwitchScope(template.Scope, at);
                typeArguments = template.Owner?.TypeArguments is { } own ? own.Concat(found).ToDictionary(StringComparer.Ordinal) : found;
                try
                {
                    int end = at;
                    for (int nested = 0; nested > 0 || tokens[end].Text is not ("," or ")" or "|"); end++)
                        nested += tokens[end].Text is "(" or "<" ? 1 : tokens[end].Text is ")" or ">" ? -1 : 0;
                    return tokens[at..end].Any(token => template.Parameters.Contains(token.Text) && !found.ContainsKey(token.Text)) ? null : ReadType();
                }
                finally
                {
                    SwitchScope(scope, outerIndex);
                    typeArguments = outerArguments;
                }
            }

            // Matches the type at `at` in the signature with the type of an argument.
            void Unify(int at, NominalType actual)
            {
                List<Token> types = template.Scope.Tokens;
                if (actual.Callable && FunctionFormal(at) is { } signature)
                {
                    foreach (var (parameter, type) in signature.Parameters.Zip(ParameterTypes(actual))) Unify(parameter, type);
                    Unify(signature.Result, actual.Argument!);
                    return;
                }
                while (types[at].Text is "take!" or "borrow!" or "share!" or "copy!" or "mut" or "rebind") at++;
                string word = types[at].Text;
                if (template.Parameters.Contains(word) && types[at + 1].Text != "<")
                {
                    if (found.TryAdd(word, actual) || found[word] == actual) return;
                    throw Error("TYPE", $"{word} cannot be both {DescribeType(found[word])} and {DescribeType(actual)}");
                }
                while (types[at + 1].Text == ".") word = types[at += 2].Text;
                if (types[at + 1].Text != "<") return;
                NominalType?[] known = word == actual.Name ? [actual.Argument, actual.Error]
                    : actual.Enum || actual.OwningEnum ? EnumOf(actual) is { TypeArguments: { } parts } declared && PlainName(instanceOf[declared.Key]) == word ? [.. parts.Values] : []
                    : classes.TryGetValue(actual.Name, out Class? owner) && owner.TypeArguments is { } own &&
                      PlainName(instanceOf[actual.Name]) == word ? [.. own.Values] : [];
                int next = 0;
                foreach (var (from, _) in Slices(types, at + 1, signature: true))
                    if (next < known.Length && known[next++] is { } part) Unify(from, part);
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
                // The commas between the parameters of a lambda, and in its result type.
                if (!signature && text is ("|" or "||") && (at == from || at == from + 1 && SuspendWord(source[from].Text)))
                {
                    if (text == "|") at = source.FindIndex(at + 1, token => token.Text is "|" or "");
                    if (source[at].Text.Length != 0 && source[at + 1].Text == ":") at = source.FindIndex(at + 1, token => token.Text is "->" or "");
                    if (source[at].Text.Length == 0) break;
                    continue;
                }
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

        // The `>` of a type list such as `<int, Array<String>>` at `at`, or 0. In a call only `name<...>(`,
        // `Name<...>.Variant` and `with <...>` have one; otherwise it is a comparison.
        private static int TypeListEnd(List<Token> source, int at, bool signature)
        {
            if (source[at].Text != "<") return 0;
            bool trailing = at > 0 && source[at - 1].Text == "with";
            for (int depth = 0; ; at++)
            {
                string text = source[at].Text;
                depth += text == "<" ? 1 : text == ">" ? -1 : 0;
                if (depth == 0) return signature || trailing || source[at + 1].Text is "(" or "." ? at : 0;
                if (text is not ("<" or ">" or "," or "." or "(" or ")" or "=>" or "->") && !(trailing && text == "=") && !char.IsAsciiLetter(text.FirstOrDefault())) return 0;
            }
        }

        // None or a lambda gets its type from the formal. Blocks and await can write
        // statements, so they are not read twice.
        private bool HasOwnType(int from, int to)
        {
            if (AtLambda(tokens, from) || tokens[from].Text is "None" or "Ok" or "Err" or "[" or "fnc" || LeavesArgumentsOpen(from, to)) return false;
            for (int at = from; at < to; at++)
                // The fields of a variant are not a block: `Poll.Ready { value: 4 }`.
                if (!(tokens[at].Text == "{" && at - 2 > from && tokens[at - 2].Text == ".") &&
                    tokens[at].Text is "await" or "{" or "|" or "spawn" or "select" or "match" or "trap" or "trap!" or "nb" or "->") return false;
            return true;
        }

        private NominalType TypeOfExpression()
        {
            Dictionary<Binding, BindingLiveness> live = LiveBindings();
            Dictionary<Binding, BindingLiveness>[] flows = [.. exceptionalFlows.Select(flow => new Dictionary<Binding, BindingLiveness>(flow))];
            var (observer, effects, temporaries) = (borrowObserver, evaluatedEffects, callTemporaries.Count);
            borrowObserver = null;
            bool priorTrial = onlyTheType;
            onlyTheType = true;
            NominalType type;
            try { type = ElementOf(Expression().Type); }
            finally { onlyTheType = priorTrial; }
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
