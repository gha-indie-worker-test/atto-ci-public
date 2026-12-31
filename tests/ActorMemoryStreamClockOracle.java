// Independent JVM oracle for the portable stream admission contract.
// This is not an Atto Java runtime integration test.
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

public final class ActorMemoryStreamClockOracle {
    private static boolean admit(String previous, String candidate, int defect) {
        if (defect != 0 || !candidate.matches("0|[1-9][0-9]*")) return false;
        try {
            long tick = Long.parseUnsignedLong(candidate);
            return previous.equals("-") || Long.compareUnsigned(tick, Long.parseUnsignedLong(previous)) > 0;
        } catch (NumberFormatException e) {
            return false;
        }
    }
    public static void main(String[] args) throws Exception {
        try (var input = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = input.readLine()) != null) {
                String[] fields = line.split("\t", -1);
                if (fields.length != 3) throw new IllegalArgumentException("invalid test fixture");
                System.out.println(admit(fields[0], fields[1], Integer.parseInt(fields[2])) ? "1" : "0");
            }
        }
    }
}
