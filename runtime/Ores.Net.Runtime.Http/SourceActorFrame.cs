using System.Buffers;
using System.Buffers.Binary;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;

namespace Ores.Net.Runtime.Http;

/// <summary>An enum value that is only a number.</summary>
public interface ISourceFrameTag<TSelf> : ISourceMessageValue where TSelf : ISourceFrameTag<TSelf>
{
    SourceMessageCodec ISourceMessageValue.Codec => SourceTagCodec<TSelf>.Instance;
    long Tag { get; }
    /// <summary>The name and full definition. Equal definitions store equal values.</summary>
    static virtual string Definition => "";
    static abstract TSelf FromTag(long tag);
}

/// <summary>An enum value that carries fields, or a class value whose fields
/// can all be written as text.</summary>
public interface ISourceFrameCells<TSelf> : ISourceMessageValue where TSelf : ISourceFrameCells<TSelf>
{
    SourceMessageCodec ISourceMessageValue.Codec => SourceCellsCodec<TSelf>.Instance;
    string Encode();
    /// <summary>The name and full definition. Equal definitions store equal values.</summary>
    static virtual string Definition => "";
    static abstract TSelf Decode(string cells);
}

/// <summary>Await in a general actor. Generated code writes
/// <code>(await SourceActorFrame.Save(task).Put(ref a).Put(ref b)).Take(ref a).Take(ref b).Done()</code>
/// with the Put and Take steps in helpers of its own.
/// If the task is not finished, Put moves each live value into the actor's own
/// heap and clears the C# variable, so a suspended receive keeps no guest value
/// on the .NET heap. Take moves them back, and Done returns the result or
/// rethrows. An await that the source wrote ends a step of the receive, even
/// when the work had already finished. Outside an actor, or when nothing suspends, it is a plain await.
/// Each step passes on one reference only, as a plain await does: every byte
/// here is paid once per nested call on the machine stack.</summary>
public static class SourceActorFrame
{
    public static SourceSaving<bool> Save(Task task) => new(Open(task, null, false));
    public static SourceSaving<T> Save<T>(Task<T> task) => new(Open(task, null, false));

    /// <summary>Waits for output that the source did not await.</summary>
    public static SourceSaving<bool> SaveOutput(Task task, SourceHttpMail? mail) => new(Open(task, mail, true));
    public static SourceSaving<T> SaveOutput<T>(Task<T> task, SourceHttpMail? mail) => new(Open(task, mail, true));

    // The place of a wait is the task itself when there is nothing to save,
    // the running actor while values are collected, and then their block.
    private static object Open(Task task, SourceHttpMail? mail, bool output)
    {
        ArgumentNullException.ThrowIfNull(task);
        if (task.IsCompleted)
        {
            if (!output) SourceMailActorRef.CommitStep(task);
            return task;
        }
        if (mail is not null) return new MailWait(task, mail);
        return SourceMailActorRef.Running?.OpenFrame(task, output) ?? (object)task;
    }

    private sealed record MailWait(Task Task, SourceHttpMail Mail);

    internal static Task TaskOf(object place) => place switch
    {
        Task task => task,
        SourceFrameBlock block => block.Task!,
        _ => ((MailWait)place).Task
    };

    internal static void Schedule(object place, Action continuation)
    {
        if (place is MailWait wait) { wait.Mail.ScheduleAwait(wait.Task, continuation); return; }
        if (place is SourceFrameBlock { Output: true })
        {
            SourceMailActorRef.HoldCurrentTurn(TaskOf(place), continuation);
            return;
        }
        TaskOf(place).GetAwaiter().UnsafeOnCompleted(continuation);
    }

    internal static TResult Finish<TResult>(object place)
    {
        Task task = TaskOf(place);
        if (place is SourceFrameBlock block)
        {
            bool output = block.Output;
            block.Release();
            // The work may have finished before the receive could pause.
            if (!output) SourceMailActorRef.CommitStep(task);
        }
        if (task is Task<TResult> result) return GuestAwaitResults.ReadCompleted(result);
        GuestAwaitResults.ObserveCompleted(task);
        return default!;
    }
}

/// <summary>Part of one allocation in an actor's heap that holds the values of
/// one suspension. The object is reused with its memory.</summary>
internal sealed class SourceFrameBlock(SourceMailActorRef owner, ActorArenaHandle chunk, int offset, int size)
{
    internal int Size => size;
    internal bool Output { get; private set; }
    internal Task? Task { get; private set; }
    private int _used, _at;

    internal void Store(ActorContext turn, ReadOnlySpan<byte> bytes, Task? task, bool output)
    {
        turn.Write(chunk, offset, bytes);
        _used = bytes.Length;
        _at = 0;
        Task = task;
        Output = output;
    }

