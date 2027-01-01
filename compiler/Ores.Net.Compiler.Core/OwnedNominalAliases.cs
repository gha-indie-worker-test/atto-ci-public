namespace Ores.Net.Compiler;

// `type Name = T;`, also written `define type Name as T;`: a second name for a type
// (atto-spec language/opaque-newtypes-bounds-const-generics-v1.md). A use reads the
// type again where it is written. An alias can be used in the file that declares it.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // The token where the type of each alias starts.
        private readonly Dictionary<(SourceScope Scope, string Name), int> aliases = [];
        private int aliasDepth;

        // At `type Name =`, or after `define` at `type Name as`.
        private bool AtAlias(int at, string equals) => at + 2 < tokens.Count && tokens[at].Text == "type" && tokens[at + 2].Text == equals;

        // Collected before other declarations, so a name can be used before its declaration.
        private void DiscoverAliases()
        {
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                int braces = 0;
                for (int at = 0; at + 2 < tokens.Count; at++)
                {
                    string word = tokens[at].Text;
                    braces += word == "{" ? 1 : word == "}" ? -1 : 0;
                    string before = at == 0 ? "" : tokens[at - 1].Text;
                    if (braces != 0 || !(before is "" or ";" or "}" or "end" or "as" or "pub" && AtAlias(at, "=") ||
                        before is "define" or "pub" && AtAlias(at, "as"))) continue;
                    index = at + 1;
                    string name = Name();
                    if (name is "Error" or "Bytes" or "Future" or "Channel" or "Fnc" or "ActorRef" or "ActorMail" ||
                        !aliases.TryAdd((scope, name), at + 3)) throw Error("DUPLICATE", "type name " + name);
                }
            }
        }

        // The whole declaration, when its first word is `type`.
        private void SkipAlias()
        {
            while (Current.Text != ";")
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated type alias");
                index++;
            }
            Expect(";");
        }

        private bool TryReadAlias(out NominalType type)
        {
            type = Void;
            if (aliases.Count == 0 || !aliases.TryGetValue((currentScope, Current.Text), out int at)) return false;
            string name = Current.Text;
            if (aliasDepth == aliases.Count) throw Error("TYPE", $"type {name} refers to itself");
            int after = index + 1;
            IReadOnlyDictionary<string, NominalType>? outer = typeArguments;
            typeArguments = null;
            aliasDepth++;
            try
            {
                index = at;
                type = ReadType();
                Expect(";");
            }
            finally
            {
                aliasDepth--;
                typeArguments = outer;
            }
            index = after;
            return true;
        }

        // An alias that nothing uses still has to name a type.
        private void CheckAliases()
        {
            foreach (var (scope, name) in aliases.Keys.ToArray())
            {
                SwitchScope(scope, aliases[(scope, name)] - 2);
                string canonical = scope.Canonical(name);
                if (classes.ContainsKey(canonical) || errorClasses.ContainsKey(canonical) || enums.ContainsKey(canonical) || templates.ContainsKey(canonical) ||
                    localActors.ContainsKey(canonical)) throw Error("DUPLICATE", "type name " + name);
                TryReadAlias(out NominalType type);
                if (type.Name != "Union") ValidateType(type);
            }
        }
    }
}
