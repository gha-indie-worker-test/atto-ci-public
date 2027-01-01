// Generated from verified isolated actor IR; no runtime code generation.
using Ores.Net.Runtime;
using Ores.Net.Runtime.Deploy;
namespace Atto.Generated;
public static class Counter_V1
{
    public static readonly ActorCodeGenerationV1 Generation = new(
        ImageId: "8c09ad30511c8ce2404c3e0a750d42efa1d69e5e1ec852bf0ee2ff2ab47da08a",
        StateDescriptor: "atto.actor.state.v1|Counter|0:count:int:mut|",
        LayoutIdentity: "Counter|1:I",
        ProtocolCanonical: "atto.actor.protocol.v1|Counter|on_message()->int",
        ControlCanonical: "atto.actor.control.v1|parent=runtime-root|child=Counter|emits=ready,stopped,panic|accepts=init,stop|restart=new-incarnation",
        Dispatch: Dispatch,
        Fields: new OresVmHost.ActorStateField[]
        {
            new(OresVmHost.ActorStateScalarKind.Int64, Int64Default: 5L),
        },
        ConstantInitialized: new System.Collections.Generic.HashSet<string> { "count" });
    private static long Dispatch(OresVmHost.ActorDispatchScope scope)
    {
        return scope.AddInt64(0, 1L);
    }
}
