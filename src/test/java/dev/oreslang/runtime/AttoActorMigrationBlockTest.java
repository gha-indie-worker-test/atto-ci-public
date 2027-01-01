package dev.oreslang.runtime;

import static dev.oreslang.runtime.deploy.AttoDeployRouteV1.OK;
import static dev.oreslang.runtime.deploy.AttoDeployRouteV1.ROLLBACK_UNAVAILABLE;
import static org.junit.jupiter.api.Assertions.*;

import dev.oreslang.compiler.OresCompiler;
import dev.oreslang.nodes.AttoActorStateManifestV1;
import dev.oreslang.nodes.OresEvalRootNode;
import dev.oreslang.runtime.deploy.AttoDeployRouteV1;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

/**
 * {@code upgrade from} and {@code downgrade to} blocks on live actors
 * (atto-cbc21 HU02, HU03, HU07, HU08, HU15). The .atto files are the ones the
 * LLVM and Cranelift compilers run.
 */
@Timeout(120)
final class AttoActorMigrationBlockTest {
    private static final Path SHARED = Path.of("src/test/resources/atto-actor-migration");
    private static final String MAIN = "\npub routine main(): void { return; }\n";

    private static String shared(String name) throws IOException {
        return Files.readString(SHARED.resolve(name + ".atto")) + MAIN;
    }

    /** What a shared Counter replies: its total, count and third field in one number. */
    private static long reply(long total, long count, long third) { return total * 1000 + count * 10 + third; }

    private static long tell(ActorRuntime.ActorRef<Object> ref, long amount) throws Exception {
        ref.send(amount);
        return AttoActorCohortGuestTest.nextOutput(ref);
    }

    private static ActorUpgrade.Outcome upgrade(ActorRuntime.ActorRef<Object> ref,
                                                ActorRuntime.ActorCodeExecutor to) throws Exception {
        return ref.upgrade(ActorUpgrade.sourceCheckpoint(to)).get(30, TimeUnit.SECONDS).outcome();
    }

    private static ActorRuntime.ActorRef<Object> spawn(AttoActorCohortGuestTest.Host host,
                                                       ActorRuntime.ActorCodeExecutor code) throws Exception {
        ActorRuntime.ActorRef<Object> ref = host.actors.spawnCodeActor(
                ActorRuntime.ActorKind.SHARED, IsolatePolicy.developer(), code, "Counter");
        host.spawned.add(ref);
        ref.ready().get(30, TimeUnit.SECONDS);
        return ref;
    }

    private static final long[][] HISTORIES = {{}, {0}, {-7}, {6}, {6, 7}, {20, -7}, {-8, 1}, {1_000_003, -2}, {5, 5, 1}};

    /** A v1 actor that has received {@code history}; its total and count are the model. */
    private static ActorRuntime.ActorRef<Object> started(AttoActorCohortGuestTest.Host host,
            ActorRuntime.ActorCodeExecutor v1, long[] history) throws Exception {
        ActorRuntime.ActorRef<Object> ref = spawn(host, v1);
        long total = 0;
        for (int i = 0; i < history.length; i++) assertEquals(reply(total += history[i], i + 1, 7), tell(ref, history[i]));
        return ref;
    }

    private static long total(long[] history) { return java.util.Arrays.stream(history).sum(); }

