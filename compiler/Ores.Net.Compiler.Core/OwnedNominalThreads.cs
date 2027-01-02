namespace Ores.Net.Compiler;

// Native threads, atto-spec chapter 30: `thread.create(f, x) with { … }`, `run` and
// `await handle.join()`. A created thread and a handle each have one owner that
// has to use them, so no thread is forgotten.
public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        // No source text can spell these.
        private const string CreatedThread = "$Thread", StartedThread = "$ThreadHandle";

        private static bool IsThread(NominalType type) => type.Name is CreatedThread or StartedThread;

        /// <summary>Why a value of this type cannot be dropped, if it cannot.</summary>
        private string? MustUse(NominalType type) => type switch
        {
            _ when UnfinishedProtocol(type) is { } unfinished => unfinished,
            { Name: CreatedThread } => "E_THREAD: a created thread must be run",
            { Name: StartedThread } => "E_THREAD: a thread handle must be joined",
            { Option: true } or { Result: true } or { Future: true } => MustUse(type.Argument!),
            _ => null
        };

        private FormatException Unused(string reason) => Error(reason.StartsWith("E_THREAD", StringComparison.Ordinal) ? "THREAD" : "PROTOCOL", reason);

        private void RequireUsed(IEnumerable<Binding> leaving)
        {
            if (InProtocolCode) return;
            foreach (Binding binding in leaving)
                if (binding.Pending && binding.DeclaredOwner && MustUse(binding.Type) is { } reason)
                    throw Unused($"{reason} on every path, and `{binding.Name}` is not");
        }

        // What a `return` leaves: everything in this function, task or lambda.
        private void RequireUsedBeforeReturn()
        {
            int floor = Math.Max(Math.Max(0, taskBodyScope), lambdas.Count == 0 ? 0 : lambdas[^1].Scope);
            RequireUsed(scopes.Skip(floor).SelectMany(scope => scope.Values));
        }

        private void RequireUsedInLoop(LoopFlow loop) =>
            RequireUsed(scopes.SelectMany(scope => scope.Values).Where(binding => !loop.Entry.ContainsKey(binding)));

        private void RequireUsedHere(Binding binding)
        {
            if (MustFinish(binding.Type))
                throw Unused($"{MustUse(binding.Type)}, and a task or a lambda cannot take `{binding.Name}`");
            if (MustUse(binding.Type) is not null)
                throw Error("THREAD", $"E_THREAD: a task or a lambda cannot take `{binding.Name}`; the code that made a thread also runs and joins it");
        }

        // Scalars, strings, and what is built only from them.
        private bool CrossesThreads(NominalType type, HashSet<string>? visited = null)
        {
            if (type == Int || type == Double || type == Bool || type == Text || type.Void) return true;
            visited ??= new(StringComparer.Ordinal);
            if (type.Product) return type.Elements.All(element => CrossesThreads(element, visited));
            if (type.Result) return CrossesThreads(type.Argument!, visited) && CrossesThreads(type.Error!, visited);
            if (type.Option || type.Array) return CrossesThreads(type.Argument!, visited);
            if (type.Enum) return !visited.Add(type.Name) || EnumOf(type).Variants.All(variant => variant.Fields.All(field => CrossesThreads(field.Type, visited)));
            return type.Argument is null && classes.TryGetValue(type.Name, out Class? declaration) && declaration is { ActorState: false, Interface: false } &&
                (!visited.Add(type.Name) || declaration.Fields.All(field => CrossesThreads(field.Type, visited)));
        }

        private bool AtThreadOperation(string identifier) => identifier == "thread" && Current.Text == "." &&
            !currentScope.Imports.ContainsKey(identifier) && !scopes.Any(scope => scope.ContainsKey(identifier)) &&
            !classes.ContainsKey(currentScope.Canonical(identifier));

        // A function that is named here or imported, and takes one argument.
        private Method ThreadEntry()
        {
            const string Needed = "E_THREAD: a thread starts a named function that takes one argument";
            if (!(char.IsAsciiLetter(Current.Text.FirstOrDefault()) || Current.Text.StartsWith('_'))) throw Error("THREAD", Needed);
            string name = QualifierOrName();
            if (scopes.Any(scope => scope.ContainsKey(name))) throw Error("THREAD", Needed);
            Method? entry;
            if (currentScope.Imports.TryGetValue(name, out ResolvedSourceImport? imported) && sourceByIdentity.TryGetValue(imported.TargetIdentity, out SourceScope? target))
            {
                string member = imported.Import.ExportedName ?? imported.Import.Name;
                if (imported.Import.Qualifies) { Expect("."); member = MemberName(); }
                if (functions.TryGetValue(target.Canonical(member), out entry) && !entry.Public) entry = null;
            }
            else functions.TryGetValue(currentScope.Canonical(name), out entry);
            if (entry is not { Parameters.Count: 1 } || Current.Text != ",") throw Error("THREAD", Needed);
            if (entry.Suspend) throw Error("THREAD", $"E_THREAD: {entry.Name} suspends, and a thread has no scheduler to resume it");
            if (parksForOutput.Contains(entry))
                throw Error("THREAD", $"E_THREAD: {entry.Name} runs on a thread and reaches stdio output, which needs the scheduler");
            if (entry.Routine || entry.NamedLifetime is not null || entry.FieldLoan is not null || entry.Parameters[0].Mode is ParameterMode.MutBorrow or ParameterMode.TerminalExchange)
                throw Error("THREAD", "E_THREAD: a thread starts a free function that owns its argument and returns an owned value");
            return entry;
        }

        private void RequireThreadOwner(string operation)
        {
            if (!method!.Suspend || inStateGuard || method.ActorKey is not null && !InMailActor)
                throw Error("THREAD", $"E_THREAD: {operation} needs a susp function, which can wait for the thread");
        }

        // After `thread`.
        private Value ThreadOperation()
        {
            Expect(".");
            string operation = MemberName();
            if (operation != "create")
                throw Error("THREAD", $"E_THREAD: unknown operation thread.{operation}; a thread is made with thread.create and started with run");
            RequireThreadOwner("thread.create");
            borrowObserver?.Unavailable("a thread requires its own ownership graph");
            Expect("(");
            Method entry = ThreadEntry();
            Expect(",");
            NominalType parameter = entry.Parameters[0].Type, result = entry.Result;
            if (!CrossesThreads(parameter) || !CrossesThreads(result))
                throw Error("THREAD", "E_THREAD: only int, double, bool, string and owned values built from them can move into or out of a thread");
            Value argument = CheckArgument(Expression(expected: parameter), parameter, parameter.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake);
            if (Current.Text != ")") throw Error("THREAD", "E_THREAD: thread.create takes a function and its one argument");
            Expect(")");
            string? name = null, stack = null;
            if (Take("with"))
            {
                Expect("{");
                while (!Take("}"))
                {
                    string option = MemberName();
                    if (option is not ("name" or "stack_size")) throw Error("THREAD", $"E_THREAD: unknown thread option {option}; there are name and stack_size");
                    if ((option == "name" ? name : stack) is not null) throw Error("THREAD", $"E_THREAD: thread option {option} is repeated");
                    Expect("=");
                    NominalType wanted = option == "name" ? Text : Int;
                    string value = CheckArgument(Expression(expected: wanted), wanted, ParameterMode.Value).Code;
                    Expect(";");
                    if (option == "name") name = value; else stack = value;
                }
            }
            evaluatedEffects++;
            string generic = result.Void ? $"CreateVoid<{TypeCode(parameter)}>" : $"Create<{TypeCode(parameter)}, {TypeCode(result)}>";
            return new Value(new NominalType(CreatedThread, result), Access.Owned,
                $"SourceThread.{generic}(NominalProgram.{CallableCode(entry)}, {argument.Code}{(name is null ? "" : ", name: " + name)}{(stack is null ? "" : ", stackSize: " + stack)})");
        }

        private Value ThreadMember(Value receiver, string member)
        {
            bool created = receiver.Type.Name == CreatedThread;
            if (member != (created ? "run" : "join"))
                throw Error("THREAD", created ? "E_THREAD: a created thread only has run" : "E_THREAD: a thread handle only has join");
            RequireThreadOwner(member);
            Expect("("); Expect(")");
            receiver = ConsumeIntrinsicReceiver(receiver);
            evaluatedEffects++;
            NominalType result = receiver.Type.Argument!;
            if (created) return new Value(new NominalType(StartedThread, result), Access.Owned, receiver.Code + ".Run()");
            return new Value(new NominalType("Future", result), Access.Owned,
                result.Void ? $"new SourceVoidReady({receiver.Code}.Join())" : receiver.Code + ".Join()", RequiresImmediateAwait: true);
        }
    }
}
