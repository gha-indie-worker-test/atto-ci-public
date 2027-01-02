using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

internal static class SourceHeaderValidationProbe
{
    internal static async Task Run()
    {
        await SourceHttpEnvironment.RunAsync(async () =>
        {
            var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
            var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Private, (context, exchange) =>
            {
                var mail = new SourceHttpMail(context, exchange);
                mail.BeginLogicalReceive(async () =>
                {
                    var request = mail.Claim();
                    VerifyHeaders(request, "X-Actor-Header");
                    await mail.Await(request.Respond(200, "text/plain", "ok"));
                    mail.End();
                });
            }) { SourceGeneralAsync = true });
            using var client = new HttpClient
            {
                BaseAddress = new Uri($"http://127.0.0.1:{listener.Port}"),
                Timeout = TimeSpan.FromSeconds(5)
            };
            Task<HttpResponseMessage> pending = client.GetAsync("/typed-source-headers");
            SourceHttpExchange request = await listener.AcceptAsync().WaitAsync(TimeSpan.FromSeconds(5));
            VerifyHeaders(request, "X-Root-Header");
            handler.Dispatch(request);
            using HttpResponseMessage response = await pending;
            if (!response.IsSuccessStatusCode ||
                response.Headers.GetValues("X-Root-Header").Single() != "valid" ||
                response.Headers.GetValues("X-Actor-Header").Single() != "valid" ||
                await response.Content.ReadAsStringAsync() != "ok")
                throw new Exception("Rejected source headers changed the response");
            await listener.ShutdownAsync(1000).WaitAsync(TimeSpan.FromSeconds(5));
        });
        Console.WriteLine("ATTO_NET_SOURCE_TYPED_RESPONSE_HEADER_ERRORS_PASS");
    }

    private static void VerifyHeaders(SourceHttpExchange exchange, string name)
    {
        exchange.SetHeader(name, "valid");
        ExpectError(() => exchange.SetHeader("Bad Header", "value"), "HttpError");
        ExpectError(() => exchange.SetHeader("Content-Length", "1"), "HttpError");
        ExpectError(() => exchange.SetHeader(name, "invalid\r\nvalue"), "HttpError");
        ExpectError(() => exchange.SetHeader(name, new string('x', 9000)), "ResourceLimitError");
    }

    private static void ExpectError(Action action, string category)
    {
        try { action(); }
        catch (GuestThrowSignal failure) when (failure.Error.Name == category) { return; }
        throw new Exception("Expected source response header error " + category);
    }
}
