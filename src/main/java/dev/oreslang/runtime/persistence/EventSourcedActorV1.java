package dev.oreslang.runtime.persistence;

import dev.oreslang.runtime.ActorRuntime;
import dev.oreslang.runtime.ActorRuntime.PrivateMemoryBlock;
import dev.oreslang.runtime.persistence.EventSourcedProgramV1.Decision;
import java.nio.ByteBuffer;
import java.sql.SQLException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.TimeUnit;

/**
 * Runs one event-sourced durable actor. The order of steps is fixed here:
 *
 * <pre>
 * open:    fence older owners, then take the state stored with the last
 *          command, or replay every event if apply_event has changed
 * command: look up the operation, decide, check that the events can be
 *          replayed, store them, publish the new state, reply
 * </pre>
 *
 * One command is in flight at a time, so decide never sees state that a crash
 * could take back. It uses the actor runtime's and the store's threads only.
 */
public final class EventSourcedActorV1 implements AutoCloseable {
    public static final int MAX_WAITING = 256;
    private static final int SCHEMA = 1;

    public enum Status {
        /** The events are stored. A retry returns the same state and version. */
        COMMITTED,
        /** decide returned no events. Nothing is stored, so a retry decides again. */
        NO_CHANGE,
        /** Not accepted, and nothing is stored. A retry decides again. */
        REFUSED,
        /** This operation ID already belongs to another command. */
        CONFLICT,
        /** Too many commands are waiting. Nothing is stored. */
        FULL,
        /** A newer owner exists, and this actor has stopped. */
        STALE,
        /** The command may be stored. The actor has stopped; ask the next owner with the same ID. */
        OUTCOME_UNKNOWN,
        /** This attempt stored nothing, and the actor has stopped. */
        UNAVAILABLE
    }

    /** State and version belong to this command's result, not to a later one. */
    public record Reply(Status status, long state, long version, boolean duplicate, String detail) {}

    /** Test hooks around the commit. */
    interface Probe {
        default void beforeAppend(String operation) {}
        default void afterCommit(String operation) {}
    }

    private record Request(String operation, long command, CompletableFuture<Reply> reply) {
        byte[] bytes() { return encode(command); }
    }

    private final ActorRuntime runtime;
    private final SqliteCommandPersistence store;
    private final EventSourcedProgramV1 program;
    private final Probe probe;
    private final byte[] rules;
    private final CompletableFuture<Reply> ready = new CompletableFuture<>();
    private final CompletableFuture<Void> stopped = new CompletableFuture<>();

    private final ArrayDeque<Request> waiting = new ArrayDeque<>(); // Guards the next three fields too.
    private boolean pumping = true; // A turn is queued or a command is in flight.
    private boolean closing;
    private Request inFlight;

    // Used only on this actor's turns.
    private ActorPersistenceBridge.Activation activation;
    private PrivateMemoryBlock memory; // state, version
    private ActorRuntime.ActorRef<String> actor;

    private EventSourcedActorV1(ActorRuntime runtime, SqliteCommandPersistence store,
                                EventSourcedProgramV1 program, Probe probe) {
        this.runtime = Objects.requireNonNull(runtime);
        this.store = Objects.requireNonNull(store);
        this.program = Objects.requireNonNull(program);
        this.probe = Objects.requireNonNull(probe);
        this.rules = program.replayRules().clone();
        if (rules.length != 32) throw new IllegalArgumentException("replay rules must be a SHA-256 digest");
    }

    /**
     * Takes ownership with a new epoch and starts replay. The host must have
     * authenticated the tenant and entity, and must choose a higher epoch than
     * any earlier owner. This call writes the fence, so it blocks briefly.
     */
    public static EventSourcedActorV1 open(ActorRuntime runtime, SqliteCommandPersistence store, String tenant,
            String entity, long epoch, EventSourcedProgramV1 program) throws SQLException {
        return open(runtime, store, tenant, entity, epoch, program, new Probe() {});
    }

