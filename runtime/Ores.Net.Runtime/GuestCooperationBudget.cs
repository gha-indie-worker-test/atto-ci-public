namespace Ores.Net.Runtime;

/// <summary>
/// Host-owned metering primitive for future compiler-injected AttoLang CFG
/// backedges. This alone does not instrument arbitrary managed code, provide
/// guest actor execution, or constitute a tenant sandbox.
/// </summary>
public sealed class GuestCooperationBudget
{
    public const int PollInterval = 128;
    public const ulong MaxLogicalFuel = 100_000_000UL;
    // No generated charge may skip more than one sampling boundary.
    public const ulong MaxBlockWeight = 128UL;
    public const ulong DispatchWorkLimit = 512UL;
    public enum Admission { Continue, Poll, DispatchFull }

    private ulong _remainingFuel;
    private uint _ticks;
    private ulong _dispatchTicks;
    private ulong _dispatchWork;

    public GuestCooperationBudget(ulong logicalFuel)
    {
        if (logicalFuel == 0 || logicalFuel > MaxLogicalFuel)
            throw new ArgumentOutOfRangeException(nameof(logicalFuel));
        _remainingFuel = logicalFuel;
    }

    public ulong RemainingFuel => _remainingFuel;
    public ulong BackedgesThisDispatch => _dispatchTicks;

    // Reset only dispatch fairness; never restart the poll phase or fuel.
    // Otherwise repeated 127-step resumes could avoid every cold check.
    public void BeginDispatch() { _dispatchTicks = 0; _dispatchWork = 0; }

    // Hot path: no clock, timer, task await, allocation or scheduler callback.
    // Must be emitted after committing loop-carried state. Returning true only
    // authorizes a slow poll, never suspension under critical/borrow guards.
    public bool ChargeBackedge(ulong weight = 1)
    {
        bool due = ChargeOperation(weight);
        _dispatchTicks++;
        return due;
    }

    // Function/recursive entry can return a checkpoint ticket, but cannot
    // suspend a synchronous native stack or a protected critical scope.
    public bool ChargeOperation(ulong weight)
    {
        if (weight == 0 || weight > MaxBlockWeight)
            throw new ArgumentOutOfRangeException(nameof(weight));
        if (weight > _remainingFuel)
            throw new InvalidOperationException("logical guest fuel exhausted");
        _remainingFuel -= weight;
        _dispatchWork += weight; // bounded by lifetime fuel
        ulong total = _ticks + weight;
        _ticks = (uint)(total & ((ulong)PollInterval - 1UL));
        return total >= PollInterval;
    }

    // Pre-work admission, matching Forge. Observational ChargeOperation
    // remains soft-fairness for existing callers. This API does not itself
    // park or prove a continuation; the caller must handle DispatchFull.
    public Admission AdmitOperation(ulong weight)
    {
        if (weight == 0 || weight > MaxBlockWeight)
            throw new ArgumentOutOfRangeException(nameof(weight));
        if (weight > _remainingFuel)
            throw new InvalidOperationException("logical guest fuel exhausted");
        if (_dispatchWork >= DispatchWorkLimit || weight > DispatchWorkLimit - _dispatchWork)
            return Admission.DispatchFull;
        return ChargeOperation(weight) ? Admission.Poll : Admission.Continue;
    }
}
