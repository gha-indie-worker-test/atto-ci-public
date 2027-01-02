using System.Globalization;
using System.Net;
using System.Runtime.ExceptionServices;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Channels;
using Ores.Net.Runtime.Deploy;

namespace Ores.Net.Runtime.Http;

/// <summary>Compiler-bound root HTTP capability. The root's awaits and
/// main continuation execute on the authorized host carrier domain with the
/// HTTP transport. Actor DATA remains on its owning execution pool. No request routing or application response is supplied
/// by this host adapter.</summary>
public sealed class SourceHttpEnvironment
{
    private static readonly AsyncLocal<SourceHttpEnvironment?> CurrentEnvironment = new();
    private readonly ActorRuntime _runtime;
    private readonly ActorRuntime.ActorWorkersSupervisor _workers;
    private readonly bool _requireExplicitSupervisor;
    private ExceptionDispatchInfo? _retiredChildFailure;
    private readonly SourceStdout _stdout;
    private readonly SourceStdout? _stderr;
    private readonly HostContinuationScheduler _scheduler;
    private readonly SocketReadinessReactor _reactor;
    private readonly CancellationTokenSource _rootCancellation;
    private readonly SourceHttpClientHost? _client;
    private readonly SourceTcpHost? _tcp;
    private readonly object _inputGate = new();
    private SourceLineInput? _stdin;
    private readonly List<IDisposable> _processResources = [];
    private readonly Dictionary<(long Site, long Task), SourceSelectCursor> _staticSelections = [];
    private readonly List<SourceLocalActorRef> _localActors = [];
    private readonly List<SourceStageActorRef> _stageActors = [];
    private readonly List<SourceMailActorRef> _mailActors = [];
    private SourceActorDeploy? _deploy;
    private volatile bool _succeeded; // main returned 0
    internal List<SourceMailActorRef> MailActorList => _mailActors;
    /// <summary>The cohort of a compiled HTTP actor of the current program, if it can be deployed to.</summary>
    internal static SourceHttpCohort? HttpCohort(string? name) => name is null ? null : CurrentEnvironment.Value?._deploy?.HttpCohort(name);

    /// <summary>Whether a general actor runs code of this image, or is about to.</summary>
    internal bool Runs(SourceActorImage image)
    {
        bool Uses(SourceActorVersion? version) => version is not null && image.Versions.Any(known => ReferenceEquals(known, version));
        lock (_mailActors)
            return _mailActors.Any(actor => actor.Observe() is { } state && (Uses(state.Version) || Uses(state.Next)));
    }
    private readonly SourceMailQuiescence _mailQuiescence = new();
    private long _nextMailActor;
    private readonly List<ISourceChildTask> _childTasks = [];
    internal static readonly AsyncLocal<CancellationToken> TaskCancellation = new();
    internal static readonly AsyncLocal<long> TaskIdentity = new();
    internal static readonly AsyncLocal<SourceTaskScope?> TaskScope = new();
    /// <summary>Whether cleanup runs, whose waits end with <see cref="CleanupCancellation"/>.</summary>
    internal static readonly AsyncLocal<bool> Cleaning = new();
    internal static readonly TimeSpan CleanupTime = TimeSpan.FromSeconds(5);
    private readonly CancellationTokenSource _cleanup = new();
    private SocketReadinessReactor.Watch? _cleanupLimit;
    private int _cleanupLimited;
    private void LimitCleanup()
    {
        if (Interlocked.Exchange(ref _cleanupLimited, 1) != 0) return;
        _cleanupLimit = _reactor.TryTimer(CleanupTime, _ => _cleanup.Cancel());
        if (_cleanupLimit is null) _cleanup.CancelAfter(CleanupTime);
    }
    private readonly SourceThreads _threads = new(ReadCount("ATTO_THREADS", 0, SourceThreads.MaximumLimit) ?? 0);
    internal static SourceThreads Threads => CurrentProcess()._threads;
    internal static CancellationToken? CleanupCancellation => CurrentEnvironment.Value is not { } environment ? null
        : SourceMailActorRef.Running is { } actor ? actor.Cleaning(environment._cleanup.Token) : environment._cleanup.Token;
    internal static void ReportLine(string text) => _ = CurrentEnvironment.Value?._stderr?.WriteLineAsync(text, default);
    private long _nextTaskIdentity;
    private readonly List<SourceHttpListener> _listeners = [];
    private readonly object _listenerGate = new();
    private int _stopping;

    private SourceHttpEnvironment(ActorRuntime runtime, SourceStdout stdout, SourceStdout? stderr,
        HostContinuationScheduler scheduler, SocketReadinessReactor reactor, CancellationTokenSource rootCancellation, SourceHttpClientHost? client, SourceTcpHost? tcp)
    {
        _runtime = runtime;
        _requireExplicitSupervisor = SourceWorkersPolicy.RequireExplicitSupervisor();
        _workers = runtime.CreateWorkersSupervisor(SourceWorkersPolicy.ChildLimit());
        _stdout = stdout; _stderr = stderr; _scheduler = scheduler;
        _reactor = reactor; _rootCancellation = rootCancellation; _client = client; _tcp = tcp;
    }

    /// <summary>Runs actors for a host that saves their state, until <paramref name="main"/> ends.
    /// The process stays the host's: a termination signal is left to it.</summary>
    internal static async Task RunDurableActorsAsync(Func<SourceHttpEnvironment, Task> main) =>
        await RunCoreAsync(() => main(CurrentProcess()), processIo: true, sourceErrors: true, durable: true).ConfigureAwait(false);

    // Those whose retirement has not been seen yet. Unlike other actors they
    // come and go with their keys, so the host keeps none that has ended.
    private readonly HashSet<SourceMailActorRef> _durableActors = [];

    internal SourceMailActorRef SpawnDurableActor(SourceActorVersion version, Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory)
    {
        // Under the lock, so that its retirement cannot be reported first.
        lock (_durableActors)
        {
            var actor = SourceMailActorRef.SpawnDurable(_runtime, _scheduler, version,
                message => _ = _stderr?.WriteLineAsync(message, default), InProcessContext, factory,
                ended => { lock (_durableActors) _durableActors.Remove(ended); });
            _durableActors.Add(actor);
            return actor;
        }
    }

    private async Task RetireDurableActorsAsync()
    {
        SourceMailActorRef[] actors;
        lock (_durableActors) actors = [.. _durableActors];
        foreach (SourceMailActorRef actor in actors) actor.Abandon();
        // How each one ended was reported to the host that saved it.
        foreach (SourceMailActorRef actor in actors) await Task.WhenAny(actor.Done);
    }

    public static Task RunAsync(Func<Task> main) => RunCoreAsync(main, processIo: false);

    public static Task RunAsync(Func<Task> main, bool processIo) => RunCoreAsync(main, processIo);

    public static Task<long> RunProcessAsync(Func<Task<long>> main, bool outboundHttp = false, bool tcpNetwork = false) =>
        RunGuestMainAsync(main, processIo: true, outboundHttp, tcpNetwork);

    // Supervisor admission may fail even in a source using no stdio API. Keep
    // the ordinary smaller stdout quota but report checked guest errors.
    public static Task<long> RunActorProgramAsync(Func<Task<long>> main) =>
        RunGuestMainAsync(main, processIo: false, outboundHttp: false, tcpNetwork: false);

    private static async Task<long> RunGuestMainAsync(Func<Task<long>> main, bool processIo,
        bool outboundHttp, bool tcpNetwork)
    {
        ArgumentNullException.ThrowIfNull(main);
        try
        {
            _ = SourceWorkersPolicy.RequireExplicitSupervisor();
            _ = SourceWorkersPolicy.ChildLimit();
        }
        catch (FormatException failure)
        {
            // Launcher configuration is rejected before guest carriers or
            // source I/O capabilities have been established.
            await Console.Error.WriteLineAsync(failure.Message).ConfigureAwait(false);
            return 2;
        }
        long result = 0;
        try
        {
            bool terminated = await RunCoreAsync(async () =>
            {
                try { result = await main(); }
                catch (GuestSignal failure) when (failure is not GuestPanicSignal)
                {
                    await ErrorLineAsync(failure.Error.Message);
                    result = 2;
                    CurrentEnvironment.Value?.FailMain();
                }
                if (CurrentEnvironment.Value is { } environment) environment._succeeded = result == 0;
            }, processIo, outboundHttp, tcpNetwork, sourceErrors: true);
            return terminated ? 143L : result;
        }
        // A panic does not count as a program that completed.
        catch (GuestPanicSignal failure)
        {
            await Console.Error.WriteLineAsync(failure.Error.Message).ConfigureAwait(false);
            return 2;
        }
        catch (SourceActorFailureException failure)
        {
            await Console.Error.WriteLineAsync(failure.Message).ConfigureAwait(false);
            return 2;
        }
        catch (ActorRuntime.WorkerTerminalFaultException failure)
        {
            // The direct owning CONTROL executor has already acknowledged
            // the physical failure receipt. Only its sanitized terminal
            // category reaches the host after all source children retire.
            await Console.Error.WriteLineAsync(failure.Message).ConfigureAwait(false);
            return 2;
        }
    }

