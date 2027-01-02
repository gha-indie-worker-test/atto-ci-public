namespace Ores.Net.Compiler;

// Methods declared outside their class, as in `pub mtd (X self) name(...)`, for
// classes that have no fields. Such an instance has no state, so each method is
// an ordinary static helper and no receiver is passed. Classes with a body and
// methods that change their receiver stay unsupported.
public static partial class OresStructuredParser
{
    private const string MethodPrefix = "_atto_mtd_";

    /// <summary>
    /// The classes of a file that declares methods outside classes without a body,
    /// or an empty set when it has no such method or needs more from a nominal type.
    /// </summary>
    private static HashSet<string> ReadReceiverMethodClasses(string source)
    {
        var tokens = new List<Token>();
        var classes = new HashSet<string>(StringComparer.Ordinal);
        try
        {
            var lexer = new Lexer(source, false, allowStaticTupleProjection: true);
            do tokens.Add(lexer.Read());
            while (tokens[^1].Text.Length != 0 && tokens.Count <= MaxTokens);
        }
        catch (FormatException) { return classes; }
        if (tokens[^1].Text.Length != 0) return classes;
        bool method = false;
        int depth = 0;
        for (int at = 0; at < tokens.Count; at++)
        {
            if (tokens[at].Text == "{") depth++;
            else if (tokens[at].Text == "}") depth--;
            // `fnc mtd(...)` is a function with that name.
            else if (depth == 0 && tokens[at].Text == "mtd" && tokens[at + 1].Text == "(" &&
                (at == 0 || tokens[at - 1].Text is not ("fnc" or "routine"))) method = true;
            if (tokens[at].Text is "actor" or "isoactor" or "module") return [];
            if (tokens[at].Text != "class") continue;
            if (ReceiverClassEnd(tokens, at) < 0) return [];
            classes.Add(tokens[at + 1].Text);
        }
        return method ? classes : [];
    }

    // `define class X as end`, with `pub` on either side of `define`. Takes the
    // place of "class" and returns the place after "end", or -1.
    private static int ReceiverClassEnd(List<Token> tokens, int at) =>
        at > 0 && (tokens[at - 1].Text == "define" ||
            at > 1 && tokens[at - 1].Text == "pub" && tokens[at - 2].Text == "define") &&
        at + 3 < tokens.Count && PortableUnicodeIdentifier.IsName(tokens[at + 1].Text) &&
        tokens[at + 2].Text == "as" && tokens[at + 3].Text == "end" ? at + 4 : -1;

    private sealed partial class Reader
    {
        private sealed record ReceiverHeader(string ClassName, bool Named);
        private sealed record ReceiverMethod(string Name, bool Exposed, StructuredFunction Function);
        private readonly HashSet<string> declaredClasses = new(StringComparer.Ordinal);
        private readonly Dictionary<string, List<ReceiverMethod>> classMethods = new(StringComparer.Ordinal);
        // The class of the method whose body is being read.
        private string? methodClass;

        private static LocalBinding Instance(string className, StructuredBindingKind kind = StructuredBindingKind.Val) =>
            new(IrValueType.Void, kind, null, ClassName: className);

        private string? InstanceClass(string name)
        {
            for (int i = scopes.Count - 1; i >= 0; i--)
                if (scopes[i].TryGetValue(name, out var binding)) return binding.ClassName;
            return null;
        }

        private bool TakeReceiverClass()
        {
            if (receiverClasses is null) return false;
            int at = index;
            while (tokens[at].Text is "define" or "pub") at++;
            if (tokens[at].Text != "class") return false;
            int end = ReceiverClassEnd(tokens, at);
            if (end < 0) throw Error("E_UNSUPPORTED: only a class without a body is lowered");
            index = at + 1;
            string name = Name();
            if (scalarDenotations.ContainsKey(name) || !declaredClasses.Add(name))
                throw new FormatException($"Duplicate class '{name}' at offset {tokens[at + 1].Offset}");
            index = end;
            return true;
        }

        // (X self), (self: X), (X) or (X _).
        private ReceiverHeader ReadReceiver()
        {
            Expect("(");
            if (Current.Text.Length == 0) throw Error("Expected a receiver");
            if (Current.Text == "mut" || tokens[index + 1].Text == "mut")
                throw Error("E_UNSUPPORTED: a mut receiver needs a class with fields");
            bool nameFirst = tokens[index + 1].Text == ":";
            bool named = nameFirst;
            if (nameFirst)
            {
                Expect("self");
                Expect(":");
            }
            string className = ReadClassName();
            if (!nameFirst && !Take("_")) named = Take("self");
            Expect(")");
            return new ReceiverHeader(className, named);
        }

        private ReceiverMethod? FindMethod(string className, string name, int arity) =>
            classMethods.TryGetValue(className, out var methods)
                ? methods.Find(method => method.Name == name && method.Function.Parameters.Count == arity) : null;

        private void AddMethod(string className, string name, bool exposed,
            IReadOnlyList<StructuredParameter> parameters, IrValueType resultType,
            StructuredExpr? inlineReturn, IReadOnlyList<StructuredStmt> body)
        {
            // Name() refuses this prefix, so no source function can have the same name.
            string emitted = MethodPrefix + functionOrder.Count;
            var function = new StructuredFunction(emitted, parameters, resultType, inlineReturn, body);
            functions.Add(emitted, function);
            functionOrder.Add(emitted);
            if (!classMethods.TryGetValue(className, out var methods))
                classMethods.Add(className, methods = new List<ReceiverMethod>());
            methods.Add(new ReceiverMethod(name, exposed, function));
        }

