// The same host as tests/event_sourced_c_host.cpp in atto-source.llvm, so its storage tests
// can run actors in a .NET program. Every value also goes through the actor's C# types.
//   probe DATABASE TENANT KEY   then the lines that event_sourced_actor_v1_host.cpp describes
using System.Runtime.InteropServices;
using System.Text;
using Ores.Net.Runtime.EventSourcing;

if (args.Length != 3) return 64;
try
{
    using var store = new EventSourcedStoreV1(args[0], args[1]);
    return Host.Run(Actor.Program, Actor.Open(store, args[2]));
}
catch (EventSourcedExceptionV1 error)
{
    Console.WriteLine("failed " + error.Code);
    return 1;
}

internal static class Host
{
    private static readonly string[] Names = ["COMMITTED", "REFUSED", "CONFLICT", "FAULT", "STALE", "OUTCOME_UNKNOWN", "UNAVAILABLE"];

    public static int Run<TState, TCommand>(EventSourcedProgramV1<TState, TCommand> program, EventSourcedActorV1<TState, TCommand> actor) =>
        Run(program, actor, actor.TakeEncodedEffects);

    public static int Run<TState, TCommand, TEffect>(EventSourcedProgramV1<TState, TCommand, TEffect> program, EventSourcedActorV1<TState, TCommand, TEffect> actor) =>
        Run(program, actor, () => [.. actor.TakeEffects().Select(effect =>
            effect.Type == program.Effect.Text ? effect with { Encoded = program.Effect.Encode(effect.Value) } : effect)]);

    private static int Run<TState, TCommand>(EventSourcedProgramV1<TState, TCommand> program, EventSourcedActorV1<TState, TCommand> actor,
        Func<IEnumerable<EventSourcedEffectV1>> takeEffects)
    {
        using var owned = actor;
        Say($"ready {actor.Version} {Hex(program.State.Encode(actor.State))} {actor.Replayed} {actor.Epoch}");
        while (Console.ReadLine() is { } line)
        {
            var words = line.Split(' ');
            switch (words[0])
            {
                case "save":
                    actor.Save();
                    Console.WriteLine("saved");
                    continue;
                case "lose" or "hide":
                    Faults.Fail(int.Parse(words[1]), words[0] == "hide" ? 1 : 0);
                    Console.WriteLine("armed");
                    continue;
            }
            Faults.Hold(words[0] switch { "hold-before" => "before-append", "hold-after" => "after-commit", _ => "" });
            var reply = words[0] == "confirm" ? actor.Confirm(new("", words[1], long.Parse(words[2]), "", []))
                : Submit(words[1], words[2] == "-" ? [] : Convert.FromHexString(words[2]));
            Say($"{Names[(int)reply.Status]} {reply.Version} {(reply.Duplicate ? "duplicate" : "new")} {(reply.State is null ? "-" : Hex(reply.State))} " +
                (reply.Detail.Length == 0 ? "-" : Hex(Encoding.UTF8.GetBytes(reply.Detail))));
        }
        return 0;

        EventSourcedReplyV1 Submit(string operation, byte[] bytes)
        {
            TCommand command;
            try { command = program.Command.Decode(bytes); }
            catch (FormatException)
            {
                // The C# types and the runtime must agree on what a command is.
                var fault = actor.SubmitEncoded(operation, bytes);
                return fault.Status == EventSourcedStatusV1.Fault ? fault : throw new InvalidOperationException("only the C# types refuse this command");
            }
            var reply = actor.Submit(operation, command);
            return new(reply.Status, reply.Version, reply.Duplicate, reply.HasState ? program.State.Encode(reply.State) : null, reply.Detail);
        }
        void Say(string answer) => Console.WriteLine(answer + string.Concat(takeEffects().Select(effect =>
            $" {effect.Id}:{effect.Operation}:{effect.Position}:{Hex(Encoding.UTF8.GetBytes(effect.Type))}:{Hex(effect.Encoded)}")));
    }

    private static string Hex(byte[] bytes) => Convert.ToHexStringLower(bytes);
}

/// <summary>What tests/event_sourced_host_library.cpp adds to the library.</summary>
internal static partial class Faults
{
    [LibraryImport("atto_event_sourced", EntryPoint = "atto_event_sourced_test_fail")]
    internal static partial void Fail(int count, int hide);
    [LibraryImport("atto_event_sourced", EntryPoint = "atto_event_sourced_test_hold", StringMarshalling = StringMarshalling.Utf8)]
    internal static partial void Hold(string when);
}