    static EventSourcedActorV1 open(ActorRuntime runtime, SqliteCommandPersistence store, String tenant,
            String entity, long epoch, EventSourcedProgramV1 program, Probe probe) throws SQLException {
        EventSourcedActorV1 owner = new EventSourcedActorV1(runtime, store, program, probe);
        var identity = new BatchPersistenceSidecar.Identity(tenant, entity, program.stateSlot());
        store.grantEpoch(entity, epoch);
        owner.actor = runtime.spawnPrivateTrusted(context -> {
            owner.memory = context.privateMemory().orElseThrow().allocatePrivateBytes(2 * Long.BYTES);
            owner.activation = ActorPersistenceBridge.bindTrustedCurrentActor(context, identity, epoch);
            return (step, turn) -> {
                if (step.equals("recover")) owner.recover();
                else owner.guarded(owner::next);
            };
        });
        owner.actor.send("recover");
        return owner;
    }

    /** Completes after replay, with the recovered state and version. */
    public CompletionStage<Reply> ready() { return ready.minimalCompletionStage(); }

    /**
     * Sends one command. Retry with the same operation ID and the same command.
     * The reply can complete on the actor's turn, so dependent code must not block.
     */
    public CompletionStage<Reply> submit(String operation, long command) {
        Request request = new Request(Objects.requireNonNull(operation), command, new CompletableFuture<>());
        boolean wake;
        synchronized (waiting) {
            if (closing) return done(request, Status.UNAVAILABLE, "CLOSED");
            if (waiting.size() >= MAX_WAITING) return done(request, Status.FULL, "QUEUE_FULL");
            waiting.add(request);
            wake = !pumping;
            pumping = true;
        }
        if (wake) wake();
        return request.reply().minimalCompletionStage();
    }

    /** Finishes the command in flight and refuses the ones still waiting. Do not call it on an actor's turn. */
    @Override public void close() {
        boolean wake;
        synchronized (waiting) {
            closing = true;
            wake = !pumping;
            pumping = true;
        }
        if (wake) wake();
        try { stopped.get(30, TimeUnit.SECONDS); }
        catch (InterruptedException error) { Thread.currentThread().interrupt(); abandon("INTERRUPTED"); }
        catch (Exception error) { abandon("CLOSE_TIMEOUT"); }
    }

    private void wake() {
        try { actor.send("next"); }
        catch (RuntimeException error) { abandon("RUNTIME_CLOSED"); }
    }

    private void recover() {
        guarded(() -> ActorPersistenceBridge.onCommandHeadInCurrentActor(activation, store,
            (head, error) -> guarded(() -> {
                if (error != null) { abandon(code(error)); return; }
                if (head.last() != null && currentRules(head.last().resultBytes()))
                    recovered(state(head.last().resultBytes()), head.version());
                else replay(program.initialState(), 0);
            })));
    }

    /** Folds one page, then asks for the next one, so a stream can be any length. */
    private void replay(long from, long after) {
        ActorPersistenceBridge.onCommandReplayPageInCurrentActor(activation, store, after,
            (page, error) -> guarded(() -> {
                if (error != null) { abandon(code(error)); return; }
                long state = from;
                for (SqliteCommandPersistence.Event event : page.events()) {
                    if (event.schemaVersion() != SCHEMA) throw new IllegalStateException("UNKNOWN_EVENT_SCHEMA");
                    state = program.applyEvent(state, decode(event.payload()));
                }
                long version = after + page.events().size();
                if (version < page.version()) replay(state, version);
                else recovered(state, version);
            }));
    }

    private void recovered(long state, long version) {
        publish(state, version);
        ready.complete(new Reply(Status.COMMITTED, state, version, false, ""));
        next();
    }

    private void next() {
        Request request;
        synchronized (waiting) {
            inFlight = null;
            request = closing ? null : waiting.poll();
            if (request == null && !closing) { pumping = false; return; }
            inFlight = request;
        }
        if (request == null) { abandon("CLOSED"); return; }
        ActorPersistenceBridge.onCommandProofInCurrentActor(activation, store, request.operation(), request.bytes(),
            (earlier, error) -> guarded(() -> {
                if (error != null) lookupFailed(request, code(error));
                else if (earlier != null) { committed(request, earlier, true); next(); }
                else decide(request);
            }));
    }

    /** The lookup writes nothing, so only a fence or a broken store stops the actor. */
    private void lookupFailed(Request request, String code) {
        switch (code) {
            case "OP_ID_CONFLICT" -> done(request, Status.CONFLICT, code);
            case "INVALID_IDENTITY" -> done(request, Status.REFUSED, "INVALID_OPERATION_ID");
            case "BACKPRESSURE" -> done(request, Status.FULL, code);
            case "STALE_EPOCH" -> { done(request, Status.STALE, code); abandon(code); return; }
            default -> { done(request, Status.UNAVAILABLE, code); abandon(code); return; }
        }
        next();
    }

