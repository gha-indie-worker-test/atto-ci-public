// Generated from verified isolated actor IR; no runtime code generation.
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
namespace Atto.Generated;
public static class Counter_V2
{
    public static readonly ActorCodeGenerationV1 Generation = new(
        ImageId: "055ca38fb6fac1fd85524f8f2d564c9f68893376e005af9b02e10cd5308676c2",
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
        return scope.AddInt64(1, 1L);
    }
}
