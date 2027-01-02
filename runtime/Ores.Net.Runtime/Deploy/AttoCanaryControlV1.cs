namespace Ores.Net.Runtime.Deploy;

/// <summary>
/// .NET host port of atto-common-source stdlib/core/canary_control.atto: the
/// decisions of the automatic canary controller. Pure; no clock, no thread.
/// canary-vectors-v1.txt is normative for <see cref="Decide"/>.
/// </summary>
public static class AttoCanaryControlV1
{
    public const int Hold = 0;
    /// <summary>Next traffic step, or promote after the last one.</summary>
    public const int Advance = 1;
    public const int Rollback = 2;

    /// <summary>
    /// canary_decide. Failure beats success, enough evidence beats the
    /// deadline, and a missed deadline rolls back: missing telemetry is never
    /// read as health. Invalid input rolls back.
    /// </summary>
    public static int Decide(long members, long failures, long maxFailures,
        long samples, long minSamples, long elapsed, long maxElapsed)
    {
        if (members < 0 || failures < 0 || maxFailures < 0 || samples < 0
            || minSamples < 1 || elapsed < 0 || maxElapsed < 1 || failures > maxFailures) return Rollback;
        if (members == 0 || samples >= minSamples) return Advance;
        return elapsed >= maxElapsed ? Rollback : Hold;
    }

    /// <summary>
    /// canary_held_decide. Where <see cref="Decide"/> says Advance, a held canary
    /// waits for its controller. A release that came first wins over the
    /// deadline; a controller that is gone never leaves a candidate half rolled out.
    /// </summary>
    public static int HeldDecide(int action, bool released, long elapsed, long maxElapsed) =>
        action != Advance || released ? action : elapsed >= maxElapsed ? Rollback : Hold;

    /// <summary>canary_step_valid. Start with previous 0; the last step must also be 10000.</summary>
    public static bool StepValid(long previousBps, long nextBps) =>
        previousBps >= 0 && nextBps > previousBps && nextBps <= AttoDeployRouteV1.Buckets;

    /// <summary>canary_admits: may a new message go to this member?</summary>
    public static bool Admits(bool onCandidate, bool fenced, bool stopped, bool memberFailed) =>
        !stopped && (!onCandidate || (!fenced && !memberFailed));
}