    @Test
    void blocksMatchAModelAndGoBack() throws Exception {
        try (var host = new AttoActorCohortGuestTest.Host()) {
            var v1 = host.link("v1.atto", shared("v1"));
            var v2 = host.link("v2.atto", shared("v2"));
            for (long[] history : HISTORIES) {
                var ref = started(host, v1, history);
                long total = total(history), count = history.length;
                assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(ref, v2));
                assertEquals(reply(total + 1, count + 1, count == 0 ? 0 : total / count), tell(ref, 1));
                assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(ref, v1));
                assertEquals(reply(total + 3, count + 2, 5), tell(ref, 2), "writes made on v2 are kept");
            }
        }
    }

    @Test
    void aFailedBlockKeepsTheOldStateAndCode() throws Exception {
        int failed = 0;
        try (var host = new AttoActorCohortGuestTest.Host()) {
            var v1 = host.link("v1.atto", shared("v1"));
            var v3 = host.link("v3.atto", shared("v3-one-way"));
            for (long[] history : HISTORIES) {
                var ref = started(host, v1, history);
                long total = total(history), count = history.length;
                if (total == 13) {                       // the block divides by zero
                    failed++;
                    assertEquals(ActorUpgrade.Outcome.ROLLED_BACK_MIGRATION_FAILED, upgrade(ref, v3));
                    assertEquals(reply(++total, ++count, 7), tell(ref, 1));
                }
                assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(ref, v3));
                assertEquals(reply(total + 1, count + 1, 1), tell(ref, 1));
                assertThrows(IllegalArgumentException.class,
                        () -> ref.upgrade(ActorUpgrade.sourceCheckpoint(v1)), "v3 has no way back");
                assertEquals(reply(total + 2, count + 2, 1), tell(ref, 1));
            }
        }
        assertEquals(2, failed);
    }

    @Test
    void aBlockSuppliesWhatOnStartWouldAndSkipsVersions() throws Exception {
        try (var host = new AttoActorCohortGuestTest.Host()) {
            var v1 = host.link("v1.atto", shared("v1"));
            var v2 = host.link("v2.atto", shared("v2"));
            var v5 = host.link("v5.atto", shared("v5-on-start"));
            for (long[] history : HISTORIES) {
                long total = total(history), count = history.length;
                var direct = started(host, v1, history);
                assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(direct, v5));
                assertEquals(reply(total + 1, count + 1, 7), tell(direct, 1), "not on_start's 100");
                var throughV2 = started(host, v1, history);
                assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(throughV2, v2));
                assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(throughV2, v5));
                assertEquals(reply(total + 1, count + 1, count == 0 ? 0 : -(total / count)), tell(throughV2, 1));
            }
        }
    }

    /** Retyping needs a block: int to bool, and a String computed from it. */
    @Test
    void aBlockChangesFieldTypesInPlainAndSealedState() throws Exception {
        String receive = """
                  receive(ActorMail<int> mail): void {
                    %s
                    return;
                  }
                end
                """ + MAIN;
        String old = "define serial actor Counter as\n  let int level = 0;\n  let String name = \"a\";\n\n"
                + receive.formatted("self.handle_state(critical-write |s| -> { s.level = s.level + mail.value; });\n"
                + "    self.send(self.handle_state(critical-read |s| -> s.level));");
        String blocks = """
                  upgrade from (String name, int level) as |old, s| -> {
                    s.level = old.level > 2;
                    s.label = if old.level > 2 then "high" else old.name fi;
                  }

                  downgrade to (int level, String name) as |cur, s| -> {
                    s.level = if cur.level then 100 else 1 fi;
                    s.name = cur.label;
                  }

                """;
        String next = """
                define serial actor Counter as
                  %s

                %s""".formatted("%s", blocks) + receive.formatted("""
                self.send(self.handle_state(critical-read |s| ->
                      if s.level && s.label eq "high" then mail.value + 40
                      elif s.label eq "a" then mail.value + 20 else 0 fi));""");
        String plain = "let bool level = false;\n  let String label = \"b\";";
        String sealed = "state {\n    let bool level: false\n    let String label: \"b\"\n  }";
        for (String state : List.of(plain, sealed)) {
            try (var host = new AttoActorCohortGuestTest.Host()) {
                var v1 = host.link("v1.atto", old);
                var v2 = host.link("v2.atto", next.formatted(state));
                for (long level : new long[]{1, 3}) {
                    var ref = spawn(host, v1);
                    assertEquals(level, tell(ref, level));
                    assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(ref, v2));
                    assertEquals(level > 2 ? 41 : 21, tell(ref, 1));
                    assertEquals(ActorUpgrade.Outcome.COMMITTED, upgrade(ref, v1));
                    assertEquals(level > 2 ? 105 : 6, tell(ref, 5));
                }
            }
        }
    }

    /** HU15: with a way back, a schema change may take part of the traffic and return. */
    @Test
    void aReversibleSchemaChangeCanBeAPartialCanary() throws Exception {
        try (var host = new AttoActorCohortGuestTest.Host()) {
            var v1 = host.link("v1.atto", shared("v1"));
            var v2 = host.link("v2.atto", shared("v2"));
            var v3 = host.link("v3.atto", shared("v3-one-way"));
            var cohort = host.open(v1);
            Map<Long, Long> totals = new TreeMap<>();
            for (long key = 0; key < 60; key++) {
                assertEquals(reply(key, 1, 7), tell(host.add(cohort, key), key));
                totals.put(key, key);
            }
            List<Long> keys = new ArrayList<>(totals.keySet());

            assertEquals(OK, cohort.stage(v3));
            assertEquals(ROLLBACK_UNAVAILABLE, cohort.setTraffic(3000, cohort.routingEpoch()));
            assertEquals(OK, cohort.abort(cohort.routingEpoch()));

            assertEquals(OK, cohort.stage(v2));
            assertEquals(OK, cohort.setTraffic(3000, cohort.routingEpoch()));
            int moved = AttoActorCohortGuestTest.assertAssignment(host, cohort, keys, 3000, v1, v2);
            assertTrue(moved > 0 && moved < keys.size(), moved + " moved");
            for (long key : keys) {
                var member = cohort.member(key);
                assertEquals(reply(key + 1, 2, member.onCandidate() ? key : 7), tell(member.ref(), 1));
            }
            var onCandidate = keys.stream().filter(key -> cohort.member(key).onCandidate()).toList();
            assertEquals(OK, cohort.setTraffic(0, cohort.routingEpoch()));
            assertEquals(0, AttoActorCohortGuestTest.assertAssignment(host, cohort, keys, 0, v1, v2));
            for (long key : keys) {
                assertEquals(reply(key + 2, 3, onCandidate.contains(key) ? 5 : 7),
                        tell(cohort.member(key).ref(), 1), "writes made on v2 are kept");
            }
        }
    }

    @Test
    void theCanaryControllerRollsAReversibleSchemaChangeBack() throws Exception {
        // v2 again, but every message fails.
        String crashing = shared("v2").replace("self.send(",
                "self.send(Integer.div_trunc(1, mail.value - mail.value) + ");
        assertNotEquals(shared("v2"), crashing);
        try (var host = new AttoActorCohortGuestTest.Host()) {
            var v1 = host.link("v1.atto", shared("v1"));
            var bad = host.link("bad.atto", crashing);
            var cohort = host.open(v1);
            List<Long> keys = new ArrayList<>();
            for (long key = 0; key < 20; key++) {
                keys.add(key);
                tell(host.add(cohort, key), key);
            }
            assertEquals(OK, cohort.stage(bad));
            assertEquals(OK, cohort.startCanary(new AttoActorCohortV1.CanaryPolicy(List.of(5000, 10_000), 1, 100, 0, null),
                    0, cohort.routingEpoch()).status());
            AttoActorCohortGuestTest.await("canary adopted", cohort::converged);
            long victim = keys.stream().filter(key -> cohort.member(key).onCandidate()).findFirst().orElseThrow();
            var dead = cohort.member(victim).ref();
            dead.send(1L);
            assertTrue(dead.awaitTermination(30, TimeUnit.SECONDS));
            long[] now = {1};
            AttoActorCohortGuestTest.await("rolled back", () -> {
                return cohort.tickCanary(now[0]++).phase() == AttoActorCohortV1.CanaryPhase.ROLLED_BACK;
            });
            for (long key : keys) {
                if (key == victim) continue;
                assertFalse(cohort.member(key).onCandidate());
                long third = AttoDeployRouteV1.bucket(AttoActorCohortGuestTest.SALT, key) < 5000 ? 5 : 7;
                assertEquals(reply(key + 1, 2, third), tell(cohort.member(key).ref(), 1));
            }
        }
    }

    @Test
    void refusedBlocksGiveTheSharedDiagnostics() throws Exception {
        List<String> problems = new ArrayList<>();
        int files = 0;
        try (var paths = Files.list(SHARED.resolve("refused"))) {
            for (Path path : paths.sorted().toList()) {
                String source = Files.readString(path);
                if (path.endsWith("other-type.atto")) {  // the native compilers have only int state; Java also bool
                    OresCompiler.parseAndTypeCheck(source + MAIN);
                    continue;
                }
                String expected = source.lines().findFirst().orElseThrow().replaceFirst("^// expect: ", "");
                files++;
                try {
                    OresCompiler.parseAndTypeCheck(source + MAIN);
                    problems.add(path.getFileName() + " compiled");
                } catch (RuntimeException refused) {
                    if (!String.valueOf(refused.getMessage()).contains(expected)) {
                        problems.add(path.getFileName() + ": " + refused.getMessage());
                    }
                }
            }
        }
        assertEquals(17, files);
        assertEquals(List.of(), problems);
    }

    @Test
    void theCompileTimeCheckFollowsTheBlocks() throws Exception {
        for (String[] pair : new String[][]{{"v1", "v2"}, {"v1", "v3-one-way"}, {"v1", "v5-on-start"}, {"v2", "v5-on-start"}}) {
            assertEquals(List.of(), refusals(pair[0], pair[1]), String.join(" -> ", pair));
        }
        for (String[] pair : new String[][]{{"v2", "v3-one-way"}, {"v3-one-way", "v2"}, {"v5-on-start", "v2"}}) {
            List<String> refusals = refusals(pair[0], pair[1]);
            assertFalse(refusals.isEmpty(), String.join(" -> ", pair));
            assertTrue(refusals.getFirst().startsWith("E_UPGRADE_MIGRATE_MISSING: ") && refusals.getFirst()
                    .endsWith("no 'upgrade from' block names exactly the previous fields"), refusals::toString);
        }
    }

    private static List<String> refusals(String from, String to) throws IOException {
        return AttoActorStateManifestV1.refusals(
                AttoActorStateManifestV1.parse(AttoActorStateManifestV1.render(identities(from))), identities(to));
    }

    private static Map<String, ActorRuntime.SourceUpgradeIdentity> identities(String name) throws IOException {
        return OresEvalRootNode.actorUpgradeIdentities(
                OresCompiler.parseAndTypeCheck(shared(name)), name + ".atto", false);
    }
}
