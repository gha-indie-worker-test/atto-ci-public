package dev.oreslang.runtime.persistence;

import dev.oreslang.compiler.EventSourcedActorSourceV1;
import dev.oreslang.runtime.ActorRuntime;
import dev.oreslang.runtime.persistence.EventSourcedActorV1.Reply;
import dev.oreslang.runtime.persistence.EventSourcedActorV1.Status;
import dev.oreslang.runtime.persistence.EventSourcedProgramV1.Decision;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(60)
final class EventSourcedActorV1Test {
    private static final String DECIDE = "return Ok([command]);";
    private static final String APPLY = "return state + event;";
    @TempDir Path folder;

    private static String actor(String decide, String apply) {
        return """
            define pub durable actor Total implements EventSourced<int, int, int> as
              state { let int total = 5; }
              pure decide(int state, int command): Result<Array<int>, string> { %s }
              pure apply_event(int state, int event): int { %s }
            end
            """.formatted(decide, apply);
    }

    private EventSourcedProgramV1 compile(String source) throws Exception {
        Path output = Files.createTempDirectory(folder, "actor");
        EventSourcedActorSourceV1.compile(source, output);
        return EventSourcedActorSourceV1.load(output);
    }

    private static Reply get(CompletionStage<Reply> reply) throws Exception {
        return reply.toCompletableFuture().get(30, TimeUnit.SECONDS);
    }

    private static void assertReply(Status status, long state, long version, boolean duplicate, Reply reply) {
        assertEquals(new Reply(status, state, version, duplicate, ""), reply);
    }

    // The compiler.