    private void decide(Request request) {
        long state = memory.readLong(0);
        Decision decision;
        long candidate = state;
        try {
            decision = program.decide(state, request.command());
            // Fold before storing: an event that overflows here would also
            // overflow on every replay, and the actor could never start again.
            if (decision.refusal() == null)
                for (long event : decision.events()) candidate = program.applyEvent(candidate, event);
        } catch (ArithmeticException overflow) {
            done(request, Status.REFUSED, "ArithmeticOverflowError");
            next();
            return;
        }
        if (decision.refusal() != null || decision.events().length == 0) {
            done(request, decision.refusal() != null ? Status.REFUSED : Status.NO_CHANGE,
                decision.refusal() != null ? decision.refusal() : "");
            next();
            return;
        }
        List<byte[]> events = new ArrayList<>();
        for (long event : decision.events()) events.add(encode(event));
        long next = candidate;
        probe.beforeAppend(request.operation());
        ActorPersistenceBridge.onCommandCompletionInCurrentActor(activation, store, request.operation(),
            memory.readLong(Long.BYTES), SCHEMA, request.bytes(), events, result(next),
            (receipt, error) -> guarded(() -> {
                // The error can come from the check after a successful commit.
                if (error != null) { abandon(code(error)); return; }
                probe.afterCommit(request.operation());
                publish(next, receipt.lastVersion());
                committed(request, receipt, receipt.duplicate());
                next();
            }));
    }

    private void publish(long state, long version) {
        memory.writeLong(0, state);
        memory.writeLong(Long.BYTES, version);
    }

    private static void committed(Request request, SqliteCommandPersistence.Receipt receipt, boolean duplicate) {
        request.reply().complete(new Reply(Status.COMMITTED, state(receipt.resultBytes()),
            receipt.lastVersion(), duplicate, ""));
    }

    /** Replies without a stored result. The state is not part of these replies. */
    private static CompletionStage<Reply> done(Request request, Status status, String detail) {
        request.reply().complete(new Reply(status, 0, 0, false, detail));
        return request.reply().minimalCompletionStage();
    }

    private void guarded(Runnable step) {
        try { step.run(); }
        catch (RuntimeException | Error error) {
            abandon(code(error));
            if (error instanceof Error fatal) throw fatal;
        }
    }

    /** Stops for good and answers everyone. A command in flight may be stored. */
    private void abandon(String why) {
        List<Request> refused;
        Request unknown;
        synchronized (waiting) {
            closing = true;
            pumping = true;
            refused = List.copyOf(waiting);
            waiting.clear();
            unknown = inFlight;
            inFlight = null;
        }
        if (unknown != null) done(unknown, Status.OUTCOME_UNKNOWN, why); // No effect if already answered.
        for (Request request : refused) done(request, Status.UNAVAILABLE, why);
        ready.complete(new Reply(Status.UNAVAILABLE, 0, 0, false, why));
        if (stopped.complete(null)) {
            // The caller can be another actor, which must not be ended here.
            if (ActorRuntime.currentActorId().filter(actor.id()::equals).isPresent()) runtime.endCurrentActor();
            else actor.stop();
        }
    }

    private static String code(Throwable error) {
        while (error instanceof CompletionException && error.getCause() != null) error = error.getCause();
        return error instanceof SqliteCommandPersistence.CommandError known ? known.code
            : error instanceof ArithmeticException ? "ArithmeticOverflowError"
            : error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
    }

    /** A command's stored result: the state after it, then the rules that produced that state. */
    private byte[] result(long state) {
        return ByteBuffer.allocate(Long.BYTES + rules.length).putLong(state).put(rules).array();
    }
    private static long state(byte[] result) { return ByteBuffer.wrap(result).getLong(); }
    private boolean currentRules(byte[] result) {
        return Arrays.equals(result, Long.BYTES, result.length, rules, 0, rules.length);
    }

    private static byte[] encode(long value) { return ByteBuffer.allocate(Long.BYTES).putLong(value).array(); }
    private static long decode(byte[] bytes) {
        if (bytes.length != Long.BYTES) throw new IllegalStateException("BAD_EVENT_SIZE");
        return ByteBuffer.wrap(bytes).getLong();
    }
}