    private static async Task<bool> RunCoreAsync(Func<Task> main, bool processIo, bool outboundHttp = false,
        bool tcpNetwork = false, bool sourceErrors = false, bool durable = false)
    {
        ArgumentNullException.ThrowIfNull(main);
        var defaults = new ActorDispatcherOptions();
        int? legacy = ReadConfiguredCarriers("ATTO_ROOT_CARRIERS");
        int? control = ReadConfiguredCarriers("ATTO_CONTROL_CARRIERS");
        int? shared = ReadConfiguredCarriers("ATTO_SHARED_CARRIERS");
        int? isolated = ReadConfiguredCarriers("ATTO_ISOLATED_CARRIERS");
        bool split = control is not null || shared is not null || isolated is not null;
        if (split && (control is null || shared is null || isolated is null || legacy is not null))
            throw new InvalidOperationException("Split scheduling requires ATTO_CONTROL_CARRIERS, ATTO_SHARED_CARRIERS and ATTO_ISOLATED_CARRIERS without ATTO_ROOT_CARRIERS");
        // Experimental trusted split profile uses the common 64-carrier
        // aggregate launcher bound; legacy and embedding options are unchanged.
        if (split && control!.Value + shared!.Value + isolated!.Value > 64)
            throw new InvalidOperationException("Split carrier counts must total at most 64");
        string? receiptPath = SourceSchedulerReceipt.ConfiguredPath(split);
        var reactor = new SocketReadinessReactor(4096);
        ActorRuntime runtime;
        try
        {
            runtime = new ActorRuntime(new ActorRuntimeOptions
            {
                MaxActors = durable ? 65_536 : 4096,
                // A limit, not a reservation: a heap grows with use. LLVM and
                // Cranelift give an actor the same 64 MiB.
                ActorPersistentBytes = ActorArena.MaxArenaBytes - 64 * 1024,
                ActorScratchBytes = 4096,
                DemandBackedActorHeaps = true,
                Dispatcher = new ActorDispatcherOptions
                {
                    ControlWorkers = control,
                    SharedWorkers = shared ?? legacy ?? defaults.SharedWorkers,
                    PrivateWorkers = isolated ?? legacy ?? defaults.PrivateWorkers,
                    OwnPools = ReadCount("ATTO_ISOLATED_ACTORS", 0, ActorDispatcherOptions.MaxOwnPools) ?? defaults.OwnPools,
                    CaptureTopology = receiptPath is not null,
                    SharedReactor = reactor,
                    QueueCapacityPerDomain = durable ? 65_536 : 8192
                }
            });
        }
        catch
        {
            try { reactor.Dispose(); }
            catch (Exception failure)
            {
                await SourceSchedulerReceipt.ReportFailureAsync("runtime startup cleanup", failure).ConfigureAwait(false);
            }
            throw;
        }
        SourceSchedulerReceipt? receipt = null;
        ActorDispatchTopology? startup = null;
        ExceptionDispatchInfo? guestFailure = null, retirementFailure = null;
        bool completed = false, terminated = false, runtimeDisposed = false, reactorDisposed = false;
        try
        {
            // Open only after runtime construction so a failed startup cannot
            // strand an empty diagnostic file. A rejected output path is a
            // launcher configuration error; no guest main has run yet.
            if (receiptPath is not null)
            {
                receipt = SourceSchedulerReceipt.Open(receiptPath);
                try { startup = runtime.CaptureDispatchTopology(); }
                catch (Exception failure)
                {
                    await SourceSchedulerReceipt.ReportFailureAsync("startup capture", failure).ConfigureAwait(false);
                }
            }
            terminated = await RunHostedAsync(main, processIo, outboundHttp, tcpNetwork, sourceErrors, durable, runtime, reactor).ConfigureAwait(false);
            completed = true;
        }
        catch (Exception failure) { guestFailure = ExceptionDispatchInfo.Capture(failure); }
        finally
        {
            // All provider schedulers retire before the runtime joins its
            // carriers. A diagnostic failure may never replace the original
            // guest or physical retirement failure.
            try { runtime.Dispose(); runtimeDisposed = true; }
            catch (Exception failure) { retirementFailure = ExceptionDispatchInfo.Capture(failure); }
            // The host owns the reactor only after the carrier join. A failed
            // join is not permission to free a poller that may still be live.
            if (runtimeDisposed)
            {
                try { reactor.Dispose(); reactorDisposed = true; }
                catch (Exception failure) { retirementFailure = ExceptionDispatchInfo.Capture(failure); }
            }
            if (receipt is not null)
            {
                try
                {
                    await receipt.WriteAsync(startup, runtime.CaptureDispatchTopology(), completed, runtimeDisposed,
                        reactorDisposed, runtime.LiveActors, reactor.PendingCount,
                        reactor.Failure ?? runtime.SharedReactorFailure, retirementFailure?.SourceException)
                        .ConfigureAwait(false);
                }
                catch (Exception failure)
                {
                    await SourceSchedulerReceipt.ReportFailureAsync("write or final capture", failure).ConfigureAwait(false);
                }
                finally
                {
                    try { receipt.Dispose(); }
                    catch (Exception failure)
                    {
                        await SourceSchedulerReceipt.ReportFailureAsync("close", failure).ConfigureAwait(false);
                    }
                }
            }
        }
        if (guestFailure is not null)
        {
            // Both failures are observable; the original guest failure wins.
            if (retirementFailure is not null)
                await SourceSchedulerReceipt.ReportFailureAsync("runtime retirement", retirementFailure.SourceException).ConfigureAwait(false);
            guestFailure.Throw();
        }
        retirementFailure?.Throw();
        return terminated;
    }

    internal const int MaximumSourceTasks = 4096;

    private static async Task<bool> RunHostedAsync(Func<Task> main, bool processIo, bool outboundHttp,
        bool tcpNetwork, bool sourceErrors, bool durable, ActorRuntime runtime, SocketReadinessReactor reactor)
    {
        // Every admitted source task can become ready in the same turn, next
        // to its scope's own completion. A smaller reservation would refuse a
        // continuation after admission and strand that task.
        using var scheduler = runtime.CreateHostContinuationScheduler(2 * MaximumSourceTasks + 32);
        using var outputScheduler = runtime.CreateHostContinuationScheduler(8192);
        await using var stdout = new SourceStdout(reactor, outputScheduler,
            maximumRecordBytes: processIo ? 1_048_577 : 65_536);
        await using var stderr = processIo || sourceErrors ? new SourceStdout(reactor, outputScheduler, 2) : null;
        using var rootCancellation = new CancellationTokenSource();
        using var clientScheduler = outboundHttp ? runtime.CreateHostContinuationScheduler(1024) : null;
        var client = clientScheduler is null ? null : new SourceHttpClientHost(reactor, clientScheduler, rootCancellation.Token);
        using var tcpScheduler = tcpNetwork ? runtime.CreateHostContinuationScheduler(1024) : null;
        var tcp = tcpScheduler is null ? null : new SourceTcpHost(reactor, tcpScheduler, rootCancellation.Token);
        var environment = new SourceHttpEnvironment(runtime, stdout, stderr, scheduler, reactor, rootCancellation, client, tcp);
        if (SourceActorOperator.Installing.Value is { } actorOperator)
        {
            // Guest code must not find the operator in its own context.
            SourceActorOperator.Installing.Value = null;
            actorOperator.Attach(environment);
            environment._deploy = actorOperator.Deploy;
        }
        // Retires before the schedulers and the output that it uses.
        using var deployScheduler = environment._deploy is null ? null : runtime.CreateHostContinuationScheduler(16);
        await using AttoDeployEndpointV1? deployEndpoint = environment._deploy is not { } deploy ? null : await deploy.OpenAsync(environment, reactor, deployScheduler!,
            message => _ = environment._stderr?.WriteLineAsync(message, default)).ConfigureAwait(false);
        var signal = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        int terminated = 0;
        // The OS signal publisher only publishes an event. The root
        // supervisor's carrier continuation owns listener cancellation and
        // physical retirement, just as it does for normal source shutdown.
        using var terminate = durable ? null : PosixSignalRegistration.Create(PosixSignal.SIGTERM, context =>
        {
            context.Cancel = true;
            Volatile.Write(ref terminated, 1);
            environment._interrupted = true;
            signal.TrySetResult();
        });
        Task mainTask = scheduler.Run(async () =>
        {
            SourceHttpEnvironment? prior = CurrentEnvironment.Value;
            CurrentEnvironment.Value = environment;
            try
            {
                await main();
                // A slot nobody spawned can never handle the mail it holds.
                environment.DropReservedActors();
                // Accepted mail is never dropped by a normal return. Work it
                // sends is accepted too; only a termination signal cuts it off.
                if (!environment._mainFailed) await Task.WhenAny(environment._mailQuiescence.WhenIdle(), signal.Task);
            }
            catch (ChannelClosedException) when (Volatile.Read(ref environment._stopping) != 0) { }
            catch (OperationCanceledException) when (Volatile.Read(ref environment._stopping) != 0) { }
            catch { environment.FailMain(); throw; }
            finally
            {
                try { await environment.StopListenersAsync(); }
                finally
                {
                    try
                    {
                        try { await environment.RetireSourceChildrenAsync(); }
                        // Only a program that failed or is told to stop leaves its threads behind.
                        finally { if (!environment._mainFailed) await Task.WhenAny(environment._threads.WhenIdle(), signal.Task); }
                    }
                    finally
                    {
                        try
                        {
                            if (client is not null) await client.DisposeAsync();
                            if (tcp is not null) await tcp.DisposeAsync();
                        }
                        finally { CurrentEnvironment.Value = prior; }
                    }
                }
            }
        });
        Task monitor = scheduler.Run(async () =>
        {
            Task outcome = stderr is null
                ? await Task.WhenAny(mainTask, signal.Task, stdout.Completion)
                : await Task.WhenAny(mainTask, signal.Task, stdout.Completion, stderr.Completion);
            if (outcome != mainTask)
            {
                environment._interrupted = true;
                environment.LimitCleanup();
                await environment.StopListenersAsync();
                environment.EndActorsIfInterrupted();
            }
        });
        try
        {
            await mainTask.ConfigureAwait(false);
            if (deployEndpoint is not null && environment._succeeded && Volatile.Read(ref terminated) == 0)
                await deployEndpoint.ConfirmStartAsync().ConfigureAwait(false);
        }
        finally
        {
            try { await monitor.ConfigureAwait(false); }
            finally
            {
                // A cancelled task ends before its last continuation has run,
                // and a scheduler cannot close before that.
                foreach (HostContinuationScheduler? used in new[] { scheduler, clientScheduler, tcpScheduler })
                {
                    if (used?.WhenIdle() is not { IsCompleted: false } idle) continue;
                    environment.LimitCleanup();
                    await idle.WaitAsync(environment._cleanup.Token).ConfigureAwait(ConfigureAwaitOptions.SuppressThrowing);
                }
                if (environment._cleanupLimit is { } limit) reactor.Cancel(limit);
                await environment._files.DisposeAsync().ConfigureAwait(false);
                ExceptionDispatchInfo? failure = null;
                IDisposable[] resources;
                lock (environment._processResources)
                {
                    resources = environment._processResources.ToArray();
                    environment._processResources.Clear();
                }
                foreach (IDisposable resource in resources.Reverse())
                {
                    try { resource.Dispose(); }
                    catch (Exception error) { failure ??= ExceptionDispatchInfo.Capture(error); }
                }
                try
                {
                    if (environment._stdin is not null) await environment._stdin.DisposeAsync().ConfigureAwait(false);
                }
                finally { failure?.Throw(); }
            }
        }
        return Volatile.Read(ref terminated) != 0;
    }

