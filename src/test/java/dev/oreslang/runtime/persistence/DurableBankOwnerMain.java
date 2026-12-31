package dev.oreslang.runtime.persistence;

import dev.oreslang.runtime.ActorRuntime;
import dev.oreslang.runtime.ActorRuntime.PrivateMemoryBlock;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.lang.reflect.Method;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.CompletionException;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * One process that owns one durable bank account, for DurableActorCrashTest.
 *
 * The balance rules are compiled Atto (bank_account.atto). The actor, the
 * SQLite store and the order of steps are Java host code: no compiler lowers
 * an event-sourced actor declaration yet.
 *
 * Arguments: database, epoch, folder of compiled guests.
 * Input lines: "apply|hold-before|hold-after OPERATION CHANGE", or "resume".
 */
public final class DurableBankOwnerMain {
    private static final BatchPersistenceSidecar.Identity ACCOUNT =
        new BatchPersistenceSidecar.Identity("tenant-a", "account-42", "balance");
    private static final int SCHEMA = 1;

    private record Request(String hold, String operation, int change) {
        static Request parse(String line) {
            String[] words = line.split(" ");
            return new Request(words[0], words[1], Integer.parseInt(words[2]));
        }
        byte[] bytes() { return ("change:" + change).getBytes(StandardCharsets.UTF_8); }
    }

    private final SqliteCommandPersistence store;
    private final Method decide;
    private final Method applyEvent;
    private final LinkedBlockingQueue<String> resume = new LinkedBlockingQueue<>();
    // Actor-owned: only touched on the actor's turn.
    private ActorPersistenceBridge.Activation activation;
    private PrivateMemoryBlock state;

    private DurableBankOwnerMain(SqliteCommandPersistence store, Path guests) throws Exception {
        this.store = store;
        this.decide = guest(guests, "decide");
        this.applyEvent = guest(guests, "apply_event");
    }

    private static Method guest(Path guests, String name) throws Exception {
        URL folder = guests.resolve(name).toUri().toURL();
        Method method = new URLClassLoader(new URL[] {folder})
            .loadClass("RtPrimitiveModule").getDeclaredMethod(name, int.class, int.class);
        method.setAccessible(true);
        return method;
    }

    private static int call(Method guest, long balance, int change) {
        try { return (int) guest.invoke(null, Math.toIntExact(balance), change); }
        catch (ReflectiveOperationException error) { throw new IllegalStateException(error); }
    }

    private static byte[] encode(int value) {
        return ByteBuffer.allocate(Integer.BYTES).putInt(value).array();
    }

    private static synchronized void say(String line) {
        System.out.println(line);
        System.out.flush();
    }

    private void hold(String where) {
        say("HOLDING " + where);
        try { resume.take(); }
        catch (InterruptedException error) { throw new IllegalStateException(error); }
    }

    private static String code(Throwable error) {
        while (error instanceof CompletionException && error.getCause() != null) error = error.getCause();
        return error instanceof SqliteCommandPersistence.CommandError known ? known.code : error.toString();
    }

    private void recover() {
        ActorPersistenceBridge.onCommandRecoveryInCurrentActor(activation, store, (recovery, error) -> {
            if (error != null) { say("ERROR recover " + code(error)); return; }
            long balance = 0;
            for (SqliteCommandPersistence.Event event : recovery.events())
                balance = call(applyEvent, balance, ByteBuffer.wrap(event.payload()).getInt());
            state.writeLong(0, balance);
            state.writeLong(Long.BYTES, recovery.version());
            say("READY version=" + recovery.version() + " balance=" + balance);
        });
    }

    /** Look the operation up first, then decide, commit, publish and reply. */
    private void apply(Request request) {
        ActorPersistenceBridge.onCommandProofInCurrentActor(
            activation, store, request.operation(), request.bytes(), (earlier, error) -> {
                if (error != null) { say("ERROR " + request.operation() + " " + code(error)); return; }
                if (earlier != null) { reply(request, earlier); return; }
                long balance = state.readLong(0);
                int event = call(decide, balance, request.change());
                if (event == 0) { say("REFUSED " + request.operation() + " balance=" + balance); return; }
                if (request.hold().equals("hold-before")) hold("before-append");
                commit(request, balance, event);
            });
    }

    private void commit(Request request, long balance, int event) {
        ActorPersistenceBridge.onCommandCompletionInCurrentActor(
            activation, store, request.operation(), state.readLong(Long.BYTES), SCHEMA,
            request.bytes(), List.of(encode(event)), encode(event), (receipt, error) -> {
                if (error != null) { say("ERROR " + request.operation() + " " + code(error)); return; }
                if (request.hold().equals("hold-after")) hold("after-commit");
                state.writeLong(0, call(applyEvent, balance, event));
                state.writeLong(Long.BYTES, receipt.lastVersion());
                reply(request, receipt);
            });
    }

    private void reply(Request request, SqliteCommandPersistence.Receipt receipt) {
        say("REPLY " + request.operation() + " version=" + receipt.lastVersion()
            + " change=" + ByteBuffer.wrap(receipt.resultBytes()).getInt()
            + " balance=" + state.readLong(0) + " duplicate=" + receipt.duplicate());
    }

    public static void main(String[] args) throws Exception {
        long epoch = Long.parseLong(args[1]);
        try (SqliteCommandPersistence store = new SqliteCommandPersistence(Path.of(args[0]), ACCOUNT.tenant());
             ActorRuntime runtime = new ActorRuntime()) {
            DurableBankOwnerMain owner = new DurableBankOwnerMain(store, Path.of(args[2]));
            // Fence before reading: older epochs are refused from here on.
            store.grantEpoch(ACCOUNT.actor(), epoch);
            ActorRuntime.ActorRef<String> actor = runtime.spawnPrivateTrusted(context -> {
                owner.state = context.privateMemory().orElseThrow().allocatePrivateBytes(2 * Long.BYTES);
                owner.activation = ActorPersistenceBridge.bindTrustedCurrentActor(context, ACCOUNT, epoch);
                return (line, turn) -> {
                    if (line.equals("recover")) owner.recover();
                    else owner.apply(Request.parse(line));
                };
            });
            actor.ready().get(30, TimeUnit.SECONDS);
            actor.send("recover");
            BufferedReader input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8));
            for (String line; (line = input.readLine()) != null;) {
                if (line.equals("resume")) owner.resume.add(line);
                else actor.send(line);
            }
        }
    }
}
