namespace Ores.Net.Compiler;

public static partial class OresStructuredParser
{
    private sealed partial class NominalSourceReader
    {
        private const string HttpClientModule = "@atto.std/http.atto";
        private static readonly NominalType ClientResponse = new("SourceClientResponse");
        private static readonly NominalType ClientBody = new("SourceClientBody");
        private bool usesOutboundHttp;

        private static bool IsHttpClientType(NominalType type) => type == ClientResponse || type == ClientBody;
        private bool TryReadHttpClientType(out NominalType type)
        {
            if (currentScope.Imports.TryGetValue(Current.Text, out var imported) &&
                imported.TargetIdentity == HttpClientModule)
            {
                index++; Expect(".");
                type = Name() switch
                {
                    "HttpResponse" => ClientResponse,
                    "HttpBodyStream" => ClientBody,
                    _ => throw Error("TYPE", "unknown hosted HTTP client type")
                };
                return true;
            }
            type = null!;
            return false;
        }

        private Value HttpClientModuleCall(string operation)
        {
            if (inStateGuard) throw Error("EFFECT", "HTTP operation cannot run under state guard");
            if (operation == "configure_pool")
            {
                if (method!.ActorKey is not null)
                    throw Error("HTTP", "HTTP origin pools require root configuration");
                string args = Arguments([new Parameter("origin", Text, ParameterMode.Value),
                    new Parameter("connections", Int, ParameterMode.Value), new Parameter("waiters", Int, ParameterMode.Value),
                    new Parameter("idle_ms", Int, ParameterMode.Value), new Parameter("age_ms", Int, ParameterMode.Value),
                    new Parameter("timeout_ms", Int, ParameterMode.Value)]);
                return new Value(new NominalType("Result", Void, ErrorValue), Access.Owned,
                    $"GuestClientIo.Configure({args})", Writable: true);
            }
            if (operation == "request")
            {
                if (!method!.Suspend || method.ActorKey is not null && !httpActors.ContainsKey(method.ActorKey))
                    throw Error("EFFECT", "HTTP request requires a suspending root or HTTP actor");
                var tuple = new NominalType("Tuple", Text, Arity: 2);
                fixedTupleArities.Add(2);
                var headers = new NominalType("Array", tuple);
                string args = Arguments([new Parameter("method", Text, ParameterMode.Value),
                    new Parameter("url", Text, ParameterMode.Value), new Parameter("headers", headers, ParameterMode.Borrow)]);
                string mail = ContextMailCode();
                return new Value(new NominalType("Future", ClientResponse), Access.Owned,
                    FutureExpression(ClientResponse, $"GuestClientIo.Request({args}, {mail})"));
            }
            if (operation == "forward")
            {
                if (!method!.Suspend || method.ActorKey is null || !httpActors.TryGetValue(method.ActorKey, out HttpActor? actor) || actor.Unary)
                    throw Error("EFFECT", "HTTP forward requires a suspending HTTP actor");
                var tuple = new NominalType("Tuple", Text, Arity: 2);
                fixedTupleArities.Add(2);
                string args = Arguments([new Parameter("request", HttpExchange, ParameterMode.Borrow),
                    new Parameter("method", Text, ParameterMode.Value), new Parameter("url", Text, ParameterMode.Value),
                    new Parameter("headers", new NominalType("Array", tuple), ParameterMode.Borrow),
                    new Parameter("max_body", Int, ParameterMode.Value)]);
                return new Value(new NominalType("Future", ClientResponse), Access.Owned,
                    FutureExpression(ClientResponse, $"GuestClientIo.Forward({args}, {ContextMailCode()})"));
            }
            throw Error("HTTP", "unknown hosted HTTP client operation " + operation);
        }

        private Value HttpClientMember(Value receiver, string member)
        {
            EnsureReadable(receiver);
            if (receiver.Type == ClientResponse)
            {
                if (member == "status") return new Value(Int, Access.Value, receiver.Code + ".Status");
                if (member == "header_values")
                {
                    string args = Arguments([new Parameter("name", Text, ParameterMode.Value)], receiver);
                    var array = new NominalType("Array", Text);
                    return new Value(array, Access.Owned, $"{TypeCode(array)}.Of({receiver.Code}.HeaderValues({args}))", Writable: true);
                }
                if (member == "take_body")
                {
                    EnsureWritable(receiver); Expect("("); Expect(")");
                    return new Value(ClientBody, Access.Owned, receiver.Code + ".TakeBody()", Writable: true);
                }
            }
            if (member == "close")
            {
                EnsureWritable(receiver); Expect("("); Expect(")");
                return new Value(ResponseFuture, Access.Owned, receiver.Code + ".Close()");
            }
            if (receiver.Type == ClientBody && member == "read_chunk")
            {
                EnsureWritable(receiver);
                string args = Arguments([new Parameter("maximum", Int, ParameterMode.Value)], receiver, mutableReceiver: true);
                var array = new NominalType("Array", Int);
                return new Value(new NominalType("Future", array), Access.Owned,
                    FutureExpression(array, $"{receiver.Code}.ReadChunk({args}, bytes => {TypeCode(array)}.Of(bytes))"));
            }
            throw Error("HTTP", "unknown HTTP client member " + member);
        }

        private void EmitHttpClientCoreTypes()
        {
            output.AppendLine("""
                internal static class GuestClientIo
                {
                    internal static GuestResult<GuestUnit, GuestError> Configure(string origin, long connections,
                        long waiters, long idle, long age, long timeout)
                    {
                        GuestError? error = SourceHttpEnvironment.ConfigureHttpPool(origin, connections, waiters, idle, age, timeout);
                        return error is null ? GuestResult<GuestUnit, GuestError>.Ok(default) : GuestResult<GuestUnit, GuestError>.Err(error);
                    }
                    private static List<KeyValuePair<string, string>> Entries(GuestArray<GuestTuple2<string>> headers)
                    {
                        if (headers.Size > 128) throw GuestResults.Throw(GuestResults.CreateError("HTTP request header count exceeds quota"));
                        var entries = new List<KeyValuePair<string, string>>();
                        foreach (var header in headers.Entries)
                            entries.Add(new(header.Get(0), header.Get(1)));
                        return entries;
                    }
                    internal static Task<SourceClientResponse> Request(string method, string url, GuestArray<GuestTuple2<string>> headers, SourceHttpMail? mail) =>
                        SourceHttpEnvironment.HttpRequest(method, url, Entries(headers), mail);
                    internal static Task<SourceClientResponse> Forward(SourceHttpExchange request, string method, string url,
                        GuestArray<GuestTuple2<string>> headers, long maximum, SourceHttpMail? mail) =>
                        SourceHttpEnvironment.HttpForward(request, method, url, Entries(headers), maximum, mail);
                }
                """);
        }
    }
}
