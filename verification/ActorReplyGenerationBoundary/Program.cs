using Ores.Net.Runtime;
using System.Reflection;
using Slots = Ores.Net.Runtime.ActorTypedReplySlots<long>;

static void Check(bool condition, string why)
{
    if (!condition) throw new Exception(why);
}

ActorTypedReplySlotsSelfTest.Run();
// CLR-only test harness: seed the private counter while registry is empty and
// single-threaded. The production API has no counter-reset or minting hook.
using var registry = new Slots(2, 1);
var caller = registry.CreateEndpoint(Slots.EndpointRole.Actor);
var callee = registry.CreateEndpoint(Slots.EndpointRole.Actor);
var field = typeof(Slots).GetField("_generation", BindingFlags.Instance | BindingFlags.NonPublic)
    ?? throw new Exception("generation field missing");
var generations = (uint[])(field.GetValue(registry) ?? throw new Exception("counter missing"));
Check(registry.PendingCount == 0, "seed requires quiescence");
generations[0] = uint.MaxValue - 1;
generations[1] = uint.MaxValue - 1;

var last = registry.Reserve(caller, callee, Slots.ReplyMode.Unary);
Check(last.LocalHandle == 0xffffffff00000001UL, "last generation at slot zero");
Check(registry.Cancel(last, caller), "cancel final identity");
var other = registry.Reserve(caller, callee, Slots.ReplyMode.Stream);
Check(other.LocalHandle == 0xffffffff00000002UL, "skip permanently exhausted slot");
Check(registry.TryWrite(last, callee, 99) == Slots.WriteState.Stale, "old lease cannot write");
Check(!registry.Cancel(last, caller), "old lease cannot cancel new slot");
Check(registry.TryWrite(other, callee, 7) == Slots.WriteState.Written, "fresh slot live");
Check(registry.TryCloseStream(other, callee) == Slots.WriteState.Written, "fresh slot close");
Check(registry.Poll(other, caller).Value == 7, "accepted item drains");
Check(registry.Poll(other, caller).State == Slots.ReadState.End, "terminal EOF");
Check(registry.PendingCount == 0, "no pending obligation");
for (int i = 0; i < 8; i++)
{
    bool rejected = false;
    try { registry.Reserve(caller, callee, Slots.ReplyMode.Unary); }
    catch (InvalidOperationException) { rejected = true; }
    Check(rejected, "exhausted registry refuses repeated allocation");
    Check(registry.PendingCount == 0, "failed allocation leaves ledger empty");
    Check(generations[0] == uint.MaxValue && generations[1] == uint.MaxValue, "no wrap");
}
Console.WriteLine("PASS packed reply generation exhaustion; HOST_ONLY; GUEST_NOT_EXECUTED");
