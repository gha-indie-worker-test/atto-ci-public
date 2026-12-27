package dev.oreslang;
import dev.oreslang.compiler.OresCompiler;
import dev.oreslang.parser.Parser;
import org.graalvm.polyglot.Context;
import org.graalvm.polyglot.Source;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;
import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

final class ImplicitLocalLoanProfileCorpusTest {
    record Case(String path, int exit, String diagnostic) {}
    private static final List<Case> CASES = List.of(
        new Case("pass/scalar-copy.atto",42,null),
        new Case("pass/scalar-independent.atto",42,null),
        new Case("pass/implicit-read.atto",42,null),
        new Case("pass/implicit-chain.atto",63,null),
        new Case("pass/inferred-read.atto",42,null),
        new Case("pass/explicit-read-control.atto",42,null),
        new Case("pass/explicit-move-control.atto",21,null),
        new Case("pass/move-after-scope.atto",42,null),
        new Case("pass/owner-write-control.atto",42,null),
        new Case("pass/write-after-scope.atto",42,null),
        new Case("fail/write-through-loan.atto",-1,"(immutable|shared|read.only) borrow|read.only loan"),
        new Case("fail/mut-qualifier-escalation.atto",-1,"(immutable|shared|read.only) borrow|read.only loan|mutably reborrow|e_borrow.*implicit shared loan cannot acquire mutable"),
        new Case("fail/owner-write-with-live-loan.atto",-1,"cannot mutate.*while.*borrow|borrow conflict"),
        new Case("fail/move-with-live-loan.atto",-1,"cannot move.*while.*borrow|borrow conflict"),
        new Case("fail/move-borrowed-alias.atto",-1,"borrow cannot regain ownership|cannot.*borrow.*owned|take requires owned"),
        new Case("fail/use-after-explicit-move.atto",-1,"e_moved.*use of moved value.*v"),
        new Case("fail/derived-loan-conflict.atto",-1,"cannot mutate.*while.*borrow|borrow conflict"),
        new Case("fail/owned-return.atto",-1,"borrow.*(owned|escape|return|lifetime)|return.*borrow"),
        new Case("fail/borrow-outlives-owner.atto",-1,"e_lifetime.*(borrow|loan).*(outlive|escape|local|lifetime)|e_borrow.*(outlive|escape).*(owner|local|loan)")
    );
    private static boolean expectedDiagnostic(String message, String expected) {
        String msg = message.toLowerCase(Locale.ROOT);
        return !msg.matches("(?s).*(unsupported|not implemented|unexpected token|unknown identifier|unknown type|parse error).*")
            && msg.matches("(?s).*(" + expected + ").*");
    }

    @Test void diagnosticControls() {
        Case lifetime = CASES.getLast();
        assertEquals("fail/borrow-outlives-owner.atto", lifetime.path());
        assertFalse(expectedDiagnostic(
            "return value has type named[name=localloanitem, arguments=[]] but expected named[name=borrow, arguments=[named[name=localloanitem, arguments=[]]]]",
            lifetime.diagnostic()));
        assertTrue(expectedDiagnostic("Atto ownership error: E_LIFETIME: borrowed local cannot escape owner lifetime", lifetime.diagnostic()));
        assertFalse(expectedDiagnostic("parse error: E_LIFETIME: borrowed local cannot escape owner lifetime", lifetime.diagnostic()));
        assertFalse(expectedDiagnostic("unsupported lowering: E_LIFETIME: borrowed local cannot escape owner lifetime", lifetime.diagnostic()));
        assertFalse(expectedDiagnostic("E_MOVED: use of moved value 'v'", lifetime.diagnostic()));
    }

    @TestFactory Stream<DynamicTest> cases() throws Exception {
        Path root = Path.of(System.getProperty("atto.local.loan.corpus"));
        try (var walk = Files.walk(root)) {
            assertEquals(CASES.size(), walk.filter(p -> p.toString().endsWith(".atto")).count());
        }
        return CASES.stream().map(c -> DynamicTest.dynamicTest(c.path(), () -> {
            Path source = root.resolve(c.path());
            String text = Files.readString(source);
            assertDoesNotThrow(() -> Parser.parse(text), "parse must succeed");
            if (c.exit() >= 0) {
                assertTrue(text.startsWith("// expect-exit: "+c.exit()+"\n"));
                var checked = OresCompiler.parseAndTypeCheckImplicitLocalLoansV1(text);
                String unit = "profile-"+source.getFileName();
                var out = new java.io.ByteArrayOutputStream();
                var err = new java.io.ByteArrayOutputStream();
                var input = Source.newBuilder(OresLanguage.ID,text,unit)
                    .mimeType(OresLanguage.MIME_TYPE).cached(false).build();
                try (var context = Context.newBuilder(OresLanguage.ID).allowAllAccess(false)
                         .out(out).err(err).logHandler(System.err).build();
                     var lease = OresLanguage.openPrecheckedProgram(unit,text,checked)) {
                    int exit = context.eval(input).asInt();
                    assertEquals(c.exit(),exit,c.path());
                    System.out.println("ACTUAL_GUEST "+c.path()+" exit="+exit);
                }
                assertEquals("",out.toString(java.nio.charset.StandardCharsets.UTF_8));
                assertEquals("",err.toString(java.nio.charset.StandardCharsets.UTF_8));
            } else {
                assertTrue(text.startsWith("// expect: semantic ownership rejection"));
                var failure = assertThrows(IllegalArgumentException.class,
                    () -> OresCompiler.parseAndTypeCheckImplicitLocalLoansV1(text), c.path());
                String msg = String.valueOf(failure.getMessage()).toLowerCase(Locale.ROOT);
                System.out.println("SEMANTIC_DIAGNOSTIC "+c.path()+": "+msg);
                assertTrue(expectedDiagnostic(msg,c.diagnostic()), msg);
            }
        }));
    }
}
