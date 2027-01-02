namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// Actors whose code <see cref="AttoDeployEndpointV1"/> can change. The
/// endpoint owns the socket, the protocol and the receipts, and keeps a
/// request from running twice. A target only knows its actors. Its methods,
/// except <see cref="LoadAsync"/>, are never called at the same time, run on a
/// carrier, and must return soon.
/// </summary>
public interface IAttoDeployTargetV1
{
    /// <summary>Loads exactly the bytes with this lower-case hexadecimal
    /// SHA-256. The result is the target's own handle: the endpoint only
    /// compares it and passes it back. Must not block its caller. Throws
    /// InvalidDataException, or any other exception, if the file is unusable.</summary>
    Task<object> LoadAsync(string path, string sha256);

    /// <summary>Lets go of an image that is neither stable nor the candidate.
    /// False while something still runs it; the endpoint asks again.</summary>
    bool Retire(object image);

    AttoDeployStateV1 State();

    /// <summary>Runs one change, or refuses it without any effect. A change
    /// that needs longer starts here and goes on in <see cref="Tick"/>; until
    /// it has finished, others get <see cref="AttoDeployRouteV1.Busy"/>.</summary>
    AttoDeployOutcomeV1 Run(AttoDeployChangeV1 change, long expectedEpoch);

    /// <summary>Called after each request, and then every
    /// <see cref="AttoDeployEndpointV1.TickMilliseconds"/> for as long as it
    /// returns true. Work that takes time, such as a canary, goes on here. If it
    /// throws, the failure is reported and the endpoint asks again.</summary>
    bool Tick(long milliseconds);
}

/// <summary>A target whose next process can start on a version that this one
/// promoted. The endpoint keeps the version if it has a store.</summary>
public interface IAttoRestartDeployTargetV1 : IAttoDeployTargetV1
{
    /// <summary>Makes a loaded image the stable one, as if it had been promoted.
    /// Called at most once, before there is any actor and before any other change.
    /// False, without any effect, if it does not fit this program.</summary>
    bool TryBegin(object image);

    /// <summary>Whether what its actors save is still there for the next process.
    /// Then the endpoint also records a version before it runs anything, until
    /// that version has left or is the recorded stable one.</summary>
    bool StateOutlivesProcess => false;

    /// <summary>Takes in a loaded image that an earlier process was trying when it
    /// ended, only so that the stable version can go on with what it saved.
    /// Called after <see cref="TryBegin"/>. The image gets no traffic, and
    /// <see cref="IAttoDeployTargetV1.Retire"/> says when it is not needed any more.
    /// False, without any effect, if the stable version cannot go on from it.</summary>
    bool TryTakeBack(object image) => false;
}

/// <summary>A target that knows which code its versions have, so that an operator can
/// compare it with a source. Digests are SHA-256 in lower-case hexadecimal, or null if unknown.</summary>
public interface IAttoCodeDeployTargetV1 : IAttoDeployTargetV1
{
    /// <summary>The code outside the actors. No deploy changes it.</summary>
    string? ProgramCode { get; }
    /// <param name="image">A loaded image, or null for what the process began with.</param>
    string? CodeOf(object? image);
}

/// <summary>What happens to an actor that has not finished its old work when its time to change is over.</summary>
public enum AttoDeployDrainV1
{
    /// <summary>What the program was started with.</summary>
    Default,
    /// <summary>It keeps its old code, its receives and its mail.</summary>
    RollBack,
    /// <summary>Its receives are cancelled, and then it changes. Mail that only the old code can read is lost with the change.</summary>
    Cancel
}

/// <param name="Draining">Members that have not changed yet.</param>
/// <param name="ReceivesCancelled">Since a version was last staged, as <paramref name="MessagesLost"/>.</param>
public sealed record AttoDeployDrainReportV1(int Draining, long ReceivesCancelled, long MessagesLost);

