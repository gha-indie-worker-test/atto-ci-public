using System.Text.Json;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Http;

internal static class SourceHttpMemberReturnProbe
{
    private static readonly TimeSpan Deadline = TimeSpan.FromSeconds(5);

    internal static async Task Run()
    {
        string[] keys = ["ATTO_ROOT_CARRIERS", "ATTO_CONTROL_CARRIERS", "ATTO_SHARED_CARRIERS",
            "ATTO_ISOLATED_CARRIERS", "ATTO_SCHEDULER_RECEIPT"];
        string?[] prior = keys.Select(Environment.GetEnvironmentVariable).ToArray();
        try
        {
            string?[] split = [null, "1", "1", "1", null];
            for (int i = 0; i < keys.Length; i++) Environment.SetEnvironmentVariable(keys[i], split[i]);
            await Verify("scalar", 1);
            await Verify("void", 1);
            await Verify("double", 3);
            await Verify("nested", 2);
            await Verify("ordinary", 2);
            await Cancel();
        }
        finally
        {
            for (int i = 0; i < keys.Length; i++) Environment.SetEnvironmentVariable(keys[i], prior[i]);
        }
        Console.WriteLine("ATTO_NET_SOURCE_HTTP_MEMBER_RETURN_PASS");
    }

    private static async Task Verify(string scenario, int expectedMemberWakes)
    {
        string receipt = Path.Combine(Path.GetTempPath(), $"atto-http-member-{Guid.NewGuid():N}.json");
        Environment.SetEnvironmentVariable("ATTO_SCHEDULER_RECEIPT", receipt);
        try
        {
            int helperReturns = 0, callerReturns = 0, responseReturns = 0;
            int returnedThread = -1, returnedLane = -1;
            bool responseWasComplete = false;
            await SourceHttpEnvironment.RunAsync(async () =>
            {
                var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
                var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Private, (context, exchange) =>
                {
                    var mail = new SourceHttpMail(context, exchange);
                    async Task<long> Scalar()
                    {
                        await mail.Cooperate();
                        bool oldTurnRetired = false;
                        try { _ = context.InputAtEof; }
                        catch (InvalidOperationException) { oldTurnRetired = true; }
                        Require(oldTurnRetired, "cooperate must retire the initial physical turn");
                        if (scenario == "double") await mail.Cooperate();
                        returnedThread = Environment.CurrentManagedThreadId;
                        returnedLane = ActorDispatchDomains.CurrentLane;
                        Interlocked.Increment(ref helperReturns);
                        return 42;
                    }
                    async Task<long> Nested() => await mail.AwaitMember(Scalar());
                    // The void case must itself be the one direct helper, not
                    // an additional outer member like the nested fallback.
                    async Task DirectVoid()
                    {
                        await mail.Cooperate();
                        returnedThread = Environment.CurrentManagedThreadId;
                        returnedLane = ActorDispatchDomains.CurrentLane;
                        Interlocked.Increment(ref helperReturns);
                    }
                    mail.BeginLogicalReceive(async () =>
                    {
                        var request = mail.Claim();
                        long value = 42;
                        if (scenario == "void") await mail.AwaitMember(DirectVoid());
                        else if (scenario == "nested") value = await mail.AwaitMember(Nested());
                        else if (scenario == "ordinary") value = await mail.Await(Scalar());
                        else value = await mail.AwaitMember(Scalar());
                        Require(value == 42 && helperReturns == 1, "member result must arrive exactly once");
                        Require(returnedLane >= 0 && returnedLane == ActorDispatchDomains.CurrentLane &&
                            returnedThread == Environment.CurrentManagedThreadId, "member return must use its actor carrier");
                        Interlocked.Increment(ref callerReturns);
                        request.SetHeader("X-Member", scenario);
                        Task response = request.Respond(200, "text/plain", value.ToString());
                        responseWasComplete = response.IsCompleted;
                        await mail.Await(response);
                        Interlocked.Increment(ref responseReturns);
                        mail.End();
                    });
                }) { SourceGeneralAsync = true });
                using var client = new HttpClient
                {
                    BaseAddress = new Uri($"http://127.0.0.1:{listener.Port}"), Timeout = Deadline
                };
                Task<HttpResponseMessage> pending = client.GetAsync("/member");
                handler.Dispatch(await listener.AcceptAsync().WaitAsync(Deadline));
                using HttpResponseMessage reply = await pending;
                Require(reply.IsSuccessStatusCode && reply.Headers.GetValues("X-Member").Single() == scenario &&
                    await reply.Content.ReadAsStringAsync() == "42", "authenticated member result and response");
                // The peer can read the response before the source actor's
                // final authenticated response wake retires. Do not turn the
                // success scenario into a shutdown cancellation race.
                using var retirementDeadline = new CancellationTokenSource(Deadline);
                while (listener.Completed != 1)
                    await Task.Delay(5, retirementDeadline.Token);
                await listener.ShutdownAsync(1000).WaitAsync(Deadline);
                Require(listener.Active == 0 && listener.Completed == 1, "member receive retirement");
            }).WaitAsync(TimeSpan.FromSeconds(15));
            Require(helperReturns == 1 && callerReturns == 1 && responseReturns == 1, "logical completion once");
            using JsonDocument document = JsonDocument.Parse(File.ReadAllBytes(receipt));
            var topology = document.RootElement;
            Require(topology.GetProperty("drained").GetBoolean(), "member scheduler drained");
            long actorWakes = topology.GetProperty("pools").GetProperty("isolated")
                .GetProperty("http_actor_wake_segments").GetInt64();
            // Response may already have completed by the await instruction.
            // Every other wake has a deterministic count, including the
            // second cooperative point and ordinary member fallback.
            Require(actorWakes == expectedMemberWakes ||
                (!responseWasComplete && actorWakes == expectedMemberWakes + 1),
                $"{scenario}: unexpected physical wakes {actorWakes}, expected member wakes {expectedMemberWakes}");
        }
        finally
        {
            Environment.SetEnvironmentVariable("ATTO_SCHEDULER_RECEIPT", null);
            File.Delete(receipt);
        }
    }

    private static async Task Cancel()
    {
        var staged = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        using var release = new ManualResetEventSlim();
        int memberResumptions = 0, callerResumptions = 0;
        await SourceHttpEnvironment.RunAsync(async () =>
        {
            var listener = SourceHttpEnvironment.Listen("127.0.0.1", 0, 8, 1024, 30000);
            var handler = new SourceHttpHandler(new ActorHttpEndpoint(ActorKind.Private, (context, exchange) =>
            {
                var mail = new SourceHttpMail(context, exchange);
                async Task Member()
                {
                    await mail.Cooperate();
                    Interlocked.Increment(ref memberResumptions);
                }
                mail.BeginLogicalReceive(async () =>
                {
                    var request = mail.Claim();
                    await mail.AwaitMember(Member());
                    Interlocked.Increment(ref callerResumptions);
                    await mail.Await(request.Respond(200, "text/plain", "stale"));
                    mail.End();
                });
                staged.TrySetResult();
                Require(release.Wait(Deadline), "member cancellation barrier");
            }) { SourceGeneralAsync = true });
            using var client = new HttpClient
            {
                BaseAddress = new Uri($"http://127.0.0.1:{listener.Port}"), Timeout = Deadline
            };
            Task<HttpResponseMessage> pending = client.GetAsync("/cancel-member");
            try
            {
                handler.Dispatch(await listener.AcceptAsync().WaitAsync(Deadline));
                await staged.Task.WaitAsync(Deadline);
                Require(memberResumptions == 0 && callerResumptions == 0, "member cannot return before cooperate commits");
                Task stopping = listener.ShutdownAsync(1000);
                release.Set();
                await stopping.WaitAsync(Deadline);
                try
                {
                    using HttpResponseMessage response = await pending;
                    Require(!response.IsSuccessStatusCode, "cancelled member cannot respond");
                }
                catch (HttpRequestException) { }
                Require(listener.Active == 0 && listener.Completed == 1, "cancelled member retirement");
            }
            finally { release.Set(); }
        }).WaitAsync(TimeSpan.FromSeconds(15));
        Require(memberResumptions == 0 && callerResumptions == 0, "cancelled member and caller cannot resume");
    }

    private static void Require(bool condition, string label)
    {
        if (!condition) throw new InvalidOperationException("HTTP member probe failed: " + label);
    }
}
