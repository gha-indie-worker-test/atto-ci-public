package dev.oreslang;

import dev.oreslang.compiler.OresCompiler;
import dev.oreslang.runtime.ExecutionProfile;
import dev.oreslang.runtime.IsolatePolicy;
import dev.oreslang.runtime.LinkedProgramRunner;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.*;

final class ImplicitCallableTaskScopeTest {
    @TempDir Path directory;

    private void runGuest(String source, String expectedOutput) throws Exception {
        Path file = directory.resolve("main.atto");
        Files.writeString(file, source);
        LinkedProgramRunner.validate(file, Map.of());
        var out = new ByteArrayOutputStream();
        var err = new ByteArrayOutputStream();
        assertEquals(42, LinkedProgramRunner.runWithExitStatus(file, IsolatePolicy.developer(),
                ExecutionProfile.serverJit(), out, err).exitStatus(), err.toString());
        assertEquals(expectedOutput, out.toString(StandardCharsets.UTF_8));
    }

    @Test void helperCannotReturnUntilUnfinishedChildRetires() throws Exception {
        runGuest("""
                susp fnc scoped(): int {
                  val Channel<int> entered = Channel<int>.bounded(1);
                  val work = task<int> {
                    defer stdio.stdout.write("child;");
                    writech entered, 1;
                    await process.sleep_async(10000);
                    return 1;
                  };
                  val ready = readch entered;
                  work.cancel_task();
                  return 42;
                }
                pub susp fnc main(): int {
                  val result = await scoped();
                  stdio.stdout.write("parent;");
                  return result;
                }
                """, "child;parent;");
    }

    @Test void ordinaryExitAutomaticallyCancelsDescendants() throws Exception {
        runGuest("""
                susp fnc scoped(): int {
                  val Channel<int> entered = Channel<int>.bounded(1);
                  val work = task<int> {
                    val nested = task<void> {
                      defer stdio.stdout.write("nested;");
                      writech entered, 1;
                      await process.sleep_async(10000);
                      return;
                    };
                    await process.sleep_async(10000);
                    return 1;
                  };
                  val ready = readch entered;
                  return 42;
                }
                pub susp fnc main(): int {
                  val result = await scoped();
                  stdio.stdout.write("parent;");
                  return result;
                }
                """, "nested;parent;");
    }

    @Test void parentCancellationUnwindsAnExplicitNestedScope() throws Exception {
        runGuest("""
                susp fnc scoped(): int {
                  val Channel<int> entered = Channel<int>.bounded(1);
                  val work = task<void> {
                    task scope {
                      val nested = task<void> {
                        defer stdio.stdout.write("nested;");
                        writech entered, 1;
                        await process.sleep_async(10000);
                        return;
                      };
                      await process.sleep_async(10000);
                    }
                    return;
                  };
                  val ready = readch entered;
                  work.cancel_task();
                  return 42;
                }
                pub susp fnc main(): int {
                  val result = await scoped();
                  stdio.stdout.write("parent;");
                  return result;
                }
                """, "nested;parent;");
    }

    @Test void syncCallableCannotDetachTaskAtReturn() {
        var failure = assertThrows(IllegalArgumentException.class, () -> OresCompiler.parseAndTypeCheck("""
                pub fnc main(): int {
                  val work = task<int> { return 42; };
                  return 42;
                }
                """));
        assertTrue(failure.getMessage().contains("E_EFFECT"), failure::getMessage);
    }

    @Test void aLambdaMayHandItsTaskToTheCaller() throws Exception {
        runGuest("""
                pub susp fnc main(): int {
                  val start = |int x| -> { let Future<int> t = task { return x + 1; }; return t; };
                  let Future<int> first = start(20);
                  let Future<int> second = start(20);
                  val a = await first;
                  val b = await second;
                  stdio.stdout.write("done;");
                  return a + b;
                }
                """, "done;");
    }

    @Test void aFunctionThatReturnsAFutureHandsItsTasksToTheCaller() throws Exception {
        runGuest("""
                fnc plain(int x): Future<int> { const Future<int> t = task { rt cooperate; return x + 1; }; return t; }
                susp fnc waits(int x): Future<int> { val Future<int> t = task { rt cooperate; return x + 1; }; return t; }
                pub susp fnc main(): int {
                  val a = await plain(20);
                  val Future<int> pending = waits(20);
                  val b = await pending;
                  stdio.stdout.write("done;");
                  return a + b;
                }
                """, "done;");
    }

    @Test void aVoidLambdaCannotDropATask() {
        var failure = assertThrows(IllegalArgumentException.class, () -> OresCompiler.parseAndTypeCheck("""
                pub fnc main(): int {
                  val start = |int x| -> void { val work = task<int> { return x; }; };
                  start(1);
                  return 42;
                }
                """));
        assertTrue(failure.getMessage().contains("E_EFFECT"), failure::getMessage);
    }
}