    private static int? ReadConfiguredCarriers(string variable) =>
        ReadCount(variable, 1, ActorDispatcherOptions.MaxWorkersPerDomain);

    private static int? ReadCount(string variable, int minimum, int maximum)
    {
        string? configured = Environment.GetEnvironmentVariable(variable);
        if (configured is null)
            return null;
        if (!int.TryParse(configured, NumberStyles.None, CultureInfo.InvariantCulture, out int count) ||
            count < minimum || count > maximum)
            throw new InvalidOperationException($"{variable} must be an integer between {minimum} and {maximum}");
        return count;
    }

    // Set when the program ends because of a signal, a broken output or a failed main.
    private volatile bool _interrupted, _mainFailed;

    // Nobody waits for the actors any more: their receives are cancelled, clean
    // up, and then tear_down runs, all within the time of a cleanup.
    internal void FailMain()
    {
        _mainFailed = _interrupted = true;
        LimitCleanup();
    }

    // Actors are interrupted once main has ended, whichever comes last.
    private bool _endingActors;
    private void EndActorsIfInterrupted(bool ending = false)
    {
        SourceMailActorRef[] actors;
        lock (_mailActors)
        {
            _endingActors |= ending;
            if (!_endingActors || !_interrupted) return;
            actors = _mailActors.ToArray();
        }
        foreach (SourceMailActorRef actor in actors) actor.Interrupt();
        _ = TearDownAsync(actors);
    }

    // Once no actor has a receive left, one at a time, the newest first: a child
    // ends before the actor that spawned it.
    private async Task TearDownAsync(SourceMailActorRef[] actors)
    {
        foreach (SourceMailActorRef actor in actors) await Task.WhenAny(actor.Quiet, actor.Done);
        foreach (SourceMailActorRef actor in actors.Reverse())
        {
            actor.ReleaseTearDown(!_cleanup.IsCancellationRequested);
            await Task.WhenAny(actor.Done);
        }
    }

    internal static Task UntilStopped(Task task) => task.IsCompleted || CurrentEnvironment.Value is null ? task
        : task.Until(CurrentSourceCancellation()).AsTask();

    private async Task StopListenersAsync()
    {
        SourceHttpListener[] listeners;
        bool firstStop;
        lock (_listenerGate)
        {
            firstStop = Interlocked.Exchange(ref _stopping, 1) == 0;
            if (firstStop) _runtime.FenceWorkersSupervisor(_workers);
            listeners = _listeners.ToArray();
        }
        if (firstStop) _rootCancellation.Cancel();
        foreach (SourceHttpListener listener in listeners)
            await listener.DisposeAsync();
    }

    // A nested ordinary function receives the active actor invocation from
    // generated code. A root call resolves its scheduler-owned context.
    public static Task PrintAsync(string text, SourceHttpMail? mail = null) =>
        (mail?.Output ?? CurrentEnvironment.Value?._stdout ??
            throw new InvalidOperationException("stdout requires a source execution context")).WriteLineAsync(text, mail?.OutputCancellation ?? OutputCancellation());

    // Output is not a wait of the source, so a cancelled task still prints. A
    // program or an actor that was told to end does so only while it cleans up.
    private static CancellationToken OutputCancellation() => CurrentEnvironment.Value is not { } environment ? TaskCancellation.Value
        : Cleaning.Value ? CleanupCancellation!.Value
        : SourceMailActorRef.Running is { } actor ? actor.Ending
        : ReferenceEquals(TaskScheduler.Current, environment._scheduler) ? environment._rootCancellation.Token : TaskCancellation.Value;

    public static Task WriteStreamTextAsync(string text) => WriteStreamTextAsync(text, CurrentSourceCancellation());

    internal static Task WriteStreamTextAsync(string text, CancellationToken cancellation) =>
        (CurrentProcess()._stdout ?? throw new InvalidOperationException("stdout requires process context"))
            .WriteAsync(text, cancellation);

    public static Task FlushStdoutAsync() => CurrentProcess()._stdout.FlushAsync(CurrentSourceCancellation());

    public static SourcePullStream<string> StdinStream() => new(async () =>
    {
        SourceLineOutcome result = await ReadLineAsync();
        if (result.Error is { } error) throw GuestResults.Throw(GuestResults.CreateError(error.Message));
        return result.Line is { } line ? SourcePullItem<string>.Item(line) : SourcePullItem<string>.End;
    });

    public static Task ErrorLineAsync(string text) =>
        (CurrentEnvironment.Value?._stderr ?? throw new InvalidOperationException("stderr requires process I/O authority"))
            .WriteLineAsync(text, default);

    public static async Task<SourceLineOutcome> ReadLineAsync()
    {
        var environment = CurrentProcess();
        try
        {
            CancellationToken cancellation = CurrentSourceCancellation();
            var outcome = await environment.GetInput().ReadAsync(cancellation);
            cancellation.ThrowIfCancellationRequested();
            return outcome;
        }
        catch (IOException failure) { return new SourceLineOutcome(null, new SourceIoError(3, failure.Message)); }
    }

    public static SourceLineOutcome? TryReadLine()
    {
        try { return CurrentProcess().GetInput().TryReadImmediate(CurrentSourceCancellation()); }
        catch (IOException failure) { return new SourceLineOutcome(null, new SourceIoError(3, failure.Message)); }
    }

    private static SourceHttpEnvironment CurrentProcess() => CurrentEnvironment.Value ??
        throw new InvalidOperationException("Operation requires the source root process context");

    private SourceLineInput GetInput()
    {
        lock (_inputGate) return _stdin ??= new SourceLineInput(_reactor);
    }

    public static SourceSelectCase StdinReadCase() => new(CurrentProcess().GetInput());

