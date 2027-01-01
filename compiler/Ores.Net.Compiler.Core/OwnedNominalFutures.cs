namespace Ores.Net.Compiler;

// `Future.all(fs)`, `Future.settle(f)` and `f.map(change)`, from atto-spec
// language/std-async-composition-v1.md. The rest of that chapter is Atto code in std/future.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private bool AtListType => Current.Text == "List" && tokens[index + 1].Text == "<" && !templates.ContainsKey(currentScope.Canonical("List"));

        private static bool AtFutureFunction(List<Token> source) =>
            Enumerable.Range(0, Math.Max(0, source.Count - 1)).Any(at => source[at].Text == "Future" && source[at + 1].Text == ".");

        private void StartsFuture()
        {
            borrowObserver?.Unavailable("a Future made from others requires their receipt graph");
            if (method!.ActorKey is not null || inStateGuard) throw Error("EFFECT", "Futures are combined in a function or a task, not in an actor");
            startsTasks = true;
        }

        // The operation only watches the Future. But a value that cannot be copied has one
        // reader, and then the Future is used up.
        private Value Watched(Value future, NominalType payload)
        {
            if (future.Type.Name == "TaskFuture") return TaskReceipt(ConsumeIntrinsicReceiver(future), new NominalType("Future", payload));
            if (payload.Owned && future is { Mode: Access.Place, Path.Length: 0, Binding.Owns: true }) return ConsumeIntrinsicReceiver(future);
            EnsureReadable(future);
            return future;
        }

        private static string Copies(NominalType payload) => payload.Copy ? "copies: true" : "copies: false";

        private Value FutureFunction()
        {
            Expect("Future"); Expect(".");
            string name = Name();
            if (name is not ("all" or "settle"))
                throw Error("TASK", $"Future.{name} is not supported: .NET has Future.all and Future.settle, and std/future has the others");
            StartsFuture();
            NominalType? wanted = expectedExpression is { Name: "Future" } ? expectedExpression.Argument : null;
            Expect("(");
            NominalType result;
            string code;
            if (name == "settle")
            {
                Value future = Expression(expected: wanted is { Result: true } ? new NominalType("Future", wanted.Argument) : null);
                if (!future.Type.Future) throw Error("TYPE", "Future.settle takes a Future, not " + DescribeType(future.Type));
                NominalType payload = future.Type.Argument!;
                result = new NominalType("Result", payload, ErrorValue);
                string made = TypeCode(result);
                string watched = Watched(future, payload).Code;
                code = payload.Void
                    ? $"SourceFutures.SettleVoid({watched}, () => {made}.Ok(default), error => {made}.Err(error))"
                    : $"SourceFutures.Settle({watched}, {Copies(payload)}, value => {made}.Ok(value), error => {made}.Err(error))";
            }
            else
            {
                Value futures = Expression(expected: wanted is { Array: true } ? new NominalType("List", new NominalType("Future", wanted.Argument)) : null);
                if (futures.Type is not { Array: true, Argument: { Name: "Future", Argument: { Void: false } payload } })
                    throw Error("TYPE", "Future.all takes a list of Futures that have a value, not " + DescribeType(futures.Type));
                result = new NominalType("List", payload);
                code = $"SourceFutures.All({Watched(futures, payload).Code}.Entries, {Copies(payload)}, values => {TypeCode(result)}.Of(values))";
            }
            Expect(")");
            evaluatedEffects++;
            return new Value(new NominalType("Future", result), Access.Owned, code, Writable: true);
        }

        private Value MapFuture(Value future)
        {
            StartsFuture();
            NominalType payload = future.Type.Argument!;
            if (payload.Void) throw Error("TYPE", "map needs a Future that has a value");
            string watched = Watched(future, payload).Code;
            Expect("(");
            if (AtLambda(tokens, index)) lambdaParameters = [payload];
            Value change = Expression();
            if (!change.Type.Function || change.Type.Suspends || ParameterTypes(change.Type) is not [var taken] || taken != payload)
                throw Error("TYPE", $"map takes a fnc({DescribeType(payload)}) => U, not {DescribeType(change.Type)}");
            change = CheckArgument(change, change.Type, ParameterMode.ImplicitTake);
            Expect(")");
            evaluatedEffects++;
            NominalType result = change.Type.Argument!;
            return new Value(new NominalType("Future", result), Access.Owned,
                $"SourceFutures.{(result.Void ? "MapVoid" : "Map")}({watched}, {Copies(payload)}, {change.Code})", Writable: true);
        }
    }
}
