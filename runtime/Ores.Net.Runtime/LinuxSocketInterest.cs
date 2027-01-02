using System.Runtime.InteropServices;
using System.Net.Sockets;

namespace Ores.Net.Runtime;

/// <summary>The sockets that one readiness reactor waits for, kept in the Linux
/// kernel. A poll then costs what became ready, not what is registered. Every
/// wait is one-shot and level-triggered: it reports the state at the time it is
/// armed, just as Select does. The owner serializes every call except
/// <see cref="Harvest"/>, which only the polling carrier makes.</summary>
internal sealed unsafe partial class LinuxSocketInterest : IDisposable
{
    internal const uint Readable = 0x001, Urgent = 0x002, Writable = 0x004, Failed = 0x008, Hangup = 0x010;
    private const uint OneShot = 1u << 30;
    private const int Add = 1, Modify = 3, CloseOnExec = 0x80000;
    private const int NoEntry = 2, Interrupted = 4, Exists = 17;
    private const ulong WakeTag = ulong.MaxValue;
    private const int MaxEvents = 256;
    // The kernel packs this record on x86 only.
    private static readonly bool Packed = RuntimeInformation.ProcessArchitecture is Architecture.X64 or Architecture.X86;
    private static readonly int EventSize = Packed ? 12 : 16, TagOffset = Packed ? 4 : 8;

    /// <summary>One descriptor number. It gets a new generation when another
    /// socket takes the number, so a late event never reaches the new socket.</summary>
    internal sealed class Entry
    {
        internal WeakReference<SafeSocketHandle>? Owner;
        internal uint Generation;
        internal bool Registered;
        internal uint Armed; // what the kernel will still report once
        internal SocketReadinessReactor.Watch? Read, Write;
    }

    private readonly int _epoll;
    private readonly byte[] _events = GC.AllocateUninitializedArray<byte>(MaxEvents * 16, pinned: true);
    private Entry?[] _entries = new Entry?[64];
    private bool _disposed;

    private LinuxSocketInterest(int epoll) => _epoll = epoll;

    /// <summary>Null where the kernel has no epoll, or when it refuses one.</summary>
    internal static LinuxSocketInterest? TryCreate(Socket wake)
    {
        if (!OperatingSystem.IsLinux()) return null;
        int epoll = EpollCreate(CloseOnExec);
        if (epoll < 0) return null;
        // The wake descriptor stays armed. Its owner drains it.
        if (Control(epoll, Add, (int)wake.SafeHandle.DangerousGetHandle(), Readable, WakeTag) == 0)
            return new LinuxSocketInterest(epoll);
        Close(epoll);
        return null;
    }

    /// <summary>Waits for <paramref name="watch"/>. False if the socket is
    /// closed or the kernel refuses it; nothing is then registered.</summary>
    internal bool TryArm(SocketReadinessReactor.Watch watch)
    {
        SafeSocketHandle handle = watch.Socket!.SafeHandle;
        bool held = false;
        try
        {
            // The number cannot pass to another socket during the call below.
            handle.DangerousAddRef(ref held);
            int descriptor = (int)handle.DangerousGetHandle();
            if (descriptor < 0) return false;
            if (descriptor >= _entries.Length)
                Array.Resize(ref _entries, (int)Math.Max((uint)descriptor + 1, (uint)_entries.Length * 2));
            Entry entry = _entries[descriptor] ??= new Entry();
            if (entry.Owner is null || !entry.Owner.TryGetTarget(out SafeSocketHandle? owner) || !ReferenceEquals(owner, handle))
            {
                // The kernel forgot the earlier socket when it was closed.
                entry.Owner = new WeakReference<SafeSocketHandle>(handle);
                entry.Generation = unchecked(entry.Generation + 1) & 0x7fffffff;
                entry.Registered = false;
                entry.Armed = 0;
                entry.Read = entry.Write = null;
            }
            bool reads = watch.Direction == SelectMode.SelectRead;
            if (reads) entry.Read = watch; else entry.Write = watch;
            if (Arm(descriptor, entry)) { watch.Interest = entry; return true; }
            if (reads) entry.Read = null; else entry.Write = null;
            return false;
        }
        catch (ObjectDisposedException) { return false; }
        finally { if (held) handle.DangerousRelease(); }
    }