    @Test
    void compilesTheSupportedForm() throws Exception {
        EventSourcedProgramV1 program = compile(actor("""
            const bool big = command >= 100 && !(state == 7) || command < -100;
            if (big) { return Err("too \\"big\\"\\n\\u0007\\\\u0022é"); }
            else if (command != 0) { const int half = command * 2; return Ok([half, -command, state]); }
            else { return Ok([]); }
            """, APPLY));
        assertEquals("Total.total", program.stateSlot());
        assertEquals(5, program.initialState());
        assertArrayEquals(new long[] {6, -3, 7}, program.decide(7, 3).events());
        assertArrayEquals(new long[0], program.decide(7, 0).events());
        assertArrayEquals(new long[] {200, -100, 7}, program.decide(7, 100).events());
        assertTrue(program.decide(8, 100).refusal().startsWith("too \"big\"\n"), program.decide(8, 100).refusal());
        assertThrows(ArithmeticException.class, () -> program.applyEvent(Long.MAX_VALUE, 1));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '`', value = {
        "println(\"x\"); return Ok([command]);",
        "return Ok([decide(state, command)]);",
        "return decide(state, command);",
        "return Ok([command / 2]);",
        "return Ok([command % 2]);",
        "return Ok([true]);",
        "return Ok([\"x\"]);",
        "return Ok(command);",
        "return Err(1);",
        "const string why = \"x\"; return Err(why);",
        "let int x = 1; x = 2; return Ok([x]);",
        "while (true) { return Ok([1]); }",
        "if (command > 0) { return Ok([1]); }",
        "return Ok([1]); return Ok([2]);",
        "if (command) { return Ok([1]); } return Ok([2]);",
        "const int state = 1; return Ok([state]);",
        "return Ok([missing]);",
    })
    void rejectsADecideThatItCannotCompileExactly(String body) {
        assertRejected(actor(body, APPLY));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "return Ok([9223372036854775807 + 1]);",
        "const int top = 9223372036854775807; return Ok([top + 1]);",
        "return Ok([-9223372036854775807 - 2]);",
        "return Ok([-(-9223372036854775807 - 1)]);",
        "if (4611686018427387904 * 2 > 0) { return Ok([1]); } return Ok([2]);",
    })
    void rejectsAConstantThatOverflows(String body) {
        RuntimeException error = assertThrows(RuntimeException.class,
            () -> EventSourcedActorSourceV1.emitJava(actor(body, APPLY)));
        assertTrue(error.toString().contains("E_CONST_OVERFLOW"), error::toString);
    }

    @Test
    void rejectsAnotherOutline() {
        String good = actor(DECIDE, APPLY);
        assertNotNull(EventSourcedActorSourceV1.emitJava(good));
        String decide = "pure decide(int state, int command)", apply = "pure apply_event(int state, int event): int";
        for (String[] change : List.of(
                new String[] {"durable actor", "actor"},
                new String[] {"EventSourced<int, int, int>", "EventSourced<int, int, string>"},
                new String[] {"EventSourced<int, int, int>", "Actor"},
                new String[] {"let int total = 5;", "let int total = 5; let int other = 6;"},
                new String[] {"let int total = 5;", "let i32 total = 5;"},
                new String[] {"let int total = 5;", "let int total = 9223372036854775808;"},
                new String[] {"let int total = 5;", "let int total;"},
                new String[] {decide, "pure decide(i32 state, int command)"},
                new String[] {decide, "pure decide(int state, int command, int more)"},
                new String[] {decide, "pure decide(mut int state, int command)"},
                new String[] {decide, "async decide(int state, int command)"},
                new String[] {"Result<Array<int>, string>", "Result<Array<int>, int>"},
                new String[] {"Result<Array<int>, string>", "Array<int>"},
                new String[] {apply, "pure apply_event(int state, int event): Result<int, string>"},
                new String[] {apply, "pure apply_event(int state, int event)"},
                new String[] {apply, "receive(int state, int event): int"},
                new String[] {apply, "pure decide(int state, int event): int"},
                new String[] {"end\n", "receive(int message) { }\nend\n"},
                new String[] {"end\n", "end\nfnc main(): void { }\n"},
                new String[] {"end\n", ""})) {
            assertTrue(good.contains(change[0]), change[0]);
            assertRejected(good.replace(change[0], change[1]));
        }
        assertRejected(good.replaceFirst("(?m)^  pure apply_event.*\n", ""));
    }

    private static void assertRejected(String source) {
        RuntimeException error = assertThrows(RuntimeException.class,
            () -> EventSourcedActorSourceV1.emitJava(source), source);
        assertFalse(error instanceof NullPointerException || error instanceof ClassCastException
            || error instanceof IndexOutOfBoundsException, () -> source + error);
    }

    // The runtime.

    private interface Body { void run(ActorRuntime runtime, SqliteCommandPersistence store) throws Exception; }

    private void withStore(Body body) throws Exception {
        try (SqliteCommandPersistence store =
                 new SqliteCommandPersistence(folder.toAbsolutePath().resolve("events.sqlite"), "tenant-a");
             ActorRuntime runtime = new ActorRuntime()) {
            body.run(runtime, store);
        }
    }

    @Test
    void aRetryReturnsTheOriginalResultAlsoAfterLaterCommandsAndARestart() throws Exception {
        EventSourcedProgramV1 program = compile(actor(
            "if (command < 0) { return Err(\"negative\"); } if (command == 0) { return Ok([]); }"
                + " return Ok([command, 1]);", APPLY));
        withStore((runtime, store) -> {
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 1, program)) {
                assertReply(Status.COMMITTED, 5, 0, false, get(owner.ready()));
                assertReply(Status.COMMITTED, 16, 2, false, get(owner.submit("a", 10)));
                assertReply(Status.COMMITTED, 37, 4, false, get(owner.submit("b", 20)));
                assertReply(Status.COMMITTED, 16, 2, true, get(owner.submit("a", 10)));
                assertEquals(new Reply(Status.CONFLICT, 0, 0, false, "OP_ID_CONFLICT"), get(owner.submit("a", 11)));
                assertEquals(new Reply(Status.REFUSED, 0, 0, false, "negative"), get(owner.submit("c", -1)));
                assertReply(Status.NO_CHANGE, 0, 0, false, get(owner.submit("d", 0)));
                assertEquals(new Reply(Status.REFUSED, 0, 0, false, "INVALID_OPERATION_ID"), get(owner.submit(" ", 1)));
            }
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 2, program)) {
                assertReply(Status.COMMITTED, 37, 4, false, get(owner.ready()));
                assertReply(Status.COMMITTED, 16, 2, true, get(owner.submit("a", 10)));
                assertReply(Status.COMMITTED, 39, 6, false, get(owner.submit("c", 1)));
            }
        });
    }

    @Test
    void anEventThatCannotBeReplayedIsNeverStored() throws Exception {
        EventSourcedProgramV1 program = compile(actor(DECIDE, APPLY));
        withStore((runtime, store) -> {
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 1, program)) {
                assertEquals(new Reply(Status.REFUSED, 0, 0, false, "ArithmeticOverflowError"),
                    get(owner.submit("huge", Long.MAX_VALUE)));
                assertReply(Status.COMMITTED, 6, 1, false, get(owner.submit("small", 1)));
            }
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 2, program)) {
                assertReply(Status.COMMITTED, 6, 1, false, get(owner.ready()));
            }
        });
    }

    @Test
    void anOwnerThatCannotReplayRefusesCommands() throws Exception {
        EventSourcedProgramV1 program = compile(actor(DECIDE, APPLY));
        EventSourcedProgramV1 broken = compile(actor(DECIDE, "return state + event + 9223372036854775807;"));
        withStore((runtime, store) -> {
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 1, program)) {
                get(owner.submit("a", 1));
            }
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 2, broken)) {
                var early = owner.submit("b", 1);
                assertEquals(new Reply(Status.UNAVAILABLE, 0, 0, false, "ArithmeticOverflowError"), get(owner.ready()));
                assertEquals(Status.UNAVAILABLE, get(early).status());
                assertEquals(Status.UNAVAILABLE, get(owner.submit("c", 1)).status());
            }
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 3, program)) {
                assertReply(Status.COMMITTED, 6, 1, false, get(owner.ready()));
            }
        });
    }

    @Test
    void anotherActorTypeDoesNotReadTheStream() throws Exception {
        EventSourcedProgramV1 total = compile(actor(DECIDE, APPLY));
        EventSourcedProgramV1 other = compile(actor(DECIDE, APPLY).replace("Total", "Other"));
        withStore((runtime, store) -> {
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 1, total)) {
                get(owner.submit("a", 1));
            }
            try (var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 2, other)) {
                assertReply(Status.COMMITTED, 5, 0, false, get(owner.ready()));
            }
        });
    }

    /** Holds the first command before its append until the test lets it go. */
    private static final class Gate implements EventSourcedActorV1.Probe {
        final CountDownLatch reached = new CountDownLatch(1), open = new CountDownLatch(1);
        @Override public void beforeAppend(String operation) {
            reached.countDown();
            try { open.await(); } catch (InterruptedException error) { throw new IllegalStateException(error); }
        }
    }

    @Test
    void theQueueIsBoundedAndCloseFinishesOnlyTheCommandInFlight() throws Exception {
        EventSourcedProgramV1 program = compile(actor(DECIDE, APPLY));
        withStore((runtime, store) -> {
            Gate gate = new Gate();
            var owner = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 1, program, gate);
            var first = owner.submit("first", 1);
            assertTrue(gate.reached.await(30, TimeUnit.SECONDS));
            List<CompletionStage<Reply>> waiting = new ArrayList<>();
            for (int i = 0; i < EventSourcedActorV1.MAX_WAITING; i++) waiting.add(owner.submit("w" + i, 1));
            assertEquals(new Reply(Status.FULL, 0, 0, false, "QUEUE_FULL"), get(owner.submit("extra", 1)));
            Thread closer = new Thread(owner::close);
            closer.start();
            while (get(owner.submit("late", 1)).status() != Status.UNAVAILABLE) Thread.onSpinWait();
            gate.open.countDown();
            closer.join(30_000);
            assertFalse(closer.isAlive());
            assertReply(Status.COMMITTED, 6, 1, false, get(first));
            for (var reply : waiting) assertEquals(new Reply(Status.UNAVAILABLE, 0, 0, false, "CLOSED"), get(reply));
            try (var next = EventSourcedActorV1.open(runtime, store, "tenant-a", "one", 2, program)) {
                assertReply(Status.COMMITTED, 6, 1, false, get(next.ready()));
            }
        });
    }

    @Test
    void anOldOwnerStopsAndDoesNotGuessTheOutcome() throws Exception {
        EventSourcedProgramV1 program = compile(actor(DECIDE, APPLY));
        withStore((runtime, store) -> {
            Gate gate = new Gate();
            var idle = EventSourcedActorV1.open(runtime, store, "tenant-a", "idle", 1, program);
            var busy = EventSourcedActorV1.open(runtime, store, "tenant-a", "busy", 1, program, gate);
            var pending = busy.submit("a", 1);
            assertTrue(gate.reached.await(30, TimeUnit.SECONDS));
            store.grantEpoch("idle", 2);
            store.grantEpoch("busy", 2);
            gate.open.countDown();
            assertEquals(new Reply(Status.OUTCOME_UNKNOWN, 0, 0, false, "STALE_EPOCH"), get(pending));
            assertEquals(new Reply(Status.STALE, 0, 0, false, "STALE_EPOCH"), get(idle.submit("a", 1)));
            assertEquals(Status.UNAVAILABLE, get(idle.submit("b", 1)).status());
            idle.close();
            busy.close();
        });
    }

    @Test
    void aDecisionIsEitherEventsOrARefusal() {
        assertThrows(IllegalArgumentException.class, () -> new Decision(null, null));
        assertThrows(IllegalArgumentException.class, () -> new Decision(new long[0], "no"));
    }
}
