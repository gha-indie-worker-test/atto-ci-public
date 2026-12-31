using System;
using System.Globalization;
using Gate = Ores.Net.Runtime.ActorSpawnQuotaGate;

CultureInfo.CurrentCulture = CultureInfo.InvariantCulture;
var cost = new Gate.Charge(1, 2, 3, 4);
for (int word = 0; word < 4096; word++)
{
    var gate = new Gate(cost, 1, 1);
    var permit = gate.Reserve(cost);
    if (!gate.CompleteInit(gate.BeginInit(permit), true)) throw new Exception("init failed");
    Gate.ReceiveLease? last = null;
    for (int k = 0; k < 6; k++)
    {
        string result = "ok";
        try
        {
            switch ((word >> (2*k)) & 3)
            {
                case 0:
                    var next = gate.TryEnterReceive(permit);
                    if (next.HasValue) last = next;
                    else result = "closed";
                    break;
                case 1:
                    if (last.HasValue) gate.FinishReceive(last.Value);
                    else result = "none";
                    break;
                case 2: gate.Retire(permit); break;
                case 3: gate.ReleaseAfterQuiescence(permit); break;
            }
        }
        catch (InvalidOperationException e) { result = e.Message; }
        var u = gate.Usage;
        Console.WriteLine($"{result},{u.Heap},{u.Stacks},{u.MailboxBytes},{u.Messages}");
    }
}
