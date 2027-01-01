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
        private bool afterResult, inLambda;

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
                throw Error("FUNCTION", $"{target.Name} cannot be used as a value: it suspends, or has a take! or mut parameter");
            NominalType type = FunctionType(target.Result, [.. target.Parameters.Select(parameter => parameter.Type)]);
            return new Value(type, Access.Value, $"new {FunctionTypeCode(type)}(NominalProgram.{CallableCode(target)})");
        }

        // `|int x, y| -> expression`. It may use copyable values that never change.
        private Value ReadLambda()
        {
            RefuseInMigration();
            borrowObserver?.Unavailable("lambda requires its capture graph");
            if (inStateGuard) throw Error("STATE", "a lambda cannot be made under a state guard");
            NominalType[]? expected = expectedExpression is { Function: true } wanted ? [.. ParameterTypes(wanted)] : null;
            NominalType? result = expectedExpression is { Function: true } ? expectedExpression.Argument : null;
            Method prior = method!;
            int priorCapture = taskCaptureScope, priorConditional = conditionalDepth;
            bool priorLambda = inLambda;
            inLambda = true;
            var types = new List<NominalType>();
            var binders = new List<string>();
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            taskCaptureScope = scopes.Count - 1;
            method = prior with { Suspend = false, Routine = false, Owner = null, Constructor = false };
            conditionalDepth++;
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
                        NominalType type = declared ?? (expected is not null && types.Count < expected.Length ? expected[types.Count]
                            : throw Error("TYPE", "the type of lambda parameter " + name + " is not known here"));
                        ValidateType(type);
                        string code = name == "_" ? "_unused_" + nextBinding++ : Bind(name, type, owner: false, mutable: false).Code;
                        types.Add(type);
                        binders.Add($"{TypeCode(type)} {code}");
                    } while (Take(","));
                    Expect("|");
                }
                // As after a callable's `:`, `(A, B) ->` is a tuple and then the body.
                if (afterResult = Take(":") || TakeTypeArrow(thin: false)) result = ReadSingleType();
                Expect("->");
                bool block = Take("{");
                if (block) Expect("return");
                Value value = Expression(expected: result);
                if (block) { Expect(";"); Expect("}"); }
                result ??= value.Type;
                value = CheckArgument(value, result, result.Copy || result.Void ? ParameterMode.Value : ParameterMode.ImplicitTake);
                NominalType function = FunctionType(result, types);
                return new Value(function, Access.Value, $"(({FunctionTypeCode(function)})(({string.Join(", ", binders)}) => {value.Code}))");
            }
            finally
            {
                LeaveScope();
                method = prior;
                taskCaptureScope = priorCapture;
                conditionalDepth = priorConditional;
                inLambda = priorLambda;
            }
        }
    }
}
