package dev.oreslang;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonParser;
import com.fasterxml.jackson.core.JsonToken;
import dev.oreslang.ast.Ast;
import dev.oreslang.parser.Parser;
import dev.oreslang.types.ActorContractSignatureWitness;
import dev.oreslang.types.ActorReceiverBinder;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/** Direct, byte-pinned shared JSONL input. No compiler source or runtime changes. */
final class PortableActorScalarPairsTest {
    private static final Set<String> UNITS = Set.of("src/actor.atto", "src/contract.atto", "src/method.atto");
    private static final Set<String> FIELDS = Set.of("id", "stage", "expect", "required", "actual",
            "sourceUnits", "bodyCertified", "runtimeAuthority");

    // Strictly decode the small schema, rejecting duplicate/unknown token types.
    private static Object value(JsonParser p) throws Exception {
        return switch (p.currentToken()) {
            case START_OBJECT -> {
                Map<String, Object> map = new LinkedHashMap<>();
                while (p.nextToken() != JsonToken.END_OBJECT) {
                    assertEquals(JsonToken.FIELD_NAME, p.currentToken());
                    String key = p.currentName();
                    assertFalse(map.containsKey(key), "duplicate field " + key);
                    assertNotNull(p.nextToken());
                    map.put(key, value(p));
                }
                yield map;
            }
            case START_ARRAY -> {
                List<Object> list = new ArrayList<>();
                while (p.nextToken() != JsonToken.END_ARRAY) list.add(value(p));
                yield list;
            }
            case VALUE_STRING -> p.getText();
            case VALUE_TRUE -> Boolean.TRUE;
            case VALUE_FALSE -> Boolean.FALSE;
            default -> throw new IllegalArgumentException("unexpected JSON token " + p.currentToken());
        };
    }

    private static Map<?, ?> object(Object v) {
        return assertInstanceOf(Map.class, v);
    }

    private static int arity(Map<?, ?> shape) {
        assertEquals(Set.of("args", "returns"), shape.keySet());
        List<?> args = assertInstanceOf(List.class, shape.get("args"));
        assertTrue(args.stream().allMatch(a -> Set.of("int", "bool", "int mut", "bool mut").contains(a)));
        assertTrue(Set.of("int", "bool", "void").contains(shape.get("returns")));
        assertTrue(args.size() <= 2);
        return args.size();
    }

    @Test void exactSharedCorpusThroughProductionParserAndWitness() throws Exception {
        Path path = Path.of(Objects.requireNonNull(System.getProperty("atto.signature.corpus")));
        byte[] bytes = Files.readAllBytes(path);
        assertTrue(bytes.length > 0 && bytes.length <= 16 * 1024 * 1024);
        String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        assertEquals(System.getProperty("atto.signature.corpus.sha256"), digest);
        String input = new String(bytes, StandardCharsets.UTF_8);
        assertTrue(input.endsWith("\n"));
        String[] rows = input.substring(0, input.length() - 1).split("\n", -1);
        assertEquals(3969, rows.length);
        int accepted = 0, rejected = 0;
        JsonFactory json = new JsonFactory();
        for (int i = 0; i < rows.length; i++) {
            Map<?, ?> row;
            try (JsonParser p = json.createParser(rows[i])) {
                assertEquals(JsonToken.START_OBJECT, p.nextToken());
                row = object(value(p));
                assertNull(p.nextToken(), "extra JSON");
            }
            String id = String.format(Locale.ROOT, "scalar-signature-%02d-%02d", i / 63, i % 63);
            assertEquals(FIELDS, row.keySet(), id);
            assertEquals(id, row.get("id"));
            assertEquals("static_signature", row.get("stage"), id);
            assertEquals(Boolean.FALSE, row.get("bodyCertified"), id);
            assertEquals(Boolean.FALSE, row.get("runtimeAuthority"), id);
            Map<?, ?> required = object(row.get("required"));
            Map<?, ?> actual = object(row.get("actual"));
            int n = arity(required), m = arity(actual);
            boolean expectAccept = required.equals(actual);
            assertEquals(expectAccept ? "accept_metadata_only" : "reject", row.get("expect"), id);
            Map<?, ?> rawUnits = object(row.get("sourceUnits"));
            assertEquals(UNITS, rawUnits.keySet(), id);
            Map<String, Ast.Program> units = new LinkedHashMap<>();
            for (String name : new TreeSet<>(UNITS)) {
                // Parse outside negative assertions: syntax failure is not signature rejection.
                units.put(name, Parser.parse(assertInstanceOf(String.class, rawUnits.get(name))));
            }
            if (expectAccept) {
                var proof = ActorContractSignatureWitness.verify("pkg", units);
                assertEquals(1, proof.actors().size(), id);
                assertEquals(List.of(new ActorContractSignatureWitness.MethodProof(
                        "src/actor.atto", "src/contract.atto", "src/method.atto",
                        "WorkerApi", "ping", n)), proof.actors().get(
                        new ActorContractSignatureWitness.ActorKey("pkg", "billing", "Worker")), id);
                assertThrows(IllegalArgumentException.class, () -> ActorReceiverBinder.bindSourceSet("pkg", units), id);
                accepted++;
            } else {
                var error = assertThrows(IllegalArgumentException.class,
                        () -> ActorContractSignatureWitness.verify("pkg", units), id);
                assertTrue(error.getMessage().startsWith("ACTOR_CONTRACT_SIGNATURE: "), id + ": " + error.getMessage());
                String diagnostic = n == m ? "signature mismatch:" : "missing actor contract implementation:";
                assertTrue(error.getMessage().contains(diagnostic), id + ": " + error.getMessage());
                rejected++;
            }
        }
        assertEquals(63, accepted);
        assertEquals(3906, rejected);
        assertEquals(digest, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(path))));
        System.out.printf("JAVA_ACTOR_SHARED_CORPUS sha256=%s cases=%d accepted=%d rejected=%d scope=static_signature%n",
                digest, rows.length, accepted, rejected);
    }
}
