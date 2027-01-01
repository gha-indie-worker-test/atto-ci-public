// Verified two-external-await frame; scalar PC and live values in actor-native slots.
#nullable enable
using Ores.Net.Runtime;
using System.Threading.Tasks;
namespace Oreslang.Generated;
internal sealed class AwaitActor_TwoExternalAwaitCounter
{
    internal const string Layout = "TwoExternalAwaitCounter|1:I";
    internal static OresVmHost.ActorTicket Create(OresVmHost host,
        OresVmHost.IsolateHandle isolate, ulong id, bool serial)
    {
        var actor = host.RegisterActor(isolate, id, serial);
        try {
            host.ConfigureNamedActorState(isolate, actor, "TwoExternalAwaitCounter", Layout,
                new[] { new OresVmHost.ActorStateField(OresVmHost.ActorStateScalarKind.Int64, 0L) });
            return actor;
        } catch { host.RetireActor(isolate, actor); throw; }
    }
    private long _incoming;
    private readonly Task<long> _firstPending, _secondPending;
    private bool _started;
    internal long? Result { get; private set; }
    internal AwaitActor_TwoExternalAwaitCounter(long incoming, Task<long> first, Task<long> second)
    {
        _incoming = incoming;
        _firstPending = first ?? throw new System.ArgumentNullException(nameof(first));
        _secondPending = second ?? throw new System.ArgumentNullException(nameof(second));
        if (ReferenceEquals(first, second))
            throw new System.ArgumentException("future owners must be distinct");
    }
    internal OresVmHost.ActorPumpStep Start_add(OresVmHost.ActorDispatchScope scope)
    {
        if (_started) throw new System.InvalidOperationException("stale start");
        _started = true;
        scope.InitializeScalarContinuation(_incoming);
        _incoming = 0;
        return new OresVmHost.ActorPumpStep(_firstPending, ResumeFirst, ObserveFaultInSegment: true);
    }
    private OresVmHost.ActorPumpStep? ResumeFirst(OresVmHost.ActorDispatchScope scope)
    {
        if (scope.ReadScalarContinuation(0) != 1 || !_firstPending.IsCompleted)
            throw new System.InvalidOperationException("stale or non-ready first resume");
        scope.WriteScalarContinuation(2, _firstPending.GetAwaiter().GetResult());
        scope.WriteScalarContinuation(0, 2);
        return new OresVmHost.ActorPumpStep(_secondPending, ResumeSecond, ObserveFaultInSegment: true);
    }
    private OresVmHost.ActorPumpStep? ResumeSecond(OresVmHost.ActorDispatchScope scope)
    {
        if (scope.ReadScalarContinuation(0) != 2 || !_secondPending.IsCompleted)
            throw new System.InvalidOperationException("stale or non-ready second resume");
        long second = _secondPending.GetAwaiter().GetResult();
        long delta = checked(checked(scope.ReadScalarContinuation(1) + scope.ReadScalarContinuation(2)) + second);
        scope.WriteScalarContinuation(0, 3);
        Result = scope.AddInt64(0, delta);
        return null;
    }
}
