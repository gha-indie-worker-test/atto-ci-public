package dev.oreslang.runtime;

public final class QuotaTrace {
    public static void main(String[] args) {
        var cost = new ActorSpawnReservation.Charge(1, 2, 3, 4);
        for (int word = 0; word < 4096; ++word) {
            var gate = new ActorSpawnReservation(cost);
            var p = gate.reserve(cost, 1);
            if (!gate.completeInit(gate.beginInit(p), true)) throw new AssertionError();
            ActorSpawnReservation.ReceiveLease last = null;
            for (int k = 0; k < 6; ++k) {
                String result = "ok";
                try {
                    switch ((word >> (2*k)) & 3) {
                        case 0 -> {
                            var next = gate.tryEnterReceiveChecked(p);
                            if (next == null) result = "closed";
                            else last = next;
                        }
                        case 1 -> {
                            if (last == null) result = "none";
                            else gate.finishReceive(last);
                        }
                        case 2 -> gate.retire(p);
                        case 3 -> gate.releaseAfterQuiescence(p);
                    }
                } catch (IllegalStateException e) {
                    result = e.getMessage();
                }
                var u = gate.usage();
                System.out.println(result + "," + u.heap() + "," + u.stacks() + "," +
                    u.mailboxBytes() + "," + u.messages());
            }
        }
    }
}
