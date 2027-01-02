using System.Text.Json;
using System.Text;

namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private static readonly NominalType HttpExchange = new("HttpExchange");
        private static readonly NominalType HttpHandler = new("HttpHandler");
        private static readonly NominalType HttpServer = new("HttpServer");
        private static readonly NominalType HttpTicket = new("HttpTicket");
        private static readonly NominalType HttpMail = new("ActorMail", new NominalType("String"));
        private static readonly NominalType HttpRequest = new("HttpRequest");
        private static readonly NominalType HttpResponse = new("HttpResponse");
        private static readonly NominalType UnaryHttpMail = new("ActorMail", new NominalType("HttpRequest"));
        private static readonly NominalType ActorSelf = new("ActorSelf");
        private static readonly NominalType ResponseFuture = new("Future", new NominalType("void"));

        private sealed class HttpActor(string key, Method receive, bool isolated, bool unary, bool serial,
            Class? state, Method? onStart, bool generalAsync, IReadOnlyDictionary<string, Method> helpers)
        {
            internal string Key { get; } = key;
            internal Method Receive { get; } = receive;
            internal bool Isolated { get; } = isolated;
            internal bool Unary { get; } = unary;
            internal bool Serial { get; } = serial;
            internal Class? State { get; } = state;
            internal Method? OnStart { get; } = onStart;
            internal IReadOnlyDictionary<string, Method> Helpers { get; } = helpers;
            internal bool GeneralAsync { get; set; } = generalAsync;
            internal bool EndAfterResponse { get; set; }
        }

        private readonly Dictionary<string, HttpActor> httpActors = new(StringComparer.Ordinal);
        private bool usesHttp;
        private bool actorTerminalAwait;
        private bool actorClaimUsed;
        private bool actorTimerAwait;
        private bool inStateGuard;
        private int stateGuardScope;
        private NominalType? guardResult;

        private static bool IsHttpNativeType(NominalType type) =>
            type == HttpExchange || type == HttpHandler || type == HttpServer || type == HttpMail ||
            type == UnaryHttpMail || type == HttpRequest || type == ActorSelf;

        private void ReadHttpActor()
        {
            bool unary = Take("unary");
            if (unary) Expect("http");
            bool serial = !unary && Take("serial");
            bool isolated = !unary && !serial && Take("isolated");
            if (!isolated && !unary && !serial) Take("shared");
            Expect("actor");
            string name = Name();
            string key = currentScope.ModuleName is null ? name : currentScope.ModuleName + "." + name;
            if (unary)
            {
                Expect("receives"); Expect("HttpRequest"); Expect("sends"); Expect("HttpResponse");
            }
            Expect("as");
            Class? state = null;
            Method? onStart = null;
            if (Take("state"))
            {
                if (unary) throw Error("STATE", "unary state requires separate typed receive frames");
                state = ReadActorState(name);
            }
            if (Current.Text == "on_start")
            {
                onStart = ReadMethod(null, isPublic: false, actorKey: key, actorHook: true);
                if (!onStart.Result.Void || onStart.Parameters.Count != 0)
                    throw Error("ACTOR", "on_start must return void and accept no parameters");
                onStart = onStart with { Name = "actor_" + name + "_on_start" };
            }
            var helpers = new Dictionary<string, Method>(StringComparer.Ordinal);
            bool suspend = Take("susp") || Take("suspends") || Take("async");
            while (Current.Text != "receive")
            {
                if (AtMigration) throw Error("MIGRATION", "only a general actor can have upgrade or downgrade blocks");
                if (unary) throw Error("ACTOR", "unary member continuations require a typed unary frame");
                Method helper = ReadMethod(null, isPublic: false, suspend: suspend, actorKey: key);
                string helperName = helper.Name;
                helper = helper with { Name = "actor_" + name + "_helper_" + helperName, ActorHelper = true };
                if (!helpers.TryAdd(helperName, helper))
                    throw Error("DUPLICATE", "actor helper " + helperName);
                suspend = Take("susp") || Take("suspends") || Take("async");
            }
            if (unary && !suspend) throw Error("ACTOR", "unary HTTP receive requires suspension typing");
            Method receive = ReadMethod(null, isPublic: false, suspend: suspend, actorKey: key);
            if (receive.Name != "receive" || receive.Parameters.Count != 1 ||
                receive.Parameters[0].Type != (unary ? UnaryHttpMail : HttpMail) ||
                receive.Result != (unary ? HttpResponse : Void))
                throw Error("ACTOR", "HTTP actor receive does not match its nominal request/response contract");
            Expect("end");
            receive = receive with { Name = "actor_" + name + "_receive" };
            // Multi-operation streaming and explicit abort are lowered to
            // the general compiled async frame. The smaller terminal-response
            // receive remains a separately verified simple continuation.
            bool generalAsync = !unary && (!suspend || helpers.Count != 0 ||
                Enumerable.Range(receive.BodyStart + 1, receive.BodyEnd - receive.BodyStart - 2)
                    .Any(at => tokens[at - 1].Text == "." && tokens[at + 1].Text == "(" &&
                        tokens[at].Text is "start" or "write" or "write_bytes" or "finish" or "read_chunk" or "abort"
                            or "relay" or "relay_response" or "tunnel" or "forward"));
            if (!httpActors.TryAdd(key, new HttpActor(key, receive, isolated, unary, serial, state, onStart, generalAsync, helpers)))
                throw Error("DUPLICATE", "HTTP actor " + key);
            usesHttp = true;
        }

        private Class ReadActorState(string actor)
        {
            string name = currentScope.Canonical("state_" + actor);
            var state = new Class(name, currentScope.Unit.Identity, false, actorState: true);
            Expect("{");
            while (!Take("}"))
            {
                bool mutable = Take("let");
                if (!mutable) Expect("val");
                NominalType type = ReadType();
                if (!type.Scalar)
                    throw Error("STATE", "sealed HTTP actor state initially supports scalar or String values");
                string field = Name();
                Expect("=");
                string defaultValue = FieldDefault(type);
                Expect(";");
                if (state.Fields.Any(existing => existing.Name == field))
                    throw Error("DUPLICATE", "actor state field " + field);
                state.Fields.Add(new Field(field, type, true, mutable, false, defaultValue));
            }
            if (!classes.TryAdd(name, state)) throw Error("DUPLICATE", "actor state " + actor);
            return state;
        }

        private void EmitActorBindings()
        {
            Line(1, "internal static ActorHttpEndpoint BindHttpActor(string name) => name switch");
            Line(1, "{");
            foreach (HttpActor actor in httpActors.Values)
                Line(2, $"\"{JsonEncodedText.Encode(actor.Key)}\" => {BindIdentifier(actor)}(),");
            Line(2, "_ => throw new ArgumentException(\"Unknown compiled HTTP actor\", nameof(name))");
            Line(1, "};");
            // One member for each, so that each has its own code digest.
            foreach (HttpActor actor in httpActors.Values)
            {
                string key = "\"" + JsonEncodedText.Encode(actor.Key) + "\"";
                string kind = actor.Isolated ? "Private" : "Shared";
                Line(1, $"private static ActorHttpEndpoint {BindIdentifier(actor)}() =>");
                if (actor.Unary)
                {
                    Line(2, $"ActorHttpEndpoint.Unary(ActorKind.{kind}, static (context, request) =>");
                    Line(3, $"{CallableCode(actor.Receive)}(new SourceUnaryHttpMail(context, request))) with {{ SourceName = {key} }};");
                    continue;
                }
                string settings = $"SourceEndsAfterResponse = {actor.EndAfterResponse.ToString().ToLowerInvariant()}, " +
                    $"SourceSerial = {actor.Serial.ToString().ToLowerInvariant()}, " +
                    $"SourceGeneralAsync = {actor.GeneralAsync.ToString().ToLowerInvariant()}, SourceName = {key}";
                string stateArgument = actor.State is not null ? "actorState, " : "";
                string receiveCall = $"{CallableCode(actor.Receive)}({stateArgument}mail)";
                string receiveCode = actor.GeneralAsync
                    ? $"mail.BeginLogicalReceive(() => {receiveCall});"
                    : receiveCall + ";";
                if (actor.State is not null || actor.OnStart is not null)
                {
                    Line(2, $"new ActorHttpEndpoint(ActorKind.{kind}, static (_, _) => throw new InvalidOperationException())");
                    Line(2, "{");
                    Line(3, "AfterResponse = static (context, runtime) => runtime.Stop(context.Self),");
                    Line(3, settings + ",");
                    // Stored values are those of a worker that changes its code.
                    // It started long ago, and a null leaves a field at its literal.
                    Line(3, "CreateSourceIncarnation = static stored =>");
                    Line(3, "{");
                    IReadOnlyList<Field> fields = actor.State?.Fields ?? [];
                    if (actor.State is { } state)
                    {
                        Line(4, $"var actorState = new {TypeIdentifier(state.Name)}();");
                        for (int at = 0; at < fields.Count; at++)
                            Line(4, $"if (stored?[{at}] is {TypeCode(fields[at].Type)} stored{at}) actorState.{FieldIdentifier(fields[at].Name)} = stored{at};");
                    }
                    if (actor.OnStart is not null) Line(4, "bool started = stored is not null;");
                    Line(4, $"return new ActorHttpEndpoint(ActorKind.{kind}, (context, exchange) =>");
                    Line(4, "{");
                    Line(5, "var mail = new SourceHttpMail(context, exchange);");
                    if (actor.OnStart is { } hook)
                    {
                        Line(5, "if (!started)");
                        Line(5, "{");
                        Line(6, "started = true;");
                        Line(6, $"{CallableCode(hook)}({stateArgument}mail);");
                        Line(5, "}");
                    }
                    Line(5, receiveCode);
                    if (!actor.GeneralAsync) Line(5, "mail.ValidateTerminalAwait();");
                    Line(4, "}) { AfterResponse = static (context, runtime) => runtime.Stop(context.Self), " + settings +
                        $", SourceState = {(fields.Count == 0 ? "static " : "")}() => [{string.Join(", ", fields.Select(field => "actorState." + FieldIdentifier(field.Name)))}] }};");
                    Line(3, "}");
                    Line(2, "};");
                }
                else
                {
                    Line(2, $"new ActorHttpEndpoint(ActorKind.{kind}, static (context, exchange) =>");
                    Line(2, "{");
                    Line(3, "var mail = new SourceHttpMail(context, exchange);");
                    Line(3, receiveCode);
                    if (!actor.GeneralAsync) Line(3, "mail.ValidateTerminalAwait();");
                    Line(2, "}) { AfterResponse = static (context, runtime) => runtime.Stop(context.Self), " + settings + " };");
                }
            }
        }

        private string BindIdentifier(HttpActor actor) => "Bind_" + CallableCode(actor.Receive);

        private Value HttpIntrinsic()
        {
            if (inStateGuard) throw Error("STATE", "HTTP operation cannot enter a state guard");
            usesHttp = true;
            Expect(".");
            string intrinsic = Name();
            switch (intrinsic)
            {
                case "handler":
                {
                    Expect("(");
                    string encoded = ReadTextLiteral();
                    Expect(")");
                    using JsonDocument document = JsonDocument.Parse(encoded);
                    string name = document.RootElement.GetString()!;
                    if (!httpActors.ContainsKey(name))
                        throw Error("ACTOR", "handler does not select a compiled actor " + name);
                    return new Value(HttpHandler, Access.Owned,
                        $"new SourceHttpHandler(NominalProgram.BindHttpActor({encoded}))", Writable: true);
                }
                case "listen":
                case "listen_proxy":
                {
                    if (!method!.Suspend || method.ActorKey is not null)
                        throw Error("EFFECT", $"http.{intrinsic} requires the suspended root supervisor");
                    string arguments = Arguments([
                        new Parameter("address", Text, ParameterMode.Value),
                        new Parameter("port", Int, ParameterMode.Value),
                        new Parameter("backlog", Int, ParameterMode.Value),
                        new Parameter("maximum_body", Int, ParameterMode.Value),
                        new Parameter("timeout", Int, ParameterMode.Value)
                    ]);
                    return new Value(HttpServer, Access.Owned,
                        $"SourceHttpEnvironment.{(intrinsic == "listen" ? "Listen" : "ListenProxy")}({arguments})", Writable: true);
                }
                case "claim":
                {
                    if (method!.ActorKey is null || httpActors[method.ActorKey].Unary || method.ActorHook)
                        throw Error("ACTOR", "http.claim requires an ordinary authenticated HTTP actor receive");
                    if (actorClaimUsed) throw Error("ACTOR", "HTTP mailbox claim already consumed");
                    actorClaimUsed = true;
                    string arguments = Arguments([new Parameter("ticket", HttpTicket, ParameterMode.Borrow)]);
                    return new Value(HttpExchange, Access.Owned, $"{arguments}.Claim()", Writable: true);
                }
                case "response":
                {
                    if (method!.ActorKey is null || !httpActors[method.ActorKey].Unary)
                        throw Error("ACTOR", "typed http.response return is reserved for a declared unary actor");
                    string arguments = Arguments([
                        new Parameter("status", Int, ParameterMode.Value),
                        new Parameter("content_type", Text, ParameterMode.Value),
                        new Parameter("body", Text, ParameterMode.Value)]);
                    return new Value(HttpResponse, Access.Owned,
                        $"SourceUnaryHttpRequest.Response({arguments})");
                }
                default:
                    throw Error("HTTP", "unsupported HTTP intrinsic " + intrinsic);
            }
        }

        private Value HttpMember(Value receiver, string member)
        {
            if (receiver.Type == ActorSelf)
            {
                if (member == "handle_state") return StateGuard();
                HttpActor actor = httpActors[method!.ActorKey!];
                if (!actor.Helpers.TryGetValue(member, out Method? helper) || inStateGuard)
                    throw Error("ACTOR", "unknown source actor receiver operation");
                bool parks = parksForOutput.Contains(helper);
                if ((helper.Suspend || parks) && ((!method.Suspend && !parksForOutput.Contains(method)) || HasActiveLocalLoans || HasCallLoans))
                    throw Error("EFFECT", "suspended actor member requires an admitted caller without live loans");
                string helperArguments = Arguments(helper.Parameters, out bool scopedLoan);
                if ((helper.Suspend || parks) && scopedLoan)
                    throw Error("BORROW", "suspending actor helper requires transferred or copied inputs");
                string stateArgument = actor.State is not null ? "actorState, " : "";
                string mail = CurrentActorMail().Code;
                string call = $"{CallableCode(helper)}({stateArgument}{helperArguments}" +
                    (helperArguments.Length == 0 ? "" : ", ") + mail + ")";
                // The helper belongs to this logical receive. A direct
                // suspending member call resumes in the same invocation.
                // Only a direct scalar/void member return in this receive can
                // reuse the helper's cooperative turn. Keep owned results,
                // nested callers and ordinary task waits on the usual path.
                bool direct = helper.Suspend && !parks && !actor.Unary && !method.ActorHook
                    && !method.ActorHelper && (helper.Result == Int || helper.Result == Bool || helper.Result.Void);
                string awaiter = direct ? "AwaitMember" : "Await";
                string code = helper.Suspend || parks ? $"await {mail}.{awaiter}({call})" : call;
                return new Value(helper.Result, helper.Result.Owned ? Access.Owned : Access.Value,
                    helper.Result.Void || !helper.Suspend && !parks ? code : $"({code})", Writable: helper.Result.Owned && !helper.Result.Shared);
            }
            if (inStateGuard) throw Error("STATE", "state guard cannot access transport capability");
            EnsureReadable(receiver);
            if (receiver.Type == UnaryHttpMail)
            {
                if (member != "value") throw Error("ACTOR", "unary mail grants only its typed request");
                return new Value(HttpRequest, Access.Borrow, receiver.Code + ".Value", receiver.Binding);
            }
            if (receiver.Type == HttpRequest)
            {
                if (member == "body_text")
                {
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Future", Text), Access.Owned,
                        FutureExpression(Text, $"Task.FromResult({receiver.Code}.BodyText())"), ImmediateAwait: receiver.Code + ".BodyText()");
                }
                if (member == "method" || member == "target")
                    return new Value(Text, Access.Value, receiver.Code + (member == "method" ? ".Method" : ".Target"));
                if (member == "header") return ExchangeRead(receiver, "Header", Text, Text);
                throw Error("ACTOR", "unary request grants read-only authority, no claim/respond");
            }
            if (receiver.Type == HttpMail)
            {
                if (member != "value")
                    throw Error("ACTOR", "HTTP ActorMail grants only its opaque claim token");
                return new Value(HttpTicket, Access.Borrow, receiver.Code + ".Value", receiver.Binding);
            }
            if (receiver.Type == HttpHandler)
                return HandlerMember(receiver, member);
            if (receiver.Type == HttpServer)
                return ListenerMember(receiver, member);
            return ExchangeMember(receiver, member);
        }

        private Value HandlerMember(Value receiver, string member)
        {
            switch (member)
            {
                case "isolated": return new Value(Bool, Access.Value, receiver.Code + ".Isolated");
                case "created": return new Value(Int, Access.Value, receiver.Code + ".Created");
                case "reused": return new Value(Int, Access.Value, receiver.Code + ".Reused");
                case "pooled":
                {
                    if (receiver.Mode != Access.Owned)
                        throw Error("OWNERSHIP", "pooled handler configuration consumes a fresh or explicitly transferred descriptor");
                    string size = Arguments([new Parameter("size", Int, ParameterMode.Value)]);
                    return new Value(HttpHandler, Access.Owned, $"{receiver.Code}.Pooled({size})", Writable: true);
                }
                case "dispatch":
                {
                    string exchange = Arguments([new Parameter("exchange", HttpExchange, ParameterMode.TerminalExchange)],
                        receiver);
                    return new Value(Void, Access.Value, $"{receiver.Code}.Dispatch({exchange})");
                }
                default:
                    throw Error("HTTP", "unsupported HttpHandler operation " + member);
            }
        }

        private Value ListenerMember(Value receiver, string member)
        {
            if (method!.ActorKey is not null)
                throw Error("HTTP", "the root listener cannot enter an actor receive");
            switch (member)
            {
                case "port": return new Value(Int, Access.Value, receiver.Code + ".Port");
                case "active": return new Value(Int, Access.Value, receiver.Code + ".Active");
                case "accepted": return new Value(Int, Access.Value, receiver.Code + ".Accepted");
                case "rejected": return new Value(Int, Access.Value, receiver.Code + ".Rejected");
                case "completed": return new Value(Int, Access.Value, receiver.Code + ".Completed");
                case "peak_active": return new Value(Int, Access.Value, receiver.Code + ".PeakActive");
                case "accept":
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Future", HttpExchange), Access.Owned,
                        FutureExpression(HttpExchange, receiver.Code + ".AcceptAsync()"));
                case "serve":
                {
                    if (method!.Owner is null || method.MutableReceiver || inStateGuard)
                        throw Error("HTTP", "serve requires a read-receiver supervisor method");
                    Expect("(");
                    Value dispatcher = Expression();
                    if (dispatcher.Binding != selfBinding || dispatcher.Type.Name != method.Owner ||
                        dispatcher.Mode != Access.Borrow || receiver.Binding != selfBinding)
                        throw Error("HTTP", "serve requires the supervisor's own listener and callback receiver");
                    Expect(",");
                    string callbackLiteral = ReadTextLiteral();
                    using JsonDocument callbackName = JsonDocument.Parse(callbackLiteral);
                    string selected = callbackName.RootElement.GetString()!;
                    Class owner = classes[method.Owner];
                    if (!owner.Methods.TryGetValue(selected, out List<Method>? methods) ||
                        methods.SingleOrDefault(candidate => !candidate.Static && !candidate.MutableReceiver &&
                            candidate.Parameters.Count == 1 && candidate.Parameters[0].Type == HttpExchange &&
                            (candidate.Parameters[0].Mode == ParameterMode.Take || candidate.Parameters[0].Transfer is not null) && candidate.Result.Void) is not { } callback)
                        throw Error("HTTP", "serve callback must consume one HttpExchange and return void");
                    Expect(",");
                    Value lanes = Expression(expected: Int);
                    RequireType(lanes, Int);
                    Expect(")");
                    bool parking = parksForOutput.Contains(callback);
                    string call = $"{dispatcher.Code}.{CallableCode(callback)}(__exchange" +
                        (parking ? ", null)" : ")");
                    string adapter = callback.Suspend || parking
                        ? $"__exchange => {call}"
                        : $"__exchange => {{ {call}; return Task.CompletedTask; }}";
                    return new Value(ResponseFuture, Access.Owned,
                        $"{receiver.Code}.ServeAsync({adapter}, {lanes.Code})");
                }
                case "shutdown":
                {
                    string timeout = Arguments([new Parameter("timeout", Int, ParameterMode.Value)]);
                    return new Value(ResponseFuture, Access.Owned,
                        $"{receiver.Code}.ShutdownAsync({timeout})");
                }
                default:
                    throw Error("HTTP", "unsupported HttpServer operation " + member);
            }
        }

        private Value ExchangeMember(Value receiver, string member)
        {
            NominalType? propertyType = member switch
            {
                "method" or "target" or "operation_id" or "request_id" or "server_timing" => Text,
                "path_size" or "pipeline_id" or "contract_id" or "admitted_ns" or "http_queued_ns" or
                    "accept_ready_ns" or "move_to_claim_ns" => Int,
                "can_respond" => Bool,
                _ => null
            };
            if (propertyType is not null)
            {
                string property = member switch
                {
                    "method" => "Method", "target" => "Target", "operation_id" => "OperationId",
                    "path_size" => "PathSize", "pipeline_id" => "PipelineId", "contract_id" => "ContractId",
                    "can_respond" => "CanRespond", "request_id" => "RequestId", "server_timing" => "ServerTiming",
                    "admitted_ns" => "AdmittedNs", "http_queued_ns" => "HttpQueuedNs",
                    "accept_ready_ns" => "AcceptReadyNs", "move_to_claim_ns" => "MoveToClaimNs",
                    _ => throw Error("HTTP", "unknown exchange property")
                };
                return new Value(propertyType, Access.Value, receiver.Code + "." + property);
            }
            switch (member)
            {
                case "body_text":
                    Expect("("); Expect(")");
                    return new Value(new NominalType("Future", Text), Access.Owned,
                        FutureExpression(Text, $"Task.FromResult({receiver.Code}.BodyText())"),
                        ImmediateAwait: receiver.Code + ".BodyText()");
                case "path_at":
                    return ExchangeRead(receiver, "PathAt", Int, Text);
                case "header":
                    return ExchangeRead(receiver, "Header", Text, Text);
                case "query":
                    return ExchangeRead(receiver, "Query", Text, Text);
                case "param":
                    return ExchangeRead(receiver, "Param", Text, Text);
                case "cookie":
                    return ExchangeRead(receiver, "Cookie", Text, Text);
                case "param_at":
                {
                    string arguments = Arguments([new Parameter("name", Text, ParameterMode.Value),
                        new Parameter("index", Int, ParameterMode.Value)], receiver);
                    return new Value(Text, Access.Value, $"{receiver.Code}.ParamAt({arguments})");
                }
                case "read_chunk":
                {
                    string arguments = Arguments([new Parameter("maximum", Int, ParameterMode.Value)], receiver);
                    var array = new NominalType("Array", Int);
                    return new Value(new NominalType("Future", array), Access.Owned,
                        FutureExpression(array, $"Task.FromResult({TypeCode(array)}.Of({receiver.Code}.ReadChunk({arguments})))"));
                }
                case "start":
                {
                    EnsureWritable(receiver);
                    string arguments = Arguments([new Parameter("status", Int, ParameterMode.Value),
                        new Parameter("content_type", Text, ParameterMode.Value)], receiver, mutableReceiver: true);
                    return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.Start({arguments})",
                        BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                }
                case "write":
                {
                    EnsureWritable(receiver);
                    string arguments = Arguments([new Parameter("text", Text, ParameterMode.Value)], receiver, mutableReceiver: true);
                    return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.Write({arguments})",
                        BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                }
                case "write_bytes":
                {
                    EnsureWritable(receiver);
                    string arguments = Arguments([new Parameter("bytes", new NominalType("Array", Int), ParameterMode.Borrow)],
                        receiver, mutableReceiver: true);
                    return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.WriteBytes({arguments}.Entries)",
                        BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                }
                case "relay":
                case "relay_response":
                case "tunnel":
                {
                    // The host moves the octets, so none of them becomes a guest value.
                    EnsureWritable(receiver);
                    var maximum = new Parameter("max_bytes", Int, ParameterMode.Value);
                    string arguments = Arguments(member switch
                    {
                        "relay" => [new Parameter("status", Int, ParameterMode.Value),
                            new Parameter("media", Text, ParameterMode.Value),
                            new Parameter("body", ClientBody, ParameterMode.Take), maximum],
                        "relay_response" => [new Parameter("response", ClientResponse, ParameterMode.Take), maximum],
                        _ => [new Parameter("authority", Text, ParameterMode.Value), new Parameter("idle_ms", Int, ParameterMode.Value)]
                    }, receiver, mutableReceiver: true);
                    string operation = member switch { "relay" => "Relay", "relay_response" => "RelayResponse", _ => "Tunnel" };
                    return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.{operation}({arguments})",
                        BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                }
                case "finish":
                    EnsureWritable(receiver);
                    Expect("("); Expect(")");
                    return new Value(ResponseFuture, Access.Owned, receiver.Code + ".Finish()", ResponseFuture: true,
                        BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                case "abort":
                    EnsureWritable(receiver);
                    Expect("("); Expect(")");
                    return new Value(Void, Access.Value, receiver.Code + ".Abort()");

                case "param_size":
                    return ExchangeRead(receiver, "ParamSize", Text, Int);
                case "set_header":
                    return ExchangeMutate(receiver, "SetHeader", [
                        new Parameter("name", Text, ParameterMode.Value),
                        new Parameter("value", Text, ParameterMode.Value)]);
                case "add_param":
                    return ExchangeMutate(receiver, "AddParam", [
                        new Parameter("name", Text, ParameterMode.Value),
                        new Parameter("value", Text, ParameterMode.Value)]);
                case "set_route":
                    return ExchangeMutate(receiver, "SetRoute", [
                        new Parameter("operation", Text, ParameterMode.Value),
                        new Parameter("pipeline", Int, ParameterMode.Value),
                        new Parameter("contract", Int, ParameterMode.Value)]);
                case "respond_bytes":
                {
                    EnsureWritable(receiver);
                    string arguments = Arguments([
                        new Parameter("status", Int, ParameterMode.Value),
                        new Parameter("content_type", Text, ParameterMode.Value),
                        new Parameter("body", new NominalType("Array", Int), ParameterMode.Borrow)], receiver, mutableReceiver: true);
                    return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.RespondBytes({arguments}.Entries)",
                        ResponseFuture: true, BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                }
                case "respond":
                {
                    EnsureWritable(receiver);
                    string arguments = Arguments([
                        new Parameter("status", Int, ParameterMode.Value),
                        new Parameter("content_type", Text, ParameterMode.Value),
                        new Parameter("body", Text, ParameterMode.Value)], receiver, mutableReceiver: true);
                    return new Value(ResponseFuture, Access.Owned, $"{receiver.Code}.Respond({arguments})",
                        ResponseFuture: true, BorrowedResponseFuture: receiver.Mode == Access.Borrow);
                }
                default:
                    throw Error("HTTP", "unsupported HttpExchange operation " + member);
            }
        }

        private Value ExchangeRead(Value receiver, string methodName, NominalType parameter, NominalType result)
        {
            string arguments = Arguments([new Parameter("value", parameter, ParameterMode.Value)], receiver);
            return new Value(result, Access.Value, $"{receiver.Code}.{methodName}({arguments})");
        }

        private Value ExchangeMutate(Value receiver, string methodName, IReadOnlyList<Parameter> parameters)
        {
            EnsureWritable(receiver);
            string arguments = Arguments(parameters, receiver, mutableReceiver: true);
            return new Value(Void, Access.Value, $"{receiver.Code}.{methodName}({arguments})");
        }

        private Binding CurrentActorMail() =>
            Lookup(method!.ActorHook || method.ActorHelper ? "_actor_mail" : method.Parameters[0].Name);

        private void RecordGuardResult(NominalType result)
        {
            if (guardResult is not null && guardResult != result)
                throw Error("STATE", "state guard return paths have different types");
            guardResult = result;
        }

        private Value StateGuard()
        {
            Class? state = method?.ActorKey is { } key
                ? InLocalActor ? localActors[key].State : httpActors[key].State : null;
            if (inStateGuard || method!.ActorKey is null || state is null)
                throw Error("STATE", "handle_state requires a single sealed actor guard");
            Expect("(");
            bool writable;
            if (Take("critical-write")) writable = true;
            else if (Take("critical-read")) writable = false;
            else
            {
                Expect("critical"); Expect("-");
                writable = Take("write");
                if (!writable) Expect("read");
            }
            if (writable && !method.StateWrite || !writable && !method.StateRead)
                throw Error("STATE", "actor state guard requires its declared read/write effect");
            Expect("|");
            string name = Name();
            Expect("|"); Expect("->");
            StringBuilder priorOutput = output;
            int priorLoopFloor = loopBreakFloor;
            loopBreakFloor = loops.Count;
            output = new StringBuilder();
            inStateGuard = true;
            guardResult = null;
            stateGuardScope = scopes.Count;
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            var stateType = new NominalType(state.Name);
            Binding parameter = Bind(name, stateType, false, false, writable);
            string body;
            NominalType result;
            try
            {
                if (Take("{"))
                {
                    bool returns = Statements(0, "}");
                    Expect("}");
                    result = guardResult ?? Void;
                    if (!result.Void && !returns)
                        throw Error("STATE", "nonvoid guard must return on every path");
                }
                else
                {
                    Value value = Expression();
                    if (!value.Type.Copy && !(InLocalActor && value.Mode == Access.Owned))
                        throw Error("STATE", "state guard expression cannot retain a reference");
                    result = value.Type;
                    Line(0, $"return {value.Code};");
                }
                Expect(")");
                if (parameter.MovedProjections.Count != 0)
                    throw Error("STATE", "state guard must restore every moved state field before returning");
                body = output.ToString();
            }
            finally
            {
                LeaveScope();
                output = priorOutput;
                inStateGuard = false;
                guardResult = null;
                loopBreakFloor = priorLoopFloor;
            }
            evaluatedEffects++;
            string lambda = $"({TypeCode(stateType)} {parameter.Code}) => {{\n{body}}}";
            string code = $"{CurrentActorMail().Code}.HandleState(actorState, {writable.ToString().ToLowerInvariant()}, {lambda})";
            return new Value(result, result.Owned ? Access.Owned : Access.Value, code, Writable: result.Owned);
        }

        // `10ms` or `2s`, as one token or two adjacent ones.
        private long ReadDuration()
        {
            Token amount = Current;
            string digits = amount.Text;
            string? unit = null;
            if (digits.EndsWith("ms", StringComparison.Ordinal))
            { digits = digits[..^2]; unit = "ms"; }
            else if (digits.EndsWith("s", StringComparison.Ordinal))
            { digits = digits[..^1]; unit = "s"; }
            index++;
            if (unit is null)
            {
                if (Current.Offset != amount.Offset + amount.Text.Length)
                    throw Error("TIME", "duration unit must be attached to its literal");
                unit = Current.Text;
                index++;
            }
            if (!long.TryParse(digits.Replace("_", "", StringComparison.Ordinal),
                System.Globalization.NumberStyles.None, System.Globalization.CultureInfo.InvariantCulture, out long delay) ||
                unit is not ("ms" or "s"))
                throw Error("TIME", "sleep requires a nonnegative millisecond or second duration");
            if (unit == "s")
            {
                if (delay > 600) throw Error("TIME", "HTTP sleep exceeds timer budget");
                delay *= 1000;
            }
            if (delay > 600_000) throw Error("TIME", "HTTP sleep exceeds timer budget");
            return delay;
        }

        // Lower the checked physical suspension into a generated closure
        // retaining only this invocation's owning locals. The runtime binds
        // its continuation token to the same actor frame and reacquires a
        // physical turn before executing the body. No guest closure is ever
        // executed in a reactor publisher or on the CLR thread pool.
        private void TimerContinuation(int indentation, string[] terminators)
        {
            if (inStateGuard || actorTimerAwait || actorTerminalAwait ||
                scopes.Count != 1 || httpActors[method!.ActorKey!].Unary)
                throw Error("ACTOR", "timer suspension requires a straight-line owning HTTP receive frame");
            if (HasActiveLocalLoans || HasCallLoans)
                throw Error("BORROW", "E_BORROW_ACROSS_SUSPENSION: actor receive cannot suspend with active loans");
            Expect("await");
            Expect("sleep");
            Expect("(");
            long delay = ReadDuration();
            Expect(")"); Expect(";");
            actorTimerAwait = true;
            string mail = CurrentActorMail().Code;
            string milliseconds = delay.ToString(System.Globalization.CultureInfo.InvariantCulture);
            Line(indentation, $"{mail}.Pause({milliseconds}L, () =>");
            Line(indentation, "{");
            bool returns = Statements(indentation + 1, terminators);
            if (!returns || !actorTerminalAwait)
                throw Error("ACTOR", "timed HTTP receive continuation must await the response and return");
            Line(indentation, "});");
            Line(indentation, "return;");
        }

        // The root retains its task scope until physical join. A direct
        // scalar timer has no loan inputs. Other awaits may hold a borrowed
        // provider/callee operand, so keep their existing admission rule.
        // Expiration uses Binding.Live (including Restore/Join); removing
        // entries from localLoans here would lose authority in sibling arms.
        private void RetireReadLoansForAwait(Value future)
        {
            if (!HasActiveLocalLoans || method!.ActorKey is not null ||
                HasCallLoans || inStateGuard || depth != 1 ||
                nonRetiringFlowDepth != 0 ||
                !(future.IndependentScalarTimer || future.Type.Name == "TaskFuture"))
                return;
            Loan[] active = [.. ActiveLocalLoans.Where(loan => !hiddenLoans.Contains(loan))];
            if (active.Any(loan => loan.Mutable || loan.Borrower is null)) return;
            // Root-level aliases cannot be shadowed while in scope. Preserve
            // a loan needed by a later direct reference rather than deferring
            // the diagnostic until the stale alias is read. Branch-local
            // lifetimes continue using checked branch rollback and join.
            if (scopes.Count == 1 && active.FirstOrDefault(loan => RootLoanReferencedLater(loan.Borrower!)) is { } retained)
            {
                borrowObserver?.Suspend(Current.Offset);
                throw Error("BORROW", "E_BORROW_ACROSS_SUSPENSION: local loan " + retained.Borrower!.Name + " remains live after await");
            }
            foreach (Loan loan in active)
            {
                borrowObserver?.EndLoan(loan, Current.Offset);
                loan.Borrower!.Live = false;
            }
        }

        private bool RootLoanReferencedLater(Binding borrower)
        {
            for (int at = index; at < method!.BodyEnd; at++)
            {
                if (tokens[at].Text != borrower.Name) continue;
                string previous = at > 0 ? tokens[at - 1].Text : "";
                if (previous is "." or "new") continue;
                if (previous is ":" or "as" && at >= 3 && tokens[at - 3].Text is "val" or "let" or "const") continue;
                if (previous is "val" or "let" or "const" && at + 1 < tokens.Count &&
                    tokens[at + 1].Text != "=" && classes.ContainsKey(currentScope.Canonical(borrower.Name))) continue;
                // A statically resolved callable with this spelling is not
                // a read of the lexical alias.
                if (at + 1 < tokens.Count && tokens[at + 1].Text == "(" &&
                    functions.ContainsKey(currentScope.Canonical(borrower.Name))) continue;
                return true;
            }
            return false;
        }

        // Every source await ends a step of a general actor's receive, and
        // its live values wait in the actor's heap.
        private string AwaitStep(string task) => SavesActorFrames ? SavedAwait("Save", task) : $"await {task}";

        private Value AwaitValue(Value future)
        {
            if (inStateGuard) throw Error("STATE", "state guard may not suspend");
            RequireWaitingCleanup();
            if (!method!.Suspend || !future.Type.Future)
                throw Error("EFFECT", "await requires a suspending callable and typed Future");
            NominalType result = future.Type.Argument!;
            RetireReadLoansForAwait(future);
            if (future.Type.Name == "TaskFuture")
            {
                if (method.ActorKey is not null && !InMailActor || HasActiveLocalLoans || HasCallLoans)
                {
                    borrowObserver?.Suspend(Current.Offset);
                    throw Error("TASK", "task join requires a root task scope without active loans");
                }
                future = ConsumeIntrinsicReceiver(future);
                borrowObserver?.DropTemporary(future.ReportOwner, Current.Offset);
                borrowObserver?.Suspend(Current.Offset);
                string join = AwaitStep($"{future.Code}.JoinAsync()");
                return new Value(result, result.Owned ? Access.Owned : Access.Value,
                    result.Void ? join : $"({join})", Writable: result.Owned);
            }
            if (InStageActor)
            {
                if (HasActiveLocalLoans || HasCallLoans)
                    throw Error("BORROW", "E_BORROW_ACROSS_SUSPENSION: streaming actor await cannot preserve a scoped active loan");
                future = ConsumeIntrinsicReceiver(future);
                string task = result.Void ? future.Code : future.Code + ".TakeAsync()";
                string expression = $"await {CurrentActorMail().Code}.Await({task})";
                return new Value(result, result.Owned ? Access.Owned : Access.Value,
                    result.Void ? expression : $"({expression})", Writable: result.Owned);
            }
            if (method.ActorKey is not null && !InMailActor)
            {
                if (httpActors[method.ActorKey].GeneralAsync)
                {
                    if (HasActiveLocalLoans || HasCallLoans)
                        throw Error("BORROW", "E_BORROW_ACROSS_SUSPENSION: actor await cannot preserve a scoped active loan");
                    future = ConsumeIntrinsicReceiver(future);
                    string task = result.Void ? future.Code : future.Code + ".TakeAsync()";
                    string expression = $"await {CurrentActorMail().Code}.Await({task})";
                    return new Value(result, result.Owned ? Access.Owned : Access.Value,
                        result.Void ? expression : $"({expression})", Writable: result.Owned && !result.Shared);
                }
                if (future.ImmediateAwait is { } completed && result == Text)
                    return new Value(Text, Access.Value, completed);
                if (httpActors[method.ActorKey].Unary)
                    throw Error("ACTOR", "unary actor suspension requires a typed request future");
                if (!future.ResponseFuture || !result.Void || actorTerminalAwait)
                    throw Error("ACTOR", "HTTP actor can suspend only on its admitted response in this profile");
                actorTerminalAwait = true;
                Binding mail = Lookup(method.Parameters[0].Name);
                future = ConsumeIntrinsicReceiver(future);
                return new Value(Void, Access.Value, $"{mail.Code}.AwaitResponse({future.Code})");
            }
            if (HasActiveLocalLoans || HasCallLoans)
            {
                borrowObserver?.Suspend(Current.Offset);
                throw Error("BORROW", "E_BORROW_ACROSS_SUSPENSION: await cannot preserve a scoped active loan");
            }
            future = ConsumeIntrinsicReceiver(future);
            borrowObserver?.DropTemporary(future.ReportOwner, Current.Offset);
            borrowObserver?.Suspend(Current.Offset);
            return new Value(result, result.Owned ? Access.Owned : Access.Value,
                result.Void ? AwaitStep(future.Code) : $"({AwaitStep($"{future.Code}.TakeAsync()")})", Writable: result.Owned && !result.Shared);
        }

        private bool TryStatement(int indentation)
        {
            int start = output.Length;
            if (method!.Constructor) RequireCompleteConstructor();
            Expect("{");
            Dictionary<Binding, BindingLiveness> before = LiveBindings();
            Line(indentation, "try");
            Line(indentation, "{");
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            // `finally` can start after any part of the body and of a catch clause.
            Dictionary<Binding, BindingLiveness> interrupted = LiveBindings();
            exceptionalFlows.Add(interrupted);
            exceptionalFlows.Add(before);
            borrowObserver?.TryStart(scopes.Count - 1);
            bool successReturns;
            int outerTries = tryScopes.Count;
            if (CatchesErrors(index)) tryScopes.Add((scopes.Count - 1, []));
            try { successReturns = Statements(indentation + 1, "}"); }
            catch { exceptionalFlows.Remove(interrupted); throw; }
            finally { exceptionalFlows.Remove(before); tryScopes.RemoveRange(outerTries, tryScopes.Count - outerTries); }
            Expect("}");
            LeaveScope();
            Dictionary<Binding, BindingLiveness> afterSuccess = LiveBindings();
            Line(indentation, "}");
            var reportHandler = borrowObserver?.TryCatch();
            bool caught = Current.Text == "catch";
            bool catchReturns;
            try { catchReturns = CatchClauses(indentation, before); }
            finally { exceptionalFlows.Remove(interrupted); }
            if (catchReturns) Restore(afterSuccess);
            else if (!successReturns) Join(afterSuccess, LiveBindings());
            borrowObserver?.TryEnd(reportHandler);
            bool left = successReturns && (catchReturns || !caught);
            return Take("finally") && FinallyBlock(indentation, start, caught, left, interrupted) || left;
        }
    }
}