    public static SourceSelectPlan CreateSelectPlan(params SourceSelectCase[] cases)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        SourceSelectPlan plan = SourceSelectPlan.FromList(cases);
        lock (environment._processResources) environment._processResources.Add(plan);
        return plan;
    }

    public static async Task<SourceSelectedLine> SelectLineAsync(SourceSelectPlan plan)
    {
        CancellationToken cancellation = CurrentSourceCancellation();
        SourceSelectedLine outcome = await plan.SelectAsync(cancellation);
        cancellation.ThrowIfCancellationRequested();
        return outcome;
    }

    public static Task<SourceSelectedLine> SelectLineAsync(long site, params SourceSelectCase[] cases)
        => SelectLineAsync(StaticSelection(site, cases));

    private static SourceSelectPlan StaticSelection(long site, SourceSelectCase[] cases)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        // Only whose turn it is outlives one run of the select. Its endpoints can be
        // others the next time, as in a function that is called for several channels.
        lock (environment._staticSelections)
        {
            var key = (site, TaskIdentity.Value);
            if (!environment._staticSelections.TryGetValue(key, out SourceSelectCursor? cursor))
                environment._staticSelections.Add(key, cursor = new SourceSelectCursor());
            return SourceSelectPlan.ForOneRun(cases, cursor);
        }
    }

    public static async Task<SourceSelectedValue> SelectValueAsync(long site, params SourceSelectCase[] cases)
    {
        CancellationToken cancellation = CurrentSourceCancellation();
        SourceSelectedValue outcome = await StaticSelection(site, cases).SelectValueAsync(cancellation);
        cancellation.ThrowIfCancellationRequested();
        return outcome;
    }

    public static SourceChannel<T> CreateChannel<T>(long capacity)
    {
        // Nothing to release at the end: every wait on a channel ends with its task.
        _ = CurrentProcess();
        return new SourceChannel<T>(checked((int)capacity));
    }

    /// <summary>Starts a read or a write before returning. The enclosing task
    /// scope owns it, and cancels it if it is still pending at the end.</summary>
    internal static SourceTaskReady<T> StartPending<T>(Func<CancellationToken, Task<T>> operation)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        SourcePendingOperation<T> Create() => new(operation, CurrentSourceCancellation());
        if (TaskScope.Value is { } scope) return scope.Admit(Create).Receipt;
        lock (environment._childTasks)
        {
            environment._childTasks.RemoveAll(task => task.TryRetireJoined());
            if (environment._childTasks.Count >= MaximumSourceTasks)
                throw new InvalidOperationException("Source structured task scope exceeded its quota");
            SourcePendingOperation<T> pending = Create();
            environment._childTasks.Add(pending);
            return pending.Receipt;
        }
    }



    public static async Task<SourceOperation<SourceTextTail, SourceIoError>> OpenTextTailAsync(string path, long window)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        var result = await SourceTextTail.OpenAsync(path, window, environment._reactor, CurrentSourceCancellation());
        if (result.Error is null) lock (environment._processResources) environment._processResources.Add(result.Value);
        return result;
    }

    private readonly SourceFiles _files = new();

    /// <summary>host_fs of the library file std.fs. A failure is an Error with the name of an FsErrorKind as its message.</summary>
    public static Task<string> ReadTextAsync(string path) =>
        CurrentProcess()._files.RunAsync(files => files.ReadText(path), CurrentSourceCancellation());

    public static Task WriteTextAsync(string path, string text) =>
        CurrentProcess()._files.RunAsync(files => { files.WriteText(path, text); return ""; }, CurrentSourceCancellation());

    public static SourceOperation<SourceSqliteConnection, SourceDbError> OpenSqliteReadonly(string path)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        var result = SourceSqliteConnection.Open(path);
        if (result.Error is null) lock (environment._processResources) environment._processResources.Add(result.Value);
        return result;
    }

    public static CancellationToken CurrentSourceCancellation() => TaskCancellation.Value.CanBeCanceled
        ? TaskCancellation.Value : CurrentProcess()._rootCancellation.Token;

    private ActorRuntime.ActorWorkersSupervisor? SelectWorkers(bool supervised, int mailboxCapacity, bool stage,
        SourceMailActorRef? parent = null, bool general = false)
    {
        // A general actor may spawn from its own running turn. Its child
        // inherits the parent's supervisor and never gains a wider one.
        if (parent is null) ActorRuntime.RequireHostPubSubAuthority("select a source actor supervisor");
        CurrentSourceCancellation().ThrowIfCancellationRequested();
        if (Volatile.Read(ref _stopping) != 0) throw new OperationCanceledException("Source root stopped");
        if (_requireExplicitSupervisor && !supervised && parent?.Workers is null)
            throw GuestResults.Throw(new GuestError("SpawnError", "E_SUPERVISOR_REQUIRED: explicit workers selection required"));
        if (mailboxCapacity < 0 || mailboxCapacity > (stage ? 1 : general ? 1024 : 64))
            throw GuestResults.Throw(new GuestError("SpawnError", "E_SPAWN_POLICY: invalid mailbox narrowing"));
        return supervised ? _workers : parent?.Workers;
    }

    private bool RetiredChild(Task done)
    {
        if (!done.IsCompleted) return false;
        if (done.Exception is { } failure)
            Interlocked.CompareExchange(ref _retiredChildFailure,
                ExceptionDispatchInfo.Capture(failure.InnerException ?? failure), null);
        return true;
    }

    public static async Task<SourceLocalActorRef> SpawnLocalActorAsync(ActorKind kind, SourceActorRequestContract[] contract,
        Func<SourceLocalActorContext, SourceLocalActorBehavior> factory, bool supervised = false, int mailboxCapacity = 0,
        bool conversation = false)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        ActorRuntime.ActorWorkersSupervisor? workers = environment.SelectWorkers(supervised, mailboxCapacity, stage: false);
        SourceLocalActorRef actor;
        try
        {
            actor = await SourceLocalActorRef.SpawnAsync(environment._runtime, environment._scheduler, kind, contract, context =>
            {
                SourceLocalActorBehavior behavior = environment.InProcessContext(() => factory(context));
                return new SourceLocalActorBehavior(mail => environment.InProcessContext(() => { behavior.RunReceive(mail); return true; }),
                    behavior.TearDown is null ? null : teardown => environment.InProcessContext(() => { behavior.TearDown(teardown); return true; }));
            }, workers, mailboxCapacity, conversation);
        }
        catch (InvalidOperationException failure) when (failure.Message.StartsWith("E_SPAWN_", StringComparison.Ordinal) ||
            failure.Message.StartsWith("E_SUPERVISOR_", StringComparison.Ordinal))
        {
            throw GuestResults.Throw(new GuestError("SpawnError", failure.Message));
        }
        lock (environment._localActors)
        {
            if (Volatile.Read(ref environment._stopping) == 0)
            {
                environment._localActors.RemoveAll(child => environment.RetiredChild(child.Done));
                environment._localActors.Add(actor);
                return actor;
            }
        }
        actor.Stop();
        await actor.Done;
        throw new OperationCanceledException("Source root stopped during actor admission");
    }

    /// <summary>Admits a general actor and returns before its start hook runs.
    /// Mail sent meanwhile waits until the actor is ready.</summary>
    public static SourceMailActorRef SpawnMailActor(ActorKind kind, string name, bool serial,
        Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory, bool supervised = false, int mailboxCapacity = 0,
        SourceActorVersion? version = null, Func<string>? initial = null, Func<int, ulong?>? key = null) =>
        AdmitMailActor(kind, name, serial, factory, supervised, mailboxCapacity, version, initial, key);

    /// <summary>Gives out an actor's reference before the actor is spawned.</summary>
    public static SourceMailActorSlot ReserveMailActor(ActorKind kind, string name, bool serial, SourceActorVersion? version = null) =>
        new(AdmitMailActor(kind, name, serial, null, false, 0, version));

    internal static void StartReserved(SourceMailActorRef actor, Func<SourceLocalActorContext, Task<SourceMailActorBehavior>> factory,
        SourceActorVersion? version, Func<string>? initial, Func<int, ulong?>? key)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        // A rollout that comes later finds the actor with this code.
        lock (environment._mailActors)
        {
            actor.StartReserved(factory, version, environment.ChooseCode(actor.Id, version, initial, key), key);
        }
    }

    // A new actor starts on the code that its type is being rolled out with,
    // unless its creator was compiled with another idea of how it starts.
    private SourceActorStart? ChooseCode(long id, SourceActorVersion? version, Func<string>? initial, Func<int, ulong?>? key) =>
        version is null || initial is null || _deploy?.Choose(version.Name, id, key) is not var (chosen, drain) ||
        ReferenceEquals(chosen, version) || !version.StartsAs(chosen) ? null : new(chosen.Create!(initial()), chosen, drain);

    private void DropReservedActors()
    {
        SourceMailActorRef[] actors;
        lock (_mailActors) actors = _mailActors.ToArray();
        foreach (SourceMailActorRef actor in actors) actor.DropReserved();
    }

    private static SourceMailActorRef AdmitMailActor(ActorKind kind, string name, bool serial,
        Func<SourceLocalActorContext, Task<SourceMailActorBehavior>>? factory, bool supervised, int mailboxCapacity,
        SourceActorVersion? version = null, Func<string>? initial = null, Func<int, ulong?>? key = null)
    {
        if (version is { Durable: true })
            throw new InvalidOperationException($"E_PERSISTENCE_IO: actor {name} is durable; start it with AttoDurableKeyedActorsV1, which stores it");
        SourceHttpEnvironment environment = CurrentProcess();
        SourceMailActorRef? parent = SourceMailActorRef.Current;
        ActorRuntime.ActorWorkersSupervisor? workers = environment.SelectWorkers(supervised, mailboxCapacity, stage: false, parent, general: true);
        lock (environment._mailActors)
        {
            if (Volatile.Read(ref environment._stopping) != 0) throw new OperationCanceledException("Source root stopped");
            environment._mailActors.RemoveAll(child => environment.RetiredChild(child.Done));
            try
            {
                long id = ++environment._nextMailActor;
                string type = version?.Name ?? name;
                if (factory is null) version = null;
                else if (environment.ChooseCode(id, version, initial, key) is { } chosen) (factory, version) = (chosen.Factory, chosen.Version);
                var actor = SourceMailActorRef.Spawn(id, environment._runtime, environment._scheduler,
                    kind, name, serial, environment._mailQuiescence,
                    message => _ = environment._stderr?.WriteLineAsync(message, default),
                    environment.InProcessContext, factory, workers, mailboxCapacity, nested: parent is not null, version, type, key);
                environment._mailActors.Add(actor);
                return actor;
            }
            catch (InvalidOperationException failure) when (failure.Message.StartsWith("E_SPAWN_", StringComparison.Ordinal) ||
                failure.Message.StartsWith("E_SUPERVISOR_", StringComparison.Ordinal))
            {
                throw GuestResults.Throw(new GuestError("SpawnError", failure.Message));
            }
        }
    }

    internal SourceMailActorRef[] MailActors() { lock (_mailActors) return _mailActors.ToArray(); }

    // Actor state stores a reference by its number, never by address.
    internal static SourceMailActorRef MailActor(long id)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        lock (environment._mailActors)
        {
            // Numbers only grow, so the list stays sorted.
            int low = 0, high = environment._mailActors.Count - 1;
            while (low <= high)
            {
                int middle = (low + high) / 2;
                SourceMailActorRef actor = environment._mailActors[middle];
                if (actor.Id == id) return actor;
                if (actor.Id < id) low = middle + 1; else high = middle - 1;
            }
            return SourceMailActorRef.Released();
        }
    }

    public static async Task<SourceMailActorRef> ReadyAsync(SourceMailActorRef actor)
    {
        await actor.GetReady();
        return actor;
    }

    public static SourceStageActorRef SpawnStageActor(Type input, Type output,
        Func<SourceLocalActorContext, SourceStageBehavior> factory, bool supervised = false, int mailboxCapacity = 0)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        ActorRuntime.ActorWorkersSupervisor? workers = environment.SelectWorkers(supervised, mailboxCapacity, stage: true);
        lock (environment._stageActors)
        {
            if (Volatile.Read(ref environment._stopping) != 0) throw new OperationCanceledException("Source root stopped");
            environment._stageActors.RemoveAll(stage => environment.RetiredChild(stage.GetDone()));
            if (environment._stageActors.Count >= SourceWorkersPolicy.MaximumChildren)
                throw GuestResults.Throw(new GuestError("SpawnError", "E_SPAWN_QUOTA: streaming actor admission exhausted"));
            try
            {
                var stage = SourceStageActorRef.Spawn(environment._runtime, environment._scheduler, input, output, context =>
                {
                    SourceStageBehavior behavior = environment.InProcessContext(() => factory(context));
                    return new SourceStageBehavior(mail => environment.InProcessContext(() => behavior.RunReceive(mail)),
                        behavior.TearDown is null ? null : teardown => environment.InProcessContext(() => { behavior.TearDown(teardown); return true; }));
                }, workers);
                environment._stageActors.Add(stage);
                return stage;
            }
            catch (InvalidOperationException failure) when (failure.Message.StartsWith("E_SPAWN_", StringComparison.Ordinal) ||
                failure.Message.StartsWith("E_SUPERVISOR_", StringComparison.Ordinal))
            {
                throw GuestResults.Throw(new GuestError("SpawnError", failure.Message));
            }
        }
    }

    public static SourceOperation<SourceActorPipeGraph, SourceIoError> ConnectActorPipe(SourcePullStream<string> input,
        params SourceStageActorRef[] stages)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        lock (environment._stageActors)
            return SourceActorPipeGraph.Commit(input, environment._scheduler, CurrentSourceCancellation(), stages);
    }

    private T InProcessContext<T>(Func<T> callback)
    {
        SourceHttpEnvironment? prior = CurrentEnvironment.Value;
        CurrentEnvironment.Value = this;
        try { return callback(); }
        finally { CurrentEnvironment.Value = prior; }
    }

    public static SourceTaskHandle<T> StartTask<T>(Func<Task<T>> body, bool discard = false) =>
        StartOwnedTask([], body, discard);


    public static SourceTaskHandle<T> StartOwnedTask<T>(IReadOnlyList<ISourceTcpMove> moves,
        Func<Task<T>> body, bool discard = false)
    {
        SourceHttpEnvironment environment = CurrentProcess();
        long owner = TaskIdentity.Value;
        lock (environment._childTasks)
        {
            int transferred = 0, validated = 0;
            long identity = 0;
            try
            {
                foreach (ISourceTcpMove move in moves)
                {
                    move.ValidateMove(owner);
                    ++validated;
                }
                CurrentSourceCancellation().ThrowIfCancellationRequested();
                environment._childTasks.RemoveAll(task => task.TryRetireJoined());
                if (environment._childTasks.Count >= MaximumSourceTasks)
                    throw new InvalidOperationException("Source structured task scope exceeded its quota");
                identity = checked(++environment._nextTaskIdentity);
                SourceTaskHandle<T> Create()
                {
                    foreach (ISourceTcpMove move in moves)
                    {
                        move.MoveTo(owner, identity);
                        ++transferred;
                    }
                    return new SourceTaskHandle<T>(SourceMailActorRef.CurrentScheduler ?? environment._scheduler, body, CurrentSourceCancellation(), identity,
                        environment._tcp is null ? null : environment._tcp.RetireOwnerAsync, discard);
                }
                if (TaskScope.Value is { } scope) return scope.Admit(Create);
                var task = Create();
                environment._childTasks.Add(task);
                return task;
            }
            catch
            {
                for (int at = transferred - 1; at >= 0; --at) moves[at].MoveTo(identity, owner);
                for (int at = 0; at < validated; ++at) moves[at].RetireFailedMove(owner);
                throw;
            }
        }
    }

    public static SourceTaskScope OpenTaskScope()
    {
        _ = CurrentProcess();
        return new SourceTaskScope();
    }

    /// <summary>For the tasks of main. When main fails, their cleanup has a limit.</summary>
    public static SourceTaskScope OpenMainScope() => new(main: CurrentProcess());

    /// <summary>For `task scope { }`: a failed task stops the code inside.</summary>
    public static SourceTaskScope OpenStoppingScope()
    {
        CancellationToken outer = CurrentSourceCancellation();
        outer.ThrowIfCancellationRequested();
        return new SourceTaskScope(outer);
    }

    private async Task RetireSourceChildrenAsync()
    {
        ISourceChildTask[] tasks;
        SourceLocalActorRef[] actors;
        SourceStageActorRef[] stages;
        SourceMailActorRef[] mailActors;
        lock (_mailActors) mailActors = _mailActors.ToArray();
        lock (_stageActors) stages = _stageActors.ToArray();
        lock (_childTasks) tasks = _childTasks.ToArray();
        lock (_localActors) actors = _localActors.ToArray();
        foreach (ISourceChildTask task in tasks) task.Cancel();
        foreach (SourceStageActorRef stage in stages) stage.Stop();
        foreach (SourceLocalActorRef actor in actors) actor.Stop();
        await RetireDurableActorsAsync();
        EndActorsIfInterrupted(ending: true);
        try
        {
            // Reverse registration order: a child ends before the actor that
            // spawned it. A failed actor still reports below.
            foreach (SourceMailActorRef actor in mailActors.Reverse())
            {
                actor.Stop();
                await Task.WhenAny(actor.Done);
            }
            await Task.WhenAll(actors.Select(actor => actor.Done).Concat(stages.Select(stage => stage.GetDone()))
                .Concat(mailActors.Select(actor => actor.Done)));
            int dropped = mailActors.Sum(actor => actor.Unhandled);
            if (dropped != 0)
                ReportLine(dropped + (dropped == 1 ? " message was" : " messages were") + " not handled, because " +
                    (_mainFailed ? "main failed" : "the program was stopped"));
        }
        finally
        {
            try { await Task.WhenAll(tasks.Select(task => task.RetireAsync())); }
            finally { await _runtime.JoinWorkersSupervisorAsync(_workers); }
        }
        _retiredChildFailure?.Throw();
        if (_workers.Quota.Usage != default)
            throw new InvalidOperationException("E_SPAWN_QUOTA: workers resources survived physical retirement");
    }

    public static SourceContextAwait Await(Task task, SourceHttpMail? mail) => new(task, mail);
    public static SourceContextAwait<T> Await<T>(Task<T> task, SourceHttpMail? mail) => new(task, mail);

    public static long MonotonicNanoseconds() =>
        checked((long)((Int128)System.Diagnostics.Stopwatch.GetTimestamp() * 1_000_000_000 /
            System.Diagnostics.Stopwatch.Frequency));
    public static long UnixMilliseconds() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    public static string UniqueId() => Guid.NewGuid().ToString("D");

    // A source-level cooperative checkpoint suspends even when no I/O
    // precedes it. Task.Yield captures the authenticated root TaskScheduler,
    // which requeues the continuation on an existing shared carrier.
    public static async Task CooperateAsync()
    {
        SourceHttpEnvironment environment = CurrentProcess();
        if (!ReferenceEquals(TaskScheduler.Current, environment._scheduler) && SourceMailActorRef.Running is null)
            throw new InvalidOperationException("Cooperation requires the owning root scheduler");
        CancellationToken cancellation = CurrentSourceCancellation();
        cancellation.ThrowIfCancellationRequested();
        await Task.Yield();
        cancellation.ThrowIfCancellationRequested();
    }

    public static async Task SleepAsync(long milliseconds)
    {
        if (milliseconds is < 0 or > 86_400_000)
            throw GuestResults.Throw(new GuestError("BoundsError", "Source timer delay exceeds quota"));
        var environment = CurrentProcess();
        CancellationToken cancellation = CurrentSourceCancellation();
        cancellation.ThrowIfCancellationRequested();
        var completion = new TaskCompletionSource<SocketReadiness>(TaskCreationOptions.RunContinuationsAsynchronously);
        var reactor = TaskScheduler.Current is SourceStageActorRef.OperationScheduler helper
            ? helper.TimerReactor : SourceMailActorRef.Current?.OwnTimerReactor ?? environment._reactor;
        var timer = reactor.TryTimer(TimeSpan.FromMilliseconds(milliseconds),
            state => completion.TrySetResult(state)) ??
            throw GuestResults.Throw(new GuestError("ResourceLimitError", "Source timer admission exhausted"));
        using var registration = cancellation.Register(() => reactor.Cancel(timer));
        SocketReadiness outcome = await completion.Task;
        cancellation.ThrowIfCancellationRequested();
        if (outcome != SocketReadiness.Ready)
            throw GuestResults.Throw(new GuestError("IoError", "Source timer revoked"));
    }

    internal static long CurrentTcpOwner(SourceTcpHost host)
    {
        if (!ReferenceEquals(CurrentEnvironment.Value?._tcp, host))
            throw GuestResults.Throw(new GuestError("PermissionError", "TCP capability belongs to another root"));
        return TaskIdentity.Value;
    }

    public static Task<SourceNioListener> ListenTcpAsync(string host, long port) =>
        (CurrentEnvironment.Value?._tcp ?? throw new InvalidOperationException("TCP listener requires root network capability"))
            .Listen(host, port, CurrentSourceCancellation());

    public static GuestError? ConfigureHttpPool(string origin, long connections, long waiters, long idle,
        long age, long timeout) =>
        (CurrentEnvironment.Value?._client ?? throw new InvalidOperationException("HTTP pool requires root capability"))
            .Configure(origin, connections, waiters, idle, age, timeout);

    public static Task<SourceClientResponse> HttpRequest(string method, string url,
        IReadOnlyList<KeyValuePair<string, string>> headers, SourceHttpMail? mail)
    {
        SourceHttpClientHost client = mail?.HttpClient ??
            (CurrentEnvironment.Value?._client ?? throw new InvalidOperationException("No HTTP client capability"));
        return client.Request(method, url, headers, mail, mail?.OutputCancellation ?? CurrentSourceCancellation());
    }

    /// <summary>Like <see cref="HttpRequest"/>, but with the end-to-end headers and the
    /// unread body of <paramref name="exchange"/>.</summary>
    public static Task<SourceClientResponse> HttpForward(SourceHttpExchange exchange, string method, string url,
        IReadOnlyList<KeyValuePair<string, string>> headers, long maximumBody, SourceHttpMail? mail)
    {
        SourceHttpClientHost client = mail?.HttpClient ?? throw new InvalidOperationException("HTTP forward requires an HTTP actor");
        InboundRequest inbound = exchange.TakeInbound(maximumBody);
        return client.Request(method, url, headers, mail, mail.OutputCancellation, inbound);
    }

    public static SourceHttpListener ListenProxy(string address, long port,
        long backlog, long maximumBody, long requestTimeoutMilliseconds) =>
        Listen(address, port, backlog, maximumBody, requestTimeoutMilliseconds, proxy: true);

    public static SourceHttpListener Listen(string address, long port,
        long backlog, long maximumBody, long requestTimeoutMilliseconds) =>
        Listen(address, port, backlog, maximumBody, requestTimeoutMilliseconds, proxy: false);

    private static SourceHttpListener Listen(string address, long port,
        long backlog, long maximumBody, long requestTimeoutMilliseconds, bool proxy)
    {
        var environment = CurrentEnvironment.Value ??
            throw new InvalidOperationException("http.listen requires the root supervisor");
        SourceProcessLaunch.AuthorizeListen(address, port, environment._client is not null);
        var options = new ActorHttpServerOptions
        {
            Address = IPAddress.Parse(address), Port = checked((int)port),
            MaxRequests = checked((int)backlog), MaxBodyBytes = checked((int)maximumBody),
            RequestTimeout = TimeSpan.FromMilliseconds(requestTimeoutMilliseconds), Proxy = proxy
        };
        lock (environment._listenerGate)
        {
            if (Volatile.Read(ref environment._stopping) != 0)
                throw new OperationCanceledException("Source root is stopping");
            var listener = SourceHttpListener.Start(environment._runtime, options, environment._stdout, environment._scheduler, environment._client);
            environment._listeners.Add(listener);
            return listener;
        }
    }
}

