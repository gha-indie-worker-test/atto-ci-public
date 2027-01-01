using System.Runtime.CompilerServices;

namespace Ores.Net.Runtime.Http;

/// <summary>Compiler-only source actor await. A completed result is
/// observed in the current physical turn. Incomplete completion registers
/// an invocation-bound continuation with the owning actor scheduler.</summary>
public readonly struct SourceActorAwait(SourceHttpMail mail, Task task)
{
    internal bool Member { get; init; }
    public Awaiter GetAwaiter() => new(mail, task) { Member = Member };

    public readonly struct Awaiter(SourceHttpMail mail, Task task) : ICriticalNotifyCompletion
    {
        internal bool Member { get; init; }
        public bool IsCompleted => task.IsCompleted;
        public void GetResult() => GuestAwaitResults.ObserveCompleted(task);
        public void OnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation, Member);
        public void UnsafeOnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation, Member);
    }
}

public readonly struct SourceActorAwait<T>(SourceHttpMail mail, Task<T> task)
{
    internal bool Member { get; init; }
    public Awaiter GetAwaiter() => new(mail, task) { Member = Member };

    public readonly struct Awaiter(SourceHttpMail mail, Task<T> task) : ICriticalNotifyCompletion
    {
        internal bool Member { get; init; }
        public bool IsCompleted => task.IsCompleted;
        public T GetResult()
        {
            // The reviewed completed-task helper establishes monotonic terminal
            // success before accessing the typed CLR awaiter. It cannot park.
            return GuestAwaitResults.ReadCompleted(task);
        }
        public void OnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation, Member);
        public void UnsafeOnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation, Member);
    }
}

/// <summary>Runnable cooperative handoff. Registers one authenticated
/// continuation and yields the physical turn even though no I/O is pending.</summary>
public readonly struct SourceActorCooperate(SourceHttpMail mail)
{
    public Awaiter GetAwaiter() => new(mail);

    public readonly struct Awaiter(SourceHttpMail mail) : ICriticalNotifyCompletion
    {
        public bool IsCompleted => false;
        public void GetResult() { }
        public void OnCompleted(Action continuation) => mail.ScheduleCooperate(continuation);
        public void UnsafeOnCompleted(Action continuation) => mail.ScheduleCooperate(continuation);
    }
}

/// <summary>Transitive implicit output parking. A nested ordinary source
/// function shares its caller's logical actor frame; root calls retain the
/// root scheduler as their TaskScheduler. Neither path blocks a carrier.</summary>
internal static class SourceImplicitAwait
{
    internal static T Unowned<T>(T task) where T : Task
    {
        SourceMailActorRef.HoldCurrentTurn();
        return task;
    }
}

public readonly struct SourceContextAwait(Task task, SourceHttpMail? mail)
{
    public Awaiter GetAwaiter() => new(task, mail);

    public readonly struct Awaiter(Task task, SourceHttpMail? mail) : ICriticalNotifyCompletion
    {
        public bool IsCompleted => task.IsCompleted;
        public void GetResult() => GuestAwaitResults.ObserveCompleted(task);
        public void OnCompleted(Action continuation)
        {
            if (mail is null) SourceImplicitAwait.Unowned(task).GetAwaiter().OnCompleted(continuation);
            else mail.ScheduleAwait(task, continuation);
        }
        public void UnsafeOnCompleted(Action continuation)
        {
            if (mail is null) SourceImplicitAwait.Unowned(task).GetAwaiter().UnsafeOnCompleted(continuation);
            else mail.ScheduleAwait(task, continuation);
        }
    }
}

public readonly struct SourceContextAwait<T>(Task<T> task, SourceHttpMail? mail)
{
    public Awaiter GetAwaiter() => new(task, mail);

    public readonly struct Awaiter(Task<T> task, SourceHttpMail? mail) : ICriticalNotifyCompletion
    {
        public bool IsCompleted => task.IsCompleted;
        public T GetResult() => GuestAwaitResults.ReadCompleted(task);
        public void OnCompleted(Action continuation)
        {
            if (mail is null) SourceImplicitAwait.Unowned(task).GetAwaiter().OnCompleted(continuation);
            else mail.ScheduleAwait(task, continuation);
        }
        public void UnsafeOnCompleted(Action continuation)
        {
            if (mail is null) SourceImplicitAwait.Unowned(task).GetAwaiter().UnsafeOnCompleted(continuation);
            else mail.ScheduleAwait(task, continuation);
        }
    }
}

// Trap observation runs on the same authenticated source receive turn.
// Only ordinary guest throws are captured; cancellation and panic escape.
public readonly record struct SourceTrapOutcome<T>(T Value, GuestError? Error);

public readonly struct SourceActorTrapAwait<T>
{
    private readonly SourceHttpMail _mail;
    private readonly Task<T> _task;
    internal SourceActorTrapAwait(SourceHttpMail mail, Func<Task<T>> start)
    {
        _mail = mail;
        try { _task = start(); }
        catch (GuestThrowSignal error) { _task = Task.FromException<T>(error); }
    }
    public Awaiter GetAwaiter() => new(_mail, _task);
    public readonly struct Awaiter(SourceHttpMail mail, Task<T> task) : ICriticalNotifyCompletion
    {
        public bool IsCompleted => task.IsCompleted;
        public SourceTrapOutcome<T> GetResult()
        {
            try { return new(GuestAwaitResults.ReadCompleted(task), null); }
            catch (GuestThrowSignal error) { return new(default!, error.Error); }
        }
        public void OnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation);
        public void UnsafeOnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation);
    }
}

public readonly struct SourceActorTrapAwait
{
    private readonly SourceHttpMail _mail;
    private readonly Task _task;
    internal SourceActorTrapAwait(SourceHttpMail mail, Func<Task> start)
    {
        _mail = mail;
        try { _task = start(); }
        catch (GuestThrowSignal error) { _task = Task.FromException(error); }
    }
    public Awaiter GetAwaiter() => new(_mail, _task);
    public readonly struct Awaiter(SourceHttpMail mail, Task task) : ICriticalNotifyCompletion
    {
        public bool IsCompleted => task.IsCompleted;
        public SourceTrapOutcome<bool> GetResult()
        {
            try { GuestAwaitResults.ObserveCompleted(task); return new(true, null); }
            catch (GuestThrowSignal error) { return new(false, error.Error); }
        }
        public void OnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation);
        public void UnsafeOnCompleted(Action continuation) => mail.ScheduleAwait(task, continuation);
    }
}
