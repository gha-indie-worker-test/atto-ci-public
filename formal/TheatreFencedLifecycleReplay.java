import java.io.BufferedReader;
import java.io.InputStreamReader;

/** Executes portable lifecycle operations against the actual Java host reference. */
public final class TheatreFencedLifecycleReplay {
    public static void main(String[] args) throws Exception {
        var input = new BufferedReader(new InputStreamReader(System.in));
        TheatreFencedReceipt ledger = null;
        TheatreFencedReceipt.Ticket current = null, previous = null, foreign = null;
        var pins = new TheatreFencedReceipt.Pin[2];
        int count = 0;
        for (String line; (line = input.readLine()) != null;) {
            String[] fields = line.split(" ");
            String result;
            if (fields[0].equals("reset")) {
                if (ledger != null) for (var pin : pins) if (pin != null) pin.close();
                ledger = new TheatreFencedReceipt();
                foreign = new TheatreFencedReceipt().publish(999);
                current = previous = null;
                pins = new TheatreFencedReceipt.Pin[2];
                result = "RESET";
            } else {
                if (ledger == null) throw new IllegalArgumentException("missing reset");
                int reader;
                switch (fields[0]) {
                    case "publish" -> {
                        var t = ledger.publish(Long.parseLong(fields[1]));
                        if (t == null) result = "DENIED";
                        else { previous = current; current = t; result = "OK"; }
                    }
                    case "close" -> { ledger.closeAdmission(); result = "OK"; }
                    case "retire" -> result = ledger.retire() ? "OK" : "DENIED";
                    case "rotate" -> result = ledger.rotate() ? "OK" : "DENIED";
                    case "acquire", "stale", "foreign" -> {
                        reader = Integer.parseInt(fields[1]);
                        var ticket = fields[0].equals("acquire") ? current : fields[0].equals("stale") ? previous : foreign;
                        var pin = ledger.acquire(ticket, reader);
                        if (pin == null) result = "DENIED";
                        else { if (pins[reader] != null) throw new AssertionError("duplicate owner"); pins[reader] = pin; result = "OK"; }
                    }
                    case "read" -> {
                        reader = Integer.parseInt(fields[1]);
                        result = pins[reader] == null ? "DENIED" : Long.toString(pins[reader].read(7));
                    }
                    case "release" -> {
                        reader = Integer.parseInt(fields[1]);
                        if (pins[reader] == null) result = "DENIED";
                        else { pins[reader].close(); pins[reader].close(); pins[reader] = null; result = "OK"; }
                    }
                    default -> throw new IllegalArgumentException(line);
                }
            }
            System.out.println(count++ + "|" + line + "|" + result);
        }
        for (var pin : pins) if (pin != null) pin.close();
    }
}
