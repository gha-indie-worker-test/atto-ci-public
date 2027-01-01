using Ores.Net.Compiler;
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Status = Ores.Net.Runtime.OresVmHost.AttoActorStateUpgradeStatus;

/// <summary>
/// The build-time upgrade check gives the verdict a live actor gives, for every
/// ordered pair of versions below, and refuses before anything is emitted.
/// </summary>
internal static class ActorUpgradeCheckV1Tests
{
    private static void Require(bool condition, string label)
    {
        if (!condition) throw new Exception("actor upgrade check: " + label);
    }

    private static VerifiedActorIncrement Actor(string state, string field, string name = "Counter", string mail = "") =>
        OresParser.InspectSynchronousActorIncrement($$"""
            define isolated actor {{name}} as
                state { {{state}} }
                pub increment({{mail}}): int using state.read, state.write {
                    return self.handle_state(critical-write |s| -> {
                        s.{{field}} = s.{{field}} + {{(mail.Length == 0 ? "1" : "by")}};
                        return s.{{field}};
                    });
                }
            end
            """);

    private static ActorCodeGenerationV1 Generation(VerifiedActorIncrement actor, string imageId)
    {
        var fields = actor.Schema.Fields.Select(f => f.Kind == ActorStateFieldKind.Int64
            ? new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64, Int64Default: f.Int64Default)
            : new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Boolean, BooleanDefault: f.BooleanDefault)).ToArray();
        var descriptor = ActorUpgradeCheckV1.StateDescriptor(actor.Schema);
        var name = actor.Schema.ActorName;
        return new(imageId, descriptor, ActorCodeRouteV1.LayoutIdentityOf(descriptor, fields)!,
            $"atto.actor.protocol.v1|{name}|on_message()->int", $"atto.actor.control.v1|child={name}",
            scope => scope.AddInt64(actor.FieldIndex, 1), fields,
            actor.Schema.Fields.Select(f => f.Name).ToHashSet());
    }

    private static ActorCodeUpgradeResultV1 LiveUpgrade(ActorCodeGenerationV1 older, ActorCodeGenerationV1 newer)
    {
        var host = new OresVmHost(maxTenants: 1);
        var isolate = host.CreateIsolate("upgrade-check", maxActors: 1);
        host.Start(isolate);
        var actor = host.RegisterActor(isolate, 1);
        host.ConfigureNamedActorState(isolate, actor, older.StateDescriptor.Split('|')[1], older.LayoutIdentity, older.Fields);
        return new ActorCodeRouteV1(host, host.CreateTrustedScheduler(), isolate, actor, older).Upgrade(newer);
    }

    public static void Run()
    {
        VerifiedActorIncrement[] versions =
        [
            Actor("count: int = 5;", "count"),
            Actor("count: int = 999; steps: int = 1000;", "steps"),
            Actor("steps: int = 1; count: int = 2;", "count"),         // reordered
            Actor("total: int = 5;", "total"),                         // renamed
            Actor("count: int = 5; on: bool = true;", "count"),
            Actor("count: bool = true; steps: int = 0;", "steps"),     // retyped
            Actor("count: int = -7; on: int = 0;", "on"),              // retyped the other way
            Actor("on: bool = false; count: int = 0; steps: int = 0;", "count"),
            Actor("count: int = 5;", "count", name: "Gauge"),          // another actor
        ];
        var accepted = 0;
        var refused = 0;
        for (var i = 0; i < versions.Length; ++i)
            for (var j = 0; j < versions.Length; ++j)
            {
                var reasons = ActorUpgradeCheckV1.Refusals(versions[i], versions[j]);
                var live = LiveUpgrade(Generation(versions[i], $"old-{i}"), Generation(versions[j], $"new-{j}"));
                Require((reasons.Count == 0) == (live.Status == Status.Ok),
                    $"{i} to {j}: build says [{string.Join("; ", reasons)}], runtime says {live.Status} {live.Detail}");
                if (reasons.Count == 0) ++accepted; else ++refused;
            }
        Require(accepted == 19 && refused == 62, $"verdict counts changed: {accepted} accepted, {refused} refused");

        void Refuses(VerifiedActorIncrement older, VerifiedActorIncrement newer, params string[] reasons)
        {
            Require(ActorUpgradeCheckV1.Refusals(older, newer).SequenceEqual(reasons),
                string.Join('\n', ActorUpgradeCheckV1.Refusals(older, newer)));
            try { ActorGenerationSourceEmitter.EmitCSharp(newer, "V2", older); }
            catch (FormatException error) when (error.Message == string.Join('\n', reasons)) { return; }
            throw new Exception("actor upgrade check: a refused version was emitted");
        }
        const string Migrate = ", which needs an explicit migrator";
        Refuses(versions[1], versions[3],
            "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'count' was removed or renamed" + Migrate,
            "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'steps' was removed or renamed" + Migrate);
        Refuses(versions[1], versions[5],
            "E_UPGRADE_MIGRATE_MISSING: actor Counter: field 'count' changed type from int to bool" + Migrate);
        Refuses(versions[0], versions[8], "E_UPGRADE_ACTOR_REMOVED: actor Counter: not defined by this version");
        Refuses(Actor("count: int = 5;", "count", mail: "int by"), versions[0],
            "E_UPGRADE_SEAM_INCOMPATIBLE: actor Counter: message protocol changed");

        // An accepted check changes nothing about what is emitted.
        Require(ActorGenerationSourceEmitter.EmitCSharp(versions[1], "V2", versions[0]) ==
            ActorGenerationSourceEmitter.EmitCSharp(versions[1], "V2"), "the check changed the output");

        // HU03 cannot be written in this grammar: no field may lack a literal.
        foreach (var state in new[] { "count: int = 5; seen: int;", "count: int = 5; seen: int = 1 + 1;" })
        {
            var parsed = true;
            try { Actor(state, "count"); }
            catch (FormatException) { parsed = false; }
            Require(!parsed, "accepted a field without a literal default: " + state);
        }
        // The shared rule still refuses it, for descriptors from elsewhere.
        Require(OresVmHost.ActorStateMigrationRefusalsV1("atto.actor.state.v1|C|0:a:int:mut|",
                "atto.actor.state.v1|C|0:a:int:let|1:b:int:mut|", new HashSet<string>()) is
                [{ Kind: OresVmHost.ActorStateMigrationRefusalKind.Unsourced, Field: "b" }], "unsourced field");
        Console.WriteLine($"PASS ActorUpgradeCheckV1Tests accepted={accepted} refused={refused} hu03=UNREACHABLE");
    }
}
