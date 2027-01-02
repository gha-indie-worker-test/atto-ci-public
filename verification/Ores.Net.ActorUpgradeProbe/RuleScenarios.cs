// Compares a live actor that waits to change its code with the shared rules,
// `upgrade_wait`, `upgrade_send` and `upgrade_cleanup` of atto-common-source
// (atto-spec chapter 27, rules 10 to 13). LLVM and Java test the same situations,
// without `upgrade_cleanup` so far.
internal static class RuleScenarios
{
    private static readonly string[] Waits = ["SWITCH", "WAIT", "STAY", "CANCEL"], Sends = ["ADMIT", "FULL", "CLOSED"];

    private static string Ask(string images, string question, string[] answers)
    {
        string file = question.StartsWith("cleanup ", StringComparison.Ordinal) ? "upgrade-cleanup-vectors-v1.txt" : "upgrade-wait-vectors-v1.txt";
        foreach (string row in File.ReadLines(Path.Combine(images, file)))
            if (row.StartsWith(question + " ", StringComparison.Ordinal) && int.TryParse(row[(question.Length + 1)..], out int answer))
                return answers[answer];
        throw new Failed("no answer for: " + question);
    }

    /// <summary>desk is serial and free is not. In both next versions Old is gone, and one has another state field.</summary>
    internal static IEnumerable<(string Name, string Program, Func<App, Func<string, string>, string, Task> Run)> Each =>
        (from program in new[] { "desk", "free" }
         from next in new[] { "-variants", "-variants-state" }
         from running in program == "free" ? new[] { 0, 1, 2 } : [0, 1]
         // Old mail stays queued only behind a receive that holds a serial actor.
         from old in program == "desk" && running == 1 ? new[] { 0, 1, 2 } : [0]
         from late in running == 0 ? new[] { false } : [false, true]
         from cancel in late ? new[] { false, true } : [false]
         select ($"shared rules: {program} to {program}{next}, {running} receives, {old} old messages{(late ? ", too late" : "")}{(cancel ? ", gives way" : "")}", program,
             (Func<App, Func<string, string>, string, Task>)((app, image, images) => Waiting(app, image(program + next), images, program == "desk", running, old, late, cancel))))
        .Append(("shared rules: sends to a waiting actor", "desk", Sending))
        .Append(("shared rules: a cleanup in time", "desk-careful", (app, image, images) => Cleaning(app, image, images, tooLong: false)))
        .Append(("shared rules: a cleanup that takes too long", "desk-careful", (app, image, images) => Cleaning(app, image, images, tooLong: true)));

    // After a cancel, with one old message waiting.
    private static async Task Cleaning(App app, Func<string, string> image, string images, bool tooLong)
    {
        string next = await app.Load(image("desk-variants-state"));
        long desk = (await app.Actor("Desk")).Id;
        // The receive takes 9 seconds and its cleanup 2.5.
        app.Send("longer"); await app.Line("desk1 waits");
        app.Send("gone"); await app.Queued("Desk", 1);
        Task<string> upgrade = app.Publish(desk, next, 0, tooLong ? 300 : 5000, cancel: true);
        await app.Line("desk1 closing");
        if (!tooLong)
        {
            Scenarios.Same("WAIT", Ask(images, "cleanup 1 1 5", Waits), "rule while the cleanup runs");
            Scenarios.Same((upgrade.IsCompleted, (await app.Actor("Desk")).Upgrading), (false, true), "while the cleanup runs");
        }
        string answer = await upgrade switch { "Committed 1" => "SWITCH", "DrainTimeout 0" => "STAY", var other => throw new Failed("upgrade: " + other) };
        Scenarios.Same(answer, Ask(images, tooLong ? "cleanup 1 5 5" : "cleanup 0 4 5", Waits), "answer");
        app.Send("add");
        string last = tooLong ? "desk1 add 7!" : "desk2 add 7!";
        await app.Line(last);
        Scenarios.Same(string.Join('|', app.Lines.Where(line => line.StartsWith("desk", StringComparison.Ordinal))),
            "desk1 waits|desk1 closing|desk1 closed|" + (tooLong ? "desk1 old gone|" : "") + last, "order");
        await app.Finish();
        Scenarios.Same(string.Join('|', app.Errors.Where(line => line.StartsWith("actor Desk", StringComparison.Ordinal))),
            DrainScenarios.Late("Desk", 1, 0) + "|" + (tooLong ? DrainScenarios.DeskKept : DrainScenarios.Late("Desk", 0, 1)), "reports");
    }

