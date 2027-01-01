// Generated from verified isolated actor IR; no runtime code generation.
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
namespace Atto.Generated;
public static class Counter_V3
{
    public static readonly ActorCodeGenerationV1 Generation = new(
        ImageId: "cf2bd585a23b452f7ddc9870105bba983ab1bdd6fb6c1b65289a4b30098ddbd0",
        StateDescriptor: "atto.actor.state.v1|Counter|0:count:int:mut|1:steps:int:mut|",
        LayoutIdentity: "Counter|2:II",
        ProtocolCanonical: "atto.actor.protocol.v1|Counter|on_message()->int",
        ControlCanonical: "atto.actor.control.v1|parent=runtime-root|child=Counter|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
        Dispatch: Dispatch,
        Fields: new OresVmHost.ActorStateField[]
        {
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 999L),
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 1000L),
        },
        ConstantInitialized: new System.Collections.Generic.HashSet<string> { "count", "steps" });
    private static long Dispatch(OresVmHost.ActorDispatchScope scope)
    {
        return scope.AddInt64(0, 1L);
    }
}
