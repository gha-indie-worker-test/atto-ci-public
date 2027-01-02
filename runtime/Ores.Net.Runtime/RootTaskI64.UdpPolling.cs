using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;

namespace Ores.Net.Runtime;

public static partial class RootTaskI64
{
    // The closed UDP profile has one socket owner. This poller borrows its
    // descriptor until readiness is published and never dispatches guest code.
    private sealed partial class CallerUdpPoller : IDisposable
    {
        private const short Readable = 1, Writable = 4;
        private const int Interrupted = 4;
        private readonly UdpPair pair;
        private readonly long deadline;
        private readonly AnonymousPipeServerStream wakeReader;
        private readonly AnonymousPipeClientStream wakeWriter;
        private readonly int wakeDescriptor;
        private Owner? pending;
        private bool wakePending; // Gate

        internal CallerUdpPoller(UdpPair pair, long deadline)
        {
            this.pair = pair;
            this.deadline = deadline;
            wakeReader = new AnonymousPipeServerStream(PipeDirection.In);
            try
            {
                wakeDescriptor = wakeReader.SafePipeHandle.DangerousGetHandle().ToInt32();
                wakeWriter = new AnonymousPipeClientStream(PipeDirection.Out, wakeReader.ClientSafePipeHandle);
            }
            catch
            {
                wakeReader.Dispose();
                throw;
            }
        }

        internal void SignalLocked()
        {
            // One byte can be outstanding. The reader clears the token
            // under Gate, so publication racing poll entry stays visible.
            if (wakePending) return;
            wakeWriter.WriteByte(1);
            wakePending = true;
        }

        internal void Arm(Owner owner)
        {
            if (pending is not null || owner.Udp!.Pair != pair)
                throw new InvalidOperationException("Caller UDP registration already in use");
            pending = owner;
        }

        internal unsafe void Poll(int timeout)
        {
            if (!pair.Finished && !pair.Token.IsCancellationRequested)
            {
                long now = Stopwatch.GetTimestamp();
                if (now >= deadline) pair.Cancel();
                else
                {
                    int remaining = DelayMilliseconds(deadline, now);
                    if (timeout == Timeout.Infinite || remaining < timeout)
                        timeout = remaining;
                }
            }
            if (timeout == 0 && pending is null) return;
            if (pending is not null && pair.Token.IsCancellationRequested)
            {
                PublishReady();
                return;
            }

            PollFd* fds = stackalloc PollFd[2];
            fds[0] = new PollFd { Descriptor = wakeDescriptor, Events = Readable };
            uint count = 1;
            if (pending?.Udp is { } frame)
            {
                fds[1] = new PollFd
                {
                    Descriptor = pair.CallerSocket!.Descriptor,
                    Events = frame.Interest == UdpInterest.Read ? Readable : Writable
                };
                count++;
            }
            int status = OperatingSystem.IsMacOS() ? PollMac(fds, count, timeout)
                : PollLinux(fds, count, timeout);
            if (status < 0)
            {
                int error = Marshal.GetLastPInvokeError();
                if (error == Interrupted) return;
                pair.Failure ??= new IOException($"Caller UDP poll failed with errno {error}");
                pair.Cancel();
                if (pending is not null) PublishReady();
                return;
            }
            if (fds[0].Ready != 0)
            {
                lock (Gate)
                {
                    wakeReader.ReadByte();
                    wakePending = false;
                }
            }
            if (!pair.Finished && Stopwatch.GetTimestamp() >= deadline) pair.Cancel();
            if (count == 2 && (fds[1].Ready != 0 || pair.Token.IsCancellationRequested))
                PublishReady();
        }

        private void PublishReady()
        {
            Owner owner = pending!;
            pending = null;
            lock (Gate) EnqueueLocked(owner);
        }

        public void Dispose()
        {
            wakeWriter.Dispose();
            wakeReader.Dispose();
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct PollFd
        {
            internal int Descriptor;
            internal short Events;
            internal short Ready;
        }

        [LibraryImport("libc", EntryPoint = "poll", SetLastError = true)]
        private static unsafe partial int PollLinux(PollFd* fds, nuint count, int timeout);

        [LibraryImport("libc", EntryPoint = "poll", SetLastError = true)]
        private static unsafe partial int PollMac(PollFd* fds, uint count, int timeout);
    }
}
