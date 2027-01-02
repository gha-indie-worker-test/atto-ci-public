namespace Ores.Net.Compiler;

// `define class HttpError extends Error as pub val int status; end`, and the catch
// clauses that select one. An error class compiles to a subclass of GuestError, so a
// value keeps its class and its fields wherever it goes as an Error.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private sealed record ErrorClass(SourceScope Scope, bool Public, string Name, NominalType Parent, List<Field> Fields, int At);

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
            var fields = new List<Field>();
            while (!Take("end")) fields.Add(ErrorField());
            if (classes.ContainsKey(name) || !errorClasses.TryAdd(name, new ErrorClass(currentScope, isPublic, plain, parent, fields, at)))
                throw Error("DUPLICATE", "class " + name);
            return true;
        }

        private Field ErrorField()
        {
            bool visible = Take("pub");
            if (!visible) Take("private");
            if (Current.Text == "let") throw Error("CLASS", "the fields of an error class are val");
            if (!Take("val") && !Take("final") && !Take("const"))
                throw Error("CLASS", "an error class has only fields; it cannot have methods or a constructor yet");
            NominalType type = ReadType();
            if (!type.Scalar && !(type.Enum && EnumOf(type).Plain))
                throw Error("CLASS", "a field of an error class is an int, a double, a bool, a String or an enum without fields");
            string name = Name();
            string? initial = Take("=") ? FieldDefault(type) : null;
            Expect(";");
            return new Field(name, type, visible, false, false, initial);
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
                var names = new HashSet<string>(StringComparer.Ordinal) { "name", "message", "code" };
                foreach ((_, Field field) in ErrorFields(declared))
                    if (!names.Add(field.Name)) throw Error("DUPLICATE", $"{declared.Name} already has a field {field.Name}");
            }
        }

        /// <summary>The fields of an error class and where each is declared, inherited ones first.</summary>
        private List<(ErrorClass Owner, Field Field)> ErrorFields(ErrorClass declared)
        {
            List<(ErrorClass, Field)> fields = declared.Parent == ErrorValue ? [] : ErrorFields(errorClasses[declared.Parent.Name]);
            fields.AddRange(declared.Fields.Select(field => (declared, field)));
            return fields;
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

        // `new Error("...")`, or `new HttpError("...", 404)` after the type: the message and
        // then the fields without a default. `new NotFound()` has an empty message.
        private Value NewError(NominalType type)
        {
            int at = Current.Offset;
            List<Parameter> formal = [new Parameter("message", Text, ParameterMode.Value)];
            string code = "Ores.Net.Runtime.GuestResults.CreateError";
            string arguments;
            if (type == ErrorValue) arguments = Arguments(formal);
            else
            {
                formal.AddRange(ErrorFields(errorClasses[type.Name]).Where(field => field.Field.Default is null)
                    .Select(field => new Parameter(field.Field.Name, field.Field.Type, ParameterMode.Value)));
                code = "new " + ErrorIdentifier(type);
                int given = CallArity();
                if (given == 0 && formal.Count == 1)
                {
                    Expect("("); Expect(")");
                    arguments = "\"\"";
                }
                else if (given != formal.Count)
                    throw Error("CALL", $"{errorClasses[type.Name].Name} takes a message and {formal.Count - 1} field values, found {given} arguments");
                else arguments = Arguments(formal);
            }
            return new Value(type, Access.Owned, $"{code}({arguments})",
                ReportOwner: borrowObserver?.InitializeTemporary(type, at) ?? 0);
        }

        /// <summary>A field of an error, after the dot.</summary>
        private Value ErrorMember(Value receiver, string member)
        {
            EnsureReadable(receiver);
            if (errorClasses.TryGetValue(receiver.Type.Name, out ErrorClass? declared) &&
                ErrorFields(declared).Find(field => field.Field.Name == member) is { Owner: { } owner, Field: { } field })
            {
                if (!field.Public && owner.Scope != currentScope) throw Error("VISIBILITY", "private field " + member);
                return new Value(field.Type, Access.Value, $"(({ErrorIdentifier(receiver.Type)}){receiver.Code}).Field_{member}");
            }
            string property = member switch
            {
                "message" => "Message",
                "name" when receiver.Type != IoErrorValue => "Name",
                "code" when receiver.Type == IoErrorValue => "Code",
                _ => throw Error("TYPE", "unsupported Error property " + member)
            };
            return new Value(member == "code" ? Int : Text, Access.Value, receiver.Code + "." + property);
        }

        private static string ErrorIdentifier(NominalType type) =>
            type == ErrorValue ? "Ores.Net.Runtime.GuestError" : "Error_" + type.Name;

        private void EmitErrorClasses()
        {
            foreach (var (name, declared) in errorClasses)
            {
                // The class name travels to GuestError behind the values that `new` gives.
                string Required(ErrorClass of, bool typed) => string.Concat(ErrorFields(of).Where(field => field.Field.Default is null)
                    .Select(field => $", {(typed ? TypeCode(field.Field.Type) + " " : "")}value_{field.Field.Name}"));
                string passed = declared.Parent == ErrorValue ? "name, message"
                    : $"message{Required(errorClasses[declared.Parent.Name], typed: false)}, name";
                string identifier = ErrorIdentifier(new NominalType(name));
                Line(0, $"internal class {identifier} : {ErrorIdentifier(declared.Parent)}");
                Line(0, "{");
                foreach (Field field in declared.Fields)
                    Line(1, $"internal readonly {TypeCode(field.Type)} Field_{field.Name}{(field.Default is null ? "" : " = " + field.Default)};");
                Line(1, $"internal {identifier}(string message{Required(declared, typed: true)}, string name = \"{declared.Name}\") : base({passed})");
                Line(1, "{");
                foreach (Field field in declared.Fields.Where(field => field.Default is null))
                    Line(2, $"Field_{field.Name} = value_{field.Name};");
                Line(1, "}");
                Line(0, "}");
            }
        }

        /// <summary>
        /// The clauses after <c>try { ... }</c>, in the order in which they are tried:
        /// <c>catch (HttpError e)</c> takes that class and what extends it; <c>catch (e)</c>
        /// and <c>catch</c> take everything thrown. What no clause takes goes on unchanged.
        /// </summary>
        /// <returns>Whether every clause leaves the function.</returns>
        private bool CatchClauses(int indentation, Dictionary<Binding, BindingLiveness> before)
        {
            bool all = false, returns = true;
            Dictionary<Binding, BindingLiveness>? joined = null;
            if (Current.Text is not ("catch" or "finally")) Expect("catch");
            while (Take("catch"))
            {
                if (all) throw Error("CATCH", "an earlier catch takes everything");
                NominalType? type = null;
                string? name = null;
                if (Take("("))
                {
                    if (tokens[index + 1].Text != ")")
                    {
                        type = ReadType();
                        if (type != ErrorValue && !IsErrorClass(type)) throw Error("CATCH", "a catch clause names Error or an error class");
                        ValidateType(type);
                    }
                    name = Name();
                    Expect(")");
                }
                Expect("{");
                all = type is null;
                if (type is not null || joined is not null) borrowObserver?.Unavailable("selected catch clauses require a typed exception graph");
                // A failing expression may already have consumed an owner.
                // Only owners live on both possible paths remain usable.
                Restore(before);
                // Guest ordinary throws include the CLR checked arithmetic
                // exceptions emitted by this compiler. Panic, raise, scheduler
                // cancellation and host faults must escape guest catch.
                string caught = "guestCatch_" + Current.Offset.ToString(System.Globalization.CultureInfo.InvariantCulture);
                Line(indentation, $"catch (Exception {caught}) when ({caught} is Ores.Net.Runtime.GuestThrowSignal" + (type is null || type == ErrorValue
                    ? " or OverflowException or DivideByZeroException)" : $" {{ Error: {ErrorIdentifier(type)} }})"));
                Line(indentation, "{");
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                if (name is not null && UsesInBlock(name))
                {
                    borrowObserver?.Unavailable("a caught error value requires a typed exception graph");
                    Binding error = Bind(name, type ?? ErrorValue, owner: true, mutable: false);
                    Line(indentation + 1, $"var {error.Code} = Ores.Net.Runtime.GuestResults.Caught({caught});");
                }
                bool leaves = Statements(indentation + 1, "}");
                Expect("}");
                LeaveScope();
                Line(indentation, "}");
                if (leaves) continue;
                returns = false;
                if (joined is not null) Join(joined, LiveBindings());
                joined = LiveBindings();
            }
            if (joined is not null) Restore(joined);
            return returns;
        }

        // Whether the block that starts here mentions `name`.
        private bool UsesInBlock(string name)
        {
            int open = 1;
            for (int at = index; open != 0 && tokens[at].Text.Length != 0; at++)
            {
                if (tokens[at].Text == name && tokens[at - 1].Text != ".") return true;
                open += tokens[at].Text switch { "{" => 1, "}" => -1, _ => 0 };
            }
            return false;
        }
    }
}
