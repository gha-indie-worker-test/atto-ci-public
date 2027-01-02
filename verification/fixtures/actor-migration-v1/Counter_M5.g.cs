// Generated from a verified .atto actor; no runtime code generation.
#pragma warning disable CS1718 // comparing a field with itself is legal AttoLang
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
using Int64 = Ores.Net.Runtime.StrictSigned64Arithmetic;
namespace Atto.Generated;
public static class Counter_M5
{
    public static readonly ActorCodeGenerationV1 Generation = new(
        ImageId: "79339ff4234e06c1342d7f1175760e82cf127be6b5551fbc6693f2e3867ae4a3",
        StateDescriptor: "atto.actor.state.v1|Counter|0:total:int:mut|1:count:int:mut|2:origin:int:mut|",
        LayoutIdentity: "Counter|3:III",
        ProtocolCanonical: "atto.actor.protocol.v1|Counter|on_message(int)->void",
        ControlCanonical: "atto.actor.control.v1|parent=runtime-root|child=Counter|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
        Dispatch: Dispatch,
        Fields: new OresVmHost.ActorStateField[]
        {
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 0L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 100L),
        },
        ConstantInitialized: new System.Collections.Generic.HashSet<string> { "total", "count" },
        UpgradesFrom: new ActorStateBlockV1[]
        {
            new(new[] { "total", "count", "scratch" }, new[] { "total", "count", "origin" }, Migrate0),
            new(new[] { "average", "sum", "count" }, new[] { "total", "count", "origin" }, Migrate1),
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
        to[0] = f0;
        to[1] = f1;
        to[2] = f2;
    }
    private static void Migrate1(System.ReadOnlySpan<long> from, System.Span<long> to)
    {
        long f0 = from[0];
        long f1 = from[1];
        long f2 = from[2];
        to[0] = f1;
        to[1] = f2;
        to[2] = Int64.Sub(0L, f0);
    }
}
