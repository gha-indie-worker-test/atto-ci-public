// What happens to an actor whose time to finish its old work is over, when the
// operator or the program chose that it gives way (atto-spec chapter 27, rule
// 12). LLVM tests the same situations.
using System.Diagnostics;
using System.Text.RegularExpressions;

internal static class DrainScenarios
{
    private const string Kept = "actor Store kept its code: it did not finish its receives and old mail in time";
    internal const string DeskKept = "actor Desk kept its code: it did not finish its receives and old mail in time";
    /// <summary>Cancelled receives are reported at once, and lost messages when the actor has switched.</summary>
    internal static string Late(string actor, int receives, int messages) => $"actor {actor} changes its code late: receives cancelled={receives} messages lost={messages}";
    private static void Same<T>(T actual, T expected, string what) => Scenarios.Same(actual, expected, what);
    // BrokenTarget reports once in every program with a control socket.
    private static void Errors(App app, params string[] expected) =>
        Same(string.Join('|', app.Errors.Where(line => line != "the rollout of Broken failed: broken")), string.Join('|', expected), "reports");
    private static string Desk(App app) => string.Join('|', app.Lines.Where(line => line.StartsWith("desk", StringComparison.Ordinal)));
    private static int Count(App app, string line) => app.Lines.Count(seen => seen == line);
    private static async Task<(string Next, long Store)> Begin(App app, Func<string, string> image, string next = "store2", string actor = "Store") =>
        (await app.Load(image(next)), (await app.Actor(actor)).Id);