/// <summary>The root receives owned exchanges from the actual listening
/// socket. Admission remains reserved until actor response/retirement.</summary>
public sealed class SourceHttpListener : IAsyncDisposable
{
    private readonly Channel<SourceHttpExchange> _accepted;
    private ActorHttpServer? _server;
    private readonly HostContinuationScheduler _scheduler;
    private int _closed, _serving;

    private SourceHttpListener(int capacity, HostContinuationScheduler scheduler)
    {
        _scheduler = scheduler;
        _accepted = Channel.CreateBounded<SourceHttpExchange>(new BoundedChannelOptions(capacity)
        {
            FullMode = BoundedChannelFullMode.Wait,
            SingleReader = false,
            SingleWriter = false
        });
    }

    internal static SourceHttpListener Start(ActorRuntime runtime, ActorHttpServerOptions options,
        SourceStdout stdout, HostContinuationScheduler scheduler, SourceHttpClientHost? client)
    {
        var listener = new SourceHttpListener(options.MaxRequests, scheduler);
        listener._server = ActorHttpServer.StartSource(runtime, listener.Publish, options, stdout, client);
        return listener;
    }

    private void Publish(SourceHttpExchange exchange)
    {
        exchange.MarkQueued();
        if (!_accepted.Writer.TryWrite(exchange))
            exchange.Reject(503);
    }

