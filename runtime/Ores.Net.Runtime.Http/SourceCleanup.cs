using Ores.Net.Runtime;

namespace Ores.Net.Runtime.Http;

/// <summary>One `finally` or `defer` of generated code:
/// <code>
/// var c = new SourceCleanup();
/// try { ... }
/// catch (Exception e) when (c.Note(e)) { throw; }
/// finally { if (c.Runs) { c.Enter(); try { ... } catch (Exception e) when (c.Hides(e)) { c.Report(e); } finally { c.Leave(); } } }
/// </code>
/// A `finally` also has <c>catch (Exception e) when (c.Changes(e)) { throw c.Outcome(e); }</c>.</summary>
public struct SourceCleanup
{
    private bool _skipped, _cancelled, _failed, _unwinds, _entered, _priorShielded;
    private CancellationToken _prior;
    private GuestFinally _errors;

    /// <summary>A panic, or a fault of the runtime, which ends an actor in the same way.</summary>
    internal static bool IsPanic(Exception failure) => failure is not (GuestThrowSignal or GuestRaiseSignal or OverflowException or
        DivideByZeroException or OperationCanceledException or SourceActorFailureException);

    /// <summary>Sees what leaves the block, and always lets it pass.</summary>
    public bool Note(Exception failure)
    {
        _cancelled = failure is OperationCanceledException;
        _failed = !_cancelled;
        _skipped = SourceMailActorRef.NotePanic(failure);
        return _errors.Note(failure);
    }

    /// <summary>A panic in an actor skips cleanup. Its memory goes with its actor.</summary>
    public readonly bool Runs => !_skipped;

    /// <summary>From here on a cancellation does not reach this code. Only the
    /// time that a program has to clean up after it was told to stop ends it.</summary>
    public void Enter()
    {
        if (SourceHttpEnvironment.CleanupCancellation is not { } token) return;
        _entered = true;
        _unwinds = _failed && SourceMailActorRef.Unwind(true);
        _prior = SourceHttpEnvironment.TaskCancellation.Value;
        _priorShielded = SourceHttpEnvironment.Cleaning.Value;
        SourceHttpEnvironment.TaskCancellation.Value = token;
        SourceHttpEnvironment.Cleaning.Value = true;
    }

    public readonly void Leave()
    {
        if (!_entered) return;
        if (_unwinds) SourceMailActorRef.Unwind(false);
        SourceHttpEnvironment.TaskCancellation.Value = _prior;
        SourceHttpEnvironment.Cleaning.Value = _priorShielded;
    }

    /// <summary>An error in the cleanup of cancelled code cannot undo the cancellation.</summary>
    public readonly bool Hides(Exception failure) => _cancelled && (GuestResults.IsOrdinary(failure) ||
        failure is GuestPanicSignal && ActorRuntime.CurrentTurn is null);

    /// <summary>Whether the error that leaves a `finally` does not go on as it is.
    /// Inside an actor a second error is a panic.</summary>
    public readonly bool Changes(Exception second) => _errors.Changes(second) || ActorRuntime.CurrentTurn is not null && _errors.Both(second);

    public readonly Exception Outcome(Exception second) => ActorRuntime.CurrentTurn is not null && _errors.Both(second)
        ? GuestResults.Escaped(second) : _errors.Outcome(second);

    public readonly void Report(Exception failure) =>
        SourceHttpEnvironment.ReportLine("cleanup after cancellation failed: " + GuestResults.Caught(failure).Message);
}
