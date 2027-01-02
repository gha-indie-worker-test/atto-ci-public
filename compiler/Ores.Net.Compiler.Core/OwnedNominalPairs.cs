namespace Ores.Net.Compiler;

// `Pair<V>`, `Pair.of(key, value)` and `key := value` (atto-spec
// language/pair-literals-and-bindings-v3.md).
//
// A pair is an ordinary generic class that the compiler brings along, so it owns and
// drops its value like any other class. A file that gives the name `Pair` to something
// of its own keeps it, and `:=` still makes a built-in pair there.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string PairUnitIdentity = "@atto.compiler/pair", PairName = "Pair", PairArrow = ":=";

        private static readonly ResolvedSourceUnit PairUnit = new(PairUnitIdentity, """
            define pub class Pair<V> as
              pub final String key;
              pub final V value;
              constructor(rebind String key, rebind V value) { self.key = take! key; self.value = take! value; }
            end
            pub fnc make<V>(rebind String key, rebind V value): Pair<V> { return new Pair<V>(take! key, take! value); }
            """, false, null, []);

        /// <summary>Links the built-in pairs into every file that uses them, if there is one.</summary>
        private static bool NeedsPairs(SourceScope[] scopes)
        {
            static string File(SourceScope scope) => scope.Unit.Identity.Split('#')[0];
            HashSet<string> own = [.. scopes.Where(DeclaresPair).Select(File)];
            bool needed = false;
            foreach (SourceScope scope in scopes)
            {
                needed |= scope.Tokens.Any(token => token.Text == PairArrow);
                if (own.Contains(File(scope)) || !LinkPair(scope.Tokens)) continue;
                needed = true;
                scope.Imports.Add(PairName, new ResolvedSourceImport(new SourceImport("class", PairName, PairUnitIdentity, 0), PairUnitIdentity));
            }
            return needed;
        }

        private static bool DeclaresPair(SourceScope scope) => scope.Imports.ContainsKey(PairName) ||
            Enumerable.Range(1, scope.Tokens.Count - 1).Any(at => scope.Tokens[at].Text == PairName &&
                scope.Tokens[at - 1].Text is "class" or "struct" or "enum" or "interface" or "type" or "module" or "actor" or "fnc");

        // Writes the type `Pair<V>` as `Pair.Pair<V>`, like any imported class, and the older
        // `Pair<String, V>` as `Pair<V>`. Says whether the file names the built-in pairs.
        private static bool LinkPair(List<Token> all)
        {
            bool found = false;
            for (int at = 0; at + 2 < all.Count; at++)
            {
                if (all[at].Text != PairName || at > 0 && all[at - 1].Text == ".") continue;
                bool factory = all[at + 1].Text == "." && all[at + 2].Text == "of";
                int open = factory ? at + 3 : at + 1;
                if (!factory && all[open].Text != "<") continue;
                found = true;
                if (open + 2 < all.Count && all[open].Text == "<" && all[open + 1].Text is "String" or "string" && all[open + 2].Text == ",")
                    all.RemoveRange(open + 1, 2);
                if (factory) continue;
                all.Insert(at + 1, all[at]);
                all.Insert(at + 1, all[at] with { Text = "." });
                at += 2;
            }
            return found;
        }

        private bool AtPair => index + 1 < tokens.Count && tokens[index + 1].Text == PairArrow;

        private bool AtPairFactory => Current.Text == PairName && index + 2 < tokens.Count &&
            tokens[index + 1].Text == "." && tokens[index + 2].Text == "of" &&
            currentScope.Imports.GetValueOrDefault(PairName)?.TargetIdentity == PairUnitIdentity &&
            !scopes.Any(scope => scope.ContainsKey(PairName));

        private Value PairFactory()
        {
            index += 3;
            return Call(MakePair(null), "NominalProgram.", null);
        }

        // With a type, the function for that type. Otherwise the call names or implies it.
        private Method MakePair(NominalType? value)
        {
            string name = sourceByIdentity[PairUnitIdentity].Canonical("make");
            return value is null ? InstantiateFunction(name, templates[name]) : InstantiateFunction(name, templates[name], [value]);
        }

        /// <summary>`key := value`. The name on the left is the key itself and is not read.</summary>
        private Value PairLiteral(NominalType? expected) =>
            PairValue(Current.Text.StartsWith('"') ? ReadTextLiteral() : $"\"{Name()}\"", expected);

        /// <summary>The rest of a pair, from `:=` on. The key is C# text.</summary>
        private Value PairValue(string key, NominalType? expected)
        {
            borrowObserver?.Unavailable("a pair requires the ownership graph of its value");
            Expect(PairArrow);
            if (AtPair) throw PairChain();
            NominalType? payload = expected is not null && classes.TryGetValue(expected.Name, out Class? pair) && pair.Unit == PairUnitIdentity
                ? pair.TypeArguments!["V"] : null;
            string first = AtLambda(tokens, index) ? "new" : Current.Text;
            Value value = Expression(expected: payload, argumentMode: payload is { Owned: true } ? ParameterMode.Take : null);
            if (Current.Text == PairArrow) throw PairChain();
            if (value.Type.Void) throw Error("TYPE", "a pair needs a value, and this call gives none");
            if (value.Type.Row) throw RowEscapes("a pair cannot keep a stored row");
            Method make = MakePair(payload ?? value.Type);
            Parameter formal = make.Parameters[1].For(first);
            value = CheckArgument(value, formal.Type, formal.Mode);
            return new Value(make.Result, Access.Owned, $"NominalProgram.{CallableCode(make)}({key}, {value.Code})", Writable: true);
        }

        private FormatException PairChain() =>
            Error("PAIR", "E_PAIR_CHAIN: put parentheses around one of the pairs; `:=` does not chain");
    }
}