public abstract record AttoDeployChangeV1
{
    private AttoDeployChangeV1() { }
    /// <param name="KeyArgument">0: each actor is chosen by itself. N: actors
    /// with equal values of their Nth start argument move together. A target that
    /// cannot do this answers <see cref="AttoDeployRouteV1.InvalidArgument"/>.</param>
    /// <param name="Drain">For every move of this deploy, also back. A target that
    /// knows no such choice answers the same unless it is the default.</param>
    public sealed record Stage(object Image, ulong KeyArgument = 0, AttoDeployDrainV1 Drain = AttoDeployDrainV1.Default) : AttoDeployChangeV1;
    /// <param name="Bps">The candidate's share of 10,000.</param>
    public sealed record SetTraffic(int Bps) : AttoDeployChangeV1;
    public sealed record Promote : AttoDeployChangeV1;
    public sealed record Abort : AttoDeployChangeV1;
    public sealed record StartCanary(AttoDeployCanaryPolicyV1 Policy) : AttoDeployChangeV1;
    /// <summary>Lets a held canary go on after its step.</summary>
    public sealed record ContinueCanary : AttoDeployChangeV1;
    /// <summary>Always applies, so the expected epoch is not compared.</summary>
    public sealed record CancelCanary : AttoDeployChangeV1;
}

/// <param name="Status">One of <see cref="AttoDeployRouteV1"/>.</param>
/// <param name="Reason">Why it was refused, in one line for the operator.</param>
public readonly record struct AttoDeployOutcomeV1(int Status, int MovedToCandidate = 0, int MovedToStable = 0, string? Reason = null);

/// <param name="StepsBps">The candidate's share in each step: rising, and 10,000 at the end.</param>
/// <param name="Samples">Good messages that the candidate must handle in each step.</param>
/// <param name="Failures">How many failures are allowed in the whole canary.</param>
/// <param name="Held">After each step, wait for <see cref="AttoDeployChangeV1.ContinueCanary"/>.</param>
public sealed record AttoDeployCanaryPolicyV1(IReadOnlyList<int> StepsBps, long Samples, long StepMilliseconds, long Failures, bool Held)
{
    public const int MaximumSteps = 16;
    private const long MaximumStep = 366L * 24 * 3600 * 1000;

    public bool Valid
    {
        get
        {
            long previous = 0;
            foreach (int bps in StepsBps)
            {
                if (!AttoCanaryControlV1.StepValid(previous, bps)) return false;
                previous = bps;
            }
            return StepsBps.Count <= MaximumSteps && previous == AttoDeployRouteV1.Buckets && Samples >= 1 &&
                StepMilliseconds is >= 1 and <= MaximumStep && Failures >= 0;
        }
    }
}

public enum AttoDeployCanaryPhaseV1 { Running, RollingBack, Promoted, RolledBack, Halted }

/// <param name="Step">Counted from 1.</param>
/// <param name="Samples">Good messages in this step.</param>
/// <param name="Waiting">Held, and its step has passed.</param>
public sealed record AttoDeployCanaryV1(AttoDeployCanaryPhaseV1 Phase, int Step, int Steps, long Samples, long Failures, bool Held, bool Waiting);

/// <param name="Stable">The handle of the current image, or null for the version the program was built with.</param>
/// <param name="Candidate">The handle of the staged image, or null if there is none.</param>
/// <param name="StableUnhealthy">Members that should run the stable version and do not, or that failed on it.</param>
/// <param name="Canary">The last canary since the candidate was staged, or null.</param>
/// <param name="KeyArgument">What the candidate was staged with.</param>
/// <param name="Arguments">What starts an actor of the current image, such as <c>customer:String,count:int</c>,
/// with the types <c>int</c>, <c>String</c> and <c>other</c>, or <c>none</c>. Empty if the target does not know.</param>
/// <param name="Drain">What the candidate was staged with.</param>
/// <param name="Drained">Null if this target knows no such choice.</param>
public sealed record AttoDeployStateV1(long Epoch, int CandidateBps, object? Stable, object? Candidate,
    int StableMembers, int CandidateMembers, int StableUnhealthy, int CandidateUnhealthy, AttoDeployCanaryV1? Canary, ulong KeyArgument = 0,
    string Arguments = "", AttoDeployDrainV1 Drain = AttoDeployDrainV1.Default, AttoDeployDrainReportV1? Drained = null);
