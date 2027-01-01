package dev.oreslang;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.oreslang.parser.Parser;
import dev.oreslang.types.OwnershipChecker;
import dev.oreslang.types.TypeChecker;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** A loop may replace an owner that was moved, but only the paths that get there have the new one. */
final class MovedOwnerAfterLoopTest {
    private static void check(String afterMove) {
        OwnershipChecker.check(TypeChecker.check(Parser.parse("""
                define class C as
                  pub let int x = 1;
                end
                fnc eat(take! C c): int { return c.x; }
                pub fnc main(): int {
                  let mut C c = new C();
                  let int k = eat(take! c);
                """ + afterMove + "\n}\n")));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "while k > 5 { c = new C(); k = 0; } return c.x;",
        "for (let int i = 5; i < k; i = i + 1) { c = new C(); } return c.x;",
        "loop { if k > 0 then break; fi c = new C(); } return c.x;",
        "while k > 0 { while k > 3 { c = new C(); k = 0; } k = k - c.x; } return k;",
        "do { if k > 0 then break; fi c = new C(); } while (k < 3); return c.x;",
        "do { k = k + 1; if k > 1 then continue; fi c = new C(); } while (k < c.x); return k;",
        "for (let int i = 0; i < 3; i = i + c.x) { if i > 0 then continue; fi c = new C(); } return k;",
    })
    void aPathWithoutTheNewOwnerKeepsItMoved(String body) {
        var error = assertThrows(RuntimeException.class, () -> check(body));
        assertTrue(error.getMessage().contains("E_MOVED"), error::getMessage);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "loop { c = new C(); if k > 0 then break; fi } return c.x;",
        "do { c = new C(); k = k + 1; } while (k < 3); return c.x;",
        "for (let int i = 0; ; i = i + 1) { c = new C(); if i > 2 then break; fi } return c.x;",
        "while k < 5 { c = new C(); k = k + c.x; } return k;",
        "while k > 5 { k = 0; } c = new C(); return c.x;",
    })
    void everyPathWithTheNewOwnerMayUseIt(String body) {
        assertDoesNotThrow(() -> check(body));
    }
}
