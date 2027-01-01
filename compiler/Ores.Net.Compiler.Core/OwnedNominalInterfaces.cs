using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        /// <summary>A generic interface. Every distinct set of arguments becomes its own interface.</summary>
        private sealed record InterfaceTemplate(SourceScope Scope, int Body, string[] Parameters, bool Public);

        private const int MaxInterfaceInstances = 1024;
        private readonly Dictionary<string, InterfaceTemplate> interfaceTemplates = new(StringComparer.Ordinal);
        // What the parameters of the generic interface being read stand for.
        private Dictionary<string, NominalType>? typeArguments;
        private int interfaceInstances;

        // Collected before other declarations, so a type can name a generic
        // interface that is declared later or in another unit.
        private void DiscoverInterfaceTemplates()
        {
            foreach (SourceScope scope in sourceScopes)
            {
                SwitchScope(scope);
                for (int at = 1; at + 2 < tokens.Count; at++)
                {
                    if (tokens[at].Text != "interface" || tokens[at - 1].Text is not ("define" or "pub") || tokens[at + 2].Text != "<") continue;
                    bool isPublic = tokens[at - 1].Text == "pub" || at > 1 && tokens[at - 2].Text == "pub";
                    index = at + 1;
                    string name = currentScope.Canonical(Name());
                    Expect("<");
                    var parameters = new List<string>();
                    do
                    {
                        string parameter = Name();
                        if (parameters.Contains(parameter)) throw Error("DUPLICATE", "type parameter " + parameter);
                        parameters.Add(parameter);
                    } while (Take(","));
                    Expect(">");
                    if (!interfaceTemplates.TryAdd(name, new InterfaceTemplate(scope, index, [.. parameters], isPublic)))
                        throw Error("DUPLICATE", "interface " + name);
                }
            }
        }

        private void ReadInterface(bool isPublic)
        {
            string name = currentScope.Canonical(Name());
            if (interfaceTemplates.ContainsKey(name))
            {
                while (!Take("end"))
                {
                    if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated interface " + name);
                    index++;
                }
                return;
            }
            var owner = new Class(name, currentScope.Unit.Identity, isPublic, interfaceType: true);
            if (!classes.TryAdd(name, owner)) throw Error("DUPLICATE", "interface " + name);
            ReadInterfaceBody(owner);
        }

        private void ReadInterfaceBody(Class owner)
        {
            if (Take("extends"))
                do
                {
                    NominalType parent = ReadType();
                    if (owner.Interfaces.Contains(parent)) throw Error("DUPLICATE", "duplicate parent interface " + DescribeType(parent));
                    owner.Interfaces.Add(parent);
                } while (Take(","));
            Expect("as");
            while (!Take("end"))
            {
                Method member = ReadMethod(owner.Name, true, signatureOnly: true);
                if (!owner.Methods.TryGetValue(member.Name, out List<Method>? overloads))
                    owner.Methods.Add(member.Name, overloads = []);
                if (overloads.Any(candidate => candidate.Parameters.Count == member.Parameters.Count))
                    throw Error("OVERLOAD", "duplicate interface method arity");
                overloads.Add(member);
            }
        }

        // `Indexed<int>`, after its name.
        private NominalType InstantiateInterface(string name, InterfaceTemplate template)
        {
            Expect("<");
            var arguments = new List<NominalType>();
            do { arguments.Add(ReadType()); } while (Take(","));
            Expect(">");
            if (arguments.Count != template.Parameters.Length)
                throw Error("TYPE", $"{name} takes {template.Parameters.Length} type arguments");
            string key = name + "_of" + string.Concat(arguments.Select(argument => "_" + IdentifierPart(DescribeType(argument))));
            if (classes.ContainsKey(key)) return new NominalType(key);
            if (++interfaceInstances > MaxInterfaceInstances) throw Error("LIMIT", "generic interface instances");
            var owner = new Class(key, template.Scope.Unit.Identity, template.Public, interfaceType: true);
            classes.Add(key, owner);
            var (scope, at, outer) = (currentScope, index, typeArguments);
            SwitchScope(template.Scope, template.Body);
            typeArguments = template.Parameters.Zip(arguments).ToDictionary(pair => pair.First, pair => pair.Second, StringComparer.Ordinal);
            ReadInterfaceBody(owner);
            SwitchScope(scope, at);
            typeArguments = outer;
            return new NominalType(key);
        }

        // Letters and digits stay; anything else becomes its code between underscores.
        private static string IdentifierPart(string text)
        {
            var part = new StringBuilder();
            foreach (char letter in text)
                if (char.IsAsciiLetterOrDigit(letter)) part.Append(letter);
                else part.Append(CultureInfo.InvariantCulture, $"_{(int)letter:x}_");
            return part.ToString();
        }

        /// <summary>The interfaces a class or interface names, and those they extend.</summary>
        private IReadOnlyList<Class> ContractsOf(Class owner)
        {
            var found = new List<Class>();
            var pending = new Stack<NominalType>(owner.Interfaces);
            while (pending.TryPop(out NominalType? next))
                if (classes.TryGetValue(next.Name, out Class? contract) && contract.Interface && !found.Contains(contract))
                {
                    found.Add(contract);
                    foreach (NominalType parent in contract.Interfaces) pending.Push(parent);
                }
            return found;
        }

        private bool Implements(NominalType type, NominalType contract) => type.Argument is null &&
            classes.TryGetValue(type.Name, out Class? owner) &&
            (owner.Interfaces.Contains(contract) || ContractsOf(owner).Any(known => known.Name == contract.Name));

        // The methods a value of this type has under one name; an interface also has those it extends.
        private List<Method>? MethodsNamed(Class owner, string name)
        {
            if (owner.Methods.TryGetValue(name, out List<Method>? own) && !owner.Interface) return own;
            if (!owner.Interface) return null;
            var all = new List<Method>(own ?? []);
            foreach (Method inherited in ContractsOf(owner).SelectMany(contract =>
                contract.Methods.TryGetValue(name, out List<Method>? methods) ? methods : []))
                if (!all.Exists(known => known.Parameters.Count == inherited.Parameters.Count)) all.Add(inherited);
            return all.Count == 0 ? null : all;
        }

        // `change()` may write the fields of its object, as `change(mut self)()` does.
        // A method that does so, itself or through another one, needs a writable receiver.
        private void InferReceivers()
        {
            bool changed = true;
            while (changed)
            {
                changed = false;
                foreach (Class owner in classes.Values.Where(owner => !owner.Interface && !owner.ActorState))
                    foreach (List<Method> overloads in owner.Methods.Values)
                        for (int at = 0; at < overloads.Count; at++)
                            if (overloads[at] is { PlainReceiver: true, MutableReceiver: false } member && WritesReceiver(owner, member))
                            {
                                overloads[at] = member with { MutableReceiver = true };
                                changed = true;
                            }
            }
        }

        private bool WritesReceiver(Class owner, Method member)
        {
            List<Token> body = sourceByIdentity[member.Unit].Tokens;
            for (int at = member.BodyStart; at + 3 < member.BodyEnd; at++)
            {
                if (body[at].Text != "self" || body[at + 1].Text != ".") continue;
                string name = body[at + 2].Text;
                if (body[at + 3].Text == "(")
                {
                    if (owner.Methods.TryGetValue(name, out List<Method>? called) && called.Any(method => method.MutableReceiver)) return true;
                    continue;
                }
                NominalType? type = owner.Fields.Find(field => field.Name == name)?.Type;
                int next = at + 3;
                while (type is not null && next + 1 < member.BodyEnd && body[next].Text == ".")
                {
                    string part = body[next + 1].Text;
                    if (body[next + 2].Text == "(")
                    {
                        if (type.Array ? part is "add" or "set" or "pop" : classes.TryGetValue(type.Name, out Class? target) &&
                            MethodsNamed(target, part) is { } methods && methods.Any(method => method.MutableReceiver)) return true;
                        type = null;
                        break;
                    }
                    type = classes.TryGetValue(type.Name, out Class? inner) ? inner.Fields.Find(field => field.Name == part)?.Type : null;
                    next += 2;
                }
                if (type is not null && (body[next].Text is "=" or "<-" or "++" or "--" ||
                    body[next].Text is "+" or "-" && body[next + 1].Text == "=")) return true;
            }
            return false;
        }

        private static bool SameSignature(Method first, Method second) => first.Result == second.Result &&
            first.MutableReceiver == second.MutableReceiver &&
            first.Parameters.Select(parameter => (parameter.Type, parameter.Mode))
                .SequenceEqual(second.Parameters.Select(parameter => (parameter.Type, parameter.Mode)));

        private void ValidateInterface(Class owner)
        {
            foreach (NominalType parent in owner.Interfaces)
                if (!classes.TryGetValue(parent.Name, out Class? contract) || !contract.Interface)
                    throw Error("TYPE", "extends requires an interface, found " + DescribeType(parent));
            IReadOnlyList<Class> inherited = ContractsOf(owner);
            if (inherited.Contains(owner)) throw Error("TYPE", "an interface cannot extend itself: " + owner.Name);
            Method[] all = inherited.Append(owner).SelectMany(contract => contract.Methods.Values).SelectMany(methods => methods).ToArray();
            foreach (var same in all.GroupBy(member => (member.Name, member.Parameters.Count)))
                if (same.Any(member => !SameSignature(member, same.First())))
                    throw Error("TYPE", $"{owner.Name} has two different signatures for {same.Key.Name}");
        }
    }
}
