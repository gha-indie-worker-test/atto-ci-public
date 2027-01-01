using System;
namespace Ores.Net.Runtime;
// Trusted serialized host owner, not guest capability authority. Each physical
// lane is visited once, including when two logical endpoints alias stderr.
public sealed class BufferedStdioOutputs
{
    public enum Endpoint { Out, Err, Meta }
    private readonly BufferedStdioAdmission stdout, stderr;
    private readonly BufferedStdioAdmission? metadata;
    public BufferedStdioOutputs(bool dedicated = false, int records=1024, int bytes=4194304,
        int waiters=64, int pending=1048576)
    {
        stdout=new(records,bytes,waiters,pending);
        stderr=new(records,bytes,waiters,pending);
        metadata=dedicated?new(records,bytes,waiters,pending):null;
    }
    public bool Dedicated => metadata is not null;
    public BufferedStdioAdmission Queue(Endpoint endpoint) => endpoint switch {
        Endpoint.Out=>stdout, Endpoint.Err=>stderr, Endpoint.Meta=>metadata??stderr,
        _=>throw new ArgumentOutOfRangeException(nameof(endpoint))
    };
    public void EachPhysical(Action<BufferedStdioAdmission> action)
    {
        ArgumentNullException.ThrowIfNull(action);
        action(stdout);action(stderr);if(metadata is not null)action(metadata);
    }
    public void Seal()=>EachPhysical(q=>q.Seal());
    public void Abort()=>EachPhysical(q=>q.Abort());
}
