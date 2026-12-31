// Independent JVM reference for stable ledger admission; not an Atto runtime adapter.
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;

public final class ActorMemoryLedgerOracle {
    private static final BigInteger MAX_CLOCK = BigInteger.ONE.shiftLeft(64).subtract(BigInteger.ONE);
    private static final BigInteger MAX_BYTES = BigInteger.valueOf(Long.MAX_VALUE);
    private static final BigInteger ZERO = BigInteger.ZERO;
    private BigInteger tick, allocated, freed;

    private boolean admit(String[] fields) {
        if (!fields[0].matches("0|[1-9][0-9]*") || !fields[1].equals("31")) return false;
        if (!fields[2].equals("0") && !fields[2].equals("1")) return false;
        BigInteger nextTick = new BigInteger(fields[0]);
        BigInteger nextAllocated = new BigInteger(fields[3]);
        BigInteger nextFreed = new BigInteger(fields[4]);
        if (nextTick.compareTo(MAX_CLOCK) > 0 || tick != null && nextTick.compareTo(tick) <= 0) return false;
        boolean present = fields[2].equals("1");
        if (present) {
            if (nextFreed.signum() < 0 || nextAllocated.compareTo(MAX_BYTES) > 0 || nextFreed.compareTo(nextAllocated) > 0) return false;
            if (allocated != null && (nextAllocated.compareTo(allocated) < 0 || nextFreed.compareTo(freed) < 0)) return false;
        } else if (!nextAllocated.equals(ZERO) || !nextFreed.equals(ZERO)) return false;
        tick = nextTick;
        if (present) {
            allocated = nextAllocated;
            freed = nextFreed;
        }
        return true;
    }

    private String receipt(boolean accepted) {
        return (accepted ? 1 : 0) + " " + (tick == null ? 0 : 1) + " " + (tick == null ? ZERO : tick)
            + " " + (allocated == null ? 0 : 1) + " " + (allocated == null ? ZERO : allocated)
            + " " + (freed == null ? ZERO : freed);
    }

    public static void main(String[] args) throws Exception {
        ActorMemoryLedgerOracle state = new ActorMemoryLedgerOracle();
        try (var in = new BufferedReader(new InputStreamReader(System.in, StandardCharsets.UTF_8))) {
            String line;
            while ((line = in.readLine()) != null) {
                String[] fields = line.split(" ", -1);
                if (fields.length != 5) throw new IllegalArgumentException("invalid fixture");
                if (fields[0].equals("reset")) state = new ActorMemoryLedgerOracle();
                else System.out.println(state.receipt(state.admit(fields)));
            }
        }
    }
}
