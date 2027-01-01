namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string StreamModule = "@atto.std/stream.atto";
        private const string RxModule = "@atto.std/rx.atto";
        private const string FlowModule = "@atto.std/flow.atto";
        private static bool IsStreamModule(string identity) => identity is StreamModule or RxModule or FlowModule;
        private static readonly NominalType PipeGraphType = new("ActorPipeGraph");
        private static bool IsStreamType(NominalType type) => type == PipeGraphType || type.Argument is not null &&
            type.Name is "Stream" or "Observable" or "Flow" or "FlowSubscription";
        private static NominalType StreamOf(NominalType payload) => new("Stream", payload);

        private Value StdinStream()
        {
            Expect("("); Expect(")");
            if (!method!.Suspend || method.ActorKey is not null || inStateGuard)
                throw Error("EFFECT", "stdin stream requires an admitted root suspension context");
            return new Value(StreamOf(Text), Access.Owned, "SourceHttpEnvironment.StdinStream()", Writable: true);
        }

        private Value StreamModuleCall(string module, string member)
        {
            if (!method!.Suspend || method.ActorKey is not null || inStateGuard)
                throw Error("EFFECT", "stream operations require an admitted root suspension context");
            if (module == StreamModule && member == "write_lines")
            {
                Expect("(");
                Value stream = ConsumeIntrinsicReceiver(Expression());
                RequireType(stream, StreamOf(Text));
                Expect(","); Expect("stdio"); Expect("."); Expect("out"); Expect(")");
                return new Value(new NominalType("Future", Void), Access.Owned,
                    $"{stream.Code}.DrainAsync(line => SourceHttpEnvironment.PrintAsync(line))");
            }
            if (module == RxModule && member == "Observable")
            {
                Expect("."); Expect("from_ch"); Expect("("); Expect("stdio"); Expect("."); Expect("in");
                Expect(","); Expect("strategy"); Expect(":"); Expect("#"); Expect("reliable");
                ReadStreamBounds();
                Expect(")");
                return new Value(new NominalType("Observable", Text), Access.Owned,
                    "new SourceObservable<string>(SourceHttpEnvironment.StdinStream())", Writable: true);
            }
            if (module == FlowModule && member == "Flow")
            {
                Expect("."); Expect("from_stream"); Expect("(");
                Value stream = ConsumeIntrinsicReceiver(Expression());
                if (stream.Type.Name != "Stream") throw Error("TYPE", "Flow requires a typed stream");
                ReadStreamBounds(); Expect(")");
                NominalType payload = stream.Type.Argument!;
                return new Value(new NominalType("Flow", payload), Access.Owned,
                    $"new SourceFlow<{TypeCode(payload)}>({stream.Code})", Writable: true);
            }
            throw Error("STREAM", "unsupported checked stream module operation " + member);
        }

        private void ReadStreamBounds()
        {
            Expect(","); Expect("capacity"); Expect(":"); Expect("1");
            Expect(","); Expect("max_bytes"); Expect(":"); Expect("65536");
        }

        private Value ReadStreamPipe(Value receiver)
        {
            if (receiver.Type.Name != "Stream") throw Error("STREAM", "functional pipe requires a typed stream in this profile");
            string importedName = Name();
            if (!currentScope.Imports.TryGetValue(importedName, out var imported) || imported.TargetIdentity != StreamModule)
                throw Error("IMPORT", "stream stage requires the declared std.stream namespace");
            Expect(".");
            return StreamMember(receiver, Name());
        }

        private Value ReadActorPipe(Value source)
        {
            RequireType(source, StreamOf(Text));
            source = ConsumeIntrinsicReceiver(source);
            var stages = new List<string>();
            NominalType payload = Text;
            bool needBuffer = false;
            while (true)
            {
                if (Take("stdio"))
                {
                    Expect("."); Expect("out");
                    if (stages.Count == 0 || payload != Text || !needBuffer)
                        throw Error("STREAM", "actor graph requires a typed text terminal edge");
                    break;
                }
                if (needBuffer)
                {
                    Expect("Stream"); Expect("."); Expect("buffered"); Expect("<");
                    NominalType buffer = ReadType(); Expect(">"); Expect("("); Expect("1"); Expect(")"); Expect("pipe");
                    if (buffer != payload) throw Error("STREAM", "actor pipe buffer payload does not match previous emit type");
                }
                Value receiver = Prefix();
                if (!receiver.Type.ActorReference || !localActors.TryGetValue(receiver.Type.Name["ActorRef:".Length..], out var actor) || actor.StageInput != payload)
                    throw Error("STREAM", "actor pipe stage does not match previous emitted payload");
                if (stages.Contains(receiver.Code, StringComparer.Ordinal) || stages.Count >= 32)
                    throw Error("STREAM", "actor pipe stages must be distinct and bounded");
                stages.Add(receiver.Code);
                payload = actor.StageOutput!;
                needBuffer = true;
                Expect("pipe");
            }
            return ProcessOperation(PipeGraphType, IoErrorValue,
                $"SourceHttpEnvironment.ConnectActorPipe({source.Code}, {string.Join(", ", stages)})");
        }

        private Value StreamMember(Value receiver, string member)
        {
            if (!method!.Suspend || method.ActorKey is not null || inStateGuard)
                throw Error("EFFECT", "stream operation requires a suspended root with no actor guard");
            if (receiver.Type == PipeGraphType)
            {
                if (member != "get_done") throw Error("STREAM", "unknown actor graph operation");
                receiver = ConsumeIntrinsicReceiver(receiver);
                Expect("("); Expect(")");
                NominalType terminal = new("Result", Bool, IoErrorValue);
                return new Value(new NominalType("Future", terminal), Access.Owned,
                    FutureExpression(terminal, $"GuestStreamIo.GraphDone({receiver.Code})"), Writable: true);
            }
            NominalType payload = receiver.Type.Argument!;
            if (receiver.Type.Name == "Flow" && member == "subscribe")
            {
                receiver = ConsumeIntrinsicReceiver(receiver);
                Expect("("); Expect(")");
                return new Value(new NominalType("FlowSubscription", payload), Access.Owned,
                    $"{receiver.Code}.Subscribe()", Writable: true);
            }
            if (receiver.Type.Name == "FlowSubscription")
            {
                EnsureWritable(receiver);
                if (member == "request")
                {
                    string arguments = Arguments([new Parameter("credit", Int, ParameterMode.Value)], receiver, mutableReceiver: true);
                    return ProcessOperation(Bool, IoErrorValue, $"{receiver.Code}.Request({arguments})");
                }
                Expect("("); Expect(")");
                if (member == "next")
                {
                    var nextType = new NominalType("Result", new NominalType("Option", payload), IoErrorValue);
                    return new Value(new NominalType("Future", nextType), Access.Owned,
                        FutureExpression(nextType, $"GuestStreamIo.Next({receiver.Code})"), Writable: true);
                }
                if (member == "close")
                {
                    receiver = ConsumeIntrinsicReceiver(receiver);
                    return new Value(new NominalType("Future", Void), Access.Owned, $"{receiver.Code}.CloseAsync()");
                }
                throw Error("STREAM", "unknown Flow subscription operation " + member);
            }
            if (receiver.Type.Name == "Observable" && member == "write_to")
            {
                RequireType(receiver, new NominalType("Observable", Text));
                receiver = ConsumeIntrinsicReceiver(receiver);
                Expect("("); Expect("stdio"); Expect("."); Expect("out");
                Expect(","); Expect("demand"); Expect(":"); Expect("1");
                Expect(","); Expect("flush_on_complete"); Expect(":"); Expect("true"); Expect(")");
                return new Value(new NominalType("Future", Void), Access.Owned,
                    $"{receiver.Code}.WriteToAsync(SourceHttpEnvironment.WriteStreamTextAsync, 1L, true)");
            }
            bool observable = receiver.Type.Name == "Observable";
            if (receiver.Type.Name is not ("Stream" or "Observable"))
                throw Error("STREAM", "receiver is not a pull stage");
            bool filter = member == "filter";
            bool async = member == (observable ? "concat_map_async" : "map_async");
            if (!filter && !async && member != "map") throw Error("STREAM", "unsupported stage operation " + member);
            receiver = ConsumeIntrinsicReceiver(receiver);
            Expect("(");
            (NominalType resultType, string lambda) = ReadStreamLambda(payload, filter, async);
            if (observable && async)
            {
                Expect(","); Expect("max_in_flight"); Expect(":"); Expect("1");
                lambda += ", 1L";
            }
            Expect(")");
            string operation = filter ? "Filter" : async ? observable ? "ConcatMapAsync" : "MapAsync" : "Map";
            string typeArgument = filter ? "" : $"<{TypeCode(resultType)}>";
            var result = new NominalType(receiver.Type.Name, filter ? payload : resultType);
            return new Value(result, Access.Owned,
                $"{receiver.Code}.{operation}{typeArgument}({lambda})", Writable: true);
        }

        private (NominalType Result, string Lambda) ReadStreamLambda(NominalType payload, bool filter, bool async)
        {
            if (async) Expect("suspends");
            Expect("|"); string name = Name(); Expect("|"); Expect("->");
            Method prior = method!;
            int priorCapture = taskCaptureScope;
            taskCaptureScope = scopes.Count;
            method = prior with { Suspend = async, Routine = false, Owner = null, Constructor = false };
            scopes.Add(new Dictionary<string, Binding>(StringComparer.Ordinal));
            try
            {
                Binding binder = Bind(name, payload, owner: !filter && payload.Owned, mutable: false, writable: !filter && payload.Owned);
                bool block = Take("{");
                if (block) Expect("return");
                Value value = Expression(expected: filter ? Bool : null);
                if (filter) RequireType(value, Bool);
                if (value.Type.Void || value.Type.Future || value.Type.Owned && value.Mode != Access.Owned)
                    throw Error("STREAM", "stage requires a value or transferred owner");
                if (block) { Expect(";"); Expect("}"); }
                return (value.Type, $"{(async ? "async " : "")}({TypeCode(payload)} {binder.Code}) => {value.Code}");
            }
            finally { LeaveScope(); taskCaptureScope = priorCapture; method = prior; }
        }

        private void EmitStreamCoreTypes()
        {
            output.AppendLine("""
                internal static class GuestStreamIo
                {
                    internal static async Task<GuestResult<bool, SourceIoError>> GraphDone(SourceActorPipeGraph graph) =>
                        GuestProcessIo.Wrap(await graph.GetDone());
                    internal static async Task<GuestResult<GuestOption<T>, SourceIoError>> Next<T>(SourceFlowSubscription<T> subscription)
                    {
                        var result = await subscription.NextAsync();
                        if (result.Error is { } error) return GuestResult<GuestOption<T>, SourceIoError>.Err(error);
                        return GuestResult<GuestOption<T>, SourceIoError>.Ok(result.Value.HasValue
                            ? GuestOption<T>.Some(result.Value.Value) : GuestOption<T>.None());
                    }
                }
                """);
        }
    }
}
