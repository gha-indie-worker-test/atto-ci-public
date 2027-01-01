namespace Ores.Net.Compiler;

// `define class NotFound extends Error as end`. An error class adds a name to Error: a
// value is a GuestError that carries this name, so it can be thrown and used as an Error.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private sealed record ErrorClass(SourceScope Scope, bool Public, string Name, NominalType Parent, int At);

        private readonly Dictionary<string, ErrorClass> errorClasses = new(StringComparer.Ordinal);

        // After the class name.
        private bool TryReadErrorClass(string name, bool isPublic)
        {
            if (Current.Text != "extends") return false;
            string plain = tokens[index - 1].Text;
            int at = index;
            index++;
            NominalType parent = ReadType();
            Expect("as");
            if (Current.Text != "end")
                throw Error("CLASS", "an error class has no members of its own yet; Error already has name and message");
            Expect("end");
            if (classes.ContainsKey(name) || !errorClasses.TryAdd(name, new ErrorClass(currentScope, isPublic, plain, parent, at)))
                throw Error("DUPLICATE", "class " + name);
            return true;
        }

        private void ValidateErrorClasses()
        {
            foreach (ErrorClass declared in errorClasses.Values)
            {
                SwitchScope(declared.Scope, declared.At);
                NominalType parent = declared.Parent;
                for (int depth = 0; parent != ErrorValue; depth++)
                {
                    if (depth > errorClasses.Count || !errorClasses.TryGetValue(parent.Name, out ErrorClass? next) || parent.Argument is not null)
                        throw Error("CLASS", "a class can extend only Error or an error class");
                    parent = next.Parent;
                }
                if (declared.Parent != ErrorValue) ValidateType(declared.Parent);
            }
        }

        private bool IsErrorClass(NominalType type) => type.Argument is null && errorClasses.ContainsKey(type.Name);

        private bool ExtendsError(NominalType type, NominalType expected)
        {
            while (errorClasses.TryGetValue(type.Name, out ErrorClass? declared) && type.Argument is null)
            {
                type = declared.Parent;
                if (type == expected) return true;
            }
            return false;
        }

        // `new Error("...")` or `new NotFound("...")`, after the type.
        private Value NewError(NominalType type)
        {
            string message = Arguments([new Parameter("message", Text, ParameterMode.Value)]);
            string name = type == ErrorValue ? "" : $", \"{errorClasses[type.Name].Name}\"";
            return new Value(type, Access.Owned,
                $"Ores.Net.Runtime.GuestResults.CreateError({message}{name})",
                ReportOwner: borrowObserver?.InitializeTemporary(type, Current.Offset) ?? 0);
        }
    }
}
