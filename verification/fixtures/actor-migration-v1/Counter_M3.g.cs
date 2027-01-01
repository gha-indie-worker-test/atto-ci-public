// Generated from a verified .atto actor; no runtime code generation.
#pragma warning disable CS1718 // comparing a field with itself is legal AttoLang
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Int64 = Ores.Net.Runtime.StrictSigned64Arithmetic;
namespace Atto.Generated;
public static class Counter_M3
{
    public static readonly ActorCodeGenerationV1 Generation = new(
        ImageId: "9347bdbdc4add2cf961f93ed6e64bd8d5a6a29d62bcafe22ac1c18c5ae9cc800",
        StateDescriptor: "atto.actor.state.v1|Counter|0:sum:int:mut|1:count:int:mut|2:spare:int:mut|",
        LayoutIdentity: "Counter|3:III",
        ProtocolCanonical: "atto.actor.protocol.v1|Counter|on_message(int)->void",
        ControlCanonical: "atto.actor.control.v1|parent=runtime-root|child=Counter|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
        Dispatch: Dispatch,
        Fields: new OresVmHost.ActorStateField[]
        {
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 1L),
        },
        ConstantInitialized: new System.Collections.Generic.HashSet<string> { "sum", "count", "spare" },
        UpgradesFrom: new ActorStateBlockV1[]
        {
            new(new[] { "total", "count", "scratch" }, new[] { "sum", "count", "spare" }, Migrate0),
        },
        DowngradesTo: null);
    private static long Dispatch(OresVmHost.ActorDispatchScope scope)
    {
        long mail = scope.Mail;
        long f0 = scope.ReadInt64(0);
        long f1 = scope.ReadInt64(1);
        long f2 = scope.ReadInt64(2);
        f0 = Int64.Add(f0, mail);
        f1 = Int64.Add(f1, 1L);
        long reply = Int64.Add(Int64.Add(Int64.Mul(f0, 1000L), Int64.Mul(f1, 10L)), f2);
        scope.WriteInt64(0, f0);
        scope.WriteInt64(1, f1);
        return reply;
    }
    private static void Migrate0(System.ReadOnlySpan<long> from, System.Span<long> to)
    {
        long f0 = from[0];
        long f1 = from[1];
        long f2 = from[2];
        to[0] = Int64.Add(f0, Int64.DivTrunc(0L, Int64.Sub(f0, 13L)));
        to[1] = f1;
        to[2] = 1L;
    }
}