        private bool StartsInstance()
        {
            if (receiverClasses is null || Current.Text is not ("val" or "let" or "const")) return false;
            bool Is(int ahead, string text) => index + ahead < tokens.Count && tokens[index + ahead].Text == text;
            int equals = Is(2, "=") ? 2 : Is(3, "=") ? 3 : Is(2, ":") && Is(4, "=") ? 4 : 0;
            return equals != 0 && Is(equals + 1, "new") && !Is(equals + 2, "Error");
        }

        // val x = new X(); val X x = new X(); or val x: X = new X();
        private StructuredLet ReadInstance(int at)
        {
            var kind = Current.Text switch
            {
                "val" => StructuredBindingKind.Val,
                "let" => StructuredBindingKind.Let,
                _ => StructuredBindingKind.Const
            };
            index++;
            int typeAt = Current.Offset;
            string? declared = tokens[index + 1].Text is "=" or ":" ? null : ReadClassName();
            int nameAt = Current.Offset;
            string name = Name();
            if (Take(":"))
            {
                typeAt = Current.Offset;
                declared = ReadClassName();
            }
            if (scopes.Any(scope => scope.ContainsKey(name)) || aggregateScopes.Any(scope => scope.ContainsKey(name)))
                throw new FormatException($"Duplicate local binding at offset {nameAt}");
            Expect("=");
            string className = NewInstance();
            if (declared is not null && declared != className)
                throw new FormatException($"Local initializer has wrong type: '{declared}' is given a new '{className}' at offset {typeAt}");
            if (!commaBindingTerminator || Current.Text != ",") Expect(";");
            scopes[^1].Add(name, Instance(className, kind));
            // The instance has no state. This constant only holds its place among the statements.
            return new StructuredLet(at, name, IrValueType.Bool, new StructuredBool(nameAt, false));
        }

        private string ReadClassName()
        {
            string className = Current.Text;
            if (!receiverClasses!.Contains(className))
                throw Error($"E_RECEIVER_TYPE: '{className}' is not a class in this file");
            index++;
            return className;
        }

        private string NewInstance()
        {
            Expect("new");
            string className = ReadClassName();
            Expect("(");
            if (!Take(")")) throw Error("A class without a constructor takes no arguments");
            return className;
        }

        // .name(arguments), after the receiver.
        private StructuredCall ReadMethodCall(string className, int offset, int depth)
        {
            if (!Take("."))
                throw Error("E_UNSUPPORTED: a class instance can only be used to call its methods");
            int at = Current.Offset;
            string name = Name();
            Expect("(");
            var named = classMethods.TryGetValue(className, out var methods)
                ? methods.FindAll(method => method.Name == name) : [];
            if (named.Count == 0)
                throw new FormatException($"Undefined, recursive or forward method call {className}.{name} at offset {at}");
            var target = named.Count == 1 ? named[0]
                : named.Find(method => method.Function.Parameters.Count == ArgumentCount()) ??
                    throw new FormatException($"No method {className}.{name} takes this number of arguments at offset {at}");
            if (!target.Exposed && methodClass != className)
                throw new FormatException($"E_METHOD_PRIVATE: {className}.{name} is not marked pub at offset {at}");
            return ReadArguments(target.Function, offset, depth);
        }

        // Counts the arguments up to the matching ")", to choose between methods of one name.
        private int ArgumentCount()
        {
            if (Current.Text == ")") return 0;
            int count = 1, nesting = 0;
            for (int at = index; tokens[at].Text.Length != 0; at++)
            {
                string text = tokens[at].Text;
                if (text is "(" or "[" or "{") nesting++;
                else if (text is ")" or "]" or "}") { if (nesting-- == 0) break; }
                else if (text == "," && nesting == 0) count++;
            }
            return count;
        }

        private StructuredExpr MethodValue(string className, int offset, int depth) =>
            TaggedPostfix(RequireValue(ReadMethodCall(className, offset, depth)), depth);

        private static StructuredCall RequireValue(StructuredCall call) => call.Type != IrValueType.Void ? call
            : throw new FormatException($"E_VOID_VALUE: a void call has no value and must be its own statement at offset {call.Offset}");

        // name(...); receiver.name(...); or new X().name(...); Null when the statement is not a call.
        private StructuredCallVoid? ReadCallStatement(int depth, int at)
        {
            if (frozenProvider) return null;
            StructuredCall call;
            if (receiverClasses is not null && Current.Text == "new")
                call = ReadMethodCall(NewInstance(), at, depth + 1);
            else if (tokens[index + 1].Text == "." && InstanceClass(Current.Text) is { } className)
            {
                index++;
                call = ReadMethodCall(className, at, depth + 1);
            }
            else
            {
                string name = Current.Text;
                int next = index + 1;
                if (linking is not null)
                    for (; tokens[next].Text == "." && next + 1 < tokens.Count; next += 2) name += "." + tokens[next + 1].Text;
                if (tokens[next].Text != "(" || !visible.TryGetValue(name, out var target)) return null;
                if (scopes.Any(scope => scope.ContainsKey(tokens[index].Text)))
                    throw Error("Local value is not a statically bound callable");
                index = next + 1;
                call = ReadArguments(target, at, depth + 1);
            }
            if (call.Type != IrValueType.Void)
                throw new FormatException($"E_UNSUPPORTED: ignoring the value of a call is not lowered; give it a name at offset {at}");
            Expect(";");
            return new StructuredCallVoid(at, call);
        }
    }
}
