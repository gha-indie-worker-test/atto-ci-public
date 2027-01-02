using System.Globalization;
using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private void ReadInterface(bool isPublic)
        {
            string name = currentScope.Canonical(Name());
            if (IsTemplate(name, TemplateKind.Interface)) { SkipTypeDeclaration(name); return; }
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
                foreach (Class owner in classes.Values)
                    foreach (Template generic in owner.GenericMethods.Values.SelectMany(overloads => overloads))
                        if (!owner.WritingGenerics.Contains(generic) && !generic.Static && WrittenReceiver(generic).Count == 0 &&
                            WritesReceiver(owner, generic.Scope.Tokens, generic.Body, generic.End))
                            changed |= owner.WritingGenerics.Add(generic);
            }
        }

        private bool WritesReceiver(Class owner, Method member) =>
            WritesReceiver(owner, sourceByIdentity[member.Unit].Tokens, member.BodyStart, member.BodyEnd);

        private bool WritesReceiver(Class owner, List<Token> body, int start, int end)
        {
            static bool Writes(Class? owner, string name) =>
                owner?.GenericMethods.GetValueOrDefault(name)?.Any(owner.WritingGenerics.Contains) == true;
            for (int at = start; at + 3 < end; at++)
            {
                if (body[at].Text != "self" || body[at + 1].Text != ".") continue;
                bool lent = body[at - 1].Text == "mut" && body[at - 2].Text == "borrow!" || LentToLoop(body, at, start);
                string name = body[at + 2].Text;
                if (Writes(owner, name)) return true;
                if (body[at + 3].Text == "(")
                {
                    if (owner.Methods.TryGetValue(name, out List<Method>? called) && called.Any(method => method.MutableReceiver)) return true;
                    continue;
                }
                NominalType? type = owner.Fields.Find(field => field.Name == name)?.Type;
                if (lent && type is not null) return true;
                int next = at + 3;
                while (type is not null && next + 1 < end && body[next].Text is "." or "[")
                {
                    if (body[next].Text == "[")
                    {
                        int open = 0;
                        do { open += body[next].Text == "[" ? 1 : body[next].Text == "]" ? -1 : 0; next++; } while (open != 0 && next < end);
                        type = type.Array || type.Inverted ? type.Argument : null;
                        continue;
                    }
                    string part = body[next + 1].Text;
                    if (Writes(classes.GetValueOrDefault(type.Name), part)) return true;
                    if (body[next + 2].Text == "(")
                    {
                        if (type.Array ? part is "add" or "set" or "pop" : type.Inverted ? part is "add" or "push" or "set" or "erase_swap" : classes.TryGetValue(type.Name, out Class? target) &&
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

        // `for (borrow! mut p of self.ps)`: `self` is at `at`.
        private static bool LentToLoop(List<Token> body, int at, int start)
        {
            if (body[at - 1].Text is not ("of" or "in")) return false;
            for (int before = at - 2; before > start && body[before].Text != "("; before--)
                if (body[before].Text == "borrow!") return body[before + 1].Text == "mut";
            return false;
        }

        private static bool SameSignature(Method first, Method second) => first.Result == second.Result &&
            first.MutableReceiver == second.MutableReceiver &&
            first.Parameters.Select(parameter => (parameter.Type, parameter.Mode))
                .SequenceEqual(second.Parameters.Select(parameter => (parameter.Type, parameter.Mode)));

        private static bool Conforms(Method candidate, Method required) => candidate.Result == required.Result &&
            candidate.MutableReceiver == required.MutableReceiver &&
            candidate.Parameters.Count == required.Parameters.Count &&
            candidate.Parameters.Zip(required.Parameters).All(pair => pair.First.Implements(pair.Second));

        // The formal that is the only reason why a method does not implement `required`.
        private static string? KeptButLent(IEnumerable<Method>? candidates, Method required) => (candidates ?? [])
            .Where(candidate => candidate.Public && !candidate.Static && Conforms(candidate with
            {
                Parameters = [.. candidate.Parameters.Zip(required.Parameters, (own, asked) =>
                    own.Transfer is not null && asked.Transfer is not null ? own with { Mode = asked.Mode } : own)],
            }, required) && candidate.Parameters.Count == required.Parameters.Count)
            .SelectMany(candidate => candidate.Parameters.Zip(required.Parameters))
            .Where(pair => !pair.First.Implements(pair.Second)).Select(pair => pair.First.Name).FirstOrDefault();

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
