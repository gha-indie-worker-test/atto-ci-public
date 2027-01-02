using System.Runtime.InteropServices;

namespace Atto.Net.Tenancy;

/// <summary>
/// What one tenant may use. Start from <see cref="TenantVMHost.DefaultLimits"/>. A tenant at a limit gets the status that is
/// named with it. Zero is refused, except where it has a meaning below.
/// </summary>
[StructLayout(LayoutKind.Sequential)] // AttoVmCOpenOptions
public readonly record struct TenantLimits
{
    /// <summary>Memory of all its actors: <see cref="TenantVMStatus.HeapBudget"/>.</summary>
    public ulong HeapBytes { get; init; }
    /// <summary>Memory of this process that its waiting messages may hold: <see cref="TenantVMStatus.Busy"/>.</summary>
    public ulong MaxQueuedBytes { get; init; }
    /// <summary>Turn time over its whole life, 0 for no limit. Then it ends, with <see cref="TenantVMEnd.CpuBudget"/>.</summary>
    public ulong CpuBudgetMs { get; init; }
    /// <summary>Alive at once: <see cref="TenantVMStatus.ActorQuota"/>.</summary>
    public uint MaxActors { get; init; }
    /// <summary>Messages that wait for one actor: <see cref="TenantVMStatus.MailboxFull"/>.</summary>
    public uint MailboxCapacity { get; init; }
    /// <summary>Messages that wait in the whole tenant: <see cref="TenantVMStatus.Busy"/>.</summary>
    public uint MaxInflight { get; init; }
    /// <summary>Threads that it can hold at once. More turns wait.</summary>
    public uint MaxParallelTurns { get; init; }
    /// <summary>One message: <see cref="TenantVMStatus.PayloadTooLarge"/>.</summary>
    public uint MaxPayloadBytes { get; init; }
    /// <summary>One reply: <see cref="TenantVMStatus.ReplyTooLarge"/>.</summary>
    public uint MaxReplyBytes { get; init; }
    /// <summary>CPU time of one turn.</summary>
    public uint TurnDeadlineMs { get; init; }
    /// <summary>Restarts of one actor within the window, 0 for none. Then it ends: <see cref="TenantVMStatus.ActorTerminated"/>.</summary>
    public uint RestartBudget { get; init; }
    public uint RestartWindowMs { get; init; }
    /// <summary>The wait before its next turn, which doubles with each failure in the window. 0 for none.</summary>
    public uint RestartBackoffMs { get; init; }
    /// <summary>
    /// Stack of one turn, so that an actor runs out at the same depth on every host. Then the turn fails and the actor
    /// restarts. Calls into the host are included and reserve 256 KiB. From 320 KiB to somewhat less than 8 MiB, or 0 for
    /// all that a thread has.
    /// </summary>
    public uint ActorStackBytes { get; init; }
#pragma warning disable CS0169, CS0414, IDE0051 // the core reads these, and refuses anything but 0
    private readonly uint _reserved0;
    private readonly ulong _reserved1, _reserved2, _reserved3;
#pragma warning restore CS0169, CS0414, IDE0051
}

/// <summary>
/// What one tenant has used. The first six only grow. After the tenant has ended they are final, and the others are 0.
/// </summary>
[StructLayout(LayoutKind.Sequential)] // OresVmCUsage
public readonly record struct TenantUsage
{
    public ulong Turns { get; init; }
    /// <summary>How long its turns held a thread. This is elapsed time, so it includes waiting for a busy CPU.</summary>
    public ulong TurnNanoseconds { get; init; }
    public ulong ActorRestarts { get; init; }
    /// <summary>Actors that spent their restart budget.</summary>
    public ulong ActorsTerminated { get; init; }
    /// <summary>Messages that a restart lost where no caller could be told.</summary>
    public ulong MailLost { get; init; }
    /// <summary>Messages that waited for an actor that was terminated.</summary>
    public ulong MailAbandoned { get; init; }
    /// <summary>Memory taken from the system at this moment.</summary>
    public ulong CommittedBytes { get; init; }
    /// <summary>The part of it that was given to actors.</summary>
    public ulong UsedBytes { get; init; }
    public ulong LiveActors { get; init; }
    public ulong WaitingMessages { get; init; }
}
