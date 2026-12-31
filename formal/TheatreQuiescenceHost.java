import java.io.*;
import java.util.*;

/** Host-only contract adapter: no Atto compiler/runtime or physical acknowledgement implementation. */
public final class TheatreQuiescenceHost {
    private static final int CAP = 2, MAX_ID = 3, MAX_EPOCH = 1;
    private record Slot(int id, int epoch, String phase, boolean quiet) {
        Slot phase(String value) { return new Slot(id, epoch, value, quiet); }
        Slot quiescent() { return new Slot(id, epoch, phase, true); }
        String encode() { return id + "," + epoch + "," + phase + "," + (quiet ? 1 : 0); }
        static Slot decode(String value) {
            if (value.equals("-")) return null;
            String[] p = value.split(",", -1);
            return new Slot(Integer.parseInt(p[0]), Integer.parseInt(p[1]), p[2], p[3].equals("1"));
        }
    }
    private int epoch, next;
    private final Slot[] slots = new Slot[CAP];
    private String completed;
    TheatreQuiescenceHost(String[] fields) {
        epoch = Integer.parseInt(fields[0]); next = Integer.parseInt(fields[1]);
        for (int i = 0; i < CAP; i++) slots[i] = Slot.decode(fields[2+i]);
        completed = fields[4];
    }
    String snapshot() {
        return epoch + "\t" + next + "\t" + (slots[0] == null ? "-" : slots[0].encode()) + "\t" +
            (slots[1] == null ? "-" : slots[1].encode()) + "\t" + completed;
    }
    String apply(String op, int i, int id, String mutant) {
        if (op.equals("restart")) {
            if (epoch == MAX_EPOCH) return "epoch_exhausted";
            epoch++; return "ok";
        }
        Slot p = slots[i];
        if (op.equals("admit")) {
            if (p != null) return "occupied";
            if (next > MAX_ID) return "identity_exhausted";
            slots[i] = new Slot(next++, epoch, "live", false); return "ok";
        }
        if (p == null) return "empty";
        if (p.id != id && !mutant.equals("wrong_id")) return "stale_identity";
        switch (op) {
            case "settle":
                if (!p.phase.equals("live")) return "terminal";
                if (p.epoch != epoch && !mutant.equals("stale_epoch")) return "stale_epoch";
                slots[i] = p.phase("settled"); completed = completed.equals("-") ? "" + p.id : completed + "," + p.id; break;
            case "cancel":
                if (!p.phase.equals("live")) return "terminal";
                slots[i] = p.phase("cancelled"); break;
            case "quiesce":
                if (p.quiet) return "already_quiet";
                if (p.phase.equals("live") && p.epoch == epoch) return "still_live";
                slots[i] = p.quiescent(); break;
            case "retire":
                if (!p.quiet && !mutant.equals("retire_without_ack")) return "not_quiet";
                slots[i] = null; break;
            default: throw new IllegalArgumentException(op);
        }
        return "ok";
    }
    public static void main(String[] args) throws IOException {
        String mutant = args.length == 0 ? "" : args[0];
        try (var input = new BufferedReader(new InputStreamReader(System.in));
             var output = new BufferedWriter(new OutputStreamWriter(System.out))) {
            for (String line; (line = input.readLine()) != null;) {
                String[] f = line.split("\t", -1);
                if (f.length != 8) throw new IllegalArgumentException("expected 8 fields");
                var state = new TheatreQuiescenceHost(f);
                String result = state.apply(f[5], Integer.parseInt(f[6]), Integer.parseInt(f[7]), mutant);
                output.write(result + "\t" + state.snapshot()); output.newLine();
            }
        }
    }
}
