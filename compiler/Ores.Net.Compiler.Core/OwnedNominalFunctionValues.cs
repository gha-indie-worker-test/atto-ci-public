using System.Text;

namespace Ores.Net.Compiler;

// Function types, functions used as values, and lambdas.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string FunctionTypeName = "Fnc", ParameterListName = "$Parameters";

        // The result is Argument; the parameters are a linked list in Error.
        private static NominalType FunctionType(NominalType result, IReadOnlyList<NominalType> parameters)
        {
            NominalType? list = null;
            for (int at = parameters.Count - 1; at >= 0; at--) list = new NominalType(ParameterListName, parameters[at], list);
            return new NominalType(FunctionTypeName, result, list);
        }

        private static IReadOnlyList<NominalType> ParameterTypes(NominalType function)
        {
            var parameters = new List<NominalType>();
            for (NominalType? list = function.Error; list is not null; list = list.Error) parameters.Add(list.Argument!);
            return parameters;
        }

        private string FunctionTypeCode(NominalType function)
        {
            string[] parameters = [.. ParameterTypes(function).Select(TypeCode)];
            return function.Argument!.Void
                ? parameters.Length == 0 ? "Action" : $"Action<{string.Join(", ", parameters)}>"
                : $"Func<{string.Join(", ", parameters.Append(TypeCode(function.Argument)))}>";
        }

        private static string DescribeFunctionType(NominalType function) =>
            $"fnc({string.Join(", ", ParameterTypes(function).Select(DescribeType))}) => {DescribeType(function.Argument!)}";

        // The type about to be read follows a callable's `:`.
        private bool afterResult;

        private bool AtFunctionType() => Current.Text is "(" or "fnc" or "|" or "||" ||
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
            if (Take("fnc"))
            {
                Expect("(");
                List<NominalType> parameters = TypesUntil(")");
                if (!TakeTypeArrow(thin: true)) throw Error("SYNTAX", "a function type needs `=>` and its result");
                type = FunctionType(ReadSingleType(), parameters);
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
            if (!(tokens[start + 1].Text is "fnc" or "(" or "|" or "||" or FunctionTypeName)) return false;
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
            string arguments = Arguments(FunctionParameters(function.Type));
            evaluatedEffects++;
            NominalType result = function.Type.Argument!;
            startsTasks |= ContainsFuture(result);
            return new Value(result, result.Owned ? Access.Owned : Access.Value, $"{function.Code}({arguments})",
                Writable: result.Owned && !result.Shared);
        }

        // A function named without calling it.
        private Value FunctionReference(Method target)
        {
            RefuseInMigration();
            borrowObserver?.Unavailable("function value requires its call graph");
            if (target.Suspend || target.Routine || parksForOutput.Contains(target) || target.NamedLifetime is not null || target.FieldLoan is not null ||
                target.Parameters.Any(parameter => parameter.Mode is not (ParameterMode.Value or ParameterMode.Borrow)))
                throw Error("FUNCTION", $"{target.Name} cannot be used as a value: it suspends, or keeps or writes a parameter");
            NominalType type = FunctionType(target.Result, [.. target.Parameters.Select(parameter => parameter.Type)]);
            return new Value(type, Access.Value, $"new {FunctionTypeCode(type)}(NominalProgram.{CallableCode(target)})");
        }

        // A lambda whose body is being read.
        private sealed class LambdaFrame(int scope, int taskScope, HashSet<string> changes)
        {
            internal int Scope { get; } = scope;
            /// <summary>Variables below this scope belong to the code around the task that makes the lambda.</summary>
            internal int TaskScope { get; } = taskScope;
            internal HashSet<string> Changes { get; } = changes;
            internal List<(Binding Original, Binding Kept)> Copies { get; } = [];
            internal List<Binding> Taken { get; } = [];
        }

        private readonly List<LambdaFrame> lambdas = [];
        // The parameter types that the next lambda can leave out; null where one is not known.
        private NominalType?[]? lambdaParameters;
        // A lambda's result before its first `return`.
        private static readonly NominalType UnknownType = new("$Unknown");

        // A variable that the lambda only reads is copied when the lambda is made. One that
        // it changes moves into the lambda, so its maker cannot see it change later.
        private Binding CaptureInLambda(Binding binding, int lexicalScope)
        {
            if (!binding.Type.Copy || binding.Mutable && binding.Type.Targets)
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

        // `|int x, y| -> expression` or `|int x, y| -> { statements }`.
        private Value ReadLambda()
        {
            RefuseInMigration();
            borrowObserver?.Unavailable("lambda requires its capture graph");
            if (inStateGuard) throw Error("STATE", "a lambda cannot be made under a state guard");
            NominalType?[]? expected = lambdaParameters ?? (expectedExpression is { Function: true } wanted ? [.. ParameterTypes(wanted)] : null);
            NominalType? result = lambdaParameters is null && expectedExpression is { Function: true } ? expectedExpression.Argument : null;
            lambdaParameters = null;
            Method prior = method!;
            Binding? priorSelf = selfBinding;
            StringBuilder priorOutput = output;
            int priorCapture = taskCaptureScope, priorFloor = loopBreakFloor;
            var priorStatement = (conditionalDepth, hoistedEffects, statementIndentation, statementStart);
            var types = new List<NominalType>();
            var binders = new List<string>();
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            method = prior with { Suspend = false, Routine = false, Owner = null, Constructor = false };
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
                frame = new LambdaFrame(scopes.Count - 1, taskBodyScope, ChangedNames());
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
                    code = "{\n" + output + "}";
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
            }
            NominalType function = FunctionType(result, types);
            code = $"(({FunctionTypeCode(function)})(({string.Join(", ", binders)}) => {code}))";
            foreach (Binding taken in frame.Taken)
            {
                taken.Live = false;
                taken.TakenByLambda = true;
                RecordExceptionalMove(taken);
            }
            if (frame.Copies.Count > 16) throw Error("LIMIT", "a lambda can copy 16 variables that change");
            if (frame.Copies.Count != 0)
            {
                string from = string.Join(", ", frame.Copies.Select(copy => TypeCode(copy.Original.Type)));
                string kept = string.Join(", ", frame.Copies.Select(copy => $"{TypeCode(copy.Kept.Type)} {copy.Kept.Code}"));
                code = $"((Func<{from}, {FunctionTypeCode(function)}>)(({kept}) => {code}))({string.Join(", ", frame.Copies.Select(copy => copy.Original.Code))})";
            }
            return new Value(function, Access.Value, code);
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
