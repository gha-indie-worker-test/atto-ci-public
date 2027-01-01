using System.Diagnostics;
using System.Runtime.ExceptionServices;
using Ores.Net.Runtime.Net;

namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    public const int MaxUdpReceiveCapacity = UdpLoopbackHost.MaxPayload;
    public const int StepBindUdp = 10;
    public const int StepReceiveUdp = 11;
    public const int StepSendUdp = 12;
    public const int StepCloseUdp = 13;
    public const int StepJoinUdp = 14;

    public sealed record UdpReceipt(long Value, int ReadParks, int IoWakes, int TimerParks,
        bool BothFramesRetired, bool SocketClosed);
    public sealed record UdpRun(Task<int> BoundPort, Task<long> ChildDone, Task<UdpReceipt> Completion);

    internal sealed class UdpPair(int peerPort, Action<int>? onBound = null, Action<long>? onChildDone = null)
    {
        private readonly CancellationTokenSource cancellationSource = new();
        private const int Live = 0, Cancelling = 1, Retired = 2;
        private int cancellationState;
        internal readonly TaskCompletionSource<int> BoundPort =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal readonly TaskCompletionSource<long> ChildDone =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal readonly TaskCompletionSource<UdpReceipt> Completion =
            new(TaskCreationOptions.RunContinuationsAsynchronously);
        internal CancellationToken Token => cancellationSource.Token;
        internal CancellationTokenRegistration CancellationWake;
        internal Owner Reader = null!;
        internal Owner Child = null!;
        internal Owner? Joiner;
        internal UdpLoopbackHost? Socket;
        internal CallerUdpSocket? CallerSocket;
        internal UdpLoopbackHost.Packet? Packet;
        internal Exception? Failure;
        internal bool ReaderRetired, ChildRetired, SocketClosed, Finished;
        internal long ChildValue, Value;
        internal int ReadParks, IoWakes;
        internal bool CallerDriven => onBound is not null;

        internal void PublishBound()
        {
            int port = CallerSocket?.LocalPort ?? Socket!.LocalPort;
            if (onBound is null) BoundPort.TrySetResult(port);
            else onBound(port);
        }

        internal void PublishChildDone()
        {
            if (onChildDone is not null)
            {
                if (Failure is null)
                {
                    try { onChildDone(ChildValue); }
                    catch (Exception error) { Failure = error; }
                }
                return;
            }
            if (Failure is { } failure) ChildDone.TrySetException(failure);
            else ChildDone.TrySetResult(ChildValue);
        }

        // Authority is installed by the trusted host, never by frame slots.
        // The socket owns a single ephemeral bind and may reply to one peer.
        internal void Authorize(int port, UdpLoopbackHost.Action action)
        {
            Token.ThrowIfCancellationRequested();
            int permitted = action is UdpLoopbackHost.Action.Bind or UdpLoopbackHost.Action.Local
                ? 0 : peerPort;
            if (port != permitted) throw new UnauthorizedAccessException("UDP endpoint not granted");
        }

        internal void WakeCancelledTimer()
        {
            lock (Gate)
            {
                if (!RemoveSleepLocked(Child)) return;
                EnqueueLocked(Child);
            }
        }

        internal void Cancel()
        {
            if (Interlocked.CompareExchange(ref cancellationState, Cancelling, Live) != Live)
                return;
            try
            {
                cancellationSource.Cancel();
                WakeCancelledTimer();
            }
            finally
            {
                // Physical scope retirement can race the host cancellation
                // callback. The caller that leaves Cancel disposes in that case.
                if (Interlocked.CompareExchange(ref cancellationState, Live, Cancelling) == Retired)
                    cancellationSource.Dispose();
            }
        }

        internal void DisposeCancellation()
        {
            CancellationWake.Unregister();
            if (Interlocked.Exchange(ref cancellationState, Retired) == Live)
                cancellationSource.Dispose();
        }

        internal void CloseSocket()
        {
            CallerSocket?.Dispose();
            CallerSocket = null;
            Socket?.Dispose();
            Socket = null;
            SocketClosed = true;
            Packet = null;
        }
    }

    internal readonly record struct UdpCompletion(UdpLoopbackHost.Packet? Packet,
        ExceptionDispatchInfo? Failure);

    internal enum UdpInterest { None, Read, Write }

    internal sealed class UdpFrame(UdpPair pair, ChannelProgram program, bool producer)
        : PairFrame(program, producer)
    {
        internal readonly UdpPair Pair = pair;
        internal UdpCompletion? CompletedIo;
        internal UdpInterest Interest;
        internal byte[]? ReceiveBuffer;
        internal bool Bound, Received, Sent;
    }

    private static async Task ObserveUdpReceive(Owner owner, ValueTask<UdpLoopbackHost.Packet> operation)
    {
        UdpCompletion result;
        try { result = new(await operation.ConfigureAwait(false), null); }
        catch (Exception error) { result = new(null, ExceptionDispatchInfo.Capture(error)); }
        PublishUdpIo(owner, result);
    }

    private static async Task ObserveUdpSend(Owner owner, ValueTask operation)
    {
        UdpCompletion result;
        try { await operation.ConfigureAwait(false); result = default; }
        catch (Exception error) { result = new(null, ExceptionDispatchInfo.Capture(error)); }
        PublishUdpIo(owner, result);
    }

    private static void PublishUdpIo(Owner owner, UdpCompletion completion)
    {
        // The transport has released its descriptor lease. Only the ready
        // queue has authority to run the saved CIL frame.
        lock (Gate)
        {
            owner.Udp!.CompletedIo = completion;
            EnqueueLocked(owner);
        }
    }

    private static void RunUdpTurn(Owner owner)
    {
        try
        {
            if (!AdvanceUdp(owner)) return;
        }
        catch (Exception error) { owner.Fail(error); }
        RetireUdpTurn(owner);
    }

    private static bool AdvanceUdp(Owner owner)
    {
        var frame = owner.Udp!;
        var pair = frame.Pair;
        if (frame.Interest != UdpInterest.None)
        {
            if (pair.Failure is { } failure) ExceptionDispatchInfo.Throw(failure);
            pair.Token.ThrowIfCancellationRequested();
            pair.IoWakes++;
            if (!TryCallerUdp(owner)) return false;
        }
        if (frame.CompletedIo is { } completion)
        {
            frame.CompletedIo = null;
            if (pair.Failure is { } failure) ExceptionDispatchInfo.Throw(failure);
            completion.Failure?.Throw();
            if (completion.Packet is { } packet)
            {
                pair.Packet = packet;
                frame.Slots[1] = packet.Length;
                frame.Received = true;
            }
            else frame.Sent = true;
            pair.IoWakes++;
        }

        for (;;)
        {
            if (pair.Failure is { } failure) ExceptionDispatchInfo.Throw(failure);
            pair.Token.ThrowIfCancellationRequested();
            switch (owner.Execute(out ulong operand))
            {
                case StepComplete: return true;
                case StepCooperate:
                    lock (Gate) EnqueueLocked(owner);
                    return false;
                case StepSleep when frame.Producer:
                    Park(owner, operand);
                    return false;
                case StepBindUdp when !frame.Producer && !frame.Bound:
                    if (pair.CallerDriven) pair.CallerSocket = CallerUdpSocket.Bind(pair.Authorize);
                    else pair.Socket = UdpLoopbackHost.Bind(0, pair.Authorize);
                    frame.Bound = true;
                    pair.PublishBound();
                    break;
                case StepReceiveUdp when !frame.Producer && !frame.Received && frame.Bound:
                {
                    if (operand is < 1 or > UdpLoopbackHost.MaxPayload)
                        throw new InvalidOperationException("Invalid compiled UDP capacity");
                    if (pair.CallerDriven)
                    {
                        frame.ReceiveBuffer = new byte[(int)operand + 1];
                        frame.Interest = UdpInterest.Read;
                        if (TryCallerUdp(owner)) break;
                        pair.ReadParks++;
                        return false;
                    }
                    var receive = pair.Socket!.ReceiveFromAsync((int)operand, pair.Token);
                    if (!receive.IsCompleted) pair.ReadParks++;
                    _ = ObserveUdpReceive(owner, receive);
                    return false;
                }
                case StepSendUdp when !frame.Producer && !frame.Sent && pair.Packet is { } reply:
                    if (pair.CallerDriven)
                    {
                        frame.Interest = UdpInterest.Write;
                        if (TryCallerUdp(owner)) break;
                        return false;
                    }
                    _ = ObserveUdpSend(owner, pair.Socket!.SendToAsync(reply.SourcePort, reply.CopyBytes(), pair.Token));
                    return false;
                case StepCloseUdp when !frame.Producer && frame.Sent:
                    pair.CloseSocket();
                    break;
                case StepJoinUdp when !frame.Producer:
                    if (!pair.ChildRetired) { pair.Joiner = owner; return false; }
                    frame.Slots[2] = pair.ChildValue;
                    break;
                default:
                    throw new InvalidOperationException("Invalid compiled UDP continuation transition");
            }
        }
    }

    private static bool TryCallerUdp(Owner owner)
    {
        var frame = owner.Udp!;
        var pair = frame.Pair;
        if (frame.Interest == UdpInterest.Read)
        {
            var received = pair.CallerSocket!.TryReceive(frame.ReceiveBuffer!);
            if (received is null)
            {
                currentCaller!.UdpPoller!.Arm(owner);
                return false;
            }
            frame.ReceiveBuffer = null;
            pair.Packet = received;
            frame.Slots[1] = received.Length;
            frame.Received = true;
        }
        else
        {
            var reply = pair.Packet!;
            if (!pair.CallerSocket!.TrySend(reply.SourcePort, reply.Bytes))
            {
                currentCaller!.UdpPoller!.Arm(owner);
                return false;
            }
            frame.Sent = true;
        }
        frame.Interest = UdpInterest.None;
        return true;
    }

    private static void RetireUdpTurn(Owner owner)
    {
        var frame = owner.Udp!;
        var pair = frame.Pair;
        pair.Failure ??= owner.Outcome.Exception?.InnerException;
        if (frame.Producer)
        {
            pair.ChildValue = frame.Slots[0];
            Retire(owner);
            pair.ChildRetired = true;
            pair.PublishChildDone();
            if (pair.Joiner is { } joiner)
            {
                pair.Joiner = null;
                joiner.Udp!.Slots[2] = pair.ChildValue;
                lock (Gate) EnqueueLocked(joiner);
            }
            if (pair.Failure is not null && !pair.ReaderRetired) pair.Cancel();
        }
        else
        {
            // A reader can only become ready after its pending I/O settles.
            frame.CompletedIo = null;
            frame.ReceiveBuffer = null;
            frame.Interest = UdpInterest.None;
            pair.Value = frame.Slots[0];
            try { pair.CloseSocket(); }
            catch (Exception error) { pair.Failure ??= error; }
            Retire(owner);
            pair.ReaderRetired = true;
            if (!pair.ChildRetired)
            {
                pair.Failure ??= new InvalidOperationException("UDP reader retired before joining its child");
                pair.Cancel();
            }
        }
        if (!pair.ReaderRetired || !pair.ChildRetired || pair.Finished) return;
        pair.Finished = true;
        pair.DisposeCancellation();
        if (pair.Failure is { } errorResult)
        {
            if (!pair.CallerDriven)
            {
                pair.BoundPort.TrySetException(errorResult);
                pair.ChildDone.TrySetException(errorResult);
            }
            pair.Completion.TrySetException(errorResult);
        }
        else pair.Completion.TrySetResult(new UdpReceipt(pair.Value, pair.ReadParks, pair.IoWakes,
            pair.Child.TimerHandoffs, pair.Reader.PhysicalDone.IsCompletedSuccessfully &&
            pair.Child.PhysicalDone.IsCompletedSuccessfully, pair.SocketClosed));
    }

    public static UdpRun RunUdp(ChannelProgram program, int peerPort, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(program);
        ValidateCarrierEnvironment();
        if (peerPort is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(peerPort));
        return AdmitUdp(program, new UdpPair(peerPort), cancellationToken);
    }

    public static Task<UdpReceipt> RunUdpOnCaller(ChannelProgram program, int peerPort, TimeSpan timeout,
        Action<int> onBound, Action<long> onChildDone)
    {
        ArgumentNullException.ThrowIfNull(program);
        ArgumentNullException.ThrowIfNull(onBound);
        ArgumentNullException.ThrowIfNull(onChildDone);
        if (peerPort is < 1 or > 65535) throw new ArgumentOutOfRangeException(nameof(peerPort));
        if (timeout <= TimeSpan.Zero) throw new ArgumentOutOfRangeException(nameof(timeout));
        if (!OperatingSystem.IsLinux() && !OperatingSystem.IsMacOS())
            throw new PlatformNotSupportedException("Caller UDP polling requires Linux or macOS");
        return RunOnCaller(() =>
        {
            long ticks = checked((long)RoundUp((UInt128)(ulong)timeout.Ticks *
                (ulong)Stopwatch.Frequency, TimeSpan.TicksPerSecond));
            long deadline = checked(Stopwatch.GetTimestamp() + ticks);
            var pair = new UdpPair(peerPort, onBound, onChildDone);
            try { currentCaller!.UdpPoller = new CallerUdpPoller(pair, deadline); }
            catch { pair.DisposeCancellation(); throw; }
            return AdmitUdp(program, pair, default).Completion;
        });
    }

    private static UdpRun AdmitUdp(ChannelProgram program, UdpPair pair, CancellationToken cancellationToken)
    {
        pair.Reader = new Owner(null, null, null, new UdpFrame(pair, program, false));
        pair.Child = new Owner(null, null, null, new UdpFrame(pair, program, true));
        pair.CancellationWake = cancellationToken.UnsafeRegister(static state => ((UdpPair)state!).Cancel(), pair);
        try { AdmitPair(pair.Reader, pair.Child, startProducer: true); }
        catch { pair.DisposeCancellation(); throw; }
        return new UdpRun(pair.BoundPort.Task, pair.ChildDone.Task, pair.Completion.Task);
    }
}
