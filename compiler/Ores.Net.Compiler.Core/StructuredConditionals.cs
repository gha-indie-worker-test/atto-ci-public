namespace Ores.Net.Compiler;

/// <summary>
/// The keyword forms of `if` (atto-spec chapter 27). `if c do ... fi` and `do if c then ... fi`
/// are statements; `if c then a elif d then b else e fi` is a value. A braced `if` ends at its
/// last brace and takes no `fi`.
/// </summary>
public static partial class OresStructuredParser
{
    private sealed partial class Reader
    {
        /// <summary>The arms of a keyword statement, from after its first `do` or `then` up to `fi`.</summary>
        private (StructuredStmt Statement, bool Returns) ReadKeywordIf(int at, StructuredExpr condition,
            bool suffixDo, int depth)
        {
            Budget(depth);
            var (yes, yesReturns) = DelimitedArm(depth + 1, outerElse: true);
            int next = Current.Offset;
            if (Take("elif"))
            {
                var test = Expr(depth + 1);
                Require(test, IrValueType.Bool, "If condition must be bool");
                Expect(suffixDo ? "do" : "then");
                var (nested, nestedReturns) = ReadKeywordIf(next, test, suffixDo, depth + 1);
                return (new StructuredIf(at, condition, yes, Array.AsReadOnly([nested])), yesReturns && nestedReturns);
            }
            IReadOnlyList<StructuredStmt>? no = null;
            bool noReturns = false;
            if (Take("else"))
            {
                // `else do` belongs to the suffix form; `else do if` starts a nested statement.
                if (suffixDo && Current.Text == "do" && tokens[index + 1].Text is
                    not ("if" or "ifnot" or "unless" or "match" or "switch" or "sync")) index++;
                (no, noReturns) = DelimitedArm(depth + 1);
            }
            Expect("fi");
            return (new StructuredIf(at, condition, yes, no), yesReturns && noReturns);
        }

        /// <summary>The arms of a value `if`, from after its first `then` up to `fi`.</summary>
        private StructuredExpr ReadValueIf(int at, StructuredExpr predicate, int depth, bool writebackRoot)
        {
            Budget(depth);
            var whenTrue = ReadValueArm(depth + 1, writebackRoot, "else");
            StructuredExpr whenFalse;
            int next = Current.Offset;
            if (Take("elif"))
            {
                var test = Expr(depth + 1);
                Require(test, IrValueType.Bool, "Value if condition requires bool");
                Expect("then");
                whenFalse = ReadValueIf(next, test, depth + 1, false);
            }
            else
            {
                Expect("else");
                whenFalse = ReadValueArm(depth + 1, writebackRoot, "fi");
                Expect("fi");
            }
            if (whenTrue.Type != whenFalse.Type)
                throw Error("Value if result types differ");
            return CheckedConditional(at, predicate, whenTrue, whenFalse);
        }

        /// <summary>
        /// One arm: immutable bindings and expressions, separated by `;` or `,`. The last
        /// expression is the value, and a `;` after it changes nothing.
        /// </summary>
        private StructuredExpr ReadValueArm(int depth, bool writebackRoot, string terminator)
        {
            if (Current.Text is "break" or "continue" or "return")
                throw Error("Value if branch must produce a value; control transfers require 'do if'");
            StructuredExpr? first = null;
            if (Current.Text is not ("const" or "val"))
            {
                first = ReadConditionalStatementArm(depth, writebackRoot, terminator);
                if (Current.Text is not (";" or ",")) return first;
            }
            int start = Current.Offset;
            int? previousFloor = inlineValueBindingFloor;
            inlineValueBindingFloor = scopes.Count;
            scopes.Add(new Dictionary<string, LocalBinding>(StringComparer.Ordinal));
            localTypeScopes.Add(new HashSet<string>(StringComparer.Ordinal));
            aggregateScopes.Add(new Dictionary<string, StaticAggregate>(StringComparer.Ordinal));
            namedAggregateScopes.Add(new Dictionary<string, NamedAggregateType>(StringComparer.Ordinal));
            try
            {
                var body = new List<StructuredStmt>();
                while (true)
                {
                    if (++statements > MaxStatements) throw Error("Structured statement budget exceeded");
                    if (first is null && Current.Text is "const" or "val")
                    {
                        body.Add(Statement(depth + 1).Item1);
                        continue;
                    }
                    int at = Current.Offset;
                    var value = first ?? Expr(depth + 1);
                    first = null;
                    bool comma = Take(",");
                    if (!comma && !Take(";") && Current.Text is not ("elif" or "else" or "fi"))
                        throw Error("E_VALUE_ARM: expected a separator or the end of the arm");
                    if (Current.Text is "elif" or "else" or "fi")
                    {
                        if (comma) throw Error("E_VALUE_ARM: missing value after comma");
                        if (value.Type is IrValueType.Void or IrValueType.FixedArrayI64)
                            throw Error("E_VALUE_ARM: an arm ends in a scalar or tagged value");
                        if (body.Count == 0) return value;
                        body.Add(new StructuredLocalExit(at, value));
                        return new StructuredSyncTaskValue(start,
                            new StructuredInlineTask(Array.AsReadOnly(body.ToArray()), value.Type, false, false));
                    }
                    body.Add(new StructuredLet(at, "$value_arm_" + at.ToString(System.Globalization.CultureInfo.InvariantCulture),
                        value.Type, value, StructuredBindingKind.Val));
                }
            }
            finally
            {
                inlineValueBindingFloor = previousFloor;
                scopes.RemoveAt(scopes.Count - 1);
                localTypeScopes.RemoveAt(localTypeScopes.Count - 1);
                aggregateScopes.RemoveAt(aggregateScopes.Count - 1);
                namedAggregateScopes.RemoveAt(namedAggregateScopes.Count - 1);
            }
        }
    }
}
