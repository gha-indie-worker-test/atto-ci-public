using System.Buffers.Binary;

namespace Ores.Net.Runtime;

public sealed partial class OresVmHost
{
    // Trusted launcher for the closed, one-receive lifecycle profile. "workers"
    // is a fixed host binding. Guest arithmetic gets no host or ticket authority.
    public static Task RunUnderWorkersAsync(string actorName, bool serial, long input,
        Func<long, long> receive, Action<long> write, Action<string> observe) =>
        RunUnderWorkersAsync(actorName, serial, input, receive, write, observe, false);

    public static Task RunUnderWorkersAsync(string actorName, bool serial, long input,
        Func<long, long> receive, Action<long> write, Action<string> observe, bool forwardToSibling) =>
        RunWorkersCoreAsync(actorName, serial, input, receive, write, observe, forwardToSibling, null);

    // A single serial actor keeps its state block and reservation across turns.
    // Copy the bounded plan before admission so host mutation cannot change it.
    public static Task RunSerialCounterAsync(string actorName, long initial, long[] inputs,
        Action<long> write, Action<string> observe)
    {
        ArgumentNullException.ThrowIfNull(inputs);
        if (initial < 0 || inputs.Length is < 1 or > 64)
            throw new ArgumentOutOfRangeException(nameof(inputs));
        long[] plan = (long[])inputs.Clone();
        long sum = initial;
        foreach (long amount in plan)
        {
            if (amount < 0) throw new ArgumentOutOfRangeException(nameof(inputs));
            sum = checked(sum + amount);
        }
        return RunWorkersCoreAsync(actorName, true, initial, static x => x, write, observe, false, plan);
    }

    private static async Task RunWorkersCoreAsync(string actorName, bool serial, long input,
        Func<long, long> receive, Action<long> write, Action<string> observe,
        bool forwardToSibling, long[]? plan)
    {
        ArgumentNullException.ThrowIfNull(receive);
        ArgumentNullException.ThrowIfNull(write);
        ArgumentNullException.ThrowIfNull(observe);
        ValidateActorStateName(actorName);
        const int stack = 1024;
        int count = forwardToSibling ? 2 : 1;
        ulong slots = (ulong)count + 1; // host supervisor plus all siblings
        var quota = new ActorSpawnQuotaGate(new(slots * AttoActorStateHeap.HeapBytes,
            (1UL + (ulong)count * 32) * stack, slots * 4 * ActorMailbox.MaxMessageBytes,
            slots * 1024), (int)slots, 32);
        var host = new OresVmHost(quota, stack, maxTenants: 1);
        var tenant = host.CreateIsolate("workers", maxActors: (int)slots, maxActorWorkers: 1);
        host.Start(tenant);
        try
        {
            // Only this trusted parent is provisioned directly. Its opaque ticket
            // is retained here for both admission and terminal CONTROL redemption.
            var workers = host.RegisterActor(tenant, 1, serial: true);
            try
            {
                var scheduler = host.CreateTrustedScheduler();
                ActorStateField[] fields = [new(ActorStateScalarKind.Int64, plan is null ? 0 : input)];
                string layout = BuildActorStateLayoutIdentity(actorName, fields);
                var children = new ActorTicket[count];
                var addresses = new ActorRef[count];
                var acknowledged = new bool[count];
                int admitted = 0, stopped = 0;
                try
                {
                    // Both registrations must be ready before sending the first input.
                    for (int i = 0; i < count; i++)
                    {
                        var child = host.RegisterSupervisedActor(tenant, workers, (ulong)i + 2, serial);
                        children[admitted++] = child;
                        host.ConfigureNamedActorState(tenant, child, actorName, layout, fields);
                        addresses[i] = scheduler.Address(tenant, child);
                        observe(serial ? "ready Serial" : "ready Concurrent");
                    }
                    async Task<long> Turn(int i, long value)
                    {
                        var child = children[i];
                        byte[] message = new byte[8];
                        BinaryPrimitives.WriteInt64LittleEndian(message, value);
                        host.SendActor(tenant, child, addresses[i], message);
                        observe("sent");
                        using var end = new CancellationTokenSource();
                        long? reply = null;
                        try
                        {
                            await scheduler.RunPumpAsync(tenant, child, layout, (scope, payload) =>
                            {
                                if (payload.Length != 8 || reply.HasValue)
                                    throw new InvalidOperationException("invalid lifecycle input");
                                long amount = BinaryPrimitives.ReadInt64LittleEndian(payload.Span);
                                reply = plan is null ? receive(amount) : scope.AddInt64(0, amount);
                                end.Cancel();
                                return null;
                            }, _ => throw new InvalidOperationException("unexpected receipt"),
                            (_, _) => throw new InvalidOperationException("unexpected child terminal"),
                            end.Token).ConfigureAwait(false);
                        }
                        catch (OperationCanceledException e) when
                            (end.IsCancellationRequested && e.CancellationToken == end.Token) { }
                        return reply ?? throw new InvalidOperationException("missing actor output");
                    }

                    long value = input;
                    for (int i = 0; i < count; i++)
                    {
                        var child = children[i];
                        if (plan is null)
                            value = await Turn(i, value).ConfigureAwait(false);
                        else
                        {
                            foreach (long amount in plan)
                            {
                                write(await Turn(i, amount).ConfigureAwait(false));
                                observe("output");
                            }
                        }
                        host.RetireActor(tenant, child);
                        stopped++;
                    }
                    if (plan is null)
                    {
                        write(value);
                        observe("output");
                    }
                }
                finally
                {
                    for (int i = stopped; i < admitted; i++)
                        host.RetireFaultedActor(tenant, children[i]);
                    // CONTROL order is unspecified. Redeem by child and epoch before
                    // reporting the source's ordered get_done observations.
                    for (int n = 0; n < admitted; n++)
                    {
                        if (!host.TryTakeSupervisorTerminal(tenant, workers, out var notice))
                            throw new InvalidOperationException("missing supervisor terminal");
                        int i = Array.FindIndex(children, 0, admitted, child =>
                            child.Id == notice.ChildId && child.Epoch == notice.ChildEpoch);
                        if (i < 0 || acknowledged[i] ||
                            notice.Outcome != (i < stopped ? SupervisorTerminalKind.Stopped : SupervisorTerminalKind.Faulted))
                            throw new InvalidOperationException("duplicate or stale supervisor terminal");
                        acknowledged[i] = true;
                    }
                }
            }
            finally { host.RetireActor(tenant, workers); }
        }
        finally
        {
            host.BeginShutdown(tenant);
            host.CompleteShutdown(tenant);
            host.Destroy(tenant);
            if (quota.Usage != default || host.ActorHeapReservedBytes != 0)
                throw new InvalidOperationException("actor resource imbalance");
        }
        for (int i = 0; i < count; i++) observe("done");
    }
}