    internal static readonly (string Name, string Program, Func<App, Func<string, string>, Task> Run)[] Each =
    [
        ("a late receive is cancelled", "careful", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("long"); await app.Line("v1 waits");
            Task<string> upgrade = app.Publish(store, next, 0, 200, cancel: true);
            while (!(await app.Actor("Store")).Upgrading && !upgrade.IsCompleted) { }
            app.Send("add");
            Same(await upgrade, "Committed 1", "upgrade");
            // What the cleanup wrote moves along, and the message that waited comes after it.
            await app.Line("v2 none+ 10001 open calm low new 41");
            foreach (string line in new[] { "v1 closing", "v1 closed", "v1 helper closed" }) Same(Count(app, line), 1, line);
            Same(Count(app, "v1 wakes"), 0, "the receive went on");
            Errors(app, Late("Store", 1, 0));
            // In time, nothing is cancelled.
            Same(await app.Publish(store, "1", 1, cancel: true), "Committed 2", "downgrade");
            app.Send("show"); await app.Line("v1 none+ 1000 open low");
            await app.Finish();
            Errors(app, Late("Store", 1, 0));
        }),
        ("a cleanup that takes too long keeps the old code", "careful", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("longer"); await app.Line("v1 waits");
            Same(await app.Publish(store, next, 0, 300, cancel: true), "DrainTimeout 0", "upgrade");
            Same((Count(app, "v1 closing"), Count(app, "v1 closed")), (1, 0), "the cleanup still runs");
            // New mail does not wait for it, and its end is no failure.
            app.Send("add"); await app.Line("v1 none 1001 shut added1");
            Same(Count(app, "v1 closed"), 0, "the message waited");
            await app.Line("v1 closed");
            Same(await app.Publish(store, next, 0, cancel: true), "Committed 1", "second upgrade");
            app.Send("show"); await app.Line("v2 none+ 10010 shut loud1 added1 new 40");
            await app.Finish();
            Errors(app, Late("Store", 1, 0), Kept);
        }),
        ("a receive that begins after that can be cancelled too", "careful", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("longer"); await app.Line("v1 waits");
            Same(await app.Publish(store, next, 0, 300, cancel: true), "DrainTimeout 0", "upgrade");
            app.Send("long"); await app.Line("v1 waits", 2);
            Same(await app.Publish(store, next, 0, 1500, cancel: true), "Committed 1", "second upgrade");
            app.Send("show"); await app.Line("v2 none+ 20000 open calm low new 40");
            Same((Count(app, "v1 closing"), Count(app, "v1 closed"), Count(app, "v1 helper closed"), Count(app, "v1 wakes")), (2, 2, 2, 0), "cleanups");
            await app.Finish();
            // The first one was counted when it was cancelled.
            Errors(app, Late("Store", 1, 0), Kept, Late("Store", 1, 0));
        }),
        ("a failure that came first is still one", "careful", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("slow fail"); await app.Line("v1 failing");
            Same(await app.Publish(store, next, 0, 400, cancel: true), "Committed 1", "upgrade");
            app.Send("add"); await app.Line("v2 none+ 1 open calm low new 41");
            Same((Count(app, "v1 failed"), Count(app, "on_start v1"), Count(app, "on_start v2")), (1, 2, 0), "the old code restarted");
            await app.Finish();
            Errors(app, "actor Store restarted after a failure: asked to fail");
        }),
        ("a panic in such a cleanup restarts the old code", "careful-panics", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("long"); await app.Line("v1 waits");
            Same(await app.Publish(store, next, 0, 200, cancel: true), "Committed 1", "upgrade");
            app.Send("show"); await app.Line("v2 none+ 0 open calm low new 40");
            Same((Count(app, "v1 closing"), Count(app, "on_start v1"), Count(app, "on_start v2")), (1, 2, 0), "the old code restarted");
            await app.Finish();
            Errors(app, Late("Store", 1, 0), "actor Store restarted after a failure: cleanup fails");
        }),
        ("a start hook is not cancelled", "slow-start", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("fail"); await app.Line("on_start v1", 2);
            Same(await app.Publish(store, next, 0, 200, cancel: true), "DrainTimeout 0", "upgrade");
            await app.Line("v1 started", 2);
            Same(await app.Publish(store, next, 0, cancel: true), "Committed 1", "second upgrade");
            app.Send("show"); await app.Line("v2 none+ 0 open calm low new 40");
            await app.Finish();
            Errors(app, "actor Store restarted after a failure: asked to fail", Kept);
        }),
        ("a stopped program lets cancelled receives clean up", "careful", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("longer"); await app.Line("v1 waits");
            _ = app.Publish(store, next, 0, 300, cancel: true); // the program ends without an answer
            await app.Line("v1 closing");
            using (Process kill = Process.Start("kill", ["-TERM", app.Id.ToString()])) await kill.WaitForExitAsync();
            Same(await app.Ended(), 143, "exit code");
            foreach (string line in new[] { "v1 closing", "v1 closed", "v1 helper closed" }) Same(Count(app, line), 1, line);
            Same(app.Errors.FirstOrDefault(), Late("Store", 1, 0), "report");
        }),
        ("a program ends while receives are cancelled", "careful", async (app, image) =>
        {
            var (next, store) = await Begin(app, image);
            app.Send("longer"); await app.Line("v1 waits");
            _ = app.Publish(store, next, 0, 300, cancel: true);
            await app.Line("v1 closing");
            await app.Finish();
            foreach (string line in new[] { "v1 closing", "v1 closed", "v1 helper closed" }) Same(Count(app, line), 1, line);
        }),
        ("late old mail is given up", "desk", async (app, image) =>
        {
            var (next, desk) = await Begin(app, image, "desk-variants", "Desk");
            app.Send("long", "gone", "add", "gone too"); await app.Queued("Desk", 3);
            Same(await app.Publish(desk, next, 0, 200, cancel: true), "Committed 1", "upgrade");
            await app.Line("desk2 add 7!");
            Same(Desk(app), "desk1 waits|desk2 add 7!", "order");
            await app.Finish();
            Errors(app, Late("Desk", 1, 0), Late("Desk", 0, 2));
        }),
        // An actor that stays on the code that can read a message keeps the message.
        ("a cleanup that takes too long loses no old mail", "desk-careful", async (app, image) =>
        {
            var (next, desk) = await Begin(app, image, "desk-variants-state", "Desk");
            app.Send("longer"); await app.Line("desk1 waits");
            app.Send("gone", "add", "gone too"); await app.Queued("Desk", 3);
            Same(await app.Publish(desk, next, 0, 300, cancel: true), "DrainTimeout 0", "upgrade");
            await app.Line("desk1 old gone too");
            Same(Desk(app), "desk1 waits|desk1 closing|desk1 closed|desk1 old gone|desk1 add 7!|desk1 old gone too", "order");
            Same(await app.Publish(desk, next, 0, cancel: true), "Committed 1", "second upgrade");
            app.Send("add"); await app.Line("desk2 add 7!");
            await app.Finish();
            Errors(app, Late("Desk", 1, 0), DeskKept);
        }),
        ("a migration that fails after a cancel loses no old mail", "desk-careful", async (app, image) =>
        {
            var (next, desk) = await Begin(app, image, "desk-variants-fails", "Desk");
            app.Send("long"); await app.Line("desk1 waits");
            app.Send("gone", "add", "gone too"); await app.Queued("Desk", 3);
            string answer = await app.Publish(desk, next, 0, 300, cancel: true);
            if (!answer.StartsWith("MigrationFailed 0", StringComparison.Ordinal)) throw new Failed("upgrade: " + answer);
            await app.Line("desk1 old gone too");
            Same(Desk(app), "desk1 waits|desk1 closing|desk1 closed|desk1 old gone|desk1 add 7!|desk1 old gone too", "order");
            await app.Finish();
            string[] errors = [.. app.Errors.Where(line => line != "the rollout of Broken failed: broken")];
            if (errors.Length != 2 || errors[0] != Late("Desk", 1, 0) || !errors[1].StartsWith("actor Desk kept its code after a failed upgrade: ", StringComparison.Ordinal))
                throw new Failed("reports: " + string.Join('|', errors));
        }),
        // The sender's turn ends after the till cancelled its receive.
        ("old mail of a running turn is given up when it arrives", "desk", async (app, image) =>
        {
            var (next, till) = await Begin(app, image, "till-field", "Till");
            app.Send("slow sale"); await app.Line("till1 waits");
            app.Send("busy sale"); await app.Queued("Till", 1);
            if (await app.Publish(till, next, 0, 600, cancel: true) != "Committed 1")
            {
                // The turn took longer than both times. Nothing was lost then.
                await app.Line("till1 busy 5/2");
                Same(await app.Publish(till, next, 0, cancel: true), "Committed 1", "second upgrade");
            }
            await app.Finish();
            // Every sale was handled once or counted once.
            int counted = app.Errors.Select(line => Regex.Match(line, "cancelled=(\\d+) messages lost=(\\d+)$")).Where(match => match.Success)
                .Sum(match => int.Parse(match.Groups[1].Value) + int.Parse(match.Groups[2].Value));
            Same(counted + app.Lines.Count(line => Regex.IsMatch(line, "^till1 (slow|busy) 5/2$")), 2, "sales");
        }),
        // Every receive of version 1 that began ran its cleanup once, and no message was lost.
        ("cancelled receives under load", "careful", async (app, image) =>
        {
            const int Rounds = 60;
            var (next, store) = await Begin(app, image);
            int adds = 0, generation = 0;
            bool second = false;
            for (int round = 0; round < Rounds; round++)
            {
                app.Send("slow", "add", "slow", "add", "add");
                adds += 3;
                await Task.Delay(round % 4 * 6);
                string answer = await app.Publish(store, second ? "1" : next, generation, 40, cancel: true);
                // On a slow computer a cleanup may take longer than that.
                if (answer == $"Committed {generation + 1}") (second, generation) = (!second, generation + 1);
                else Same(answer, "DrainTimeout " + generation, "round " + round);
            }
            await app.Finish();
            if (generation < Rounds / 4) throw new Failed($"only {generation} upgrades");
            var reports = app.Errors.Where(line => line != Kept).Select(line => Regex.Match(line, "^actor Store changes its code late: receives cancelled=(\\d+) messages lost=0$")).ToArray();
            if (reports.Length == 0 || reports.Any(match => !match.Success)) throw new Failed("reports: " + string.Join('|', app.Errors.Take(5)));
            int cancelled = reports.Sum(match => int.Parse(match.Groups[1].Value)), began = Count(app, "v1 waits");
            Same((Count(app, "v1 closing"), Count(app, "v1 closed"), Count(app, "v1 helper closed")), (began, began, began), "cleanups");
            Same(app.Lines.Count(line => Regex.IsMatch(line, "^v[12] none")), adds + 2 * Rounds - cancelled, $"handled, with {cancelled} cancelled");
        }),
    ];

    private static async Task Stage(Operator app, int code, string version, string? policy = null, string cohort = "Worker") =>
        await app.Deploy(code, "stage", cohort, ["--image", app.Image(version), "--sha256", app.Digests(version), .. policy is null ? [] : new[] { "--drain-policy", policy }]);

    private static string All(string version) => string.Join(' ', Enumerable.Repeat(version, 8));

    /// <summary>What was given up, once every actor has changed or kept its code.</summary>
    private static async Task<string> Drained(Operator app)
    {
        Dictionary<string, string> cohort = [];
        await app.Until("actors still change", async () => (cohort = await app.Inspect())["draining"] == "0");
        return cohort["receives_cancelled"] + " " + cohort["messages_lost"];
    }
    private static Task Reported(Operator app, string line, int times = 1) =>
        app.Until("no report: " + line, () => Task.FromResult(app.App.Errors.Count(seen => seen == line) >= times));
    private const string WorkerKept = "actor Worker kept its code: it did not finish its receives and old mail in time";

    /// <summary>The same through `atto-deploy`. Policy is what the program was started with.</summary>
    internal static readonly (string Name, string Program, int Drain, string? Policy, Func<Operator, Task> Run)[] Deploys =
    [
        ("actors that finish old work are counted until they change", "slow1", 30000, null, async app =>
        {
            app.App.Send("long"); await app.App.Line("v1 waits");
            await Stage(app, 0, "slow2");
            Same((await app.Inspect())["draining"], "0", "before");
            await app.Traffic(0, "100");
            var cohort = await app.Inspect();
            // On a slow computer the job may be over by now.
            if (cohort["draining"] != "1" && !app.App.Lines.Any(line => line.StartsWith("v1 worker 100 job ", StringComparison.Ordinal))) throw new Failed("draining=" + cohort["draining"]);
            Same(cohort["on_candidate"], "8", "moved");
            Same(await Drained(app), "0 0", "given up");
            await app.App.Finish();
            Errors(app.App);
        }),
        ("lost messages are counted", "slow1", 200, "cancel", async app =>
        {
            // An actor has at most 64 receives at once, so six messages stay in its mailbox.
            app.App.Send([.. Enumerable.Repeat("held", 70)]);
            await app.App.Line("v1 waits", 64);
            app.App.Send("new"); await app.App.Line("v1 worker 8 job 1"); // everything before it has been sent
            await Stage(app, 0, "slow-mail");
            await app.Traffic(0, "100");
            await Reported(app, Late("Worker", 64, 0));
            await Reported(app, Late("Worker", 0, 6));
            Same(await Drained(app), "64 6", "given up");
            await app.Worker(0, "promote");
            Same((await app.Inspect())["messages_lost"], "6", "a promotion keeps the count");
            await app.App.Finish();
        }),
        ("a deploy decides that late actors give way", "slow1", 200, null, async app =>
        {
            await app.Work();
            await Stage(app, 0, "slow2", "cancel");
            Same((await app.Inspect())["drain"], "cancel", "policy");
            app.App.Send("long"); await app.App.Line("v1 waits");
            await app.Traffic(0, "100");
            await app.Worker(0, "promote"); // the worker keeps the policy that it was moved with
            Same((await app.Inspect()).ContainsKey("drain"), false, "nothing is staged");
            await Reported(app, Late("Worker", 1, 0));
            await app.App.Line("v1 closed");
            Same(await Drained(app), "1 0", "given up");
            Same(await app.Work(), All("v2"), "the count moved along");
            // The next deploy has not asked for it, and the program was not started so.
            await Stage(app, 0, "slow3");
            var cohort = await app.Inspect();
            Same((cohort.ContainsKey("drain"), cohort["receives_cancelled"]), (false, "0"), "each deploy counts anew");
            app.App.Send("long"); await app.App.Line("v2 waits");
            await app.Traffic(0, "100");
            await Reported(app, WorkerKept);
            Same(await Drained(app), "0 0", "nothing was given up");
            Same((await app.Inspect())["candidate_unhealthy"], "1", "it did not change");
            await app.App.Finish();
            Errors(app.App, Late("Worker", 1, 0), WorkerKept);
            if (!app.App.Lines.Any(line => line.StartsWith("v2 worker 100 job ", StringComparison.Ordinal))) throw new Failed("the old job did not end on the old code");
        }),
        ("late actors give way in a canary and on the way back", "slow1", 200, null, async app =>
        {
            await Stage(app, 0, "slow2", "cancel");
            app.App.Send("long"); await app.App.Line("v1 waits");
            Task canary = app.Worker(0, "canary", "--steps", "50,100", "--samples", "4", "--step-timeout", "60");
            while (!canary.IsCompleted) await app.Work();
            await canary;
            await Reported(app, Late("Worker", 1, 0));
            await app.App.Line("v1 closed");
            Same(await app.Work(), All("v2"), "promoted");
            await Stage(app, 0, "slow3", "cancel");
            await app.Traffic(0, "100");
            Same(await app.Work(), All("v3"), "version 3");
            app.App.Send("long"); await app.App.Line("v3 waits");
            await app.Worker(0, "rollback");
            await Reported(app, Late("Worker", 1, 0), 2);
            await app.App.Line("v3 closed");
            Same(await app.Work(), All("v2"), "back");
            await app.Worker(0, "abort");
            await app.App.Finish();
            if (app.App.Lines.Any(line => line.Contains(" worker 100 ", StringComparison.Ordinal))) throw new Failed("a cancelled job ended");
        }),
        ("a deploy decides that late actors keep their code", "slow1", 200, "cancel", async app =>
        {
            await Stage(app, 0, "slow2", "roll-back");
            Same((await app.Inspect())["drain"], "roll-back", "policy");
            app.App.Send("long"); await app.App.Line("v1 waits");
            await app.Traffic(0, "100");
            await Reported(app, WorkerKept);
            Errors(app.App, WorkerKept);
            await app.App.Until("the job is lost", () => app.App.Lines.Any(line => line.StartsWith("v1 worker 100 job ", StringComparison.Ordinal)));
            await app.Worker(0, "rollback");
            await app.Worker(0, "abort");
            // The program was started with the other policy, and that counts again.
            await Stage(app, 0, "slow2");
            app.App.Send("long"); await app.App.Line("v1 waits", 2);
            await app.Traffic(0, "100");
            await Reported(app, Late("Worker", 1, 0));
            await app.App.Finish();
        }),
        ("a drain policy that cannot be used is refused", "slow1", 30000, null, async app =>
        {
            string path = app.Image("slow2"), sha256 = app.Digests("slow2");
            async Task<Reply> Send((string Space, string Sequence) id, params string[] more) => await app.Ask(["stage", "Worker", id.Space, id.Sequence, "1", sha256, path, .. more]);
            foreach (string[] more in new string[][] { ["drain:"], ["drain:wait"], ["cancel"], ["drain:cancel", "drain:cancel"], ["drain:cancel", "drain:roll-back"], ["drain:cancel", ""], ["argument:1", "argument:1"] })
            {
                Reply refused = await Send(await app.Issue("Worker"), more);
                Same((refused.Status, refused.Get("ran")), ("INVALID_ARGUMENT", "0"), string.Join(',', more));
            }
            Same((await app.Inspect())["candidate"], "none", "nothing is staged");
            var id = await app.Issue("Worker");
            foreach (string replayed in new[] { "0", "1" })
            {
                Reply staged = await Send(id, "drain:cancel");
                Same((staged.Status, staged.Get("replayed")), ("OK", replayed), "the same request");
            }
            foreach (string[] more in new string[][] { [], ["drain:roll-back"] }) Same((await Send(id, more)).Status, "OPERATION_CONFLICT", "another policy with the same ID");
            await app.App.Finish();
        }),
        // The cleanup takes two seconds, and the operator does not wait for it.
        ("a rollback while receives are cancelled", "careful", 1000, "cancel", async app =>
        {
            app.App.Send("longer"); await app.App.Line("v1 waits");
            await Stage(app, 0, "store2", cohort: "Store");
            await app.Traffic(0, "100", "Store");
            await app.App.Line("v1 closing");
            await app.Deploy(0, "rollback", "Store");
            app.App.Send("add"); await app.App.Line("v1 none 1001 shut added1");
            Same(app.App.Lines.Contains("v1 closed"), false, "the message waited for the cleanup");
            await app.App.Line("v1 closed");
            await app.Traffic(0, "100", "Store");
            app.App.Send("show"); await app.App.Line("v2 none+ 10010 shut loud1 added1 new 40");
            await app.App.Finish();
            Errors(app.App, Late("Store", 1, 0));
        }),
        ("HTTP actors take no drain policy", "web", 30000, null, async app =>
        {
            foreach (string policy in new[] { "cancel", "roll-back" }) await Stage(app, 1, "web-v2", policy, "Counter");
            var cohort = await app.Inspect("Counter");
            Same((cohort["candidate"], cohort.ContainsKey("draining")), ("none", false), "nothing is staged");
            await Stage(app, 0, "web-v2", cohort: "Counter");
        }),
    ];
}
