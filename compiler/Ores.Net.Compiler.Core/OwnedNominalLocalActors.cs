using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private static readonly NominalType RequestErrorType = new("RequestError");
        private static readonly NominalType LocalActorContextType = new("LocalActorContext");
        private sealed record LocalActor(string Key, string Unit, bool Public, bool Isolated, bool Unary,
            IReadOnlyDictionary<NominalType, NominalType> Contracts, Class? State, Method? Init,
            Method Receive, Method? TearDown, IReadOnlyDictionary<string, Method> Helpers,
            NominalType? StageInput = null, NominalType? StageOutput = null,
            NominalType? Mail = null, bool Serial = false, Method? Start = null, bool Durable = false,
            IReadOnlySet<string>? InitAssigned = null);
        private readonly Dictionary<string, LocalActor> localActors = new(StringComparer.Ordinal);
        private bool usesLocalActors, usesTasks;
        private int taskCaptureScope = -1;
        private int parentTaskCaptureScope = -1;
        private List<(Binding Original, Binding Child)>? taskOwnedCaptures;
        // Where the variables of the innermost task body begin.
        private int taskBodyScope = -1;
        // The callable starts a task or a pending read or write, or calls something that may.
        private bool startsTasks;

        private string TaskPayloadCode(NominalType payload) => payload.Void ? "bool" : TypeCode(payload);

        private bool ContainsFuture(NominalType type, HashSet<string>? visited = null)
        {
            if (type.Future) return true;
            if (type.Sendable) return false;
            if (type.Argument is { } argument && ContainsFuture(argument, visited) ||
                type.Error is { } error && ContainsFuture(error, visited)) return true;
            if (!classes.TryGetValue(type.Name, out Class? declaration)) return false;
            visited ??= new HashSet<string>(StringComparer.Ordinal);
            return visited.Add(type.Name) && declaration.Fields.Any(field => ContainsFuture(field.Type, visited));
        }

        // A function that returns a Future, or can store one in an object of its caller,
        // leaves its tasks to the scope of its caller. Its own scope would cancel them.
        private bool HandsOutFutures(Method declaration) => ContainsFuture(declaration.Result) ||
            declaration is { MutableReceiver: true, Owner: { } owner } && ContainsFuture(new NominalType(owner)) ||
            declaration.Parameters.Any(parameter => parameter.Mode == ParameterMode.MutBorrow && ContainsFuture(parameter.Type));

        // A task used as a Future gives up its handle and keeps its result and `cancel()`.
        private Value TaskReceipt(Value value, NominalType type) =>
            value.Mode == Access.Owned && value.Type.Name == "TaskFuture" && type.Name == "Future" && type.Argument == value.Type.Argument
                ? value with { Type = type, Code = ReceiptCode(value.Code, type.Argument!) } : value;

        private static string ReceiptCode(string handle, NominalType payload) => payload.Void
            ? $"new Ores.Net.Runtime.Http.SourceVoidReady({handle}.GetReady())" : handle + ".GetReady()";

        // The type that the first `return` of a lambda or a task gives it.
        private void InferResult(NominalType result)
        {
            bool parks = parksForOutput.Contains(method!);
            method = method! with { Result = result };
            if (parks) parksForOutput.Add(method);
        }

        // A task owns the objects that it uses. They move into it when it starts, so
        // whoever started it can no longer reach them.
        private List<(Binding Original, Binding Child)> MoveIntoTask(int floor)
        {
            var moved = new List<(Binding Original, Binding Child)>();
            for (int at = index, nested = 1; tokens[at].Text.Length != 0; at++)
            {
                string name = tokens[at].Text, prior = tokens[at - 1].Text, next = tokens[at + 1].Text;
                if (name == "{") nested++;
                else if (name == "}" && --nested == 0) break;
                // `a.name`, `name: value` and `f(name = value)` are not uses of a variable.
                if (prior == "." || next == ":" || next == "=" && prior is "(" or ",") continue;
                Binding? binding = scopes.Take(scopes.Count - 1).Skip(Math.Max(0, floor))
                    .Select(scope => scope.GetValueOrDefault(name)).FirstOrDefault(found => found is not null);
                if (binding is null || !binding.Type.Owned || !binding.Live || ContainsNioOwner(binding.Type)) continue;
                RequireUsedHere(binding);
                RequireOneTask(binding.Type);
                if (!binding.Owns)
                    throw Error("OWNERSHIP", $"a task takes over the objects that it uses, and `{name}` is only lent here");
                if (binding.MovedProjections.Count != 0) throw Error("MOVED", $"part of `{name}` has already moved");
                if (HasConflictingLoan(BindingPlace(binding), mutable: true))
                    throw Error("BORROW", $"a task cannot take over `{name}` while it is borrowed");
                if (moved.Count == 16) throw Error("LIMIT", "a task can take over 16 objects");
                borrowObserver?.Unavailable("a task that takes over objects requires its ownership graph");
                binding.Live = false;
                RecordExceptionalMove(binding);
                var child = new Binding(name, binding.Type, owns: true, mutable: false, writable: binding.Writable, ordinal: nextBinding++);
                scopes[^1].Add(name, child);
                moved.Add((binding, child));
            }
            return moved;
        }

        private Binding CaptureMovedTaskOwner(Binding binding, int lexicalScope)
        {
            if (guardMoveDepth == 0 || !binding.Owns || !IsMovableNio(binding.Type) ||
                lexicalScope < parentTaskCaptureScope || scopes.Count != taskCaptureScope + 1 ||
                binding.MovedProjections.Count != 0 || taskOwnedCaptures is null)
                throw Error("OWNERSHIP", $"`{binding.Name}` cannot move into this task: it needs an owned object, and a TCP capability also needs take!");
            binding.Live = false;
            RecordExceptionalMove(binding);
            var captured = new Binding(binding.Name, binding.Type, owns: true, mutable: false,
                writable: true, ordinal: nextBinding++);
            scopes[taskCaptureScope].Add(binding.Name, captured);
            taskOwnedCaptures.Add((binding, captured));
            return captured;
        }
        private int guardMoveDepth;
        private int guardReadBorrowDepth;
        private NominalType? narrowedReply;

        private static NominalType LocalActorReference(string key) => new("ActorRef:" + key);
        private static string SpawnIdentifier(string key) => "Spawn_" + key;
        private bool InLocalActor => method?.ActorKey is { } key && localActors.ContainsKey(key);
        private bool InStageActor => method?.ActorKey is { } key && IsStageActor(key);
        private bool IsStageActor(string key) => localActors.TryGetValue(key, out var actor) && actor.StageInput is not null;
        private bool InLocalActorInit => InLocalActor && method!.ActorHook && (localActors[method.ActorKey!].Init == method || localActors[method.ActorKey!].Start == method);
        private readonly HashSet<string> localActorInitialized = new(StringComparer.Ordinal);
        private int localActorInitConditionalDepth;
        private bool parsingAssignmentTarget;

        private void RequireLocalActorInitialization()
        {
            if (InLocalActorInit && localActors[method!.ActorKey!].State is { } state &&
                state.Fields.Any(field => (field.Default is "default!" or "null!") && !localActorInitialized.Contains(field.Name) &&
                    (!InMailActorInit || localActors[method.ActorKey!].InitAssigned!.Contains(field.Name))))
                throw Error("INIT", "actor init must initialize every required state field before READY");
        }



        private bool IsLocalActorDeclaration()
        {
            int cursor = index;
            if (tokens[cursor].Text is "isolated" or "shared" or "serial" or "unary") cursor++;
            return cursor + 2 < tokens.Count && tokens[cursor].Text == "actor" && tokens[cursor + 2].Text == "receives";
        }

        private static IEnumerable<NominalType> Alternatives(NominalType type)
        {
            if (type.Name != "Union") { yield return type; yield break; }
            foreach (NominalType left in Alternatives(type.Argument!)) yield return left;
            foreach (NominalType right in Alternatives(type.Error!)) yield return right;
        }

        private NominalType MailReply(NominalType request)
        {
            if (!classes.TryGetValue(request.Name, out Class? message) || message.Interface)
                throw Error("ACTOR", "request requires a nominal message class");
            NominalType[] replies = message.Interfaces.Where(item => item.Name == "UnaryRequest").ToArray();
            if (replies.Length != 1) throw Error("ACTOR", "request class must declare one UnaryRequest<T> contract");
            return replies[0].Argument!;
        }

        private readonly HashSet<string> transferable = new(StringComparer.Ordinal);
        private void ValidateActorTransfer(NominalType type, HashSet<string>? visited = null)
        {
            if (type.Scalar || type.ActorReference || type.Enum || type == ErrorValue || type == BytesType) return;
            if (type.Channel) { ValidateActorTransfer(type.Argument!, visited); return; }
            if (type.Array || type.Option || type.Result || type.Tuple)
            {
                ValidateActorTransfer(type.Argument!, visited);
                if (type.Result) ValidateActorTransfer(type.Error!, visited);
                return;
            }
            if (!classes.TryGetValue(type.Name, out var owner) || owner.Interface || owner.ActorState)
                throw Error("ACTOR", "actor transfer requires a recursively owned nominal or Copy payload");
            if (transferable.Contains(owner.Name)) return;
            visited ??= new HashSet<string>(StringComparer.Ordinal);
            if (!visited.Add(owner.Name)) throw Error("ACTOR", "recursive actor transfer layout is not admitted");
            foreach (Field field in owner.Fields) ValidateActorTransfer(field.Type, visited);
            visited.Remove(owner.Name);
            transferable.Add(owner.Name);
        }

        private void ReadLocalActor(bool isPublic)
        {
            bool unary = Take("unary");
            bool isolated = !unary && Take("isolated");
            bool serial = !unary && !isolated && Take("serial");
            if (!unary && !isolated && !serial) Take("shared");
            Expect("actor");
            string name = Name();
            string key = currentScope.Canonical(name);
            Expect("receives"); NominalType requests = ReadType();
            bool stage = Take("emits");
            if (!stage) Expect("sends");
            NominalType replies = ReadType();
            if (stage && (!serial || requests.Name == "Union" || replies.Name == "Union"))
                throw Error("ACTOR", "stream stage requires a serial actor and concrete ingress/egress types");
            var contracts = new Dictionary<NominalType, NominalType>();
            foreach (NominalType request in stage ? [] : Alternatives(requests))
            {
                NominalType reply = MailReply(request);
                if (protocolActors.ContainsKey(key) && !Alternatives(replies).Contains(reply)) throw WrongAnswer(request);
                if (!Alternatives(replies).Contains(reply) || !contracts.TryAdd(request, reply))
                    throw Error("ACTOR", "actor request and declared reply protocol disagree");
            }
            if (unary && contracts.Count != 1) throw Error("ACTOR", "unary actor requires one nominal request and reply");
            Expect("as");
            Class? state = Take("state") ? ReadLocalActorState(name) : null;
            Method? init = Current.Text == "init" ? ReadMethod(null, false, actorKey: key, actorHook: true) with
                { Name = "actor_" + name + "_init" } : null;
            if (init is null && state?.Fields.Any(field => field.Default is "default!" or "null!") == true)
                throw Error("INIT", "actor state without defaults requires an init hook");
            var helpers = new Dictionary<string, Method>(StringComparer.Ordinal);
            while (Take("private"))
            {
                Expect("fnc");
                Method helper = ReadMethod(null, false, actorKey: key);
                if (!helpers.TryAdd(helper.Name, helper with { Name = "actor_" + name + "_helper_" + helper.Name, ActorHelper = true }))
                    throw Error("DUPLICATE", "local actor helper " + helper.Name);
            }
            bool suspends = Take("susp") || Take("suspends");
            Method receive = ReadMethod(null, false, suspend: suspends, actorKey: key);
            if (receive.Name != "receive" || receive.Parameters.Count != 1 ||
                receive.Parameters[0].Type != new NominalType("ActorMail", requests) ||
                receive.Result != (unary ? contracts.Values.Single() : Void))
                throw Error("ACTOR", "receive requires its declared nominal request mail and reply contract");
            if (suspends != stage) throw Error("EFFECT", "stream stages require suspended receive; request actors use a synchronous receive profile");
            receive = receive with { Name = "actor_" + name + "_receive" };
            Method? tearDown = Current.Text == "tear_down" ? ReadMethod(null, false, actorKey: key, actorHook: true) with
                { Name = "actor_" + name + "_tear_down" } : null;
            if (init is { Result.Void: false } || tearDown is { Result.Void: false } || tearDown?.Parameters.Count > 0)
                throw Error("ACTOR", "actor lifecycle hook signature is invalid");
            Expect("end");
            if (!localActors.TryAdd(key, new LocalActor(key, currentScope.Unit.Identity, isPublic, isolated, unary,
                contracts, state, init, receive, tearDown, helpers, stage ? requests : null, stage ? replies : null))) throw Error("DUPLICATE", "local actor " + key);
            usesLocalActors = true;
        }

        private Class ReadLocalActorState(string actor)
        {
            string name = currentScope.Canonical("state_" + actor);
            var state = new Class(name, currentScope.Unit.Identity, false, actorState: true);
            Expect("{");
            while (!Take("}"))
            {
                bool mutable = Take("let");
                if (!mutable) Expect("val");
                NominalType fieldType = ReadType();
                string field = Name();
                string initial;
                if (Take("="))
                    initial = fieldType.Option && Take("None") ? $"{TypeCode(fieldType)}.None()" : FieldDefault(fieldType);
                else if (mutable) initial = fieldType.Owned ? "null!" : "default!";
                else throw Error("STATE", "fixed actor state field requires an initializer");
                Expect(";");
                if (state.Fields.Any(existing => existing.Name == field)) throw Error("DUPLICATE", "state field " + field);
                state.Fields.Add(new Field(field, fieldType, true, mutable, fieldType.Owned && mutable, initial));
            }
            if (!classes.TryAdd(name, state)) throw Error("DUPLICATE", "actor state " + actor);
            return state;
        }

        private void ReadWorkersSelection()
        {
            if (!Take("workers") || scopes.Any(scope => scope.ContainsKey("workers")) ||
                currentScope.Imports.ContainsKey("workers") || classes.ContainsKey(currentScope.Canonical("workers")) ||
                functions.ContainsKey(currentScope.Canonical("workers")) || localActors.ContainsKey(currentScope.Canonical("workers")))
                throw Error("ACTOR", "E_SUPERVISOR_SELECTION: expected the unshadowed root workers supervisor");
        }

        private (bool Explicit, int MailboxCapacity) ReadSpawnOptions(bool stage)
        {
            bool selected = false, resources = false;
            int mailboxCapacity = 0;
            if (Take("under")) { ReadWorkersSelection(); selected = true; }
            if (Take("with"))
            {
                Expect("{");
                while (!Take("}"))
                {
                    if (Take("supervisor"))
                    {
                        if (selected) throw Error("ACTOR", "E_SUPERVISOR_SELECTION: duplicate supervisor selection");
                        Expect("="); ReadWorkersSelection(); Expect(";"); selected = true;
                    }
                    else if (Take("resources"))
                    {
                        if (resources) throw Error("ACTOR", "E_SPAWN_POLICY: duplicate resources clause");
                        resources = true;
                        Expect("{"); Expect("mailbox_capacity"); Expect("=");
                        if (!int.TryParse(Current.Text, System.Globalization.NumberStyles.None,
                                System.Globalization.CultureInfo.InvariantCulture, out mailboxCapacity) ||
                            mailboxCapacity < 1 || mailboxCapacity > (stage ? 1 : 64))
                            throw Error("ACTOR", "E_SPAWN_POLICY: mailbox capacity is outside the bounded actor profile");
                        index++; Expect(";"); Expect("}"); Take(";");
                    }
                    else throw Error("ACTOR", "E_SUPERVISOR_SELECTION: unknown spawn option");
                }
            }
            if (Current.Text is "under" or "with")
                throw Error("ACTOR", "E_SUPERVISOR_SELECTION: repeated spawn selection or options");
            if (requireExplicitSupervisor && !selected)
                throw Error("ACTOR", "E_SUPERVISOR_REQUIRED: explicit workers supervisor required");
            if (stage && mailboxCapacity != 1)
                throw Error("ACTOR", "E_SPAWN_POLICY: streaming stage requires mailbox_capacity = 1");
            return (selected, mailboxCapacity);
        }

        private Value ReadLocalSpawn(bool awaitOperand)
        {
            int spawned = index;
            if (!InProtocolCode && NominalName() is var conversing && protocolActors.ContainsKey(conversing)) return ProtocolSpawn(conversing);
            index = spawned;
            if (NominalName() is var general && localActors.TryGetValue(general, out LocalActor? mailActor) && mailActor.Mail is not null)
            {
                if (mailActor.Unit != currentScope.Unit.Identity && !mailActor.Public)
                    throw Error("ACTOR", "private actor " + general);
                return ReadMailSpawn(mailActor, awaitOperand);
            }
            index = spawned;
            if (!method!.Suspend || method.ActorKey is not null || inStateGuard)
                throw Error("EFFECT", "actor spawn requires an admitted root suspension scope");
            string key = NominalName();
            if (!localActors.TryGetValue(key, out LocalActor? actor) || actor.Unit != currentScope.Unit.Identity && !actor.Public)
                throw Error("ACTOR", "unknown or private local actor " + key);
            string args = Arguments(actor.Init?.Parameters ?? []);
            bool stage = actor.StageInput is not null;
            var options = ReadSpawnOptions(stage);
            if (options.Explicit || options.MailboxCapacity != 0)
                args += (args.Length == 0 ? "" : ", ") + $"supervised: {(options.Explicit ? "true" : "false")}, mailboxCapacity: {options.MailboxCapacity}";
            if (stage) return new Value(LocalActorReference(key), Access.Value, $"NominalProgram.{SpawnIdentifier(key)}({args})");
            return new Value(new NominalType("Future", LocalActorReference(key)), Access.Owned,
                FutureExpression(LocalActorReference(key), $"NominalProgram.{SpawnIdentifier(key)}({args})"), Writable: true);
        }

        private void EmitLocalActorSpawner(LocalActor actor)
        {
            Method? init = actor.Init;
            string[] parameters = (init?.Parameters ?? []).Select(parameter => BindingIdentifier(parameter.Name)).ToArray();
            string signature = string.Join(", ", (init?.Parameters ?? []).Select((parameter, i) =>
                $"{TypeCode(parameter.Type)} {parameters[i]}"));
            signature += (signature.Length == 0 ? "" : ", ") + "bool supervised = false, int mailboxCapacity = 0";
            string contracts = string.Join(", ", actor.Contracts.Select(pair =>
                $"new SourceActorRequestContract(typeof({TypeCode(pair.Key)}), typeof({TypeCode(pair.Value)}))"));
            string kind = actor.Isolated ? "Private" : "Shared";
            bool stage = actor.StageInput is not null;
            if (stage)
            {
                Line(1, $"internal static SourceStageActorRef {SpawnIdentifier(actor.Key)}({signature}) =>");
                Line(2, $"SourceHttpEnvironment.SpawnStageActor(typeof({TypeCode(actor.StageInput!)}), typeof({TypeCode(actor.StageOutput!)}), context =>");
            }
            else
            {
                Line(1, $"internal static Task<SourceLocalActorRef> {SpawnIdentifier(actor.Key)}({signature}) =>");
                Line(2, $"SourceHttpEnvironment.SpawnLocalActorAsync(ActorKind.{kind}, new SourceActorRequestContract[] {{ {contracts} }}, context =>");
            }
            Line(2, "{");
            string state = "";
            if (actor.State is { } storage)
            {
                Line(3, $"var actorState = new {TypeCode(new NominalType(storage.Name))}();");
                state = "actorState, ";
            }
            if (init is not null)
            {
                string args = string.Join(", ", parameters);
                Line(3, $"{CallableCode(init)}({state}{args}{(args.Length == 0 ? "" : ", ")}context);");
            }
            if (actor.State is { } initialized)
                foreach (Field field in initialized.Fields.Where(field => field.Default == "null!"))
                    Line(3, $"if (actorState.{FieldIdentifier(field.Name)} is null) throw new InvalidOperationException(\"Actor state was not initialized\");");
            if (actor.State is { } stageState)
                foreach (Field field in stageState.Fields.Where(field => field.Default == "default!"))
                    Line(3, $"if (!actorState.IsInitialized_{FieldIdentifier(field.Name)}) throw new InvalidOperationException(\"Actor state was not initialized\");");
            string invocation = $"{CallableCode(actor.Receive)}({state}mail)";
            string handler = actor.Unary ? $"mail => mail.ReturnUnary({invocation})" : $"mail => {invocation}";
            string teardown = actor.TearDown is null ? "null" : $"context => {CallableCode(actor.TearDown)}({state}context)";
            Line(3, $"return new {(stage ? "SourceStageBehavior" : "SourceLocalActorBehavior")}({handler}, {teardown});");
            Line(2, $"}}, supervised, mailboxCapacity{(protocolActors.ContainsKey(actor.Key) ? ", conversation: true" : "")});");
        }

        private bool IsLocalActorNativeType(NominalType type) => type.ActorReference || type == RequestErrorType ||
            type == SendAckType || type == SendErrorType || type.Future || InLocalActor && (type == ActorSelf || type.Name == "ActorMail");

        private Value LocalActorMember(Value receiver, string member)
        {
            if (receiver.Type.ActorReference)
            {
                LocalActor actor = localActors[receiver.Type.Name["ActorRef:".Length..]];
                if (actor.Mail is not null) return MailActorReferenceMember(receiver, actor, member);
                if (member == "get_done")
                {
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Future", Void), Access.Owned, receiver.Code + ".GetDone()");
                }
                if (member is not ("request" or "ask")) throw Error("ACTOR", "unknown typed actor reference operation " + member);
                Expect("(");
                Value request = Expression();
                if (!actor.Contracts.TryGetValue(request.Type, out NominalType? reply))
                    throw Error("ACTOR", "request does not match the actor's declared receive protocol");
                request = CheckArgument(request, request.Type, ParameterMode.ImplicitTake);
                string deadline = "";
                if (member == "ask" && Take(","))
                {
                    Expect("timeout_ms"); Expect(":");
                    Value timeout = Expression();
                    RequireType(timeout, Int);
                    deadline = ", " + timeout.Code;
                }
                Expect(")");
                var result = new NominalType("Result", reply, RequestErrorType);
                return new Value(new NominalType("Future", result), Access.Owned,
                    FutureExpression(result, $"GuestLocalActors.Request<{TypeCode(request.Type)}, {TypeCode(reply)}>({receiver.Code}, {request.Code}{deadline})"), Writable: true);
            }
            if (receiver.Type == RequestErrorType)
                return member switch
                {
                    "message" => new Value(Text, Access.Value, receiver.Code + ".Message"),
                    "code" => new Value(Int, Access.Value, receiver.Code + ".Code"),
                    _ => throw Error("TYPE", "unknown RequestError property")
                };
            if (receiver.Type == SendAckType && member == "sequence" || receiver.Type == SendErrorType && member is "code" or "message")
                return new Value(member == "message" ? Text : Int, Access.Value,
                    receiver.Code + (member == "message" ? ".Message" : member == "code" ? ".Code" : ".Sequence"));
            if (receiver.Type.Name == "Future")
            {
                if (member is "map" or "flat_map") return MapFuture(receiver, member == "flat_map");
                EnsureReadable(receiver);
                Expect("("); Expect(")");
                if (member == "cancel") return new Value(Void, Access.Value, receiver.Code + ".Cancel()");
                throw Error("TASK", "unknown Future operation " + member);
            }
            if (receiver.Type.Name == "TaskFuture")
            {
                if (member is "map" or "flat_map") return MapFuture(receiver, member == "flat_map");
                Expect("("); Expect(")");
                if (member is "cancel_task" or "cancel") return new Value(Void, Access.Value, receiver.Code + ".Cancel()");
                if (member == "get_ready") return new Value(new NominalType("Future", receiver.Type.Argument), Access.Owned,
                    ReceiptCode(receiver.Code, receiver.Type.Argument!), Writable: true);
                throw Error("TASK", "unknown TaskFuture operation " + member);
            }
            if (receiver.Type == ActorSelf && InMailActor) return MailActorSelfMember(member);
            if (receiver.Type == ActorSelf && member == "handle_state") return StateGuard();
            if (receiver.Type.Name == "ActorMail")
            {
                LocalActor actor = localActors[method!.ActorKey!];
                if (member == "sequence" && actor.Mail is not null)
                    return new Value(Int, Access.Value, receiver.Code + ".Sequence");
                if (member == "value")
                {
                    NominalType request = receiver.Type.Argument!;
                    if (request.Name == "Union") throw Error("ACTOR", "union mail requires nominal request narrowing");
                    return new Value(request, request.Copy ? Access.Value : Access.Borrow,
                        $"{receiver.Code}.Value<{TypeCode(request)}>()", receiver.Binding, Path: ".value",
                        MoveCode: (actor.StageInput ?? actor.Mail) is not null && request.Owned
                            ? $"{receiver.Code}.TakeValue<{TypeCode(request)}>()" : null);
                }
                if (member is "respond_with" or "reply")
                {
                    if (actor.Mail is not null || actor.StageInput is not null || actor.Unary || actor.Contracts.Count != 1 && narrowedReply is null)
                        throw Error("ACTOR", "reply requires the narrowed request in an ordinary receive");
                    NominalType reply = narrowedReply ?? actor.Contracts.Values.Single();
                    string args = Arguments([new Parameter("reply", reply, reply.Copy ? ParameterMode.Value : ParameterMode.ImplicitTake)]);
                    return new Value(new NominalType("Result", Bool, RequestErrorType), Access.Owned,
                        $"GuestLocalActors.Respond<{TypeCode(reply)}>({receiver.Code}, {args})", Writable: true);
                }
            }
            throw Error("ACTOR", "unknown local actor operation " + member);
        }

        private Value CallLocalActorHelper(Method helper)
        {
            if (inStateGuard) throw Error("STATE", "actor helper cannot enter a state guard");
            if (inActorTask && (helper.StateRead || helper.StateWrite)) throw Error("STATE", "a task cannot use the state of its actor");
            string args = Arguments(helper.Parameters);
            LocalActor actor = localActors[method!.ActorKey!];
            string state = actor.State is null ? "" : "actorState, ";
            string context = CurrentActorMail().Code;
            string code = $"{CallableCode(helper)}({state}{args}{(args.Length == 0 ? "" : ", ")}{context})";
            if (actor.Mail is not null && (helper.Suspend || parksForOutput.Contains(helper)))
            {
                if (HasActiveLocalLoans || HasCallLoans)
                    throw Error("BORROW", "suspending actor method cannot retain an active loan");
                if (helper.Suspend)
                    return new Value(new NominalType("Future", helper.Result), Access.Owned,
                        helper.Result.Void ? code : FutureExpression(helper.Result, code), Writable: true);
                code = SavedAwait("SaveOutput", code + ", null");
            }
            return new Value(helper.Result, helper.Result.Owned ? Access.Owned : Access.Value, code, Writable: helper.Result.Owned);
        }

        private bool ReadLocalMailMatch(int indentation)
        {
            if (Take("<")) { Expect("void"); Expect(">"); }
            Binding mail = Lookup(Name()); Expect("."); Expect("value"); Expect("over");
            LocalActor actor = localActors[method!.ActorKey!];
            if (mail.Type.Name != "ActorMail" || mail.Type.Argument?.Name != "Union")
                throw Error("ACTOR", "nominal mailbox match requires a union ActorMail");
            var before = LiveBindings();
            Dictionary<Binding, BindingLiveness>? merged = null;
            var variants = new HashSet<NominalType>();
            bool allReturn = true;
            NominalType? prior = narrowedReply;
            while (Current.Text is "is" or "on")
            {
                Restore(before);
                bool explicitPattern = Take("on");
                Expect("is");
                NominalType request = ReadType(); Expect("as");
                if (explicitPattern) Expect("val");
                string binder = Name(); Expect("->"); Expect("{");
                if (!actor.Contracts.TryGetValue(request, out NominalType? reply) || !variants.Add(request))
                    throw Error("ACTOR", "invalid or duplicate nominal request arm");
                string condition = $"{mail.Code}.Is<{TypeCode(request)}>()";
                Line(indentation, variants.Count == 1 ? $"if ({condition})" : $"else if ({condition})");
                Line(indentation, "{");
                scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
                Binding message = Bind(binder, request, owner: false, mutable: false);
                Line(indentation + 1, $"{TypeCode(request)} {message.Code} = {mail.Code}.Value<{TypeCode(request)}>();");
                narrowedReply = reply;
                bool returns = Statements(indentation + 1, "}");
                Expect("}"); LeaveScope(); Line(indentation, "}");
                if (!returns)
                {
                    allReturn = false;
                    var after = LiveBindings();
                    if (merged is null) merged = after;
                    else { Join(merged, after); merged = LiveBindings(); }
                }
            }
            narrowedReply = prior;
            Expect("end"); Take(";");
            if (variants.Count != actor.Contracts.Count) throw Error("ACTOR", "mailbox match must cover every nominal request");
            Line(indentation, "else throw new InvalidOperationException(\"Unknown nominal actor request\");");
            Restore(merged ?? before);
            return allReturn;
        }

        private Value ReadSourceTask(bool discard = false)
        {
            if (method!.ActorKey is not null && !InMailActor || inStateGuard || HasActiveLocalLoans || HasCallLoans)
                throw Error("EFFECT", "a task requires code without active loans, and in an actor only one that receives ActorMail");
            if (!method.Suspend && !HandsOutFutures(method))
                throw Error("EFFECT", "E_EFFECT: a task needs a susp function, which waits for its tasks when it ends");
            // Without `<T>`, the type comes from what the task is used as, or from its first `return`.
            NominalType? wanted = discard ? null : expectedExpression;
            NominalType payload = wanted is { Future: true } ? wanted.Argument! : UnknownType;
            if (Take("<"))
            {
                if (Take("void")) payload = Void; else payload = ReadType();
                Expect(">");
            }
            if (payload != UnknownType) ValidateType(payload, allowVoid: true);
            Expect("{");
            startsTasks = true;
            Method priorMethod = method;
            int priorBody = taskBodyScope;
            StringBuilder priorOutput = output;
            int priorCapture = taskCaptureScope;
            int priorParentCapture = parentTaskCaptureScope;
            var priorOwnedCaptures = taskOwnedCaptures;
            var ownedCaptures = new List<(Binding Original, Binding Child)>();
            int priorLoopFloor = loopBreakFloor;
            loopBreakFloor = loops.Count;
            var priorCleanup = (inFinally, cleanupSuspends, statementEnd, inActorTask);
            (inFinally, cleanupSuspends, statementEnd) = (false, true, -1);
            inActorTask |= InMailActor;
            output = new StringBuilder();
            taskCaptureScope = scopes.Count;
            parentTaskCaptureScope = priorCapture;
            taskOwnedCaptures = ownedCaptures;
            method = method with { Result = payload, Owner = null, Constructor = false, Suspend = true, StateRead = false, StateWrite = false };
            bool inheritedParking = parksForOutput.Contains(priorMethod) && parksForOutput.Add(method);
            taskBodyScope = scopes.Count;
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            List<(Binding Original, Binding Child)> moved;
            borrowObserver?.EnterChild();
            string body;
            try
            {
                moved = MoveIntoTask(Math.Max(priorBody, lambdas.Count == 0 ? 0 : lambdas[^1].Scope));
                bool returns = Statements(0, "}");
                Expect("}");
                if (method.Result == UnknownType) InferResult(Void);
                payload = method.Result;
                if (!returns && !payload.Void) throw Error("TASK", "task requires its declared return value");
                if (ContainsNioOwner(payload))
                    throw Error("OWNERSHIP", "TCP capabilities must retire within the task that owns them");
                RequireOneTask(payload);
                body = output.ToString();
            }
            finally
            {
                if (inheritedParking && method != priorMethod) parksForOutput.Remove(method);
                taskBodyScope = priorBody;
                LeaveScope(); borrowObserver?.LeaveChild(); method = priorMethod; output = priorOutput; taskCaptureScope = priorCapture;
                parentTaskCaptureScope = priorParentCapture; taskOwnedCaptures = priorOwnedCaptures;
                loopBreakFloor = priorLoopFloor;
                (inFinally, cleanupSuspends, statementEnd, inActorTask) = priorCleanup;
            }
            string discardArgument = discard ? ", discard: true" : "";
            // The handle of a task without a value carries an unused `true`.
            if (payload.Void) body = $"await ((Func<Task>)(async () => {{\n{body}}}))();\nreturn true;\n";
            (string before, string after) = OwnTasks("__child_scope");
            string scopedBody = before + body + after;
            string code;
            if (ownedCaptures.Count == 0)
                code = $"SourceHttpEnvironment.StartTask<{TaskPayloadCode(payload)}>(async () => {{\n{scopedBody}}}{discardArgument})";
            else if (ownedCaptures.Count == 1)
            {
                var capture = ownedCaptures[0];
                code = $"GuestTcpTasks.Start<{TypeCode(capture.Child.Type)}, {TaskPayloadCode(payload)}>(" +
                    $"OwnedMove.Take(ref {capture.Original.Code}), value => new ISourceTcpMove[] {{ value }}, " +
                    $"async {capture.Child.Code} => {{\n{scopedBody}}}{discardArgument})";
            }
            else
            {
                string tupleType = "(" + string.Join(", ", ownedCaptures.Select(capture => TypeCode(capture.Child.Type))) + ")";
                string taken = "(" + string.Join(", ", ownedCaptures.Select(capture => $"OwnedMove.Take(ref {capture.Original.Code})")) + ")";
                string handles = string.Join(", ", ownedCaptures.Select((_, at) => $"values.Item{at + 1}"));
                string locals = string.Join("\n", ownedCaptures.Select((capture, at) =>
                    $"{TypeCode(capture.Child.Type)} {capture.Child.Code} = __owned.Item{at + 1};"));
                code = $"GuestTcpTasks.Start<{tupleType}, {TaskPayloadCode(payload)}>({taken}, " +
                    $"values => new ISourceTcpMove[] {{ {handles} }}, async __owned => {{\n{locals}\n{scopedBody}}}{discardArgument})";
            }
            if (moved.Count != 0)
            {
                string types = string.Join(", ", moved.Select(capture => TypeCode(capture.Child.Type)));
                string names = string.Join(", ", moved.Select(capture => $"{TypeCode(capture.Child.Type)} {capture.Child.Code}"));
                string values = string.Join(", ", moved.Select(capture => $"OwnedMove.Take(ref {capture.Original.Code})"));
                code = $"((Func<{types}, SourceTaskHandle<{TaskPayloadCode(payload)}>>)(({names}) => {code}))({values})";
            }
            var resultType = new NominalType("TaskFuture", payload);
            var task = new Value(resultType, Access.Owned, code, Writable: true,
                ReportOwner: borrowObserver?.InitializeTemporary(resultType, Current.Offset) ?? 0);
            return wanted is null || Current.Text == "." ? task : TaskReceipt(task, wanted);
        }

        /// <summary>
        /// A Result with the value of the operand or the error it threw. `trap` also takes an
        /// Option apart: Some gives its value and None an Err. `trap!?` keeps the Option.
        /// </summary>
        private Value ReadTrapExpression(bool keepOption)
        {
            Value settled = ReadTrapped();
            if (keepOption || settled.Type.Argument is not { Option: true } option) return settled;
            NominalType present = option.Argument!;
            return new Value(new NominalType("Result", present, ErrorValue), Access.Owned,
                $"GuestTrap.Present<{TypeCode(present)}>({settled.Code})", Writable: true);
        }

        private Value ReadTrapped()
        {
            bool suspending = Current.Text is "await" or "readch";
            if (suspending && method!.ActorKey is { } actorKey && httpActors.TryGetValue(actorKey, out var actor) && actor.GeneralAsync)
            {
                Expect("await");
                Value future = Prefix(awaitOperand: true);
                if (inStateGuard || !method.Suspend || !future.Type.Future || HasActiveLocalLoans || HasCallLoans)
                    throw Error("TRAP", "actor trap await requires an admitted suspension without active loans");
                NominalType payload = future.Type.Argument!;
                future = ConsumeIntrinsicReceiver(future);
                string task = payload.Void ? future.Code : future.Code + ".TakeAsync()";
                string observe = $"await {CurrentActorMail().Code}.TrapAwait(() => {task})";
                if (payload.Void)
                    return new Value(new NominalType("Result", Void, ErrorValue), Access.Owned,
                        $"GuestActorTrapBridge.FromActorVoid({observe})", Writable: true);
                if (payload.Result)
                {
                    if (payload.Error != ErrorValue) throw Error("TRAP", "actor trap requires Error payload");
                    return new Value(payload, Access.Owned, $"GuestActorTrapBridge.PreserveActor({observe})", Writable: true);
                }
                return new Value(new NominalType("Result", payload, ErrorValue), Access.Owned,
                    $"GuestActorTrapBridge.FromActor({observe})", Writable: true);
            }
            Value operand = Prefix();
            RequireRetainableValue(operand);
            // `trap! (await f())` and `trap! g(await f())` suspend too.
            suspending |= method!.Suspend && (operand.Code.Contains("await ", StringComparison.Ordinal) ||
                operand.Code.Contains(SavedAwaitMark));
            if (operand.Type.Void)
            {
                string settled = suspending
                    ? $"(await GuestTrap.CreateVoidAsync(async () => {{ {operand.Code}; }}))"
                    : $"GuestTrap.CreateVoid(() => {{ {operand.Code}; }})";
                return new Value(new NominalType("Result", Void, ErrorValue), Access.Owned, settled, Writable: true);
            }
            if (operand.Type.Result && operand.Type.Error != ErrorValue)
                throw Error("TRAP", "this trap profile requires a value or an existing Result with Error payload");
            NominalType result = operand.Type.Result ? operand.Type : new NominalType("Result", operand.Type, ErrorValue);
            string type = TypeCode(result.Argument!);
            string operation = operand.Type.Result ? "Preserve" : "Create";
            string code = suspending
                ? $"(await GuestTrap.{operation}Async<{type}>(async () => {operand.Code}))"
                : $"GuestTrap.{operation}<{type}>(() => {operand.Code})";
            return new Value(result, Access.Owned, code, Writable: true);
        }

        private void EmitTrapCoreTypes()
        {
            if (usesHttp)
                output.AppendLine("""
                    internal static class GuestActorTrapBridge
                    {
                        internal static GuestResult<T, GuestError> FromActor<T>(SourceTrapOutcome<T> result) =>
                            result.Error is null ? GuestResult<T, GuestError>.Ok(result.Value) : GuestResult<T, GuestError>.Err(result.Error);
                        internal static GuestResult<GuestUnit, GuestError> FromActorVoid(SourceTrapOutcome<bool> result) =>
                            result.Error is null ? GuestResult<GuestUnit, GuestError>.Ok(default) : GuestResult<GuestUnit, GuestError>.Err(result.Error);
                        internal static GuestResult<T, GuestError> PreserveActor<T>(SourceTrapOutcome<GuestResult<T, GuestError>> result) =>
                            result.Error is null ? result.Value : GuestResult<T, GuestError>.Err(result.Error);
                    }
                    """);
            output.AppendLine("""
                internal static class GuestTrap
                {
                    internal static GuestResult<GuestUnit, Ores.Net.Runtime.GuestError> CreateVoid(Action body)
                    {
                        try { body(); return GuestResult<GuestUnit, Ores.Net.Runtime.GuestError>.Ok(default); }
                        catch (Ores.Net.Runtime.GuestThrowSignal failure) { return GuestResult<GuestUnit, Ores.Net.Runtime.GuestError>.Err(failure.Error); }
                    }
                    internal static async Task<GuestResult<GuestUnit, Ores.Net.Runtime.GuestError>> CreateVoidAsync(Func<Task> body)
                    {
                        try { await body(); return GuestResult<GuestUnit, Ores.Net.Runtime.GuestError>.Ok(default); }
                        catch (Ores.Net.Runtime.GuestThrowSignal failure) { return GuestResult<GuestUnit, Ores.Net.Runtime.GuestError>.Err(failure.Error); }
                    }
                    internal static GuestResult<T, Ores.Net.Runtime.GuestError> Create<T>(Func<T> body)
                    {
                        try { return GuestResult<T, Ores.Net.Runtime.GuestError>.Ok(body()); }
                        catch (Ores.Net.Runtime.GuestThrowSignal failure) { return GuestResult<T, Ores.Net.Runtime.GuestError>.Err(failure.Error); }
                    }
                    internal static async Task<GuestResult<T, Ores.Net.Runtime.GuestError>> CreateAsync<T>(Func<Task<T>> body)
                    {
                        try { return GuestResult<T, Ores.Net.Runtime.GuestError>.Ok(await body()); }
                        catch (Ores.Net.Runtime.GuestThrowSignal failure) { return GuestResult<T, Ores.Net.Runtime.GuestError>.Err(failure.Error); }
                    }
                    internal static GuestResult<T, Ores.Net.Runtime.GuestError> Preserve<T>(Func<GuestResult<T, Ores.Net.Runtime.GuestError>> body)
                    {
                        try { return body(); }
                        catch (Ores.Net.Runtime.GuestThrowSignal failure) { return GuestResult<T, Ores.Net.Runtime.GuestError>.Err(failure.Error); }
                    }
                    internal static async Task<GuestResult<T, Ores.Net.Runtime.GuestError>> PreserveAsync<T>(Func<Task<GuestResult<T, Ores.Net.Runtime.GuestError>>> body)
                    {
                        try { return await body(); }
                        catch (Ores.Net.Runtime.GuestThrowSignal failure) { return GuestResult<T, Ores.Net.Runtime.GuestError>.Err(failure.Error); }
                    }
                    internal static GuestResult<T, Ores.Net.Runtime.GuestError> Present<T>(GuestResult<GuestOption<T>, Ores.Net.Runtime.GuestError> settled)
                    {
                        if (settled.IsErr()) return GuestResult<T, Ores.Net.Runtime.GuestError>.Err(settled.UnwrapErr());
                        GuestOption<T> value = settled.Unwrap();
                        return value.IsSome() ? GuestResult<T, Ores.Net.Runtime.GuestError>.Ok(value.Unwrap())
                            : GuestResult<T, Ores.Net.Runtime.GuestError>.Err(Ores.Net.Runtime.GuestResults.CreateError("value is None", "NoneError"));
                    }
                }
                """);
        }

        private void EmitLocalActorCoreTypes()
        {
            output.AppendLine("""
                internal interface IGuestUnaryRequest<T> { }

                internal static class GuestLocalActors
                {
                    internal static async Task<GuestResult<R, SourceRequestError>> Request<Q, R>(SourceLocalActorRef actor, Q request, long? timeoutMs = null)
                    {
                        var outcome = await actor.Request<Q, R>(request, SourceHttpEnvironment.CurrentSourceCancellation(), timeoutMs);
                        return outcome.Error is { } error ? GuestResult<R, SourceRequestError>.Err(error) : GuestResult<R, SourceRequestError>.Ok(outcome.Value);
                    }
                    internal static GuestResult<bool, SourceRequestError> Respond<T>(SourceLocalActorMail mail, T value)
                    {
                        var outcome = mail.RespondWith(value);
                        return outcome.Error is { } error ? GuestResult<bool, SourceRequestError>.Err(error) : GuestResult<bool, SourceRequestError>.Ok(outcome.Value);
                    }
                }
                """);
        }
    }
}
