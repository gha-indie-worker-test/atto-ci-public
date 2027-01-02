using Ores.Net.Runtime;

namespace Ores.Net.Compiler;

internal readonly record struct CriticalStore(int Slot, Expression Value);

public sealed class VerifiedCriticalTaskI64Program
{
    internal IReadOnlyList<TaskI64FrameStep> Root { get; }
    internal IReadOnlyList<TaskI64FrameStep> Child { get; }

    internal VerifiedCriticalTaskI64Program(List<TaskI64FrameStep> root, List<TaskI64FrameStep> child)
    {
        Root = Array.AsReadOnly(root.ToArray());
        Child = Array.AsReadOnly(child.ToArray());
    }
}

/// <summary>Compiles one root-owned gate and its two independently scheduled frames.</summary>
public static class CriticalTaskI64Source
{
    public static VerifiedCriticalTaskI64Program Check(string source)
    {
        var tokens = TaskI64Source.Tokenize(source);
        int at = 0;
        string Current() => at < tokens.Count ? tokens[at] : "";
        FormatException Error(string message) => new($"Critical Task-i64 token {at}: {message}");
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
        string Binding()
        {
            string name = Current();
            if (!TaskI64Source.IsBinding(name) ||
                name is "critical" or "SharedMutex" or "sleep" or "yield" or "select" or "new")
                throw Error("expected an ordinary binding name");
            at++;
            return name;
        }

        Take("pub");
        if (!Take("susp") && !Take("suspends"))
            throw Error("E_AWAIT_EFFECT: critical entry requires a suspending root");
        Expect("fnc"); Expect("main"); Expect("("); Expect(")"); Expect(":"); Expect("int"); Expect("{");
        Expect("val");
        string gate = Binding();
        Expect("="); Expect("SharedMutex"); Expect("."); Expect("new"); Expect("("); Expect("0"); Expect(")"); Expect(";");
        Expect("val"); Expect("TaskFuture"); Expect("<"); Expect("int"); Expect(">");
        string child = Binding();
        if (child == gate) throw Error("E_LOCK_DOMAIN: gate and child must have distinct names");
        Expect("="); Expect("task"); Expect("<"); Expect("int"); Expect(">"); Expect("{");
        var childSteps = Frame(producer: true);
        Expect("}");
        Expect(";");
        var rootSteps = Frame(producer: false);
        Expect("}");
        if (at != tokens.Count) throw Error("unexpected trailing source");
        return new VerifiedCriticalTaskI64Program(rootSteps, childSteps);

        List<TaskI64FrameStep> Frame(bool producer)
        {
            var steps = new List<TaskI64FrameStep>();
            var locals = new Dictionary<string, int>(StringComparer.Ordinal);
            var writable = new HashSet<string>(StringComparer.Ordinal);
            bool joined = false, guarded = false;

            int Declare(string name)
            {
                if (name == gate || name == child || !locals.TryAdd(name, locals.Count + 1))
                    throw Error("duplicate or authority-shadowing frame binding");
                return locals[name];
            }
            void Append(TaskI64FrameStep step)
            {
                if (steps.Count >= RootTaskI64.MaxSuspensionSteps +
                    (step.Kind == RootTaskI64.StepComplete ? 1 : 0))
                    throw Error("continuation step budget exceeded");
                steps.Add(step);
            }
            Expression Scalar(bool inGuard = false)
            {
                int start = at;
                while (Current() is not (";" or ""))
                {
                    string token = Current();
                    if (inGuard && token is ("await" or "yield" or "select" or "rt" or "spawn"))
                        throw Error("E_GUARD_SUSPEND: guarded expressions cannot suspend");
                    if (!locals.ContainsKey(token) &&
                        !(token is "+" or "-" or "*" or "(" or ")" ||
                        char.IsAsciiDigit(token[0]) && token.All(c => char.IsAsciiDigit(c) || c == '_')))
                        throw Error(inGuard
                            ? "E_GUARD_ESCAPE: guarded expressions admit only detached scalar locals"
                            : "expected checked int arithmetic over initialized frame locals");
                    if (++at - start > 256) throw Error("scalar expression budget exceeded");
                }
                var value = OresParser.ParseFrameScalar(string.Join(' ', tokens.GetRange(start, at - start)), locals);
                Expect(";");
                return value;
            }
            void Complete(Expression value, IReadOnlyList<CriticalStore>? stores = null)
            {
                if (!producer && !joined) throw Error("root must join its child exactly once before returning");
                if (!guarded) throw Error("each scope frame requires a lexical critical block");
                Append(new(RootTaskI64.StepComplete, Value: value, GuardStores: stores));
            }

            for (;;)
            {
                if (Take("return") || Take("^"))
                {
                    Complete(Scalar());
                    return steps;
                }
                if (Take("critical"))
                {
                    if (!Take(gate)) throw Error("E_LOCK_DOMAIN: expected the root-owned gate");
                    Expect("{");
                    guarded = true;
                    Append(new(RootTaskI64.StepEnterCritical));
                    var stores = new List<CriticalStore>();
                    while (!Take("}"))
                    {
                        if (Take("return") || Take("^"))
                        {
                            Complete(Scalar(inGuard: true), stores.AsReadOnly());
                            Expect("}");
                            return steps;
                        }
                        if (Current() == "critical")
                            throw Error("E_GUARD_REENTRANT: nested acquisition inside a live guard");
                        if (Current() is "await" or "yield" or "select" or "rt" or "spawn" or "readch" or "writech" or "nb")
                            throw Error("E_GUARD_SUSPEND: guarded bodies cannot park");
                        bool arrowed = tokens[at + 1] is not ("=" or "<") && Take("set");
                        if (!writable.Contains(Current()))
                            throw Error("E_GUARD_ESCAPE: expected assignment to a mutable scalar frame local");
                        int slot = locals[Binding()];
                        if (!arrowed || Current() == "=") throw Error(OresStructuredParser.AssignNeedsArrow(tokens[at - 1]));
                        Expect("<"); Expect("-");
                        if (stores.Count == 16) throw Error("critical body operation budget exceeded");
                        stores.Add(new(slot, Scalar(inGuard: true)));
                    }
                    Append(new(RootTaskI64.StepLeaveCritical, GuardStores: stores.AsReadOnly()));
                    continue;
                }
                if (Take("rt"))
                {
                    Expect("cooperate"); Expect(";");
                    Append(new(RootTaskI64.StepCooperate));
                    continue;
                }
                if (Take("await"))
                {
                    Expect("sleep"); Expect("(");
                    ulong delay = TaskI64Source.ParseDuration(Current());
                    at++;
                    Expect(")"); Expect(";");
                    Append(new(RootTaskI64.StepSleep, delay));
                    continue;
                }
                bool mutable = Take("let");
                if (!mutable && !Take("val")) throw Error("expected a scalar declaration, guard, timer, cooperation or return");
                Expect("int");
                string name = Binding();
                Expect("=");
                if (!producer && !mutable && Take("await"))
                {
                    if (joined) throw Error("E_TASK_RESULT_CONSUMED: child can only be joined once");
                    Expect(child); Expect(";");
                    Append(new(RootTaskI64.StepJoinCritical, (ulong)Declare(name)));
                    joined = true;
                    continue;
                }
                var initial = Scalar();
                int local = Declare(name);
                if (mutable) writable.Add(name);
                Append(new(RootTaskI64.StepStoreCriticalLocal, Value: initial, Slot: local));
            }
        }
    }
}
