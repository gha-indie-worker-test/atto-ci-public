using Ores.Net.Compiler;

/// <summary>The linked-in versions are exactly what the compiler emits from their .atto sources.</summary>
internal static class ActorGenerationSourceEmitterTests
{
    private static void Throws<T>(Action action, string label) where T : Exception
    {
        try { action(); }
        catch (T) { return; }
        throw new Exception("actor generation emitter accepted " + label);
    }

    public static void Run()
    {
        var root = Path.Combine(AppContext.BaseDirectory, "actor-upgrade-v1");
        foreach (var label in new[] { "V1", "V2", "V3" })
        {
            var source = File.ReadAllText(Path.Combine(root, $"counter-{label.ToLowerInvariant()}.atto"));
            var golden = File.ReadAllText(Path.Combine(root, $"Counter_{label}.g.cs"));
            var emitted = ActorGenerationSourceEmitter.EmitCSharp(
                OresParser.InspectSynchronousActorIncrement(source), label);
            if (emitted != golden.Replace("\r\n", "\n", StringComparison.Ordinal))
                throw new Exception($"linked actor version {label} differs from its .atto source; re-emit it");
        }
        var v1 = File.ReadAllText(Path.Combine(root, "counter-v1.atto"));
        string Id(string source) => ActorGenerationSourceEmitter.EmitCSharp(
            OresParser.InspectSynchronousActorIncrement(source), "X").Split("ImageId: \"")[1][..64];
        if (Id(v1) == Id(v1.Replace("= 5;", "= 6;", StringComparison.Ordinal)))
            throw new Exception("image id ignores field defaults");
        var ir = OresParser.InspectSynchronousActorIncrement(v1);
        foreach (var label in new[] { "", "a-b", "x;y", new string('a', 33) })
            Throws<ArgumentException>(() => ActorGenerationSourceEmitter.EmitCSharp(ir, label), $"label '{label}'");
        Throws<NotSupportedException>(() => ActorGenerationSourceEmitter.EmitCSharp(
            OresParser.InspectSynchronousActorIncrement(v1.Replace("increment()", "increment(int by)", StringComparison.Ordinal)
                .Replace("+ 1", "+ by", StringComparison.Ordinal)), "X"), "typed mail");
        var older = OresParser.InspectSynchronousActorIncrement(File.ReadAllText(Path.Combine(root, "counter-v2.atto")));
        var image = ActorGenerationSourceEmitter.EmitImageCSharp(older, upgradeFrom: ir);
        if (!image.Contains("""
            "atto.net.actor.image.v1\natto.actor.state.v1|Counter|0:count:int:mut|1:steps:int:mut|\n999,1000\ncount,steps\natto.actor.protocol.v1|Counter|on_message()->int\natto.actor.control.v1|
            """, StringComparison.Ordinal) || !image.Contains("long f1 = Int64.Add(state[1], 1L);", StringComparison.Ordinal))
            throw new Exception("actor image source does not describe its version");
        Throws<FormatException>(() => ActorGenerationSourceEmitter.EmitImageCSharp(ir, upgradeFrom: older), "an image that drops a field");
        ActorGenerationUpgradeChecks.Run();
        ActorGenerationCohortChecks.Run();
        Console.WriteLine("PASS ActorGenerationSourceEmitterTests");
    }
}
