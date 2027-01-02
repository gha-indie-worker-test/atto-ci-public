using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // False in a `defer { ... }` without `susp`, which may not wait.
        private bool cleanupSuspends = true;
        private int cleanups;
        // Where a deferred statement without braces ends.
        private int statementEnd = -1;
        // In a task of a general actor, which has no access to the actor's state.
        private bool inActorTask;

        private void RequireWaitingCleanup()
        {
            if (!cleanupSuspends) throw Error("DEFER", "E_DEFER_SUSPENDS: a braced defer cannot suspend; write susp defer");
        }

        private void RequireCleanupPlace(string what)
        {
            if (inStateGuard || method!.ActorKey is not null && !InMailActor)
                throw Error("CLEANUP", what + " is not supported in critical code, and in an actor only if it receives ActorMail");
        }

        // The name of the variable that decides whether and how cleanup runs, or null
        // where no cancellation and no panic of an actor can come along.
        private string? CleanupGuard() => UsesSourceRuntime && (HasActors || method!.Suspend || parksForOutput.Contains(method))
            ? "cleanup_" + cleanups++ : null;

        /// <summary>Writes the `finally` after a `try { ... }`. It runs once on every way out of
        /// the block, after the value of a `return` is known.</summary>
        /// <param name="interrupted">What may have moved wherever the block was left.</param>
        /// <param name="first">Keeps the error that left the block of a `finally`. Null for a
        /// `defer`, where an error that leaves the cleanup is always a panic.</param>
        /// <param name="emit">Reads the cleanup. True if it never ends normally.</param>
        private bool Cleanup(int indentation, string? guard, Dictionary<Binding, BindingLiveness> interrupted, bool bodyLeaves, string? first, Func<int, bool> emit)
        {
            Dictionary<Binding, BindingLiveness> normal = LiveBindings();
            Restore(interrupted);
            if ((guard ?? first) is { } noted) Line(indentation, $"catch (Exception exit_{noted}) when ({noted}.Note(exit_{noted})) {{ throw; }}");
            Line(indentation, "finally");
            Line(indentation, "{");
            int at = indentation + 1;
            if (guard is not null)
            {
                Line(at, $"if ({guard}.Runs)");
                Line(at++, "{");
                Line(at, $"{guard}.Enter();");
            }
            Line(at, "try");
            Line(at++, "{");
            (int priorFloor, bool priorFinally) = (loopBreakFloor, inFinally);
            (loopBreakFloor, inFinally) = (loops.Count, true);
            bool leaves = emit(at);
            (loopBreakFloor, inFinally) = (priorFloor, priorFinally);
            Line(--at, "}");
            string failed = "failed_" + (guard ?? "cleanup_" + cleanups++);
            if (guard is not null) Line(at, $"catch (Exception {failed}) when ({guard}.Hides({failed})) {{ {guard}.Report({failed}); }}");
            if (first is not null) Line(at, $"catch (Exception {failed}) when ({first}.Changes({failed})) {{ throw {first}.Outcome({failed}); }}");
            else
                Line(at, $"catch (Exception {failed}) when (Ores.Net.Runtime.GuestResults.IsOrdinary({failed})) {{ throw Ores.Net.Runtime.GuestResults.Escaped({failed}); }}");
            if (guard is not null)
            {
                Line(at, $"finally {{ {guard}.Leave(); }}");
                Line(--at, "}");
            }
            Line(indentation, "}");
            if (guard is not null && leaves && !bodyLeaves) Line(indentation, "throw new InvalidOperationException();");
            // What the block moved or assigned also holds where the code goes on.
            Dictionary<Binding, BindingLiveness> after = LiveBindings();
            Restore(normal.ToDictionary(pair => pair.Key, pair =>
                !interrupted.TryGetValue(pair.Key, out BindingLiveness entry) || !after.TryGetValue(pair.Key, out BindingLiveness end) ||
                entry.Live == end.Live && entry.TakenByLambda == end.TakenByLambda && entry.MovedProjections.Length == end.MovedProjections.Length
                    ? pair.Value : (end.Live && !entry.Live ? end : pair.Value.Join(end)) with { Pending = pair.Value.Pending && end.Pending }));
            return leaves;
        }

        private bool FinallyBlock(int indentation, int start, bool caught, bool bodyLeaves, Dictionary<Binding, BindingLiveness> interrupted)
        {
            borrowObserver?.Unavailable("finally requires a graph of every exit");
            RequireCleanupPlace("finally");
            string? guard = CleanupGuard();
            string first = guard ?? "cleanup_" + cleanups++;
            // Also sees what the catch clauses throw.
            output.Insert(start, $"var {first} = new {(guard is null ? "Ores.Net.Runtime.GuestFinally" : "SourceCleanup")}();\n" + (caught ? "try {\n" : ""));
            if (caught) Line(indentation, "}");
            return Cleanup(indentation, guard, interrupted, bodyLeaves, first, at =>
            {
                Expect("{");
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                bool leaves = Statements(at, "}");
                Expect("}");
                LeaveScope();
                return leaves;
            });
        }

        // `defer statement;`, `defer { ... };`, `defer _ -> { ... };`, `defer || -> { ... };` and the
        // capturing `defer (|int x| -> || -> { ... })(value);`. What follows in the block is
        // protected by the cleanup, so a later `defer` runs first.
        private bool DeferStatement(int indentation, string[] terminators)
        {
            bool suspends = Take("susp") || Take("suspends") || Take("async");
            Expect("defer");
            borrowObserver?.Unavailable("defer requires a graph of every exit");
            RequireCleanupPlace("defer");
            if (method!.Constructor) RequireCompleteConstructor();
            var names = new List<(NominalType Type, string Name)>();
            bool factory = Current.Text == "(" && tokens[index + 1].Text == "|";
            if (factory)
            {
                Expect("("); Expect("|");
                while (!Take("|"))
                {
                    if (names.Count != 0) Expect(",");
                    string? first = NameFirst(tokens, index) ? Name() : null;
                    if (first is not null) Expect(":");
                    NominalType type = ReadType();
                    if (!type.Copy) throw Error("DEFER", "defer factory captures Copy values only");
                    names.Add((type, first ?? Name()));
                }
                Expect("->");
            }
            bool lambda = Take("||");
            if (!lambda && Current.Text is "|" or "_" && tokens[index + 1].Text == (Current.Text == "|" ? "|" : "->"))
            {
                index += Current.Text == "|" ? 2 : 1;
                lambda = true;
            }
            if (lambda) Expect("->");
            else if (factory) throw Error("DEFER", "a defer factory returns a cleanup without parameters");
            bool braced = lambda || Current.Text == "{";
            if (braced) Expect("{");
            int body = index;
            for (int nested = 0; nested != 0 || Current.Text != (braced ? "}" : ";"); index++)
            {
                if (Current.Text.Length == 0) throw Error("SYNTAX", "unterminated defer");
                if (Current.Text is "{" or "(" or "[") nested++;
                else if (Current.Text is "}" or ")" or "]") nested--;
                // One delayed statement may wait if it says so itself.
                else if (!braced && Current.Text is "await" or "readch" or "writech") suspends = true;
            }
            index++;
            int end = index;
            string? guard = CleanupGuard();
            var captured = new Dictionary<string, Binding>(StringComparer.Ordinal);
            if (factory)
            {
                Expect(")"); Expect("(");
                foreach (var (type, name) in names)
                {
                    if (captured.Count != 0) Expect(",");
                    Value value = CheckArgument(Expression(expected: type), type, ParameterMode.Value);
                    var binding = new Binding(name, type, owns: false, mutable: false, writable: false, ordinal: nextBinding++);
                    if (!captured.TryAdd(name, binding)) throw Error("DUPLICATE", "defer factory parameter " + name);
                    Line(indentation, $"{TypeCode(type)} {binding.Code} = {value.Code};");
                }
                Expect(")");
            }
            if (braced) Expect(";");
            if (guard is not null) Line(indentation, $"var {guard} = new SourceCleanup();");
            Line(indentation, "try");
            Line(indentation, "{");
            Dictionary<Binding, BindingLiveness> interrupted = LiveBindings();
            exceptionalFlows.Add(interrupted);
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            nonRetiringFlowDepth++;
            bool returns;
            try { returns = Statements(indentation + 1, terminators); }
            finally { exceptionalFlows.Remove(interrupted); nonRetiringFlowDepth--; }
            LeaveScope();
            Line(indentation, "}");
            int after = index;
            bool leaves = Cleanup(indentation, guard, interrupted, returns, first: null, at =>
            {
                (bool priorSuspends, int priorEnd) = (cleanupSuspends, statementEnd);
                (cleanupSuspends, statementEnd, index) = (suspends && priorSuspends, braced ? -1 : end, body);
                scopes.Add(captured);
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                bool never = braced ? Statements(at, "}") : Statements(at);
                LeaveScope(); LeaveScope();
                (cleanupSuspends, statementEnd, index) = (priorSuspends, priorEnd, after);
                return never;
            });
            return returns || leaves;
        }

        // `task scope { ... }` waits for the tasks that were started inside. One that fails
        // stops the others and the code in the scope, which only code outside can catch.
        private bool TaskScopeStatement(int indentation)
        {
            Expect("task"); Expect("scope");
            if (Current.Text is "supervise" or "deadline") throw Error("TASK", "E_TASK_SCOPE: only a plain task scope is supported here");
            borrowObserver?.Unavailable("a task scope requires a graph of every exit");
            RequireWaitingCleanup();
            if (!method!.Suspend || inStateGuard || method.ActorKey is not null && !InMailActor)
                throw Error("EFFECT", "E_EFFECT: a task scope waits for its tasks; use it in a susp function, outside critical code");
            if (HasActiveLocalLoans || HasCallLoans) throw Error("BORROW", "a task scope cannot wait for its tasks with active loans");
            string tasks = "tasks_" + cleanups++;
            Line(indentation, $"var {tasks} = SourceHttpEnvironment.OpenStoppingScope();");
            Line(indentation, "try");
            Line(indentation, "{");
            Dictionary<Binding, BindingLiveness> interrupted = LiveBindings();
            exceptionalFlows.Add(interrupted);
            Expect("{");
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            bool returns;
            try { returns = Statements(indentation + 1, "}"); }
            finally { exceptionalFlows.Remove(interrupted); }
            Expect("}");
            LeaveScope();
            Line(indentation, "}");
            Dictionary<Binding, BindingLiveness> normal = LiveBindings();
            Restore(interrupted);
            Line(indentation, $"catch (Exception exit_{tasks}) when ({tasks}.Note(exit_{tasks})) {{ throw; }}");
            Line(indentation, $"finally {{ {AwaitStep(tasks + ".CloseAsync()")}; }}");
            Restore(normal);
            return returns;
        }

        // The body of something that starts tasks. Unfinished ones are cancelled at its end.
        private static (string Before, string After) OwnTasks(string name, bool main = false) => (
            $"var {name} = SourceHttpEnvironment.{(main ? "OpenMainScope" : "OpenTaskScope")}();\ntry {{\n",
            $"}} catch (Exception exit_{name}) when ({name}.Note(exit_{name})) {{ throw; }}\nfinally {{ await {name}.DisposeAsync(); }}\n");
    }
}