    internal long Number()
    {
        Span<byte> cell = stackalloc byte[sizeof(long)];
        Read(cell);
        return BinaryPrimitives.ReadInt64LittleEndian(cell);
    }

    internal string Text()
    {
        long length = Number();
        if (length == 0) return "";
        // The new String is written once, before anyone else can see it.
        string text = new('\0', checked((int)length));
        Read(MemoryMarshal.AsBytes(MemoryMarshal.CreateSpan(ref MemoryMarshal.GetReference(text.AsSpan()), text.Length)));
        return text;
    }

    private void Read(Span<byte> bytes)
    {
        if (bytes.Length > _used - _at) throw new InvalidOperationException("Saved frame was read past its end");
        owner.FrameTurn.Read(chunk, offset + _at, bytes);
        _at += bytes.Length;
    }

    /// <summary>Overwrites the values and gives the memory back for reuse.</summary>
    internal void Release()
    {
        ActorContext turn = owner.FrameTurn;
        ReadOnlySpan<byte> zeros = Zeros;
        for (int at = 0; at < _used; at += zeros.Length)
            turn.Write(chunk, offset + at, zeros[..Math.Min(zeros.Length, _used - at)]);
        _used = _at = 0;
        Task = null;
        owner.ReuseFrame(this);
    }

    private static readonly byte[] Zeros = new byte[1024];
}

/// <summary>Collects the values of one suspension.</summary>
public readonly struct SourceSaving<TResult>
{
    private readonly object _place;
    internal SourceSaving(object place) => _place = place;

    public SourceSaving<TResult> Put(ref long value)
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(value); value = 0; }
        return this;
    }
    public SourceSaving<TResult> Put(ref bool value)
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(value ? 1 : 0); value = false; }
        return this;
    }
    public SourceSaving<TResult> Put(ref string value)
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(value); value = null!; }
        return this;
    }
    public SourceSaving<TResult> Put(ref SourceMailActorRef value)
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(value.Id); value = null!; }
        return this;
    }
    public SourceSaving<TResult> PutTag<T>(ref T value) where T : ISourceFrameTag<T>
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(value.Tag); value = default!; }
        return this;
    }
    public SourceSaving<TResult> PutCells<T>(ref T value) where T : ISourceFrameCells<T>
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(value.Encode()); value = default!; }
        return this;
    }
    public SourceSaving<TResult> PutValue<T>(ref T value, Func<T, string> write)
    {
        if (_place is SourceMailActorRef actor) { actor.PutFrame(write(value)); value = default!; }
        return this;
    }
    public Awaiter GetAwaiter() => new(_place is SourceMailActorRef actor ? actor.StoreFrame() : _place);

    public readonly struct Awaiter : ICriticalNotifyCompletion
    {
        private readonly object _place;
        internal Awaiter(object place) => _place = place;
        public bool IsCompleted => SourceActorFrame.TaskOf(_place).IsCompleted;
        public SourceResumed<TResult> GetResult() => new(_place);
        public void OnCompleted(Action continuation) => SourceActorFrame.Schedule(_place, continuation);
        public void UnsafeOnCompleted(Action continuation) => SourceActorFrame.Schedule(_place, continuation);
    }
}

/// <summary>Moves the values back in the order in which they were put.</summary>
public readonly struct SourceResumed<TResult>
{
    private readonly object _place;
    internal SourceResumed(object place) => _place = place;

    public SourceResumed<TResult> Take(ref long value)
    {
        if (_place is SourceFrameBlock block) value = block.Number();
        return this;
    }
    public SourceResumed<TResult> Take(ref bool value)
    {
        if (_place is SourceFrameBlock block) value = block.Number() != 0;
        return this;
    }
    public SourceResumed<TResult> Take(ref string value)
    {
        if (_place is SourceFrameBlock block) value = block.Text();
        return this;
    }
    public SourceResumed<TResult> Take(ref SourceMailActorRef value)
    {
        if (_place is SourceFrameBlock block) value = SourceHttpEnvironment.MailActor(block.Number());
        return this;
    }
    public SourceResumed<TResult> TakeTag<T>(ref T value) where T : ISourceFrameTag<T>
    {
        if (_place is SourceFrameBlock block) value = T.FromTag(block.Number());
        return this;
    }
    public SourceResumed<TResult> TakeCells<T>(ref T value) where T : ISourceFrameCells<T>
    {
        if (_place is SourceFrameBlock block) value = T.Decode(block.Text());
        return this;
    }
    public SourceResumed<TResult> TakeValue<T>(ref T value, Func<string, T> read)
    {
        if (_place is SourceFrameBlock block) value = read(block.Text());
        return this;
    }

    /// <summary>The result, or the exception of the awaited work. The values
    /// are already back, so a handler in the source can use them.</summary>
    public TResult Done() => SourceActorFrame.Finish<TResult>(_place);
}