    public long Port => _server!.Address.Port;
    public long Active => _server!.ActiveRequests;
    public long Accepted => _server!.Accepted;
    public long Rejected => _server!.Rejected;
    public long Completed => _server!.Completed;
    public long PeakActive => _server!.PeakActive;
    public async Task<SourceHttpExchange> AcceptAsync()
    {
        while (true)
        {
            SourceHttpExchange exchange = await _accepted.Reader.ReadAsync();
            if (exchange.CanRespond)
            {
                exchange.MarkAccepted();
                return exchange;
            }
        }
    }

    // Compiled read-receiver dispatcher callbacks execute as root-supervisor
    // logical lanes on the root carrier scheduler. The runtime does not
    // examine routes, construct responses, or execute application closures on
    // a separate thread.
    public async Task ServeAsync(Func<SourceHttpExchange, Task> dispatch, long lanes)
    {
        ArgumentNullException.ThrowIfNull(dispatch);
        if (lanes is < 1 or > 16 || Interlocked.CompareExchange(ref _serving, 1, 0) != 0)
            throw new InvalidOperationException("Invalid or overlapping source HTTP serve lanes");
        try
        {
            async Task Lane()
            {
                while (Volatile.Read(ref _closed) == 0)
                {
                    SourceHttpExchange exchange;
                    try { exchange = await AcceptAsync(); }
                    catch (ChannelClosedException) { return; }
                    catch (OperationCanceledException) when (Volatile.Read(ref _closed) != 0) { return; }
                    try { await dispatch(exchange); }
                    catch (Exception)
                    {
                        if (exchange.CanRespond) exchange.Reject(500);
                    }
                }
            }
            Task[] work = new Task[checked((int)lanes)];
            for (int i = 0; i < work.Length; i++) work[i] = _scheduler.Run(Lane);
            await Task.WhenAll(work);
        }
        finally { Volatile.Write(ref _serving, 0); }
    }

    public async Task ShutdownAsync(long milliseconds)
    {
        if (milliseconds < 0) throw new ArgumentOutOfRangeException(nameof(milliseconds));
        await DisposeAsync();
    }

    public async ValueTask DisposeAsync()
    {
        if (Interlocked.Exchange(ref _closed, 1) != 0) return;
        _accepted.Writer.TryComplete();
        while (_accepted.Reader.TryRead(out SourceHttpExchange? exchange))
            exchange.Reject(503);
        if (_server is not null) await _server.DisposeAsync();
    }
}

internal sealed record SourceHttpSelection(SourceHttpHandler? Handler, ActorHttpResponse? Direct);

internal sealed class SourceHttpMetadata(CarrierHttpConnection http, SourceStdout? output, SourceHttpClientHost? client)
{
    internal SourceStdout? Output { get; } = output;
    internal SourceHttpClientHost? Client { get; } = client;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    internal string RequestId { get; } = HostTokens.Next().ToString("D");
    internal long AdmittedNs { get; } = http.AdmittedNs;
    internal long HttpQueuedNs { get; set; }
    internal long AcceptReadyNs { get; set; }
    internal string Method { get; } = http.Method;
    internal string Target { get; } = http.Target;
    internal string[] Segments { get; } = DecodePath(http.Path);
    internal IReadOnlyDictionary<string, string> RequestHeaders { get; } =
        new Dictionary<string, string>(http.Headers, StringComparer.OrdinalIgnoreCase);
    internal Dictionary<string, string> ResponseHeaders { get; } = new(StringComparer.OrdinalIgnoreCase);
    internal Dictionary<string, List<string>> Parameters { get; } = new(StringComparer.Ordinal);
    internal string OperationId { get; set; } = "";
    internal long PipelineId { get; set; } = -1;
    internal long ContractId { get; set; } = -1;

    internal string RequestHeader(string name) => RequestHeaders.GetValueOrDefault(name, "");

    internal void SetHeader(string name, string value) =>
        HttpExchangeLease.ValidateResponseHeader(ResponseHeaders, name, value, sourceValidation: true);

    internal void AddParameter(string name, string value)
    {
        if (!Parameters.TryGetValue(name, out var values))
        {
            if (Parameters.Count == 128) throw new InvalidOperationException("HTTP parameter budget exceeded");
            values = [];
            Parameters.Add(name, values);
        }
        if (values.Count == 128) throw new InvalidOperationException("HTTP parameter value budget exceeded");
        values.Add(value);
    }

    internal string Query(string name)
    {
        int start = Target.IndexOf('?');
        if (start < 0) return "";
        foreach (string item in Target[(start + 1)..].Split('&'))
        {
            int equals = item.IndexOf('=');
            string key = equals < 0 ? item : item[..equals];
            if (Decode(key, query: true) == name)
                return equals < 0 ? "" : Decode(item[(equals + 1)..], query: true);
        }
        return "";
    }

    private static string[] DecodePath(string path)
    {
        if (path == "/") return [];
        if (!path.StartsWith('/')) throw new HttpFramingException(400);
        return path[1..].Split('/').Select(segment =>
        {
            string decoded = Decode(segment, query: false);
            if (decoded is "." or "..") throw new HttpFramingException(400);
            return decoded;
        }).ToArray();
    }

    private static string Decode(string text, bool query)
    {
        byte[] bytes = new byte[text.Length];
        int count = 0;
        for (int i = 0; i < text.Length; i++)
        {
            char c = text[i];
            if (c == '%')
            {
                if (i + 2 >= text.Length || !byte.TryParse(text.AsSpan(i + 1, 2),
                    System.Globalization.NumberStyles.AllowHexSpecifier,
                    System.Globalization.CultureInfo.InvariantCulture, out byte decoded))
                    throw new HttpFramingException(400);
                bytes[count++] = decoded;
                i += 2;
            }
            else bytes[count++] = query && c == '+' ? (byte)' ' : checked((byte)c);
        }
        try
        {
            string decoded = StrictUtf8.GetString(bytes, 0, count);
            if (decoded.Any(char.IsControl)) throw new HttpFramingException(400);
            return decoded;
        }
        catch (DecoderFallbackException) { throw new HttpFramingException(400); }
    }
}

/// <summary>Source ownership facade. Supervisor dispatch consumes the
/// pending request's selection authority; the actor side has independent
/// generation and turn fences from the runtime exchange lease.</summary>
public sealed class SourceHttpExchange
{
    private readonly SourceHttpMetadata _metadata;
    private readonly SourceHttpMail? _mail;
    private readonly ActorHttpExchange? _actorExchange;
    private readonly TaskCompletionSource<SourceHttpSelection>? _selection;
    private readonly TaskCompletionSource? _response;
    private readonly CancellationToken _cancellation;
    private int _consumed;
    private bool _directSelected;
    private bool _byteResponseAttempt;

    internal SourceHttpExchange(SourceHttpMetadata metadata, CancellationToken cancellation)
    {
        _metadata = metadata;
        _cancellation = cancellation;
        _selection = new(TaskCreationOptions.RunContinuationsAsynchronously);
        _response = new(TaskCreationOptions.RunContinuationsAsynchronously);
    }

    internal SourceHttpExchange(SourceHttpMail mail, ActorHttpExchange exchange)
    {
        _mail = mail;
        _actorExchange = exchange;
        _metadata = exchange.SourceMetadata(mail.CurrentContext);
    }

    private ActorContext Actor => _mail?.CurrentContext ??
        throw new InvalidOperationException("HTTP exchange requires the current actor turn");

    public bool CanRespond => Volatile.Read(ref _consumed) == 0 && !_cancellation.IsCancellationRequested;
    public string Method => Read(() => _metadata.Method);
    public string Target => Read(() => _metadata.Target);
    public string OperationId => Read(() => _metadata.OperationId);
    public long PipelineId => Read(() => _metadata.PipelineId);
    public long ContractId => Read(() => _metadata.ContractId);
    public long PathSize => Read(() => _metadata.Segments.Length);
    public string PathAt(long index) => Read(() => _metadata.Segments[checked((int)index)]);
    public string Header(string name) => Read(() => _metadata.RequestHeader(name));
    public string Query(string name) => Read(() => _metadata.Query(name));
    public string Cookie(string name) => Read(() =>
    {
        foreach (string pair in _metadata.RequestHeader("Cookie").Split(';'))
        {
            int separator = pair.IndexOf('=');
            if (separator >= 0 && pair[..separator].Trim() == name)
                return pair[(separator + 1)..].Trim();
        }
        return "";
    });
    public string ParamAt(string name, long index) => Read(() =>
        _metadata.Parameters.TryGetValue(name, out var values) && index >= 0 && index < values.Count
            ? values[checked((int)index)] : "");
    public string RequestId
    {
        get
        {
            RequireLive();
            return _actorExchange?.RequestId(Actor) ?? _metadata.RequestId;
        }
    }
    public long AdmittedNs => Read(() => _metadata.AdmittedNs);
    public long HttpQueuedNs => Read(() => _metadata.HttpQueuedNs);
    public long AcceptReadyNs => Read(() => _metadata.AcceptReadyNs);
    public long MoveToClaimNs => _actorExchange?.MoveToClaimNs(Actor) ??
        throw new InvalidOperationException("move_to_claim_ns requires claimed actor exchange");

