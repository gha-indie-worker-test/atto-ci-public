// Generated from a verified .atto actor; no runtime code generation.
#pragma warning disable CS1718 // comparing a field with itself is legal AttoLang
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Int64 = Ores.Net.Runtime.StrictSigned64Arithmetic;
namespace Atto.Generated;
public static class Counter_M2
{
    public static readonly ActorCodeGenerationV1 Generation = new(
        ImageId: "6d4c242060f0812a0535f4a47f42e22593d13d576a5b3c0b6e75705f2adc5169",
        StateDescriptor: "atto.actor.state.v1|Counter|0:average:int:mut|1:sum:int:mut|2:count:int:mut|",
        LayoutIdentity: "Counter|3:III",
        ProtocolCanonical: "atto.actor.protocol.v1|Counter|on_message(int)->void",
        ControlCanonical: "atto.actor.control.v1|parent=runtime-root|child=Counter|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
        Dispatch: Dispatch,
        Fields: new OresVmHost.ActorStateField[]
        {
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
        },
        ConstantInitialized: new System.Collections.Generic.HashSet<string> { "average", "sum", "count" },
        UpgradesFrom: new ActorStateBlockV1[]
        {
            new(new[] { "scratch", "count", "total" }, new[] { "average", "sum", "count" }, Migrate0),
        },
        DowngradesTo: new ActorStateBlockV1[]
        {
            new(new[] { "average", "sum", "count" }, new[] { "count", "scratch", "total" }, Migrate1),
        });
    private static long Dispatch(OresVmHost.ActorDispatchScope scope)
    {
        long mail = scope.Mail;
        long f0 = scope.ReadInt64(0);
        long f1 = scope.ReadInt64(1);
        long f2 = scope.ReadInt64(2);
        f1 = Int64.Add(f1, mail);
        f2 = Int64.Add(f2, 1L);
        long reply = Int64.Add(Int64.Add(Int64.Mul(f1, 1000L), Int64.Mul(f2, 10L)), f0);
        scope.WriteInt64(1, f1);
        scope.WriteInt64(2, f2);
        return reply;
    }
    private static void Migrate0(System.ReadOnlySpan<long> from, System.Span<long> to)
    {
        long f0 = from[0];
        long f1 = from[1];
        long f2 = from[2];
        to[0] = ((f1 == 0L) ? 0L : Int64.DivTrunc(f2, f1));
        to[1] = f2;
        to[2] = f1;
    }
    private static void Migrate1(System.ReadOnlySpan<long> from, System.Span<long> to)
    {
        long f0 = from[0];
        long f1 = from[1];
        long f2 = from[2];
        to[0] = f2;
        to[1] = 5L;
        to[2] = f1;
    }
}
