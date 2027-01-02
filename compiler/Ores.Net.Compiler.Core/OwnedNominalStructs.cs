namespace Ores.Net.Compiler;

// `define struct` and `impl` blocks (atto-spec language/map-of-entries-and-nominal-structs-v1.md
// and language/grouped-impl-receivers-v1.md).
//
// A struct is read as a class that only has fields. It is built with
// `Point{x: 1, y: 2}`, never with `new`, and its own file reads every field. Its
// methods, like more methods of a class, come from `impl Point as ... end`.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // Blocks for classes and structs without type parameters, from after `impl`.
        private readonly List<(SourceScope Scope, int At)> implementations = [];

        // The fields of a struct are plain data in the file that declares it.
        private bool SeesPrivateFields(Class owner) => owner.Struct && owner.Unit == currentScope.Unit.Identity;

        private void ReadStruct(bool isPublic)
        {
            Expect("struct");
            string name = currentScope.Canonical(Name());
            if (Current.Text == "<") throw Error("GENERIC", "a struct has no type parameters yet; use a class");
            var owner = new Class(name, currentScope.Unit.Identity, isPublic) { Struct = true };
            if (errorClasses.ContainsKey(name) || !classes.TryAdd(name, owner)) throw Error("DUPLICATE", "struct " + name);
            if (Take("implements"))
            {
                do { owner.Interfaces.Add(ReadType()); } while (Take(","));
            }
            Expect("as");
            bool braces = Take("{");
            while (!Take(braces ? "}" : "end"))
            {
                bool publicField = Take("pub");
                if (!publicField) Take("private");
                bool rebind = Take("let");
                if (!rebind) Take("val");
                NominalType type;
                string field;
                if (tokens[index + 1].Text == ":")
                {
                    field = Name();
                    Expect(":");
                    type = ReadType();
                }
                else
                {
                    if (tokens[index + 1].Text == "(" || Current.Text is "constructor" or "mtd" or "fnc" or "static")
                        throw Error("STRUCT", $"struct {PlainName(name)} has only fields; write its methods in `impl {PlainName(name)} as ... end`");
                    type = ReadType();
                    field = Name();
                }
                if (Current.Text == "=") throw Error("STRUCT", "a struct field has no initial value; the literal gives every field");
                Expect(";");
                if (owner.Fields.Any(other => other.Name == field)) throw Error("DUPLICATE", "E_DUPLICATE: field " + field);
                owner.Fields.Add(new Field(field, type, publicField, rebind, false, null));
            }
            if (braces) Take("end");
        }

        // `impl Owner as`, before the types are known. Blocks are read after every class.
        private void SkipImplementation()
        {
            implementations.Add((currentScope, index));
            string owner = Current.Text;
            SkipTypeDeclaration("impl " + owner);
        }

        private void ReadImplementations()
        {
            foreach (var (scope, at) in implementations)
            {
                SwitchScope(scope, at);
                string written = Current.Text, key = NominalName();
                // An instance of a generic class reads its blocks itself.
                if (IsTemplate(key, TemplateKind.Class)) continue;
                CheckImplementationHeader();
                if (!classes.TryGetValue(key, out Class? owner) || owner.Interface || owner.ActorState)
                    throw Error("IMPL", mailActorKeys.Contains(key) || localActors.ContainsKey(key) || httpActors.ContainsKey(key) || forwardActors.ContainsKey(key)
                        ? $"{written} is an actor; an impl block belongs to a class or struct" : $"{written} is not a class or struct");
                if (owner.Unit != scope.Unit.Identity) throw Error("IMPL", $"{written} is declared in another file; only that file can add methods to it");
                ReadImplementationMembers(owner);
            }
        }

        private void CheckImplementationHeader()
        {
            if (Current.Text is "for" or "implements")
                throw Error("IMPL", "`implements` is written on the class or struct, not on its impl block");
            Expect("as");
        }

        // The blocks of generic classes in this file: `impl Pair<T, U> as`.
        private void DiscoverImplementations()
        {
            int braces = 0;
            for (int at = 0; at + 2 < tokens.Count; at++)
            {
                braces += tokens[at].Text == "{" ? 1 : tokens[at].Text == "}" ? -1 : 0;
                if (braces != 0 || tokens[at].Text != "impl" || tokens[at + 2].Text != "<" ||
                    templates.GetValueOrDefault(currentScope.Canonical(tokens[at + 1].Text)) is not { Kind: TemplateKind.Class } template) continue;
                index = at + 2;
                if (!TryReadTypeParameters(out string[] parameters, out _) || !parameters.SequenceEqual(template.Parameters))
                    throw Error("GENERIC", $"an impl block repeats the type parameters of its class: {PlainName(tokens[at + 1].Text)}<{string.Join(", ", template.Parameters)}>");
                CheckImplementationHeader();
                template.Implementations.Add((currentScope, index));
            }
        }

        private void ReadImplementationMembers(Class owner)
        {
            if (Current.Text == "end") throw Error("IMPL", "an impl block needs at least one method");
            while (!Take("end"))
            {
                bool publicMethod = Take("pub");
                if (!publicMethod) Take("private");
                bool suspend = Take("susp") || Take("suspends") || Take("async");
                if (!Take("mtd")) throw Error("IMPL", "an impl block holds only `mtd` methods");
                if (Current.Text == "(") throw Error("IMPL", "the impl block already names the receiver type");
                if (AtGenericMethod) ReadGenericMethod(owner, publicMethod, false, suspend);
                else AddMember(owner, ReadMethod(owner.Name, publicMethod, suspend: suspend));
            }
            CheckGenericOverloads(owner);
        }

        // `Point{y: 2, x: 1}`, after the name. C# evaluates named arguments in the order they
        // are written, as the spec asks, and the constructor puts them where they belong.
        private Value StructLiteral(string key)
        {
            Class owner = classes[key];
            var type = new NominalType(key);
            ValidateType(type);
            if (!owner.Struct) throw Error("STRUCT", $"{PlainName(key)} is a class; build it with new {PlainName(key)}(...)");
            borrowObserver?.Unavailable("a struct literal is outside the ownership report profile");
            Expect("{");
            var given = new Dictionary<string, string>(StringComparer.Ordinal);
            while (!Take("}"))
            {
                string name = Name();
                Field field = owner.Fields.Find(candidate => candidate.Name == name)
                    ?? throw Error("STRUCT", $"{PlainName(key)} has no field {name}");
                if (!field.Public && !MayUseField(owner)) throw Error("VISIBILITY", "unknown or private field " + name);
                Expect(":");
                Value value = CheckArgument(Expression(expected: field.Type), field.Type,
                    field.Type.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
                if (!given.TryAdd(name, $"{BindingIdentifier(name)}: {value.Code}")) throw Error("DUPLICATE", "E_DUPLICATE: field " + name);
                if (!Take(",") && Current.Text != "}") throw Error("SYNTAX", "expected , or } in a struct literal");
            }
            if (owner.Fields.Find(field => !given.ContainsKey(field.Name)) is { } missing)
                throw Error("STRUCT", $"field {missing.Name} of {PlainName(key)} has no value");
            return new Value(type, Access.Owned, $"new {TypeIdentifier(key)}({string.Join(", ", given.Values)})", Writable: true);
        }

        private bool MayUseField(Class owner) => MayUsePrivate(owner) || SeesPrivateFields(owner);
    }
}
