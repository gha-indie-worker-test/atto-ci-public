using System.Runtime.ExceptionServices;

namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    public const int StepEnterCritical = 20;
    public const int StepLeaveCritical = 21;
    public const int StepStoreCriticalLocal = 22;
    public const int StepJoinCritical = 23;

    public sealed record CriticalReceipt(long Value, int LockParks, int Claims, int Releases,
        int TimerParks, bool BothFramesRetired);
    public sealed record CriticalRun(Task<bool> FirstWait, Task<CriticalReceipt> Completion);

    internal sealed class CriticalScope
    {
        internal Owner Root = null!, Child = null!;
        internal Owner? Holder, Waiter, Joiner;
        internal bool ActiveGuard, Stopped, ChildRetired;
        internal Exception? Failure;
        internal long ChildValue;
        internal int LockParks, Claims, Releases;
        internal readonly TaskCompletionSource<bool> FirstWait =
            new(TaskCreationOptions.RunContinuationsAsynchronously);

        // Gate arbitrates stop, grant and claim. A reserved grant already has
        // one ready ticket. An active guard keeps ownership through unwind.
        internal void StopLocked(Exception? failure)
        {
            Failure ??= failure;
            if (Stopped) return;
            Stopped = true;
            if (!ActiveGuard) Holder = null;
            if (Waiter is { } waiter)
            {
                Waiter = null;
                EnqueueLocked(waiter);
            }
            if (Joiner is { } joiner)
            {
                Joiner = null;
                EnqueueLocked(joiner);
            }
            if (RemoveSleepLocked(Root)) EnqueueLocked(Root);
            if (RemoveSleepLocked(Child)) EnqueueLocked(Child);
        }
    }

    internal sealed class CriticalFrame(CriticalScope scope, ChannelProgram program, bool producer)
        : PairFrame(program, producer)
    {
        internal readonly CriticalScope Scope = scope;
        internal bool PendingGuard, JoinRequested;
        internal int JoinSlot;
    }

    public static CriticalRun RunCritical(ChannelProgram program, CancellationToken cancellation = default)
    {
        ArgumentNullException.ThrowIfNull(program);
        var scope = new CriticalScope();
        scope.Root = new Owner(null, null, null, new CriticalFrame(scope, program, false));
        scope.Child = new Owner(null, null, null, new CriticalFrame(scope, program, true));
        return new CriticalRun(scope.FirstWait.Task, ObserveCritical(scope, cancellation));
    }

    private static async Task<CriticalReceipt> ObserveCritical(CriticalScope scope, CancellationToken cancellation)
    {
        var registration = cancellation.UnsafeRegister(static state =>
        {
            lock (Gate) ((CriticalScope)state!).StopLocked(null);
        }, scope);
        try
        {
            // The frames have independent dispatch claims. They arbitrate
            // only the lexical critical region and structured join.
            AdmitPair(scope.Root, scope.Child, startProducer: true, serialize: false);
            DrainCaller();
            await Task.WhenAll(scope.Root.PhysicalDone, scope.Child.PhysicalDone).ConfigureAwait(false);
        }
        finally
        {
            registration.Unregister();
            scope.FirstWait.TrySetResult(false);
        }
        _ = scope.Root.Outcome.Exception;
        _ = scope.Child.Outcome.Exception;
        if (scope.Failure is { } failure) ExceptionDispatchInfo.Throw(failure);
        long value = await scope.Root.Outcome.ConfigureAwait(false);
        cancellation.ThrowIfCancellationRequested();
        return new CriticalReceipt(value, scope.LockParks, scope.Claims, scope.Releases,
            scope.Root.TimerHandoffs + scope.Child.TimerHandoffs, true);
    }

    private static void RunCriticalTurn(Owner owner)
    {
        try
        {
            if (!AdvanceCritical(owner)) return;
        }
        catch (Exception error)
        {
            owner.Fail(error);
            lock (Gate) owner.Critical!.Scope.StopLocked(error);
        }

        var frame = owner.Critical!;
        var scope = frame.Scope;
        lock (Gate)
        {
            if (owner.Outcome.Exception?.InnerException is { } failure) scope.StopLocked(failure);
            if (frame.Producer)
            {
                scope.ChildValue = frame.Slots[0];
                scope.ChildRetired = true;
                if (scope.Joiner is { } joiner)
                {
                    scope.Joiner = null;
                    EnqueueLocked(joiner);
                }
            }
            Retire(owner);
        }
    }

    private static bool AdvanceCritical(Owner owner)
    {
        var frame = owner.Critical!;
        var scope = frame.Scope;
        bool resumeGuard;
        lock (Gate)
        {
            if (scope.Stopped) { owner.SetCancelled(); return true; }
            resumeGuard = frame.PendingGuard;
            if (resumeGuard) ClaimCriticalLocked(owner, frame);
            if (frame.JoinSlot != 0)
            {
                if (!scope.ChildRetired)
                    throw new InvalidOperationException("Critical join resumed before child retirement");
                frame.Slots[frame.JoinSlot] = scope.ChildValue;
                frame.JoinSlot = 0;
            }
        }
        if (resumeGuard && ExecuteGuard(owner, scope)) return true;

        for (;;)
        {
            lock (Gate)
                if (scope.Stopped) { owner.SetCancelled(); return true; }
            switch (owner.Execute(out ulong operand))
            {
                case StepComplete:
                    return CompleteCritical(owner, frame);
                case StepStoreCriticalLocal:
                    break;
                case StepCooperate:
                    lock (Gate) EnqueueLocked(owner);
                    return false;
                case StepSleep:
                    Park(owner, operand);
                    return false;
                case StepEnterCritical when operand == 0:
                    lock (Gate)
                    {
                        if (scope.Stopped) { owner.SetCancelled(); return true; }
                        if (scope.Holder is not null)
                        {
                            if (scope.Waiter is not null || ReferenceEquals(scope.Holder, owner))
                                throw new InvalidOperationException("Invalid critical waiter");
                            frame.PendingGuard = true;
                            scope.Waiter = owner;
                            scope.LockParks++;
                            scope.FirstWait.TrySetResult(true);
                            return false;
                        }
                        scope.Holder = owner;
                        ClaimCriticalLocked(owner, frame);
                    }
                    if (ExecuteGuard(owner, scope)) return true;
                    break;
                case StepJoinCritical when !frame.Producer && operand > 0 && operand < (ulong)frame.Slots.Length:
                    lock (Gate)
                    {
                        if (scope.Stopped) { owner.SetCancelled(); return true; }
                        if (frame.JoinRequested)
                            throw new InvalidOperationException("Critical child joined twice");
                        frame.JoinRequested = true;
                        if (scope.ChildRetired) frame.Slots[(int)operand] = scope.ChildValue;
                        else
                        {
                            scope.Joiner = owner;
                            frame.JoinSlot = (int)operand;
                            return false;
                        }
                    }
                    break;
                default:
                    throw new InvalidOperationException("Invalid compiled critical frame transition");
            }
        }
    }

    private static void ClaimCriticalLocked(Owner owner, CriticalFrame frame)
    {
        var scope = frame.Scope;
        if (!ReferenceEquals(scope.Holder, owner) || scope.ActiveGuard)
            throw new InvalidOperationException("Critical continuation did not own its grant");
        frame.PendingGuard = false;
        scope.ActiveGuard = true;
        scope.Claims++;
    }

    private static bool CompleteCritical(Owner owner, CriticalFrame frame)
    {
        if (owner.Outcome.IsCompletedSuccessfully && !frame.Producer && !frame.JoinRequested)
            throw new InvalidOperationException("Critical root returned before joining its child");
        return true;
    }

    private static bool ExecuteGuard(Owner owner, CriticalScope scope)
    {
        try
        {
            return owner.Execute(out _) switch
            {
                StepComplete => CompleteCritical(owner, owner.Critical!),
                StepLeaveCritical => false,
                _ => throw new InvalidOperationException("Guarded CIL attempted to suspend or escape")
            };
        }
        catch (Exception error)
        {
            owner.Fail(error);
            lock (Gate) scope.StopLocked(error);
            return true;
        }
        finally
        {
            lock (Gate)
            {
                // Observe a trap before granting another frame. Cancellation
                // can seal the scope but cannot revoke this active guard.
                if (owner.Outcome.Exception?.InnerException is { } failure) scope.StopLocked(failure);
                scope.ActiveGuard = false;
                scope.Holder = null;
                scope.Releases++;
                if (scope.Waiter is { } waiter)
                {
                    scope.Waiter = null;
                    scope.Holder = waiter;
                    EnqueueLocked(waiter);
                }
            }
        }
    }
}
