package dev.oreslang;

import dev.oreslang.ast.Ast;
import dev.oreslang.compiler.BuildOptions;
import dev.oreslang.compiler.OresCompiler;
import dev.oreslang.types.OwnershipChecker;
import dev.oreslang.types.TypeChecker;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.PolyglotException;
import org.graalvm.polyglot.Source;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import static org.junit.jupiter.api.Assertions.*;

/** Executes exact shared source files, never synthesized substitute fixtures. */
final class SharedSequenceIndexCorpusTest {
    record Case(String id, String stdout, String diagnostic) {}
    private static List<Case> cases() {
        var cases = new ArrayList<Case>();
        cases.add(new Case("array-write-frame", "11\n42\n33\n", null));
        cases.add(new Case("tuple-dynamic-read", "42\n", null));
        for (String op : List.of("read", "write")) {
            String prefix = "array-" + op + "-";
            cases.add(new Case(prefix + "negative", "", "array/list/tuple index -1 outside length 2"));
            cases.add(new Case(prefix + "upper", "", "array/list/tuple index 2 outside length 2"));
            for (String suffix : List.of("above-i32", "negative-wrap", "positive-wrap")) {
                cases.add(new Case(prefix + suffix, "", "array/list index outside supported signed 32-bit range"));
            }
        }
        return List.copyOf(cases);
    }

    @TestFactory
    List<DynamicTest> exactSharedCorpus() throws Exception {
        String dir = System.getProperty("atto.sequence.fixture.dir");
        assertNotNull(dir, "exact shared fixture directory required");
        Path root = Path.of(dir);
        assertTrue(Files.isDirectory(root));
        var tests = new ArrayList<DynamicTest>();
        for (Case c : cases()) {
            for (boolean optimized : new boolean[]{false, true}) {
                tests.add(DynamicTest.dynamicTest(c.id() + (optimized ? "/optimized" : "/direct"),
                    () -> run(root, c, optimized)));
            }
        }
        assertEquals(24, tests.size());
        return tests;
    }

    private static void run(Path root, Case c, boolean optimized) throws Exception {
        String name = c.id() + ".atto";
        String source = Files.readString(root.resolve(name), StandardCharsets.UTF_8);
        // Admission is outside the runtime-rejection assertion. A front-end refusal is a failure.
        Ast.Program program;
        if (optimized) {
            var compiled = OresCompiler.compileForBuildStrictAtto(source, BuildOptions.executable());
            var checked = TypeChecker.checkTypesWithDiagnostics(compiled.program(), true);
            OwnershipChecker.check(checked.program(), checked.shortInferredAliases());
            program = checked.program();
        } else {
            program = OresCompiler.parseAndTypeCheckStrictAtto(source);
        }
        var out = new ByteArrayOutputStream();
        try (var lease = OresLanguage.openPrecheckedProgram(name, source, program);
             Context context = Context.newBuilder(OresLanguage.ID).allowAllAccess(false).out(out).build()) {
            var guest = Source.newBuilder(OresLanguage.ID, source, name)
                    .mimeType(OresLanguage.MIME_TYPE).build();
            if (c.diagnostic() == null) {
                context.eval(guest);
            } else {
                var failure = assertThrows(PolyglotException.class, () -> context.eval(guest));
                assertFalse(failure.isInternalError(), "internal exception is not a valid rejection");
                assertNotNull(failure.getMessage());
                assertTrue(failure.getMessage().contains(c.diagnostic()), failure::getMessage);
            }
        }
        assertEquals(c.stdout(), out.toString(StandardCharsets.UTF_8).replace("\r\n", "\n"));
    }
}