    private static async Task Waiting(App app, string path, string images, bool serial, int running, int old, bool late, bool cancel)
    {
        string next = await app.Load(path);
        long desk = (await app.Actor("Desk")).Id;
        for (int i = 0; i < running; i++) app.Send("long");
        if (running > 0) await app.Line("desk1 waits", running);
        for (int i = 0; i < old; i++) app.Send("old" + i);
        if (old > 0) await app.Queued("Desk", old);

        Task<string> upgrade = app.Publish(desk, next, 0, drain: late ? 300 : 30000, cancel);
        // A message from now on must wait, unless the actor switches at once.
        while (!(await app.Actor("Desk")).Upgrading && !upgrade.IsCompleted) { }
        app.Send("add");
        string result = await upgrade;
        await app.Until("the last message is missing", () => app.Lines.Any(line => line.EndsWith(" add 7!", StringComparison.Ordinal)));
        string[] gaveWay = [DrainScenarios.Late("Desk", running, 0), .. old == 0 ? Array.Empty<string>() : [DrainScenarios.Late("Desk", 0, old)]];
        if (!cancel) await app.Line("desk1 wakes", running);
        else await app.Until("no report", () => gaveWay.All(line => app.Errors.Contains(line)));

        // What the actor printed tells which code ran, and that no new code ran beside old code.
        string[] lines = [.. app.Lines.Where(line => line.StartsWith("desk", StringComparison.Ordinal))];
        bool waited = running > 0 && Array.IndexOf(lines, "desk2 add 7!") > Array.LastIndexOf(lines, "desk1 wakes");
        string answer = result switch
        {
            "DrainTimeout 0" => "STAY",
            "Committed 1" when app.Errors.Length != 0 => "CANCEL",
            "Committed 1" => waited ? "WAIT" : "SWITCH",
            _ => throw new Failed("upgrade: " + result)
        };
        Scenarios.Same(answer, Ask(images, $"wait {old} {running} {(late ? 5 : 0)} 5 {(cancel ? 1 : 0)}", Waits), "answer");

        IEnumerable<string> expected = cancel ? [.. Enumerable.Repeat("desk1 waits", running), "desk2 add 7!"] : [.. Enumerable.Repeat("desk1 waits", running), .. Enumerable.Repeat("desk1 wakes", running),
            .. Enumerable.Range(0, old).Select(i => "desk1 old old" + i), answer == "STAY" ? "desk1 add 7!" : "desk2 add 7!"];
        // An ordinary actor that keeps its code handles the next message while its receives are suspended.
        bool anyOrder = answer == "STAY" && !serial;
        string Text(IEnumerable<string> said) => string.Join('|', anyOrder ? said.Order() : said);
        Scenarios.Same(Text(lines), Text(expected), "order");
        await app.Finish();
    }

    private static async Task Sending(App app, Func<string, string> image, string images)
    {
        string next = await app.Load(image("till-field"));
        long desk = (await app.Actor("Desk")).Id, till = (await app.Actor("Till")).Id;
        async Task Sale(string question, string line)
        {
            int from = app.Lines.Length;
            app.Send("sale");
            string expected = Ask(images, question, Sends) switch { "ADMIT" => line, var refused => line + refused + ": " };
            await app.Until("no answer to a sale", () => app.Lines.Skip(from).Any(seen => seen.StartsWith(expected, StringComparison.Ordinal)));
        }
        // The next desk writes what only the next till reads.
        app.Send("slow sale"); await app.Line("till1 waits");
        Scenarios.Same(await app.Publish(desk, next, 0), "Committed 1", "desk");
        Task<string> upgrade = app.Publish(till, next, 0);
        while (!(await app.Actor("Till")).Upgrading) { }
        await Sale("send 0 1", "desk2 ");
        if (upgrade.IsCompleted) throw new Failed("the till did not wait");
        Scenarios.Same(await upgrade, "Committed 1", "till");
        await Sale("send 1 1", "till2 sale 5/2");

        string variants = await app.Load(image("desk-variants"));
        Scenarios.Same(await app.Publish(desk, "1", 1), "Committed 2", "desk back");
        app.Send("long"); await app.Line("desk1 waits");
        upgrade = app.Publish(desk, variants, 2);
        while (!(await app.Actor("Desk")).Upgrading) { }
        app.Send("gone"); await app.Until("no answer to an old message", () => app.Lines.Any(line => line.StartsWith("main " + Ask(images, "send 1 0", Sends) + ": ", StringComparison.Ordinal)));
        app.Send("add");
        Scenarios.Same(Ask(images, "send 1 1", Sends), "ADMIT", "a message that both versions read");
        Scenarios.Same(await upgrade, "Committed 3", "desk again");
        await app.Line("desk2 add 7!");
        await app.Finish();
    }
}
