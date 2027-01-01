using System.Text;

namespace Ores.Net.Compiler;

// Function types, functions used as values, and lambdas.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string FunctionTypeName = "Fnc", ParameterListName = "$Parameters";

        // The result is Argument; the parameters are a linked list in Error.
        // Arity is 1 for a function that may suspend, `susp fnc(A) => B`.
        private static NominalType FunctionType(NominalType result, IReadOnlyList<NominalType> parameters, bool suspends = false)
        {
            NominalType? list = null;
            for (int at = parameters.Count - 1; at >= 0; at--) list = new NominalType(ParameterListName, parameters[at], list);
            return new NominalType(FunctionTypeName, result, list, suspends ? 1 : 0);
        }

        private static bool SuspendWord(string word) => word is "susp" or "suspends" or "async";
        private static bool AtLambda(List<Token> at, int start) => at[start].Text is "|" or "||" ||
            SuspendWord(at[start].Text) && at[start + 1].Text is "|" or "||";

        private static IReadOnlyList<NominalType> ParameterTypes(NominalType function)
        {
            var parameters = new List<NominalType>();
            for (NominalType? list = function.Error; list is not null; list = list.Error) parameters.Add(list.Argument!);
            return parameters;
        }

        private string FunctionTypeCode(NominalType function)
        {
            string[] parameters = [.. ParameterTypes(function).Select(TypeCode)];
            if (function.Suspends)
                return $"Func<{string.Join(", ", parameters.Append(function.Argument!.Void ? "Task" : $"Task<{TypeCode(function.Argument)}>"))}>";
            return function.Argument!.Void
                ? parameters.Length == 0 ? "Action" : $"Action<{string.Join(", ", parameters)}>"
                : $"Func<{string.Join(", ", parameters.Append(TypeCode(function.Argument)))}>";
        }

        private static string DescribeFunctionType(NominalType function) =>
            $"{(function.Suspends ? "susp " : "")}fnc({string.Join(", ", ParameterTypes(function).Select(DescribeType))}) => {DescribeType(function.Argument!)}";

        // The type about to be read follows a callable's `:`.
        private bool afterResult;

        private bool AtFunctionType() => Current.Text is "(" or "fnc" or "|" or "||" ||
            SuspendWord(Current.Text) && tokens[index + 1].Text == "fnc" ||
            Current.Text == FunctionTypeName && index + 1 < tokens.Count && tokens[index + 1].Text == "<";

        private bool TakeTypeArrow(bool thin)
        {
            if (Take("=>") || thin && Take("->")) return true;
            if (Current.Text != "=" || index + 1 >= tokens.Count || tokens[index + 1].Text != ">" ||
                tokens[index + 1].Offset != Current.Offset + 1) return false;
            index += 2;
            return true;
        }

        private List<NominalType> TypesUntil(string close)
        {
            var types = new List<NominalType>();
            if (Take(close)) return types;
            do { types.Add(ReadSingleType()); } while (Take(","));
            Expect(close);
            if (types.Count > 16) throw Error("LIMIT", "a function type has at most 16 parameters");
            return types;
        }

        // The spellings in atto-spec decisions/2026-12-31-function-types-and-async.md.
        // After a callable's `:`, `(A, B) ->` starts a body.
        private bool TryReadFunctionType(bool resultPosition, out NominalType type)
        {
            type = Void;
            bool suspends = SuspendWord(Current.Text) && tokens[index + 1].Text == "fnc";
            if (suspends) index++;
            if (Take("fnc"))
            {
                Expect("(");
                List<NominalType> parameters = TypesUntil(")");
                if (!TakeTypeArrow(thin: true)) throw Error("SYNTAX", "a function type needs `=>` and its result");
                type = FunctionType(ReadSingleType(), parameters, suspends);
                return true;
            }
            if (Current.Text is "|" or "||")
            {
                List<NominalType> parameters = Take("||") ? [] : Take("|") ? TypesUntil("|") : [];
                Expect(".");
                if (!TakeTypeArrow(thin: true)) throw Error("SYNTAX", "a function type needs `=>` and its result");
                type = FunctionType(ReadSingleType(), parameters);
                return true;
            }
            if (Current.Text == FunctionTypeName && index + 1 < tokens.Count && tokens[index + 1].Text == "<")
            {
                index += 2;
                var listed = new List<NominalType> { ReadSingleType() };
                while (Take(","))
                {
                    if (Current.Text is "." or "(")
                    {
                        Take("."); Expect("(");
                        List<NominalType> parameters = Take("|") ? TypesUntil("|") : TypesUntil(")");
                        if (tokens[index - 1].Text == "|") Expect(")");
                        if (listed.Count != 1) throw Error("TYPE", "Fnc<Result, (parameters)> has one result");
                        Expect(">");
                        type = FunctionType(listed[0], parameters);
                        return true;
                    }
                    listed.Add(ReadSingleType());
                }
                Expect(">");
                type = FunctionType(listed[^1], listed.GetRange(0, listed.Count - 1));
                return true;
            }
            if (Current.Text != "(") return false;
            int start = index;
            int close = start;
            for (int nested = 0; close < tokens.Count; close++)
            {
                if (tokens[close].Text == "(") nested++;
                else if (tokens[close].Text == ")" && --nested == 0) break;
            }
            string Next(int offset) => close + offset < tokens.Count ? tokens[close + offset].Text : "";
            bool dotted = Next(1) == ".", fat = Next(1) is "=>" or "=" && Next(2) == ">" || Next(1) == "=>";
            if (dotted || fat || Next(1) == "->" && !resultPosition)
            {
                Expect("(");
                List<NominalType> parameters = TypesUntil(")");
                if (dotted) Expect(".");
                if (!TakeTypeArrow(thin: dotted || !resultPosition)) throw Error("SYNTAX", "a function type needs `=>` and its result");
                type = FunctionType(ReadSingleType(), parameters);
                return true;
            }
            // `(fnc(int) => int)` is the same type in brackets.
            if (!(SuspendWord(tokens[start + 1].Text) || tokens[start + 1].Text is "fnc" or "(" or "|" or "||" or FunctionTypeName)) return false;
            Expect("(");
            type = ReadSingleType();
            if (type.Function && Take(")")) return true;
            index = start;
            return false;
        }

        // A plain parameter of a function type is lent, as in a declared function.
        private static Parameter[] FunctionParameters(NominalType function) => [.. ParameterTypes(function)
            .Select((type, at) => new Parameter("_" + at, type, type.Copy ? ParameterMode.Value : ParameterMode.Borrow))];

        private Value CallFunctionValue(Value function)
        {
            if (inStateGuard) throw Error("EFFECT", "a function value cannot run under a state guard");
            EnsureReadable(function);
            string arguments = Arguments(FunctionParameters(function.Type), out _, retainsTemporaryLoan: function.Type.Suspends);
            evaluatedEffects++;
            NominalType result = function.Type.Argument!;
            startsTasks |= ContainsFuture(result);
            if (function.Type.Suspends)
            {
                // The call borrows the function until it finishes, so it has to be awaited here.
                string started = $"{function.Code}({arguments})";
                return new Value(new NominalType("Future", result), Access.Owned, result.Void ? started : FutureExpression(result, started),
                    Writable: true, RequiresImmediateAwait: true);
            }
            return new Value(result, result.Owned ? Access.Owned : Access.Value, $"{function.Code}({arguments})",
                Writable: result.Owned && !result.Shared);
        }

        // A function named without calling it.
        private Value FunctionReference(Method target)
        {
            RefuseInMigration();
            borrowObserver?.Unavailable("function value requires its call graph");
            if (target.Routine || parksForOutput.Contains(target) || target.NamedLifetime is not null || target.FieldLoan is not null ||
                target.Parameters.Any(parameter => parameter.Mode is not (ParameterMode.Value or ParameterMode.Borrow)))
                throw Error("FUNCTION", $"{target.Name} cannot be used as a value: it keeps or writes a parameter, or waits for output");
            NominalType type = FunctionType(target.Result, [.. target.Parameters.Select(parameter => parameter.Type)], target.Suspend);
            return new Value(type, Access.Owned, $"new {FunctionTypeCode(type)}(NominalProgram.{CallableCode(target)})");
        }

        // A lambda whose body is being read.
        private sealed class LambdaFrame(int scope, int taskScope, HashSet<string> changes, bool lent, bool trial)
        {
            internal int Scope { get; } = scope;
            /// <summary>The callee only borrows the lambda, so the lambda only borrows what it uses.</summary>
            internal bool Lent { get; } = lent;
            /// <summary>Only the type of the lambda is wanted. Whether it keeps objects is not known yet.</summary>
            internal bool Trial { get; } = trial;
            /// <summary>Variables below this scope belong to the code around the task that makes the lambda.</summary>
            internal int TaskScope { get; } = taskScope;
            internal HashSet<string> Changes { get; } = changes;
            internal List<(Binding Original, Binding Kept)> Copies { get; } = [];
            internal List<Binding> Taken { get; } = [];
            internal List<(Binding Original, Binding Kept)> Objects { get; } = [];
            internal List<Loan> Loans { get; } = [];
        }

        private readonly List<LambdaFrame> lambdas = [];
        // The next lambda is an argument for a parameter that only borrows it.
        private bool lentLambda;
        // Loans that exist around the suspending lambda whose body is being read.
        private List<Loan> hiddenLoans = [];
        // The code being read is read again later; only its type is used.
        private bool onlyTheType;
        // The parameter types that the next lambda can leave out; null where one is not known.
        private NominalType?[]? lambdaParameters;
        // A lambda's result before its first `return`.
        private static readonly NominalType UnknownType = new("$Unknown");

        // A variable that the lambda only reads is copied when the lambda is made. One that
        // it changes moves into the lambda, so its maker cannot see it change later.
        private Binding CaptureInLambda(Binding binding, int lexicalScope)
        {
            if (binding.Type.Owned) return CaptureObject(binding, lexicalScope);
            if (binding.Mutable && binding.Type.Targets)
                throw Error("CAPTURE", $"a lambda cannot keep `{binding.Name}`: it may keep only copyable values");
            foreach (LambdaFrame frame in lambdas)
            {
                if (frame.Scope <= lexicalScope) continue;
                if (lexicalScope < frame.TaskScope)
                {
                    RequireOneTask(binding.Type);
                    if (binding.Mutable) throw Error("OWNERSHIP", $"a task cannot use `{binding.Name}`, which can change outside it: give the task a `val` copy");
                }
                if (!binding.Mutable) continue;
                Binding kept;
                if (frame.Changes.Contains(binding.Name))
                {
                    kept = new Binding(binding.Name, binding.Type, owns: false, mutable: true, writable: false, ordinal: binding.Ordinal);
                    frame.Taken.Add(binding);
                }
                else
                {
                    kept = new Binding(binding.Name, binding.Type, owns: false, mutable: false, writable: false, ordinal: nextBinding++);
                    frame.Copies.Add((binding, kept));
                }
                scopes[frame.Scope].Add(binding.Name, kept);
                binding = kept;
            }
            return binding;
        }

        // An object that a lambda uses: atto-spec decisions/2027-01-01-objects-in-lambdas.md.
        // A lambda that is only lent borrows it. Any other lambda takes it over, and its
        // body can only lend it, because the lambda may be called again.
        private Binding CaptureObject(Binding binding, int lexicalScope)
        {
            string name = binding.Name;
            foreach (LambdaFrame frame in lambdas)
            {
                if (frame.Scope <= lexicalScope) continue;
                if (lexicalScope < frame.TaskScope)
                    throw Error("OWNERSHIP", $"a lambda cannot use `{name}`, which is outside its task");
                if (HasConflictingLoan(BindingPlace(binding), mutable: !frame.Lent && !frame.Trial))
                    throw Error("BORROW", $"a lambda cannot use `{name}` while it is borrowed");
                Binding kept;
                if (frame.Lent || frame.Trial)
                {
                    kept = new Binding(name, binding.Type, owns: false, mutable: false, writable: frame.Trial && binding.Writable, ordinal: binding.Ordinal);
                    frame.Loans.Add(new Loan(binding, "", mutable: false));
                }
                else
                {
                    if (binding.KeptByLambda)
                        throw Error("OWNERSHIP", $"a lambda can be called again, so it cannot give `{name}` to a lambda inside it");
                    if (!binding.Owns)
                        throw Error("OWNERSHIP", $"a lambda takes over the objects that it keeps, and `{name}` is only lent here");
                    if (binding.MovedProjections.Count != 0) throw Error("MOVED", $"part of `{name}` has already moved");
                    if (!StaysInManagedMemory(binding.Type))
                        throw Error("CAPTURE", $"a lambda cannot keep `{name}`: a {DescribeType(binding.Type)} has to be closed by its owner");
                    kept = new Binding(name, binding.Type, owns: frame.Changes.Contains(name), mutable: binding.Mutable, writable: binding.Writable, ordinal: nextBinding++) { KeptByLambda = true };
                    frame.Objects.Add((binding, kept));
                }
                scopes[frame.Scope].Add(name, kept);
                binding = kept;
            }
            return binding;
        }

        // Nothing has to be closed or released when the last reference goes away.
        private bool StaysInManagedMemory(NominalType type, HashSet<NominalType>? seen = null)
        {
            if (type.Copy || type.Void || type.Function || type == BytesType || type == ErrorValue || type.Inverted) return true;
            seen ??= [];
            if (!seen.Add(type)) return true;
            if (type.Shared || type.Array || type.Option) return StaysInManagedMemory(type.Argument!, seen);
            if (type.Result) return StaysInManagedMemory(type.Argument!, seen) && StaysInManagedMemory(type.Error!, seen);
            return classes.TryGetValue(type.Name, out Class? declaration) && !declaration.ActorState && (declaration.Interface
                ? classes.Values.Where(owner => !owner.Interface && Implements(new NominalType(owner.Name), type)).ToArray()
                    .All(owner => StaysInManagedMemory(new NominalType(owner.Name), seen))
                : declaration.Fields.All(field => StaysInManagedMemory(field.Type, seen)));
        }

        // The names assigned in the lambda body that starts here, also by lambdas in it.
        // A local cannot have the name of a captured variable, so a name is enough.
        private HashSet<string> ChangedNames()
        {
            var names = new HashSet<string>(StringComparer.Ordinal);
            bool block = Current.Text == "{";
            for (int at = index, nested = 0; tokens[at].Text.Length != 0; at++)
            {
                string text = tokens[at].Text;
                if (TypeListEnd(tokens, at, signature: false) is > 0 and int types) { at = types; continue; }
                if (text is "(" or "[" or "{") nested++;
                else if (text is ")" or "]" or "}") { if (--nested < 0 || block && nested == 0) break; }
                else if (nested == 0 && text is "," or ";") break;
                bool assigned = tokens[at + 1].Text is "=" or "<-" or "++" or "--" ||
                    tokens[at + 1].Text is "+" or "-" && tokens[at + 2].Text == "=";
                // `f(x = 1)` names an argument, and `a.x = 1` changes a field.
                if (assigned && tokens[at - 1].Text is not ("(" or "," or ".")) names.Add(text);
            }
            return names;
        }

        // `|int x, y| -> expression` or `|int x, y| -> { statements }`, with `susp` in
        // front if the body waits.
        private Value ReadLambda()
        {
            RefuseInMigration();
            bool suspends = SuspendWord(Current.Text);
            if (suspends) index++;
            if (suspends && method!.ActorKey is not null)
                throw Error("EFFECT", "a suspending lambda cannot be made inside an actor");
            borrowObserver?.Unavailable("lambda requires its capture graph");
            if (inStateGuard) throw Error("STATE", "a lambda cannot be made under a state guard");
            NominalType?[]? expected = lambdaParameters ?? (expectedExpression is { Function: true } wanted ? [.. ParameterTypes(wanted)] : null);
            NominalType? result = lambdaParameters is null && expectedExpression is { Function: true } ? expectedExpression.Argument : null;
            lambdaParameters = null;
            bool lent = lentLambda;
            lentLambda = false;
            Method prior = method!;
            Binding? priorSelf = selfBinding;
            StringBuilder priorOutput = output;
            int priorCapture = taskCaptureScope, priorFloor = loopBreakFloor;
            var priorStatement = (conditionalDepth, hoistedEffects, statementIndentation, statementStart);
            // The body runs later, so the loans around the lambda do not stop it from
            // waiting, and its waits do not end them. They still decide what it may use.
            List<Loan> priorHidden = hiddenLoans;
            bool priorTasks = startsTasks;
            Dictionary<Binding, BindingLiveness>? around = null;
            if (suspends)
            {
                hiddenLoans = [.. hiddenLoans, .. callLoans, .. ActiveLocalLoans];
                startsTasks = false;
                around = LiveBindings();
            }
            var types = new List<NominalType>();
            var binders = new List<string>();
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            method = prior with { Suspend = suspends, Routine = false, Owner = null, Constructor = false };
            conditionalDepth++;
            LambdaFrame? frame = null;
            string code;
            try
            {
                if (!Take("||"))
                {
                    Expect("|");
                    do
                    {
                        NominalType? declared = null;
                        string name = "_";
                        if (!Take("_"))
                        {
                            bool bare = index + 1 < tokens.Count && tokens[index + 1].Text is "," or "|" or ":";
                            if (!bare) declared = ReadSingleType();
                            name = Name();
                            if (bare && Take(":")) declared = ReadSingleType();
                        }
                        NominalType type = declared ?? (expected is not null && types.Count < expected.Length ? expected[types.Count] : null)
                            ?? throw Error("TYPE", "the type of lambda parameter " + name + " is not known here");
                        ValidateType(type);
                        string binder = name == "_" ? "_unused_" + nextBinding++ : Bind(name, type, owner: false, mutable: false).Code;
                        types.Add(type);
                        binders.Add($"{TypeCode(type)} {binder}");
                    } while (Take(","));
                    Expect("|");
                }
                // As after a callable's `:`, `(A, B) ->` is a tuple and then the body.
                if (afterResult = Take(":") || TakeTypeArrow(thin: false)) result = ReadSingleType();
                Expect("->");
                frame = new LambdaFrame(scopes.Count - 1, taskBodyScope, ChangedNames(), lent, onlyTheType);
                lambdas.Add(frame);
                taskCaptureScope = frame.Scope;
                if (Take("{"))
                {
                    output = new StringBuilder();
                    selfBinding = null;
                    loopBreakFloor = loops.Count;
                    method = method with { Result = result ?? UnknownType };
                    bool returns = Statements(0, "}");
                    Expect("}");
                    result = method.Result == UnknownType ? Void : method.Result;
                    if (!returns && !result.Void) throw Error("RETURN", "the lambda can end without returning a value");
                    code = "{\n" + (suspends && startsTasks && !ContainsFuture(result)
                        ? "await using var __task_scope = SourceHttpEnvironment.OpenTaskScope();\n" : "") + output + "}";
                }
                else
                {
                    Value value = Expression(expected: result);
                    result ??= value.Type;
                    code = CheckArgument(value, result, result.Copy || result.Void ? ParameterMode.Value : ParameterMode.ImplicitTake).Code;
                }
            }
            finally
            {
                LeaveScope();
                method = prior;
                selfBinding = priorSelf;
                output = priorOutput;
                taskCaptureScope = priorCapture;
                loopBreakFloor = priorFloor;
                (conditionalDepth, hoistedEffects, statementIndentation, statementStart) = priorStatement;
                if (frame is not null) lambdas.Remove(frame);
                hiddenLoans = priorHidden;
                if (around is not null)
                {
                    startsTasks = priorTasks;
                    Restore(around);
                }
            }
            NominalType function = FunctionType(result, types, suspends);
            code = $"(({FunctionTypeCode(function)})({(suspends ? "async " : "")}({string.Join(", ", binders)}) => {code}))";
            foreach (Binding taken in frame.Taken)
            {
                taken.Live = false;
                taken.TakenByLambda = true;
                RecordExceptionalMove(taken);
            }
            foreach (var (original, _) in frame.Objects)
            {
                original.Live = false;
                original.MovedIntoLambda = true;
                RecordExceptionalMove(original);
            }
            (Binding Original, Binding Kept)[] passed = [.. frame.Copies, .. frame.Objects];
            if (passed.Length > 16) throw Error("LIMIT", "a lambda can keep 16 objects and variables that change");
            if (passed.Length != 0)
            {
                string from = string.Join(", ", passed.Select(pair => TypeCode(pair.Original.Type)));
                string kept = string.Join(", ", passed.Select(pair => $"{TypeCode(pair.Kept.Type)} {pair.Kept.Code}"));
                string values = string.Join(", ", frame.Copies.Select(copy => copy.Original.Code)
                    .Concat(frame.Objects.Select(taken => $"OwnedMove.Take(ref {taken.Original.Code})")));
                code = $"((Func<{from}, {FunctionTypeCode(function)}>)(({kept}) => {code}))({values})";
            }
            return new Value(function, Access.Owned, code, LambdaLoans: lent ? frame.Loans : null);
        }

        private bool ContainsFunction(NominalType type, HashSet<string>? visited = null)
        {
            if (type.Function) return true;
            if (type.Argument is { } argument && ContainsFunction(argument, visited) ||
                type.Error is { } error && ContainsFunction(error, visited)) return true;
            if (!classes.TryGetValue(type.Name, out Class? declaration)) return false;
            visited ??= new HashSet<string>(StringComparer.Ordinal);
            if (!visited.Add(type.Name)) return false;
            return declaration.Interface
                ? classes.Values.ToArray().Any(owner => !owner.Interface && Implements(new NominalType(owner.Name), type) &&
                    ContainsFunction(new NominalType(owner.Name), visited))
                : declaration.Fields.Any(field => ContainsFunction(field.Type, visited));
        }

        // What a function value captured is not known, and it may change it. Two tasks
        // that held the same one could change it at the same time.
        private void RequireOneTask(NominalType type)
        {
            if (ContainsFunction(type))
                throw Error("FUNCTION", "E_TASK_CAPTURE: a function value stays in the task that made it: " + DescribeType(type));
        }
    }
}
