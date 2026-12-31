package dev.oreslang.launcher;

import dev.oreslang.compiler.EventSourcedActorSourceV1;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import static org.junit.jupiter.api.Assertions.*;

final class EventSourcedActorCliTest {
    @TempDir Path folder;

    @Test
    void writesALoadableActorAndNeverReplacesOne() throws Exception {
        Path source = folder.resolve("bank.atto"), output = folder.resolve("out");
        try (var input = getClass().getResourceAsStream("/durable-actor/bank_account.atto")) {
            Files.write(source, input.readAllBytes());
        }
        String[] arguments = {"--event-sourced-actor-v1", source.toString(), "-o", output.toString()};
        assertEquals(0, OresMain.exitStatusForArgs(arguments));
        assertEquals(12, EventSourcedActorSourceV1.load(output).applyEvent(5, 7));
        assertNotEquals(0, OresMain.exitStatusForArgs(arguments));
    }
}
