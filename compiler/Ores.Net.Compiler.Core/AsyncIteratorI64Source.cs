using Ores.Net.Runtime;

namespace Ores.Net.Compiler;

internal readonly record struct IteratorDoneCheck(int Slot, bool Done);
internal sealed record IteratorReturn(IteratorDoneCheck[] Checks, Expression Then,
    Expression? Otherwise);

public sealed class VerifiedAsyncIteratorI64Program
{
    internal IReadOnlyList<TaskI64FrameStep> Consumer { get; }
    internal IReadOnlyList<TaskI64FrameStep> Producer { get; }

    internal VerifiedAsyncIteratorI64Program(List<TaskI64FrameStep> consumer,
        List<TaskI64FrameStep> producer)
    {
        Consumer = Array.AsReadOnly(consumer.ToArray());
        Producer = Array.AsReadOnly(producer.ToArray());
    }
}

/// <summary>One bounded async generator and its local, affine root consumer.</summary>
public static class AsyncIteratorI64Source
{
    public static VerifiedAsyncIteratorI64Program Check(string source)
    {
        var tokens = TaskI64Source.Tokenize(source, iteratorSyntax: true);
        int at = 0;
        string Current() => at < tokens.Count ? tokens[at] : "";
        FormatException Error(string message) => new($"Async iterator i64 token {at}: {message}");
        bool Take(string token)
        {
            if (Current() != token) return false;
            at++;
            return true;
        }
        void Expect(string token)
        {
            if (!Take(token)) throw Error($"expected '{token}'");
        }
        string Name()
        {
            string name = Current();
            if (!TaskI64Source.IsBinding(name) ||
                name is "gen" or "AsyncIterator" or "IteratorResult" or "fi")
                throw Error("expected an ordinary binding name");
            at++;
            return name;
        }
        void IntType(string name)
        {
            Expect(name); Expect("<"); Expect("int"); Expect(">");
        }
        void Append(List<TaskI64FrameStep> steps, TaskI64FrameStep step)
        {
            if (steps.Count >= RootTaskI64.MaxSuspensionSteps +
                (step.Kind == RootTaskI64.StepComplete ? 1 : 0))
                throw Error("continuation step budget exceeded");
            steps.Add(step);
        }
        Expression Scalar(Dictionary<string, int> bindings, bool iteratorValues)
        {
            var scalar = new List<string>();
            int start = at;
            while (Current() is not ("" or ";"))
            {
                string token = Current();
                if (bindings.ContainsKey(token))
                {
                    at++;
                    if (iteratorValues)
                    {
                        Expect("."); Expect("value"); Expect("."); Expect("unwrap");
                        Expect("("); Expect(")");
                    }
                }
                else if (token is "(" or ")" or "+" or "-" or "*" ||
                    char.IsAsciiDigit(token[0]) && token.All(c => char.IsAsciiDigit(c) || c == '_')) at++;
                else throw Error("expected a checked int expression");
                if (at - start > 256) throw Error("scalar expression budget exceeded");
                scalar.Add(token);
            }
            Expect(";");
            return OresParser.ParseFrameScalar(string.Join(' ', scalar), bindings, iteratorValues);
        }
        TaskI64FrameStep Timer(Func<string, bool> shadowed)
        {
            bool qualified = Take("std");
            if (shadowed(qualified ? "std" : "sleep")) throw Error("timer intrinsic is shadowed");
            if (qualified) { Expect("."); Expect("time"); Expect("."); }
            Expect("sleep"); Expect("(");
            ulong delay = TaskI64Source.ParseDuration(Current());
            at++;
            Expect(")"); Expect(";");
            return new(RootTaskI64.StepSleep, delay);
        }
        TaskI64FrameStep Cooperate()
        {
            Expect("cooperate"); Expect(";");
            return new(RootTaskI64.StepCooperate);
        }

        Take("pub");
        Expect("async"); Expect("gen"); Expect("*");
        string generator = Name();
        Expect("("); Expect(")"); Expect(":"); IntType("AsyncIterator"); Expect("{");
        var producer = new List<TaskI64FrameStep>();
        var locals = new Dictionary<string, int>(StringComparer.Ordinal);
        // Non-suspending stores run in the same dispatch and retain checked
        // scalar bits across later yields, timers and cooperative handoffs.
        while (!Take("return"))
        {
            if (Take("val"))
            {
                Expect("int");
                string local = Name();
                Expect("=");
                var value = Scalar(locals, iteratorValues: false);
                int slot = locals.Count + 1;
                if (local == generator || slot > RootTaskI64.MaxSuspensionSteps ||
                    !locals.TryAdd(local, slot))
                    throw Error("duplicate generator scalar or exhausted slot budget");
                Append(producer, new(RootTaskI64.StepStoreIteratorLocal, Value: value, Slot: slot));
            }
            else if (Take("yield"))
                Append(producer, new(RootTaskI64.StepYieldIterator,
                    Value: Scalar(locals, iteratorValues: false)));
            else if (Take("await"))
                Append(producer, Timer(name => name == generator || locals.ContainsKey(name)));
            else if (Take("rt"))
                Append(producer, Cooperate());
            else throw Error("expected a generator yield, local, wait, or bare return");
        }
        Expect(";"); Expect("}");
        Append(producer, new(RootTaskI64.StepComplete));

        Take("pub");
        if (!Take("susp")) Expect("suspends");
        Expect("fnc"); Expect("main"); Expect("("); Expect(")"); Expect(":"); Expect("int"); Expect("{");
        Expect("val"); IntType("AsyncIterator"); string iterator = Name();
        if (iterator == generator) throw Error("iterator needs a distinct binding");
        Expect("="); Expect(generator); Expect("("); Expect(")"); Expect(";");

        var consumer = new List<TaskI64FrameStep>();
        var results = new Dictionary<string, int>(StringComparer.Ordinal);
        bool ConsumerShadows(string name) =>
            name == iterator || name == generator || results.ContainsKey(name);
        while (Current() is not ("return" or "^" or "if"))
        {
            if (Take("val"))
            {
                IntType("IteratorResult"); string result = Name();
                int slot = 2 * results.Count + 1;
                if (ConsumerShadows(result) || slot + 1 > RootTaskI64.MaxSuspensionSteps)
                    throw Error("duplicate iterator result or exhausted slot budget");
                Expect("="); Expect("await"); Expect(iterator); Expect("."); Expect("next");
                Expect("("); Expect(")"); Expect(";");
                results.Add(result, slot);
                Append(consumer, new(RootTaskI64.StepNextIterator, (ulong)slot));
            }
            else if (Take("await"))
            {
                if (Take(iterator))
                {
                    Expect("."); Expect("close"); Expect("("); Expect(")"); Expect(";");
                    Append(consumer, new(RootTaskI64.StepCloseIterator));
                }
                else Append(consumer, Timer(ConsumerShadows));
            }
            else if (Take("rt")) Append(consumer, Cooperate());
            else throw Error("expected a local iterator pull, close, or scheduler wait");
        }

        Expression ReturnValue()
        {
            if (!Take("^")) Expect("return");
            return Scalar(results, iteratorValues: true);
        }
        IteratorReturn answer;
        if (Take("if"))
        {
            Expect("(");
            var checks = new List<IteratorDoneCheck>();
            do
            {
                bool expectedDone = !Take("!");
                if (!results.TryGetValue(Current(), out int slot))
                    throw Error("condition must use a bound iterator result");
                at++;
                Expect("."); Expect("done");
                checks.Add(new IteratorDoneCheck(slot + 1, expectedDone));
                if (checks.Count > RootTaskI64.MaxSuspensionSteps)
                    throw Error("iterator condition budget exceeded");
            } while (Take("&&"));
            Expect(")"); Expect("{");
            var then = ReturnValue();
            Expect("}"); Expect("fi");
            answer = new IteratorReturn(checks.ToArray(), then, ReturnValue());
        }
        else answer = new IteratorReturn([], ReturnValue(), null);
        Append(consumer, new(RootTaskI64.StepComplete, Return: answer));
        Expect("}");
        if (at != tokens.Count) throw Error("trailing source");
        return new VerifiedAsyncIteratorI64Program(consumer, producer);
    }
}