    internal void MarkQueued() => _metadata.HttpQueuedNs = SourceHttpEnvironment.MonotonicNanoseconds();
    internal void MarkAccepted() => _metadata.AcceptReadyNs = SourceHttpEnvironment.MonotonicNanoseconds();

    public string ServerTiming
    {
        get
        {
            RequireLive();
            return _actorExchange?.SourceTiming(Actor) ?? "";
        }
    }
    public long ParamSize(string name) => Read(() => _metadata.Parameters.TryGetValue(name, out var values) ? values.Count : 0);
    public string Param(string name) => Read(() => _metadata.Parameters.TryGetValue(name, out var values) && values.Count != 0 ? values[0] : "");

    public void SetRoute(string operationId, long pipeline, long contract)
    {
        RequireSupervisor();
        _metadata.OperationId = operationId;
        _metadata.PipelineId = pipeline;
        _metadata.ContractId = contract;
    }

    public void AddParam(string name, string value)
    {
        RequireSupervisor();
        _metadata.AddParameter(name, value);
    }

    public void SetHeader(string name, string value)
    {
        RequireLive();
        if (_actorExchange is not null) _actorExchange.SetSourceResponseHeader(Actor, name, value);
        else _metadata.SetHeader(name, value);
    }

    public string BodyText()
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Body text requires the receiving actor");
        return _actorExchange.ReadBodyText(Actor);
    }

    public long[] ReadChunk(long maximum)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Chunk read requires receiving actor");
        return _actorExchange.ReadChunk(Actor, checked((int)maximum));
    }

    public Task Start(long status, string contentType)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Stream requires receiving actor");
        return _actorExchange.StartStream(Actor, checked((int)status), contentType);
    }

    public Task Write(string text)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Stream requires receiving actor");
        byte[] bytes = Encoding.UTF8.GetBytes(text);
        try { return _actorExchange.WriteChunk(Actor, bytes); }
        finally { System.Security.Cryptography.CryptographicOperations.ZeroMemory(bytes); }
    }

    public Task WriteBytes(IEnumerable<long> values)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Stream requires receiving actor");
        byte[] bytes = values.Select(value => checked((byte)value)).ToArray();
        try { return _actorExchange.WriteChunk(Actor, bytes); }
        finally { System.Security.Cryptography.CryptographicOperations.ZeroMemory(bytes); }
    }

    public Task Finish()
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Stream requires receiving actor");
        Task finished = _actorExchange.FinishStream(Actor);
        Interlocked.Exchange(ref _consumed, 1);
        return finished;
    }

    internal InboundRequest TakeInbound(long maximum)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("HTTP forward requires the receiving actor");
        if (maximum is < 0 or > int.MaxValue) throw GuestResults.Throw(new GuestError("HttpError", "Invalid HTTP body quota"));
        return _actorExchange.TakeInbound(Actor, maximum);
    }

    /// <summary>Answers with an origin body that the host copies.</summary>
    public Task Relay(long status, string contentType, SourceClientBody body, long maximum) =>
        StartRelay(body.Lease, whole: true, maximum, () => checked((int)status), contentType);

    /// <summary>Answers with an origin response that the host copies, status and headers included.</summary>
    public Task RelayResponse(SourceClientResponse response, long maximum)
    {
        SourceHttpClientHost.Lease origin = response.TakeAll(out bool whole);
        return StartRelay(origin, whole, maximum, () => checked((int)origin.Status), null);
    }

    private Task StartRelay(SourceHttpClientHost.Lease origin, bool whole, long maximum, Func<int> status, string? contentType)
    {
        try
        {
            if (!whole) throw new ArgumentException("HTTP response body was already taken");
            if (maximum is < 0 or > int.MaxValue) throw new ArgumentException("Invalid HTTP body quota");
            return StartTransfer((exchange, respondable) =>
            {
                origin.ReserveForCopy();
                return exchange.Relay(Actor, status(), contentType, origin, maximum, respondable);
            });
        }
        catch
        {
            // The body is used up on every path.
            origin.Discard();
            throw;
        }
    }

    /// <summary>Connects a CONNECT client to <paramref name="authority"/> until both have finished.</summary>
    public Task Tunnel(string authority, long idle) => StartTransfer((exchange, respondable) =>
    {
        if (_metadata.Method != "CONNECT") throw new ArgumentException("A tunnel needs the method CONNECT");
        if (idle is < 1 or > 86_400_000) throw new ArgumentException("Invalid tunnel idle time");
        string endpoint;
        try { endpoint = SourceProcessLaunch.ParseEndpoint(authority); }
        catch (UnauthorizedAccessException error) { throw new ArgumentException(error.Message); }
        if (endpoint.EndsWith(":0", StringComparison.Ordinal)) throw new ArgumentException("Invalid tunnel destination");
        if (!SourceProcessLaunch.CanConnect(endpoint))
            throw GuestResults.Throw(new GuestError("PermissionError", "Outbound connection was not granted"));
        return exchange.Tunnel(Actor, int.Parse(endpoint.AsSpan(10), System.Globalization.CultureInfo.InvariantCulture), (int)idle, respondable);
    });

    // While the host copies, the exchange has no other answer. After a failure
    // that sent nothing it can be answered again.
    private Task StartTransfer(Func<ActorHttpExchange, Action, Task> start)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Host copy requires the receiving actor");
        Interlocked.Exchange(ref _consumed, 1);
        try { return start(_actorExchange, () => Volatile.Write(ref _consumed, 0)); }
        catch (Exception error)
        {
            Volatile.Write(ref _consumed, 0);
            if (error is ArgumentException or OverflowException) throw GuestResults.Throw(new GuestError("HttpError", error.Message));
            throw;
        }
    }

    public void Abort()
    {
        if (!_byteResponseAttempt || _actorExchange?.SourceResponseCompletion.IsFaulted != true)
            RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Abort requires receiving actor");
        _actorExchange.Abort(Actor);
        Interlocked.Exchange(ref _consumed, 1);
    }

    public Task Respond(long status, string contentType, string body)
    {
        RequireLive();
        if (_actorExchange is not null)
        {
            _actorExchange.Respond(Actor, checked((int)status), contentType, body);
            Interlocked.Exchange(ref _consumed, 1);
            return _actorExchange.SourceResponseCompletion;
        }
        var response = new ActorHttpResponse(checked((int)status), contentType, body);
        Consume();
        _directSelected = true;
        _selection!.TrySetResult(new SourceHttpSelection(null, response));
        return _response!.Task;
    }

    public Task RespondBytes(long status, string contentType, IEnumerable<long> values)
    {
        RequireLive();
        if (_actorExchange is null) throw new InvalidOperationException("Byte response requires receiving actor");
        try { _actorExchange.RespondBytes(Actor, checked((int)status), contentType, values); }
        catch (ArgumentException error) { throw GuestResults.Throw(new GuestError("HttpError", error.Message)); }
        _byteResponseAttempt = true;
        Interlocked.Exchange(ref _consumed, 1);
        return _actorExchange.SourceResponseCompletion;
    }

    internal void Dispatch(SourceHttpHandler handler)
    {
        RequireSupervisor();
        Consume();
        _selection!.TrySetResult(new SourceHttpSelection(handler, null));
    }

    internal void Reject(int status)
    {
        if (Interlocked.Exchange(ref _consumed, 1) == 0)
            _selection!.TrySetResult(new SourceHttpSelection(null,
                new ActorHttpResponse(status, "text/plain", "")));
    }

    internal Task<SourceHttpSelection> Selection => _selection!.Task;
    internal void CompleteDirect(Exception? failure)
    {
        if (!_directSelected) return;
        if (failure is null) _response!.TrySetResult();
        else _response!.TrySetException(failure);
    }

    private T Read<T>(Func<T> read)
    {
        RequireLive();
        return read();
    }

    private void RequireLive()
    {
        if (!CanRespond) throw new InvalidOperationException("HTTP exchange already consumed or cancelled");
        if (_actorExchange is not null) _actorExchange.ValidateSourceOwner(Actor);
    }

    private void RequireSupervisor()
    {
        RequireLive();
        if (_selection is null) throw new InvalidOperationException("HTTP routing requires supervisor ownership");
    }

    private void Consume()
    {
        if (_cancellation.IsCancellationRequested || Interlocked.Exchange(ref _consumed, 1) != 0)
            throw new InvalidOperationException("HTTP exchange already consumed or cancelled");
    }
}

/// <summary>Opaque compiler-bound handler identity. Each selected request
/// creates its own actor claim; the descriptor's policy determines reuse.</summary>
public sealed class SourceHttpHandler
{
    internal ActorHttpEndpoint Endpoint { get; }
    /// <summary>Chooses the code of its actors, if the program can be deployed to.</summary>
    internal SourceHttpCohort? Cohort { get; }
    internal int PoolSize { get; private set; }
    private long _created, _reused;
    private readonly object _poolGate = new();
    private SourceHttpActorPool? _pool;
    private ActorHttpServer? _poolOwner;

    public SourceHttpHandler(ActorHttpEndpoint endpoint)
    {
        Endpoint = endpoint;
        Cohort = SourceHttpEnvironment.HttpCohort(endpoint.SourceName);
    }

    public bool Isolated => Endpoint.Kind == ActorKind.Private;
    public long Created => Interlocked.Read(ref _created);
    public long Reused => Interlocked.Read(ref _reused);
    internal void RecordCreation() => Interlocked.Increment(ref _created);
    internal void RecordReuse() => Interlocked.Increment(ref _reused);

    public SourceHttpHandler Pooled(long size)
    {
        if (size < 1 || size > 4096) throw new ArgumentOutOfRangeException(nameof(size));
        PoolSize = checked((int)size);
        return this;
    }

