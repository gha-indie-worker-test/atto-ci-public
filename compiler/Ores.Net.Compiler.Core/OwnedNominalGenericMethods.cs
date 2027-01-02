namespace Ores.Net.Compiler;

// Methods with type parameters of their own: `map<U>((fnc(T) => U) f): Stream<U>`.
// Every distinct set of type arguments gets its own C# method, as for a generic function.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private bool AtGenericMethod => tokens[index + 1].Text == "<" && tokens[index + 2].Text is not ("lt" or "lifetime");

        // Keeps the declaration of a member of a class for its calls, and moves past it.
        private void ReadGenericMethod(Class owner, bool isPublic, bool isStatic, bool suspend)
        {
            string name = Name();
            if (!TryReadTypeParameters(out string[] parameters, out Dictionary<string, string> limits))
                throw Error("LIFETIME", "a method cannot have a named lifetime");
            if (limits.ContainsValue("Sendable"))
                throw Error("GENERIC", $"only a function can limit a type parameter to Sendable: calls of {name} are checked instead");
            if (parameters.FirstOrDefault(parameter => owner.TypeArguments?.ContainsKey(parameter) == true) is { } outer)
                throw Error("GENERIC", $"{name} cannot use {outer} again, because it is a type parameter of the class");
            var template = new Template(TemplateKind.Function, currentScope, index, parameters, isPublic, suspend)
            {
                Limits = limits, Owner = owner, Static = isStatic,
            };
            SkipCallable();
            template.End = index;
            if (owner.Fields.Any(field => field.Name == name)) throw Error("DUPLICATE", "member " + name);
            if (!owner.GenericMethods.TryGetValue(name, out List<Template>? overloads)) owner.GenericMethods.Add(name, overloads = []);
            overloads.Add(template);
            int arity = Formals(template).Count;
            if (overloads.Count(other => Formals(other).Count == arity) > 1)
                throw Error("OVERLOAD", "same-arity overloads require type-directed resolution");
            if (WrittenReceiver(template) is [{ Text: "mut" }, ..]) owner.WritingGenerics.Add(template);
        }

        // A method with and one without type parameters cannot have one name and as many parameters.
        private void CheckGenericOverloads(Class owner)
        {
            foreach (var (name, generics) in owner.GenericMethods)
                if (owner.Fields.Any(field => field.Name == name) || owner.Methods.TryGetValue(name, out List<Method>? methods) &&
                    generics.Any(generic => methods.Any(other => other.Parameters.Count == Formals(generic).Count)))
                    throw Error("OVERLOAD", $"{name} is declared twice, with and without type parameters");
        }

        // `self` or `mut self` before the parameters, or nothing.
        private static List<Token> WrittenReceiver(Template template)
        {
            if (template.Owner is null || template.Static) return [];
            List<Token> source = template.Scope.Tokens;
            int end = template.Body + (source[template.Body + 1].Text == "mut" ? 2 : 1);
            return source[end].Text == "self" && source[end + 1].Text is ")" or "," ? source[(template.Body + 1)..(end + 1)] : [];
        }

        // Where the type of a formal starts and ends, and its name, for `mut T x` and `mut x: T`.
        private static (int From, int To, string Name) TypeOfFormal(List<Token> source, (int From, int To) formal)
        {
            int at = formal.From;
            while (source[at].Text is "take!" or "borrow!" or "mut" || source[at].Text == "rebind" && !NameFirst(source, at)) at++;
            return NameFirst(source, at) ? (at + 2, formal.To, source[at].Text)
                : (formal.From, formal.To - 1, source[formal.To - 1].Text);
        }

        // The parameters, without the receiver.
        private static List<(int From, int To)> Formals(Template template)
        {
            List<Token> source = template.Scope.Tokens;
            List<(int From, int To)> formals = Slices(source, template.Body, signature: true);
            if (WrittenReceiver(template).Count == 0) return formals;
            int after = formals[0].To + 1;
            return source[after - 1].Text == ")" && source[after].Text == "(" ? Slices(source, after, signature: true) : formals[1..];
        }

        /// <summary>The generic method that the call at the current place selects, or null.</summary>
        private Method? GenericMethod(Class owner, string name, bool isStatic)
        {
            if (Current.Text is not ("(" or "<") || !owner.GenericMethods.TryGetValue(name, out List<Template>? overloads)) return null;
            int open = Current.Text == "(" ? index : TypeListEnd(tokens, index, signature: false) + 1;
            if (open == 1) throw Error("GENERIC", name + " needs arguments after its type arguments");
            int arity = Slices(tokens, open).Count;
            if (overloads.Find(candidate => candidate.Static == isStatic && Formals(candidate).Count == arity) is not { } template)
                return owner.Methods.ContainsKey(name) ? null : throw Error("CALL", $"no {(isStatic ? "static " : "")}method {name} takes {arity} arguments");
            if (!template.Public && !MayUsePrivate(owner)) throw Error("VISIBILITY", "private method " + name);
            RefuseInMigration();
            (string suffix, Dictionary<string, NominalType> arguments) = ReadTypeArguments(name, template);
            if (owner.Methods.TryGetValue(name + suffix, out List<Method>? known) &&
                known.Find(candidate => candidate.Parameters.Count == arity) is { } instance) return instance;
            foreach (var (parameter, argument) in owner.TypeArguments ?? new Dictionary<string, NominalType>()) arguments.Add(parameter, argument);
            Method? declaration = null;
            InTemplate(template.Scope, template.Body, arguments, () =>
            {
                declaration = ReadMethod(owner.Name, template.Public, staticMethod: isStatic, suspend: template.Suspend, named: name + suffix)
                    with { MutableReceiver = owner.WritingGenerics.Contains(template), PlainReceiver = false };
                AddMember(owner, declaration);
                ValidateSignature(declaration);
            });
            if (usedMembers.Add(declaration!)) pendingMembers.Enqueue(declaration!);
            return declaration;
        }
    }
}
