using Ores.Net.Runtime;

static void Check(bool b) { if (!b) throw new Exception("check failed"); }
static async Task Denied(ValueTask<IntervalRelease> p, string code)
{
    try { await p; } catch (InvalidOperationException e) when (e.Message == code) { return; }
    throw new Exception("expected " + code);
}
long now = 5, deadline = -1;
TaskCompletionSource gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
var interval = new PhaseLockedInterval(10, () => now, (d, token) =>
{
    deadline = d;
    return new ValueTask(gate.Task.WaitAsync(token));
});
var first = interval.NextAsync();
Check(deadline == 15);
await Denied(interval.NextAsync(), "IntervalBusy");
now = 15; gate.SetResult();
Check(await first == new IntervalRelease(1,0,15));
gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
now = 39;
var late = interval.NextAsync();
Check(deadline == 35);
now = 45; gate.SetResult();
Check(await late == new IntervalRelease(4,2,45));
gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
var next = interval.NextAsync();
Check(deadline == 55);
now = 55; gate.SetResult();
Check(await next == new IntervalRelease(5,0,55));
now = 54; await Denied(interval.NextAsync(), "ClockWentBackwards");
Check(interval.LastIndex == 5);
now = 55; gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
using var c = new CancellationTokenSource();
var cancelled = interval.NextAsync(c.Token);
c.Cancel();
try { await cancelled; throw new Exception("expected cancellation"); }
catch (OperationCanceledException) { }
Check(interval.LastIndex == 5);
gate = new(TaskCreationOptions.RunContinuationsAsynchronously);
var early = interval.NextAsync();
Check(deadline == 65);
now = 64; gate.SetResult(); await Denied(early, "EarlyIntervalReceipt");
Check(interval.LastIndex == 5);
var overflow = new PhaseLockedInterval(6, () => long.MaxValue-5,
    (_,_) => throw new Exception("must not arm"));
await Denied(overflow.NextAsync(), "IntervalOverflow");
Check(overflow.LastIndex == 0);
Console.WriteLine("PHASE_LOCKED_INTERVAL_PASS releases=3 denials=4 cancellations=1");