    public void Dispatch(SourceHttpExchange exchange) => exchange.Dispatch(this);

    internal SourceHttpActorPool GetPool(ActorRuntime runtime, HostContinuationScheduler scheduler, ActorHttpServer owner)
    {
        lock (_poolGate)
        {
            if (_poolOwner is not null && !ReferenceEquals(owner, _poolOwner))
                throw new InvalidOperationException("HTTP handler pool cannot be assigned to two listeners");
            _poolOwner = owner;
            return _pool ??= new SourceHttpActorPool(runtime, scheduler, this, PoolSize);
        }
    }

    internal async ValueTask DisposePoolAsync(ActorHttpServer owner)
    {
        SourceHttpActorPool? pool;
        lock (_poolGate)
        {
            if (!ReferenceEquals(_poolOwner, owner)) return;
            pool = _pool;
        }
        if (pool is not null) await pool.DisposeAsync();
    }
}

/// <summary>The source mailbox token is opaque and single-use. No socket or
/// claim authority escapes the runtime-bound receiving physical turn.</summary>
public sealed class SourceHttpMail
{
    private ActorContext _actor;
    private ActorHttpExchange? _exchange;
    private ActorHttpExchange? _claimed;
    private bool _awaited;
    private bool _stateGuard;
    private bool _paused;
    private ExceptionDispatchInfo? _awaitRegistrationFailure;
    internal bool EndRequested { get; private set; }
    internal ActorContext CurrentContext => _actor;


    public SourceHttpMail(ActorContext actor, ActorHttpExchange exchange)
    {
        _actor = actor;
        _exchange = exchange;
    }

    public SourceHttpMail Value => this;

    public SourceHttpExchange Claim()
    {
        ActorHttpExchange exchange = Interlocked.Exchange(ref _exchange, null) ??
            throw new InvalidOperationException("HTTP mailbox ticket already claimed");
        exchange.ValidateSourceOwner(_actor);
        _claimed = exchange;
        return new SourceHttpExchange(this, exchange);
    }
    public void BeginLogicalReceive(Func<Task> receive)
    {
        _actor.ValidateActiveTurn();
        ActorHttpExchange exchange = _exchange ?? _claimed ??
            throw new InvalidOperationException("HTTP logical receive has no exchange");
        Task task = receive();
        ValidateAwaitRegistration();
        exchange.BindSourceTask(_actor, task, this);
    }

    internal CancellationToken OutputCancellation =>
        (_claimed ?? _exchange ?? throw new InvalidOperationException("No output invocation")).SourceCancellation;

    internal SourceStdout Output
    {
        get
        {
            _actor.ValidateActiveTurn();
            ActorHttpExchange exchange = _claimed ?? _exchange ??
                throw new InvalidOperationException("No source exchange for output context");
            return exchange.SourceMetadata(_actor).Output ??
                throw new InvalidOperationException("No source process output capability");
        }
    }

    internal void ValidateHttpClientOwner()
    {
        _actor.ValidateActiveTurn();
        (_claimed ?? _exchange ?? throw new InvalidOperationException("No HTTP invocation"))
            .ValidateSourceOwner(_actor);
    }

    internal SourceHttpClientHost HttpClient
    {
        get
        {
            ValidateHttpClientOwner();
            return (_claimed ?? _exchange)!.SourceMetadata(_actor).Client ??
                throw new InvalidOperationException("HTTP client was not admitted");
        }
    }

    public SourceActorTrapAwait TrapAwait(Func<Task> start) => new(this, start);
    public SourceActorTrapAwait<T> TrapAwait<T>(Func<Task<T>> start) => new(this, start);

    public SourceActorCooperate Cooperate() => new(this);
    public SourceActorAwait Await(Task task) => new(this, task);
    public SourceActorAwait<T> Await<T>(Task<T> task) => new(this, task);

    // The compiler uses these only for direct calls within this invocation.
    // A member that parks on I/O, waits again, or has no cooperative handoff
    // uses the existing task observer and mailbox delivery path.
    public SourceActorAwait AwaitMember(Task task) => new(this, task) { Member = true };
    public SourceActorAwait<T> AwaitMember<T>(Task<T> task) => new(this, task) { Member = true };

    private CooperativeHandoff? _cooperative;

    // One optional return per handoff. Only the authenticated actor turn can
    // attach it and only its own committed token can consume it. No task
    // completion callback can enter guest code on a producer thread.
    private sealed class CooperativeHandoff(SourceHttpMail mail, ActorHttpExchange exchange, Action resume)
    {
        private Task? _member;
        private Action? _caller;
        internal bool Contended { get; set; }

        internal bool Attach(Task member, Action caller)
        {
            if (Contended || _member is not null) return false;
            _member = member;
            _caller = caller;
            return true;
        }

        internal void Resume(ActorContext next)
        {
            if (next.Self != mail._actor.Self || !ReferenceEquals(mail._cooperative, this))
                throw new InvalidOperationException("Foreign or stale cooperative HTTP handoff");
            mail._cooperative = null;
            mail._actor = next;
            resume();
            if (_member is null || mail._awaitRegistrationFailure is not null) return;
            if (!_member.IsCompleted)
            {
                mail.ScheduleAwait(_member, _caller!);
                return;
            }
            // The helper unwound on this same turn. Check lease generation,
            // actor authority and cancellation again before its caller runs.
            exchange.ValidateSourceOwner(next);
            _caller!();
        }
    }

    internal void ScheduleAwait(Task task, Action resume, bool member = false) =>
        ScheduleHandoff(task, resume, member);

    internal void ScheduleCooperate(Action resume) => ScheduleHandoff(null, resume, false);

    private void ScheduleHandoff(Task? task, Action resume, bool member)
    {
        if (_awaitRegistrationFailure is not null) return;
        try
        {
            _actor.ValidateActiveTurn();
            if (_stateGuard) throw new InvalidOperationException("Actor state guard cannot suspend");
            ActorHttpExchange exchange = _claimed ?? _exchange ??
                throw new InvalidOperationException("HTTP await has no exchange");
            void Resume(ActorContext next)
            {
                if (next.Self != _actor.Self)
                    throw new InvalidOperationException("Await resumed a foreign actor");
                _actor = next;
                resume();
            }
            if (task is null)
            {
                if (_cooperative is { } earlier)
                {
                    // There is no unique child to join. Retain independent
                    // mailbox delivery for both cooperative suspensions.
                    earlier.Contended = true;
                    exchange.ScheduleSourceCooperate(_actor, Resume);
                }
                else
                {
                    _cooperative = new CooperativeHandoff(this, exchange, resume);
                    exchange.ScheduleSourceCooperate(_actor, _cooperative.Resume);
                }
            }
            else
            {
                if (member && _cooperative is { } handoff)
                {
                    exchange.ValidateSourceOwner(_actor);
                    if (handoff.Attach(task, resume)) return;
                }
                exchange.ScheduleSourceAwait(_actor, task, Resume);
            }
        }
        catch (Exception failure)
        {
            // CLR async builders send exceptions from OnCompleted to the
            // global unhandled exception path. Keep registration faults on
            // this authenticated physical turn until the scheduler observes
            // them. A failed registration never creates a runnable frame.
            _awaitRegistrationFailure = ExceptionDispatchInfo.Capture(failure);
        }
    }

    internal void ValidateAwaitRegistration() => _awaitRegistrationFailure?.Throw();

    public void End()
    {
        _actor.ValidateActiveTurn();
        EndRequested = true;
    }

    public void Pause(long milliseconds, Action continuation)
    {
        _actor.ValidateActiveTurn();
        if (_paused || _awaited || _stateGuard || _claimed is null)
            throw new InvalidOperationException("Invalid HTTP logical suspension");
        _paused = true;
        try
        {
            _claimed.ScheduleSourceTimer(_actor, milliseconds, next =>
            {
                if (next.Self != _actor.Self || !_paused)
                    throw new InvalidOperationException("Timer resumed a foreign HTTP actor");
                _actor = next;
                _paused = false;
                continuation();
                ValidateTerminalAwait();
            });
        }
        catch { _paused = false; throw; }
    }

    public void AwaitResponse(Task response)
    {
        if (_awaited || _claimed is null || !ReferenceEquals(response, _claimed.SourceResponseCompletion))
            throw new InvalidOperationException("Actor response future does not match its claimed HTTP envelope");
        _awaited = true;
    }

    public TResult HandleState<TState, TResult>(TState state, bool writable, Func<TState, TResult> callback)
    {
        _actor.ValidateActiveTurn();
        if (_stateGuard) throw new InvalidOperationException("Nested actor state guard");
        _stateGuard = true;
        try { return callback(state); }
        finally { _stateGuard = false; }
    }

    public void HandleState<TState>(TState state, bool writable, Action<TState> callback)
    {
        HandleState(state, writable, value =>
        {
            callback(value);
            return true;
        });
    }

    public string UniqueId()
    {
        _actor.ValidateActiveTurn();
        return Guid.NewGuid().ToString("D");
    }

    public void ValidateTerminalAwait()
    {
        if (!_awaited && !_paused) throw new InvalidOperationException("HTTP receive ended without awaiting its response");
    }
}

/// <summary>Nominal unary ingress: a read-only request and typed return,
/// without the explicit claim/respond capability used by ordinary actors.</summary>
public sealed class SourceUnaryHttpMail(ActorContext actor, ActorHttpRequest request)
{
    public SourceUnaryHttpRequest Value { get; } = new(actor, request);
}

public sealed class SourceUnaryHttpRequest
{
    private readonly ActorContext _actor;
    private readonly ActorHttpRequest _request;

    internal SourceUnaryHttpRequest(ActorContext actor, ActorHttpRequest request)
    {
        _actor = actor;
        _request = request;
    }

    public string BodyText() => _request.ReadBodyText(_actor);
    public string Method => _request.Method(_actor);
    public string Target => _request.Path(_actor);
    public string Header(string name) => _request.Header(_actor, name);
    public static ActorHttpResponse Response(long status, string contentType, string body) =>
        new(checked((int)status), contentType, body);
}