    /// <summary>Ends a wait. The kernel may still report it once; that report
    /// finds nobody and is dropped.</summary>
    internal static void Forget(SocketReadinessReactor.Watch watch)
    {
        if (watch.Interest is not { } entry) return;
        watch.Interest = null;
        if (ReferenceEquals(entry.Read, watch)) entry.Read = null;
        if (ReferenceEquals(entry.Write, watch)) entry.Write = null;
    }

    private bool Arm(int descriptor, Entry entry)
    {
        uint wanted = Urgent | (entry.Read is null ? 0 : Readable) | (entry.Write is null ? 0 : Writable);
        if ((entry.Armed & wanted) == wanted) return true;
        ulong tag = ((ulong)entry.Generation << 32) | (uint)descriptor;
        int operation = entry.Registered ? Modify : Add;
        if (Control(_epoll, operation, descriptor, wanted | OneShot, tag) != 0)
        {
            int error = Marshal.GetLastPInvokeError();
            int other = operation == Add && error == Exists ? Modify : operation == Modify && error == NoEntry ? Add : 0;
            if (other == 0 || Control(_epoll, other, descriptor, wanted | OneShot, tag) != 0) return false;
        }
        entry.Registered = true;
        entry.Armed = wanted;
        return true;
    }

    /// <summary>Returns the number of events, or -1 after a real failure.</summary>
    internal int Harvest(int milliseconds)
    {
        fixed (byte* events = _events)
        {
            int count = EpollWait(_epoll, events, MaxEvents, milliseconds);
            return count >= 0 ? count : Marshal.GetLastPInvokeError() == Interrupted ? 0 : -1;
        }
    }

    /// <summary>Event <paramref name="index"/> of the last wait. Null without
    /// <paramref name="wake"/> means that its socket is gone.</summary>
    internal Entry? Event(int index, out uint state, out int descriptor, out bool wake)
    {
        ReadOnlySpan<byte> item = _events.AsSpan(index * EventSize, EventSize);
        state = MemoryMarshal.Read<uint>(item);
        ulong tag = MemoryMarshal.Read<ulong>(item[TagOffset..]);
        descriptor = (int)(uint)tag;
        wake = tag == WakeTag;
        if (wake || (uint)descriptor >= (uint)_entries.Length) return null;
        Entry? entry = _entries[descriptor];
        if (entry is null || entry.Generation != (uint)(tag >> 32)) return null;
        entry.Armed = 0;
        return entry;
    }

    /// <summary>After an event, waits again for the direction that was not ready.</summary>
    internal bool TryRearm(int descriptor, Entry entry) =>
        entry.Read is null && entry.Write is null || Arm(descriptor, entry);

    public void Dispose()
    {
        if (_disposed) return;
        _disposed = true;
        Close(_epoll);
    }

    private static int Control(int epoll, int operation, int descriptor, uint events, ulong tag)
    {
        byte* item = stackalloc byte[16];
        *(uint*)item = events;
        System.Runtime.CompilerServices.Unsafe.WriteUnaligned(item + TagOffset, tag);
        return EpollControl(epoll, operation, descriptor, item);
    }

    [LibraryImport("libc", EntryPoint = "epoll_create1", SetLastError = true)]
    private static partial int EpollCreate(int flags);
    [LibraryImport("libc", EntryPoint = "epoll_ctl", SetLastError = true)]
    private static partial int EpollControl(int epoll, int operation, int descriptor, byte* item);
    [LibraryImport("libc", EntryPoint = "epoll_wait", SetLastError = true)]
    private static partial int EpollWait(int epoll, byte* events, int capacity, int milliseconds);
    [LibraryImport("libc", EntryPoint = "close", SetLastError = true)]
    private static partial int Close(int descriptor);
}
